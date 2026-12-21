/** REQ-IA-011: the only language of the voice entry. */
export const SPEECH_LOCALE='pt-BR';

export type SpeechFailure='silence'|'network'|'busy'|'language'|'permission'|'failed';
export type SpeechEvents={
  /** The microphone is open: from here the person can speak. */
  started():void;
  /** What is being heard now; it replaces the previous partial. */
  partial(text:string):void;
  /** A finished stretch of speech; the next partial starts another one. */
  final(text:string):void;
  /** Sound level, from 0 to 1. */
  level(value:number):void;
  /** Always the last event of a session, once. Nothing arrives after `cancel`. */
  end(failure:SpeechFailure|null):void;
};
export type SpeechSession={
  /** Closes the microphone and waits for the last words. */
  stop():void;
  /** Closes the microphone and drops everything else of this session. */
  cancel():void;
};
export type MicrophonePermission={granted:boolean;canAskAgain:boolean};

/** REQ-IA-009: speech to text of the device. No audio file, and no audio to Ritmo's server. */
export type SpeechRecognizer={
  permission():Promise<MicrophonePermission>;
  requestPermission():Promise<MicrophonePermission>;
  openSettings():Promise<void>;
  /** Q187: whether the pt-BR model is installed, so the audio does not leave the device. */
  localModel():Promise<boolean>;
  /** Whether the device has the online recognition of Google, the only one the app declares. */
  onlineService():boolean;
  start(options:{onDevice:boolean},events:SpeechEvents):SpeechSession;
};
