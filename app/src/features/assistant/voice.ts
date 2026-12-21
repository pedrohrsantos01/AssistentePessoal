import type {SpeechFailure,SpeechRecognizer,SpeechSession} from '../../core/voice/recognizer.ts';
import type {SyncClock} from '../../core/sync/scheduler.ts';
import {NOTHING_HEARD,appendSpeech,hearFinal,hearPartial,heardText,type Heard} from './domain/transcript.ts';

/** REQ-IA-007. */
export const VOICE_LIMIT_MS=30000;
/** After the button is released, how long the last words may take before what was already heard is used. */
export const VOICE_FINISH_MS=3000;
/** A recognizer that does not open the microphone in this time is not going to. */
export const VOICE_START_MS=5000;
const TICK_MS=1000;
/** The limit of the text field and of the request (spec/13 §24). */
export const VOICE_TEXT_LIMIT=2000;

export type VoicePhase='idle'|'preparing'|'listening'|'finishing';
/** What the person reads after a try; each one has a text in `pt.voice.notices`. */
export type VoiceNotice='ready'|'hold'|'check'|'cut'|'limit'|'interrupted'|'left'|'silence'|'denied'|'blocked'|'unavailable'|'offline'|'network'|'busy'|'failed';
export type VoiceView={phase:VoicePhase;level:number;secondsLeft:number;
  /** What was heard so far, shown while speaking; it reaches the field only at the end. */
  heard:string;notice:VoiceNotice|null;
  /** Q187: before the first online use, the app says that the voice goes to Google. */
  askOnline:boolean};
/** What the voice entry needs from the assistant and the account. */
export type VoiceHost={
  /** Whether the text field that receives the speech is on the screen. */
  accepting():boolean;
  online():boolean;
  text():string;
  insert(text:string):void;
  onlineNoticeSeen():boolean;
  rememberOnlineNotice():boolean;
  subscribe(listener:()=>void):()=>void;
};
type Run={held:boolean;released:boolean;asking:boolean;session:SpeechSession|null;heard:Heard;onDevice:boolean;startedAt:number;
  ending:'released'|'limit'|null;cancelTimer:()=>void};
type Ready={start:true;onDevice:boolean}|{start:false;notice:VoiceNotice}|{start:false;askOnline:true};
const IDLE:VoiceView={phase:'idle',level:0,secondsLeft:VOICE_LIMIT_MS/1000,heard:'',notice:null,askOnline:false};
const NOTICES:Record<SpeechFailure,VoiceNotice>={silence:'silence',network:'network',busy:'busy',language:'unavailable',permission:'denied',failed:'failed'};

/**
 * Spec/05 §3: hold to speak, or press once to start and again to stop with a screen reader. The speech only becomes text in the
 * field (REQ-IA-008): nothing is sent from here. Neither the audio nor the text is stored or logged.
 */
export class VoiceInput {
  private view=IDLE;
  private listeners=new Set<()=>void>();
  private run:Run|null=null;
  /** The device said it has the model but refused to use it; the online one is offered until the sheet closes. */
  private modelRefused=false;
  private detach:()=>void;
  constructor(private recognizer:SpeechRecognizer|undefined,private host:VoiceHost,private clock:SyncClock) {
    this.detach=host.subscribe(()=>this.observe());
  }
  get available() {return this.recognizer!==undefined;}
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  state=()=>this.view;
  /** While true, the text is about to change: it is not the time to send it. */
  busy=()=>this.view.phase!=='idle';
  private publish(patch:Partial<VoiceView>) {
    this.view={...this.view,...patch};
    for(const listener of this.listeners) listener();
  }

  /** The finger went down on the button. */
  press() {void this.begin(true);}
  /** The finger went up. While the permission or the model is still being checked, it only means that no recording starts. */
  release() {
    const run=this.run;
    if(!run?.held||run.released) return;
    run.released=true;
    if(run.session) this.finish(run,'released');
  }
  /** Without a finger to hold (screen reader, keyboard): the same button starts and stops. */
  toggle() {
    const run=this.run;
    if(!run) {void this.begin(false);return;}
    if(run.asking||run.ending) return;
    if(run.session) this.finish(run,'released');else this.drop(null);
  }
  /** REQ-IA-009: "Entendi" registers the notice; the recording starts with the next press. */
  acceptOnline() {
    if(!this.view.askOnline) return;
    this.publish({askOnline:false,notice:this.host.rememberOnlineNotice()?'ready':'failed'});
  }
  declineOnline() {this.publish({askOnline:false});}
  async openSettings() {
    try {await this.recognizer?.openSettings();} catch {/* The system may not offer the screen. */}
  }
  /** Spec/05 §10 item 7: no recording in the background. The system's permission dialog also takes the foreground: it is not leaving. */
  leave() {
    const run=this.run;
    if(!run||run.asking) return;
    if(!run.session) {this.drop(null);return;}
    run.session.cancel();this.settle(run,null,'left');
  }
  /** The button left the screen. */
  cancel() {if(this.run) this.drop(null);}
  dispose() {this.listeners.clear();this.cancel();this.detach();}

  /** Closing the sheet, sending the text or changing account ends the recording and forgets it. */
  private observe() {
    if(this.host.accepting()) return;
    this.modelRefused=false;
    if(this.run||this.view.notice||this.view.askOnline) this.drop(null);
  }
  private drop(notice:VoiceNotice|null) {
    const run=this.run;this.run=null;
    run?.cancelTimer();run?.session?.cancel();
    this.publish({...IDLE,notice});
  }
  private async begin(held:boolean) {
    const recognizer=this.recognizer;
    if(!recognizer||this.run||!this.host.accepting()) return;
    const run:Run={held,released:false,asking:false,session:null,heard:NOTHING_HEARD,onDevice:false,startedAt:0,ending:null,cancelTimer:()=>{}};
    this.run=run;this.publish({...IDLE,phase:'preparing'});
    let ready:Ready;
    try {ready=await this.prepare(recognizer,run);} catch {ready={start:false,notice:'unavailable'};}
    if(this.run!==run) return;
    if(!ready.start) {
      this.run=null;this.publish({...IDLE,...('askOnline' in ready?{askOnline:true}:{notice:ready.notice})});return;
    }
    if(run.released) {this.drop('hold');return;}
    run.onDevice=ready.onDevice;run.startedAt=this.clock.now();
    const mine=()=>this.run===run;
    const session=recognizer.start({onDevice:ready.onDevice},{
      started:()=>{if(mine()&&this.view.phase==='preparing') this.publish({phase:'listening'});},
      partial:text=>{if(mine()) this.hear(run,hearPartial(run.heard,text));},
      final:text=>{if(mine()) this.hear(run,hearFinal(run.heard,text));},
      level:level=>{if(mine()&&this.view.phase==='listening') this.publish({level});},
      end:failure=>{if(mine()) this.settle(run,failure,null);},
    });
    // The recognizer may already have refused to start.
    if(!mine()) return;
    run.session=session;this.tick(run);
  }
  /** REQ-IA-010: the microphone is asked for only here, at the first press; then on the device, or online with the notice. */
  private async prepare(recognizer:SpeechRecognizer,run:Run):Promise<Ready> {
    let permission=await recognizer.permission(),asked=false;
    if(!permission.granted&&this.run===run) {
      if(!permission.canAskAgain) return {start:false,notice:'blocked'};
      run.asking=true;
      try {permission=await recognizer.requestPermission();} finally {run.asking=false;}
      if(!permission.granted) return {start:false,notice:permission.canAskAgain?'denied':'blocked'};
      asked=true;
    }
    const onDevice=!this.modelRefused&&await recognizer.localModel();
    if(!onDevice) {
      if(!recognizer.onlineService()) return {start:false,notice:'unavailable'};
      if(!this.host.online()) return {start:false,notice:'offline'};
      if(!this.host.onlineNoticeSeen()) return {start:false,askOnline:true};
    }
    // The finger left the button to answer the system.
    return asked?{start:false,notice:'ready'}:{start:true,onDevice};
  }
  private hear(run:Run,heard:Heard) {
    run.heard=heard;
    this.publish({heard:heardText(heard),...(this.view.phase==='preparing'?{phase:'listening' as const}:{})});
  }
  private tick(run:Run) {
    const elapsed=this.clock.now()-run.startedAt;
    if(elapsed>=VOICE_LIMIT_MS) {this.finish(run,'limit');return;}
    if(elapsed>=VOICE_START_MS&&this.view.phase==='preparing') {this.drop('failed');return;}
    this.publish({secondsLeft:Math.ceil((VOICE_LIMIT_MS-elapsed)/1000)});
    run.cancelTimer=this.clock.schedule(TICK_MS,()=>{if(this.run===run) this.tick(run);});
  }
  private finish(run:Run,ending:'released'|'limit') {
    if(run.ending) return;
    if(this.view.phase==='preparing') {this.drop('hold');return;}
    run.ending=ending;run.cancelTimer();
    this.publish({phase:'finishing',level:0});
    run.cancelTimer=this.clock.schedule(VOICE_FINISH_MS,()=>{if(this.run===run) {run.session?.cancel();this.settle(run,null,null);}});
    run.session?.stop();
  }
  /** The end of a recording, with or without an error: what was heard is never lost (REQ-IA-010). */
  private settle(run:Run,failure:SpeechFailure|null,reason:VoiceNotice|null) {
    this.run=null;run.cancelTimer();
    const refused=failure==='language'&&run.onDevice;
    if(refused) this.modelRefused=true;
    const speech=heardText(run.heard);
    // After a refused model, trying again is worth it: the next press goes online.
    let notice:VoiceNotice|null=reason??(refused?'failed':failure?NOTICES[failure]:'silence');
    if(speech) {
      const {text,cut}=appendSpeech(this.host.text(),speech,VOICE_TEXT_LIMIT);
      notice=cut?'cut':reason??(run.ending==='limit'?'limit':run.ending?'check':'interrupted');
      this.host.insert(text);
    }
    this.publish({...IDLE,notice});
  }
}
