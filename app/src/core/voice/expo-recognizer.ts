import {Linking,Platform} from 'react-native';
import {requireOptionalNativeModule} from 'expo';
import {File,Paths} from 'expo-file-system';
import type {ExpoSpeechRecognitionModule} from 'expo-speech-recognition';
import {systemClock} from '../sync/scheduler.ts';
import {createSpeechRecognizer} from './native-recognizer.ts';
import type {SpeechRecognizer} from './recognizer.ts';

/** The library creates this file in the cache even without recording; it stays empty, and is not left behind. */
const EMPTY_CAPTURE=/^temp_[0-9a-f-]{36}\.pcm$/;
const GOOGLE_APP='com.google.android.googlequicksearchbox',GOOGLE_SPEECH='com.google.android.tts';
const ANDROID_13=33;

/**
 * REQ-IA-009: the Android speech recognition. The native module is looked up instead of imported: an app built before it, or
 * another system, simply has no voice entry (undefined) and keeps working.
 */
export function openExpoRecognizer():SpeechRecognizer|undefined {
  if(Platform.OS!=='android') return undefined;
  const native=requireOptionalNativeModule<typeof ExpoSpeechRecognitionModule>('ExpoSpeechRecognition');
  if(!native) return undefined;
  return createSpeechRecognizer({
    start:options=>native.start(options),stop:()=>native.stop(),abort:()=>native.abort(),
    getPermissionsAsync:()=>native.getPermissionsAsync(),requestPermissionsAsync:()=>native.requestPermissionsAsync(),
    supportsOnDeviceRecognition:()=>native.supportsOnDeviceRecognition(),getSupportedLocales:options=>native.getSupportedLocales(options),
    getSpeechRecognitionServices:()=>native.getSpeechRecognitionServices(),getDefaultRecognitionService:()=>native.getDefaultRecognitionService(),
  },handlers=>{
    native.addListener('audiostart',handlers.audiostart);native.addListener('start',handlers.start);
    native.addListener('result',handlers.result);native.addListener('volumechange',handlers.volumechange);
    native.addListener('nomatch',handlers.nomatch);native.addListener('error',handlers.error);native.addListener('end',handlers.end);
  },{
    clock:systemClock,
    services:Number(Platform.Version)>=ANDROID_13?[GOOGLE_SPEECH,GOOGLE_APP]:[GOOGLE_APP,GOOGLE_SPEECH],
    openSettings:()=>Linking.openSettings(),
    cleanUp() {for(const entry of Paths.cache.list()) if(entry instanceof File&&EMPTY_CAPTURE.test(entry.name)) entry.delete();},
  });
}
let shared:SpeechRecognizer|undefined|null=null;
/** The native module is one for the whole app, so its listeners are registered once. */
export function expoRecognizer():SpeechRecognizer|undefined {
  if(shared===null) shared=openExpoRecognizer();
  return shared;
}
