import type {SyncClock} from '../sync/scheduler.ts';
import {SPEECH_LOCALE,type MicrophonePermission,type SpeechEvents,type SpeechFailure,type SpeechRecognizer} from './recognizer.ts';

export type NativeStartOptions={lang:string;interimResults:boolean;maxAlternatives:number;continuous:boolean;requiresOnDeviceRecognition:boolean;
  androidRecognitionServicePackage?:string;volumeChangeEventOptions:{enabled:boolean;intervalMillis:number}};
export type NativeSpeechHandlers={
  audiostart():void;start():void;nomatch():void;end():void;
  result(event:{isFinal:boolean;results:{transcript:string}[]}):void;
  error(event:{error:string}):void;
  volumechange(event:{value:number}):void;
};
/** The part of `expo-speech-recognition` in use. The module is a singleton: its events do not say which session they belong to. */
export type NativeSpeech={
  start(options:NativeStartOptions):void;stop():void;abort():void;
  getPermissionsAsync():Promise<MicrophonePermission>;
  requestPermissionsAsync():Promise<MicrophonePermission>;
  supportsOnDeviceRecognition():boolean;
  getSupportedLocales(options:Record<string,never>):Promise<{installedLocales:string[]}>;
  getSpeechRecognitionServices():string[];
  getDefaultRecognitionService():{packageName:string};
};
type Dependencies={
  clock:SyncClock;
  /** Google's online services on this Android version, the preferred one first. */
  services:readonly string[];
  openSettings():Promise<void>;
  /** Runs after each session, when the native side has already closed its files. */
  cleanUp():void;
};
type Live={events:SpeechEvents;begun:boolean;closed:boolean;failure:SpeechFailure|null};

const MODEL_TIMEOUT_MS=2000;
/** An aborted session that never says `end` does not block the next one for longer than this. */
const ABORT_TIMEOUT_MS=1500;
const LEVEL_INTERVAL_MS=100;
/** `volumechange` goes from -2 (inaudible) to 10. */
const levelOf=(value:number)=>Math.min(1,Math.max(0,(value+2)/12));
function failureOf(code:string):SpeechFailure {
  switch(code) {
    case 'no-speech': case 'speech-timeout': return 'silence';
    case 'network': return 'network';
    case 'busy': case 'too-many-requests': return 'busy';
    case 'language-not-supported': return 'language';
    case 'not-allowed': return 'permission';
    default: return 'failed';
  }
}
const sameLocale=(value:string)=>value.replace('_','-').toLowerCase()===SPEECH_LOCALE.toLowerCase();

/**
 * One session at a time over the native singleton. A new session waits for the `end` of the previous one: Android tears the old
 * session down later, on the main thread, and would take the new one with it (jamsch/expo-speech-recognition#204).
 */
export function createSpeechRecognizer(native:NativeSpeech,listen:(handlers:NativeSpeechHandlers)=>void,deps:Dependencies):SpeechRecognizer {
  let current:Live|null=null,waiting:(()=>void)|null=null,cancelTimeout:(()=>void)|null=null;
  const release=()=>{
    cancelTimeout?.();cancelTimeout=null;current=null;
    try {deps.cleanUp();} catch {/* Only an empty file of the cache. */}
    const next=waiting;waiting=null;next?.();
  };
  const live=()=>current&&!current.closed?current:null;
  listen({
    audiostart() {if(current) current.begun=true;},
    start() {const session=live();if(session) {session.begun=true;session.events.started();}},
    result({isFinal,results}) {
      const session=live(),text=results[0]?.transcript.trim();
      if(!session?.begun||!text) return;
      if(isFinal) session.events.final(text);else session.events.partial(text);
    },
    volumechange({value}) {const session=live();if(session?.begun) session.events.level(levelOf(value));},
    nomatch() {const session=live();if(session) session.failure??='silence';},
    // `aborted` is always our own cancel, possibly of the previous session.
    error({error}) {const session=live();if(session&&error!=='aborted') session.failure=failureOf(error);},
    end() {
      const session=current;
      // An `end` before this session began, and without an error of its own, is a late one of the previous session.
      if(!session||!session.closed&&!session.begun&&session.failure===null) return;
      release();
      if(!session.closed) {session.closed=true;session.events.end(session.failure);}
    },
  });
  const service=()=>{
    try {
      const installed=native.getSpeechRecognitionServices(),preferred=native.getDefaultRecognitionService().packageName;
      const known=deps.services.filter(name=>installed.includes(name));
      return known.includes(preferred)?preferred:known[0]??null;
    } catch {return null;}
  };
  return {
    permission:()=>native.getPermissionsAsync(),
    requestPermission:()=>native.requestPermissionsAsync(),
    openSettings:deps.openSettings,
    onlineService:()=>service()!==null,
    async localModel() {
      let cancel=()=>{};
      try {
        if(!native.supportsOnDeviceRecognition()) return false;
        const late=new Promise<null>(resolve=>{cancel=deps.clock.schedule(MODEL_TIMEOUT_MS,()=>resolve(null));});
        const found=await Promise.race([native.getSupportedLocales({}),late]);
        return found!==null&&found.installedLocales.some(sameLocale);
      } catch {return false;}
      finally {cancel();}
    },
    start({onDevice},events) {
      const session:Live={events,begun:false,closed:false,failure:null};
      const launch=()=>{
        current=session;
        const online=onDevice?null:service();
        try {
          if(!onDevice&&online===null) throw new Error('speech_service_unavailable');
          // `continuous` keeps listening through a pause while the button is held. No `recordingOptions`: nothing is recorded to a file.
          native.start({lang:SPEECH_LOCALE,interimResults:true,maxAlternatives:1,continuous:true,requiresOnDeviceRecognition:onDevice,
            ...(online===null?{}:{androidRecognitionServicePackage:online}),volumeChangeEventOptions:{enabled:true,intervalMillis:LEVEL_INTERVAL_MS}});
        } catch {session.closed=true;release();events.end('failed');}
      };
      if(current) waiting=launch;else launch();
      return {
        stop() {if(current===session&&!session.closed) native.stop();},
        cancel() {
          if(session.closed) return;
          session.closed=true;
          if(current!==session) {if(waiting===launch) waiting=null;return;}
          cancelTimeout=deps.clock.schedule(ABORT_TIMEOUT_MS,release);
          try {native.abort();} catch {release();}
        },
      };
    },
  };
}
