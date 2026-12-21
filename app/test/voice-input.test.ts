import {test} from 'node:test';
import assert from 'node:assert/strict';
import {VOICE_FINISH_MS,VOICE_LIMIT_MS,VOICE_START_MS,VOICE_TEXT_LIMIT,VoiceInput} from '../src/features/assistant/voice.ts';
import {FakeRecognizer} from './support/speech.ts';
import {Clock,settle} from './support/scheduler.ts';
// Spec/05 §3 (REQ-IA-007…REQ-IA-011) with a fake recognizer and a fake clock.

function setup() {
 const recognizer=new FakeRecognizer(),clock=new Clock(),listeners=new Set<()=>void>(),host={accepting:true,online:true,text:'',seen:false,saves:true};
 const voice=new VoiceInput(recognizer,{accepting:()=>host.accepting,online:()=>host.online,text:()=>host.text,insert:text=>{host.text=text;},
  onlineNoticeSeen:()=>host.seen,rememberOnlineNotice:()=>{if(host.saves) host.seen=true;return host.saves;},
  subscribe:listener=>{listeners.add(listener);return ()=>{listeners.delete(listener);};}},clock);
 return {clock,host,voice,fake:recognizer,listeners,change:()=>{for(const listener of listeners) listener();},
  /** Presses and waits for the microphone to open. */
  async hold() {voice.press();await settle();fakeStart(recognizer);}};
}
function fakeStart(recognizer:FakeRecognizer) {recognizer.last().events.started();}

test('hold, speak and release: the text goes to the field, after what was there, and nothing is sent',async()=>{
 const s=setup();s.host.text='Hoje:';
 assert.equal(s.voice.busy(),false);
 s.voice.press();assert.equal(s.voice.state().phase,'preparing');
 await settle();const session=s.fake.last();
 assert.equal(session.onDevice,true);assert.equal(s.fake.asked,0);
 session.events.started();assert.equal(s.voice.state().phase,'listening');
 session.events.level(0.4);assert.equal(s.voice.state().level,0.4);
 session.events.partial('comprar');assert.equal(s.voice.state().heard,'comprar');
 assert.equal(s.host.text,'Hoje:');
 s.voice.release();assert.equal(s.voice.state().phase,'finishing');assert.equal(session.stopped,1);assert.equal(s.voice.busy(),true);
 session.events.final('comprar pão');session.events.end(null);
 assert.equal(s.host.text,'Hoje: comprar pão');
 assert.deepEqual(s.voice.state(),{phase:'idle',level:0,secondsLeft:30,heard:'',notice:'check',askOnline:false});
 s.voice.release();assert.equal(s.voice.state().phase,'idle');
});

test('30 seconds is the limit: the recording stops by itself, keeps what was heard and says so',async()=>{
 const s=setup();await s.hold();const session=s.fake.last();
 session.events.partial('uma fala longa');
 await s.clock.advance(1000);assert.equal(s.voice.state().secondsLeft,29);
 await s.clock.advance(VOICE_LIMIT_MS-1001);assert.equal(session.stopped,0);assert.equal(s.voice.state().secondsLeft,1);
 await s.clock.advance(1);assert.equal(session.stopped,1);assert.equal(s.voice.state().phase,'finishing');
 s.voice.release();assert.equal(session.stopped,1);
 session.events.final('uma fala longa');session.events.end(null);
 assert.equal(s.host.text,'uma fala longa');assert.equal(s.voice.state().notice,'limit');
});

test('without a final or an end after releasing, the last partial is used',async()=>{
 const s=setup();await s.hold();const session=s.fake.last();
 session.events.partial('ligar pro João');s.voice.release();
 await s.clock.advance(VOICE_FINISH_MS-1);assert.equal(s.host.text,'');
 await s.clock.advance(1);
 assert.equal(s.host.text,'ligar pro João');assert.equal(session.cancelled,1);assert.equal(s.voice.state().notice,'check');
 session.events.final('ligar pro João');session.events.end(null);
 assert.equal(s.host.text,'ligar pro João');
});

test('an error after speech keeps the speech; without speech each reason has its notice and the text stays',async()=>{
 const kept=setup();await kept.hold();kept.fake.last().events.partial('pagar luz');kept.fake.last().events.end('network');
 assert.equal(kept.host.text,'pagar luz');assert.equal(kept.voice.state().notice,'interrupted');
 for(const [failure,notice] of [['silence','silence'],['network','network'],['busy','busy'],['permission','denied'],['failed','failed'],[null,'silence']] as const) {
  const s=setup();s.host.text='já escrito';await s.hold();s.fake.last().events.end(failure);
  assert.equal(s.voice.state().notice,notice);assert.equal(s.host.text,'já escrito');assert.equal(s.voice.busy(),false);
 }
});

test('a quick tap records nothing and teaches to hold, whatever the moment of the release',async()=>{
 const early=setup();early.voice.press();early.voice.release();await settle();
 assert.equal(early.fake.sessions.length,0);assert.equal(early.voice.state().notice,'hold');
 const late=setup();late.voice.press();await settle();late.voice.release();
 assert.equal(late.fake.last().cancelled,1);assert.equal(late.voice.state().notice,'hold');
});

test('the permission is asked only at the first press, which does not record; the next one does (REQ-IA-010)',async()=>{
 const s=setup();s.fake.current={granted:false,canAskAgain:true};
 assert.equal(s.fake.asked,0);
 s.voice.press();await settle();
 assert.equal(s.fake.asked,1);assert.equal(s.fake.sessions.length,0);assert.equal(s.voice.state().notice,'ready');
 s.voice.release();await s.hold();
 assert.equal(s.fake.asked,1);assert.equal(s.fake.sessions.length,1);assert.equal(s.voice.state().notice,null);
});

test('denied can be asked again; denied for good is not asked and leads to the settings',async()=>{
 const s=setup();s.fake.current={granted:false,canAskAgain:true};s.fake.answer={granted:false,canAskAgain:true};s.host.text='texto';
 s.voice.press();await settle();assert.equal(s.voice.state().notice,'denied');
 s.fake.answer={granted:false,canAskAgain:false};
 s.voice.press();await settle();assert.equal(s.voice.state().notice,'blocked');assert.equal(s.fake.asked,2);
 s.voice.press();await settle();assert.equal(s.voice.state().notice,'blocked');assert.equal(s.fake.asked,2);
 await s.voice.openSettings();assert.equal(s.fake.settings,1);
 assert.equal(s.fake.sessions.length,0);assert.equal(s.host.text,'texto');
});

test('the system dialog takes the app to the background: it is not leaving; closing the sheet during it is',async()=>{
 const s=setup();let answer=()=>{};s.fake.current={granted:false,canAskAgain:true};s.fake.dialog=new Promise(resolve=>{answer=resolve;});
 s.voice.press();await settle();s.voice.leave();s.voice.toggle();
 answer();await settle();assert.equal(s.voice.state().notice,'ready');
 const closed=setup();closed.fake.current={granted:false,canAskAgain:true};closed.fake.dialog=new Promise(resolve=>{answer=resolve;});
 closed.voice.press();await settle();closed.host.accepting=false;closed.change();
 answer();await settle();
 assert.equal(closed.fake.sessions.length,0);assert.equal(closed.voice.state().notice,null);assert.equal(closed.voice.state().phase,'idle');
});

test('without the model, the notice about Google comes before the first online use, only once (Q187)',async()=>{
 const s=setup();s.fake.local=false;
 s.voice.press();await settle();
 assert.equal(s.voice.state().askOnline,true);assert.equal(s.fake.sessions.length,0);
 s.voice.declineOnline();assert.equal(s.host.seen,false);assert.equal(s.voice.state().askOnline,false);
 s.voice.press();await settle();assert.equal(s.voice.state().askOnline,true);
 s.voice.acceptOnline();assert.equal(s.host.seen,true);assert.equal(s.voice.state().notice,'ready');assert.equal(s.fake.sessions.length,0);
 await s.hold();assert.equal(s.fake.last().onDevice,false);
 const broken=setup();broken.fake.local=false;broken.host.saves=false;
 broken.voice.press();await settle();broken.voice.acceptOnline();assert.equal(broken.voice.state().notice,'failed');
});

test('offline the voice works with the model and warns without it; without any service it is unavailable',async()=>{
 const local=setup();local.host.online=false;await local.hold();assert.equal(local.fake.last().onDevice,true);
 const offline=setup();offline.host.online=false;offline.host.seen=true;offline.fake.local=false;
 offline.voice.press();await settle();assert.equal(offline.voice.state().notice,'offline');assert.equal(offline.fake.sessions.length,0);
 const none=setup();none.fake.local=false;none.fake.online=false;
 none.voice.press();await settle();assert.equal(none.voice.state().notice,'unavailable');
 const broken=setup();broken.fake.permission=async()=>{throw new Error('native');};
 broken.voice.press();await settle();assert.equal(broken.voice.state().notice,'unavailable');
});

test('a model that refuses to work gives way to the online one until the sheet closes',async()=>{
 const s=setup();s.host.seen=true;await s.hold();s.fake.last().events.end('language');
 assert.equal(s.voice.state().notice,'failed');
 await s.hold();assert.equal(s.fake.last().onDevice,false);s.fake.last().events.end(null);
 s.host.accepting=false;s.change();s.host.accepting=true;s.change();
 await s.hold();assert.equal(s.fake.last().onDevice,true);
});

test('leaving the app stops the recording, keeps what was heard and ignores what comes later',async()=>{
 const s=setup();await s.hold();const session=s.fake.last();
 session.events.partial('comprar pão');s.voice.leave();
 assert.equal(session.cancelled,1);assert.equal(s.host.text,'comprar pão');assert.equal(s.voice.state().notice,'left');
 session.events.final('comprar pão e leite');session.events.end(null);s.voice.release();
 assert.equal(s.host.text,'comprar pão');
 const preparing=setup();preparing.voice.press();preparing.voice.leave();await settle();
 assert.equal(preparing.fake.sessions.length,0);assert.equal(preparing.voice.state().notice,null);
});

test('closing the sheet or changing account drops the recording; late callbacks write nowhere',async()=>{
 const s=setup();await s.hold();const session=s.fake.last();
 session.events.partial('segredo');s.host.accepting=false;s.change();
 assert.equal(session.cancelled,1);assert.equal(s.voice.state().phase,'idle');assert.equal(s.voice.state().heard,'');
 s.host.accepting=true;s.host.text='outra conta';
 session.events.partial('segredo');session.events.level(1);session.events.final('segredo');session.events.end(null);
 await s.clock.advance(VOICE_LIMIT_MS);
 assert.equal(s.host.text,'outra conta');assert.equal(s.voice.state().notice,null);
 s.host.accepting=false;s.voice.press();await settle();assert.equal(s.fake.sessions.length,1);
});

test('with a screen reader the same button starts and stops',async()=>{
 const s=setup();s.voice.toggle();await settle();fakeStart(s.fake);const session=s.fake.last();
 s.voice.release();assert.equal(s.voice.state().phase,'listening');
 session.events.partial('beber água');s.voice.toggle();
 assert.equal(session.stopped,1);s.voice.toggle();assert.equal(session.stopped,1);assert.equal(s.fake.sessions.length,1);
 session.events.end(null);assert.equal(s.host.text,'beber água');
 s.voice.toggle();s.voice.toggle();await settle();assert.equal(s.fake.sessions.length,1);assert.equal(s.voice.state().phase,'idle');
});

test('a recognizer that never opens the microphone gives up, and the field limit cuts the speech with a notice',async()=>{
 const stuck=setup();stuck.voice.press();await settle();await stuck.clock.advance(VOICE_START_MS);
 assert.equal(stuck.fake.last().cancelled,1);assert.equal(stuck.voice.state().notice,'failed');
 const full=setup();full.host.text='a'.repeat(VOICE_TEXT_LIMIT-3);await full.hold();
 full.fake.last().events.partial('comprar');full.voice.release();full.fake.last().events.end(null);
 assert.equal(full.host.text,'a'.repeat(VOICE_TEXT_LIMIT-3)+' co');assert.equal(full.voice.state().notice,'cut');
});

test('without a recognizer there is no voice; disposing stops everything and unsubscribes',async()=>{
 const none=new VoiceInput(undefined,{accepting:()=>true,online:()=>true,text:()=>'',insert:()=>{},onlineNoticeSeen:()=>true,rememberOnlineNotice:()=>true,subscribe:()=>()=>{}},new Clock());
 assert.equal(none.available,false);none.press();none.toggle();none.leave();await settle();assert.equal(none.state().phase,'idle');
 const s=setup();await s.hold();s.voice.dispose();
 assert.equal(s.fake.last().cancelled,1);assert.equal(s.listeners.size,0);
});
