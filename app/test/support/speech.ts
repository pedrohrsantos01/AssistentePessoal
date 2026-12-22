import type {MicrophonePermission,SpeechEvents,SpeechRecognizer} from '../../src/core/voice/recognizer.ts';

/** A recognizer driven by the test: `last()` is the newest session, whose events the test fires, even late ones. */
export class FakeRecognizer implements SpeechRecognizer {
  current:MicrophonePermission={granted:true,canAskAgain:true};
  answer:MicrophonePermission={granted:true,canAskAgain:true};
  local=true;online=true;asked=0;settings=0;
  /** When set, the answer of the system dialog waits for it. */
  dialog:Promise<void>|null=null;
  readonly sessions:{onDevice:boolean;events:SpeechEvents;stopped:number;cancelled:number}[]=[];
  permission=async()=>this.current;
  requestPermission=async()=>{this.asked++;if(this.dialog) await this.dialog;this.current=this.answer;return this.answer;};
  openSettings=async()=>{this.settings++;};
  localModel=async()=>this.local;
  onlineService=()=>this.online;
  start=({onDevice}:{onDevice:boolean},events:SpeechEvents)=>{
    const session={onDevice,events,stopped:0,cancelled:0};this.sessions.push(session);
    return {stop:()=>{session.stopped++;},cancel:()=>{session.cancelled++;}};
  };
  last() {const session=this.sessions.at(-1);if(!session) throw new Error('no_session');return session;}
}
