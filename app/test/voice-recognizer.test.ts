import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSpeechRecognizer,type NativeSpeech,type NativeSpeechHandlers,type NativeStartOptions} from '../src/core/voice/native-recognizer.ts';
import {Clock,settle} from './support/scheduler.ts';
// The adapter of `expo-speech-recognition`: one native singleton whose events do not say which session they belong to.

const APP='com.google.android.googlequicksearchbox',SPEECH='com.google.android.tts',OTHER='com.example.recognizer';
function setup(patch:Partial<NativeSpeech>={}) {
 const clock=new Clock(),calls:string[]=[],starts:NativeStartOptions[]=[];let handlers!:NativeSpeechHandlers,cleaned=0;
 const native:NativeSpeech={
  start(options) {calls.push('start');starts.push(options);},stop() {calls.push('stop');},abort() {calls.push('abort');},
  getPermissionsAsync:async()=>({granted:true,canAskAgain:true}),requestPermissionsAsync:async()=>({granted:true,canAskAgain:true}),
  supportsOnDeviceRecognition:()=>true,getSupportedLocales:async()=>({installedLocales:['en-US','pt-BR']}),
  getSpeechRecognitionServices:()=>[OTHER,APP,SPEECH],getDefaultRecognitionService:()=>({packageName:OTHER}),...patch};
 const recognizer=createSpeechRecognizer(native,value=>{handlers=value;},{clock,services:[SPEECH,APP],openSettings:async()=>{},cleanUp:()=>{cleaned++;}});
 const begin=(onDevice=true)=>{
  const heard:string[]=[];
  const session=recognizer.start({onDevice},{started:()=>heard.push('started'),partial:text=>heard.push('partial:'+text),final:text=>heard.push('final:'+text),
   level:value=>heard.push('level:'+value),end:failure=>heard.push('end:'+failure)});
  return {session,heard};
 };
 return {clock,calls,starts,recognizer,begin,cleaned:()=>cleaned,get on() {return handlers;}};
}
const result=(text:string,isFinal=false)=>({isFinal,results:[{transcript:text}]});

test('a session on the device: options, partial, final, level and end; nothing is recorded to a file',()=>{
 const s=setup(),{session,heard}=s.begin();
 assert.deepEqual(s.starts,[{lang:'pt-BR',interimResults:true,maxAlternatives:1,continuous:true,requiresOnDeviceRecognition:true,volumeChangeEventOptions:{enabled:true,intervalMillis:100}}]);
 assert.equal('recordingOptions' in s.starts[0]!,false);
 s.on.audiostart();s.on.start();s.on.volumechange({value:-2});s.on.volumechange({value:4});s.on.volumechange({value:40});
 s.on.result(result('comprar'));s.on.result(result('comprar pão',true));s.on.result({isFinal:false,results:[]});
 session.stop();s.on.end();
 assert.deepEqual(heard,['started','level:0','level:0.5','level:1','partial:comprar','final:comprar pão','end:null']);
 assert.equal(s.cleaned(),1);
 s.on.result(result('tarde'));s.on.end();session.stop();session.cancel();
 assert.equal(heard.length,7);
 assert.deepEqual(s.calls,['start','stop']);
});

test('online, only a declared Google service is used; without one there is no online voice',()=>{
 const other=setup();other.begin(false);
 assert.equal(other.starts[0]?.androidRecognitionServicePackage,SPEECH);
 assert.equal(other.starts[0]?.requiresOnDeviceRecognition,false);
 const preferred=setup({getDefaultRecognitionService:()=>({packageName:APP})});preferred.begin(false);
 assert.equal(preferred.starts[0]?.androidRecognitionServicePackage,APP);
 const none=setup({getSpeechRecognitionServices:()=>[OTHER]});
 assert.equal(none.recognizer.onlineService(),false);
 assert.deepEqual(none.begin(false).heard,['end:failed']);
 assert.deepEqual(none.calls,[]);
 assert.equal(setup({getSpeechRecognitionServices:()=>{throw new Error('native');}}).recognizer.onlineService(),false);
});

test('each native error becomes a reason; the end is what closes the session',()=>{
 for(const [error,reason] of [['no-speech','silence'],['speech-timeout','silence'],['network','network'],['busy','busy'],['too-many-requests','busy'],
  ['language-not-supported','language'],['not-allowed','permission'],['client','failed'],['audio-capture','failed']] as const) {
  const s=setup(),{heard}=s.begin();
  s.on.error({error});assert.deepEqual(heard,[]);
  s.on.end();assert.deepEqual(heard,['end:'+reason]);
 }
 const quiet=setup(),{heard}=quiet.begin();
 quiet.on.audiostart();quiet.on.nomatch();quiet.on.end();
 assert.deepEqual(heard,['end:silence']);
});

test('a new session waits for the end of the cancelled one, and nothing of the old one reaches it',()=>{
 const s=setup(),first=s.begin();
 s.on.audiostart();s.on.start();first.session.cancel();
 const second=s.begin();
 assert.deepEqual(s.calls,['start','abort']);
 s.on.result(result('conta antiga'));s.on.error({error:'aborted'});s.on.end();
 assert.deepEqual(s.calls,['start','abort','start']);
 // A second, late teardown of the old session.
 s.on.error({error:'aborted'});s.on.result(result('conta antiga',true));s.on.end();
 assert.deepEqual(second.heard,[]);
 s.on.audiostart();s.on.start();s.on.result(result('oi',true));s.on.end();
 assert.deepEqual(second.heard,['started','final:oi','end:null']);
 assert.deepEqual(first.heard,['started']);
});

test('an aborted session that never ends does not block the next one; a waiting one can be cancelled',async()=>{
 const s=setup();s.begin().session.cancel();
 const waiting=s.begin();waiting.session.cancel();
 const next=s.begin();
 await s.clock.advance(1499);assert.deepEqual(s.calls,['start','abort']);
 await s.clock.advance(1);assert.deepEqual(s.calls,['start','abort','start']);
 s.on.audiostart();s.on.start();
 assert.deepEqual(waiting.heard,[]);assert.deepEqual(next.heard,['started']);
});

test('a native failure to start or to abort ends the session instead of blocking the voice',()=>{
 const broken=setup({start:()=>{throw new Error('native');}});
 assert.deepEqual(broken.begin().heard,['end:failed']);
 const calls:string[]=[],s=setup({start:()=>{calls.push('start');},abort:()=>{throw new Error('native');}});
 s.begin().session.cancel();s.begin();
 assert.deepEqual(calls,['start','start']);
});

test('the pt-BR model counts only when installed; an error or no answer means there is none',async()=>{
 assert.equal(await setup().recognizer.localModel(),true);
 assert.equal(await setup({getSupportedLocales:async()=>({installedLocales:['pt_br']})}).recognizer.localModel(),true);
 assert.equal(await setup({getSupportedLocales:async()=>({installedLocales:['pt-PT']})}).recognizer.localModel(),false);
 assert.equal(await setup({supportsOnDeviceRecognition:()=>false}).recognizer.localModel(),false);
 assert.equal(await setup({getSupportedLocales:async()=>{throw new Error('native');}}).recognizer.localModel(),false);
 const silent=setup({getSupportedLocales:()=>new Promise<never>(()=>{})});let found:boolean|null=null;
 void silent.recognizer.localModel().then(value=>{found=value;});
 await silent.clock.advance(1999);assert.equal(found,null);
 await silent.clock.advance(1);await settle();assert.equal(found,false);
});
