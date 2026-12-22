import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Journey} from '../src/features/journey/journey.ts';
import {SyncScheduler} from '../src/core/sync/scheduler.ts';
import type {AssistantTransport} from '../src/core/assistant/http-assistant.ts';
import type {AiInterpretRequest} from '../src/core/sync/protocol.ts';
import {proposalIdOf} from '../src/features/assistant/domain/interpretation.ts';
import {FakeRecognizer} from './support/speech.ts';
import {fixture,id,settle,Clock} from './support/scheduler.ts';
// Issue 06 through the Journey: the speech becomes text of the field, the request says it came from the voice and the mark keeps
// that origin (spec/00 §13.2, PRD §4). The clock is 2026-09-25 13:00 UTC; the profile is in UTC.

function setup() {
 const f=fixture(),clock=new Clock(),scheduler=new SyncScheduler(f.session,'http://fixture.invalid',clock),speech=new FakeRecognizer();
 const requests:AiInterpretRequest[]=[];let habitId='',sequence=200;
 const transport:AssistantTransport={
  async status() {return {provider:{id:'openai',label:'OpenAI',country:'US'},fallback:null,aiConsentAt:'2026-09-20T12:00:00.000Z',aiConsentProvider:'openai',quota:{dayKey:'2026-09-25',limit:20,used:3},available:true};},
  async consent() {throw new Error('unexpected');},
  async interpret(requestId,request) {requests.push(request);return {requestId,clarify:null,usage:{tokensIn:1,tokensOut:1,latencyMs:1},
   proposals:[{proposalId:proposalIdOf(requestId,0),index:0,tool:'log_habit',args:{habitId,habitType:'binary'},requiresConfirmation:false}]};},
 };
 const journey=new Journey({session:f.session,sync:scheduler,assistant:()=>transport,voice:speech,recovery:()=>f.session.databaseRecovery(),
  retryDatabase:()=>f.session.retryDatabase(),close:()=>{}},()=>id(++sequence),clock);
 return {f,clock,journey,speech,requests,assistant:journey.assistant,voice:journey.voice,
  online:(value:boolean)=>scheduler.update({active:false,online:value}),
  marks:()=>f.session.account().operationStates().map(item=>item.operation.command).filter(command=>command.type==='habit.mark'),
  async ready(email='a') {await f.session.login(email,'password');journey.confirmTime({timezone:'UTC',dayStartHour:4});journey.skip();f.session.synchronize=async()=>undefined;
   this.online(true);await settle();},
  habit() {habitId=journey.createHabitWith('Beber água',{habitType:'binary',schedule:{scheduleKind:'daily'}})!;},
  async say(text:string) {journey.voice.press();await settle();const {events}=speech.last();events.started();events.partial(text);journey.voice.release();events.final(text);events.end(null);},
  close(){journey.dispose();scheduler.dispose();f.close();}};
}

test('a spoken request keeps inputMode voice even after an edit, and the mark is saved with that origin',async()=>{
 const s=setup();
 try {
  await s.ready();s.habit();s.assistant.open('habits');await settle();
  await s.clock.advance(4000);await s.say('bebi água');
  assert.equal(s.assistant.state().text,'bebi água');assert.equal(s.requests.length,0);
  s.assistant.setText('bebi água hoje');await s.assistant.send();await settle();
  assert.equal(s.requests[0]?.inputMode,'voice');assert.equal(s.requests[0]?.text,'bebi água hoje');
  assert.deepEqual(s.marks().map(mark=>mark.source),['assistant_voice']);
  // G275: the time of the speech counts, since the clock starts at the tap that opened the assistant.
  const report=s.f.session.account().operationStates().map(item=>item.operation.command).find(command=>command.type==='assistantAction.report');
  assert.equal(report?.tapToSavedMs,4000);
 } finally {s.close();}
});

test('a typed request is marked as text, also when the speech was erased first; the button of the habit stays manual',async()=>{
 const s=setup();
 try {
  await s.ready();s.habit();s.assistant.open('habits');await settle();
  await s.say('qualquer coisa');s.assistant.setText('');s.assistant.setText('bebi água');
  await s.assistant.send();await settle();
  assert.equal(s.requests[0]?.inputMode,'text');
  assert.deepEqual(s.marks().map(mark=>mark.source),['assistant_text']);
  const {habitId}=s.journey.state().local!.managementHabits[0]!;
  s.journey.toggleDay(habitId,'2026-09-25',true);s.journey.toggleDay(habitId,'2026-09-25',false);
  assert.equal('source' in s.marks().at(-1)!,false);
 } finally {s.close();}
});

test('the speech adds to the typed text; a new request starts clean and typed',async()=>{
 const s=setup();
 try {
  await s.ready();s.habit();s.assistant.open('habits');await settle();
  s.assistant.setText('hoje');await s.say('bebi água');
  assert.equal(s.assistant.state().text,'hoje bebi água');
  await s.assistant.send();await settle();s.assistant.close();s.assistant.open('habits');await settle();
  s.assistant.setText('de novo');await s.assistant.send();await settle();
  assert.deepEqual(s.requests.map(request=>request.inputMode),['voice','text']);
 } finally {s.close();}
});

test('the notice about Google is kept per account on the device, also after reopening (Q187)',async()=>{
 const s=setup();s.speech.local=false;
 try {
  await s.ready();s.assistant.open('tasks');await settle();
  s.voice.press();await settle();assert.equal(s.voice.state().askOnline,true);
  s.voice.acceptOnline();assert.equal(s.f.session.account().voiceOnlineNotice(),true);
  s.assistant.close();await s.f.session.logout();await settle();
  await s.ready('b');assert.equal(s.f.session.account().voiceOnlineNotice(),false);
  await s.f.session.logout();await s.f.session.login('a','password');
  assert.equal(s.f.session.account().voiceOnlineNotice(),true);
 } finally {s.close();}
});

test('leaving the app stops the microphone; signing out drops the speech, even with late callbacks',async()=>{
 const s=setup();
 try {
  await s.ready();s.assistant.open('tasks');await settle();
  s.voice.press();await settle();let session=s.speech.last();session.events.started();session.events.partial('comprar pão');
  s.journey.leave();
  assert.equal(session.cancelled,1);assert.equal(s.assistant.state().text,'comprar pão');
  s.voice.press();await settle();session=s.speech.last();session.events.started();session.events.partial('segredo');
  await s.f.session.logout();await settle();
  assert.equal(session.cancelled,1);assert.equal(s.voice.state().phase,'idle');
  await s.ready('b');s.assistant.open('tasks');await settle();
  session.events.final('segredo');session.events.end(null);
  assert.equal(s.assistant.state().text,'');assert.equal(s.voice.state().heard,'');
 } finally {s.close();}
});

test('offline, the voice writes the simple task when the model is on the device; without consent there is no voice',async()=>{
 const s=setup();
 try {
  await s.ready();s.online(false);await settle();s.assistant.open('tasks');
  assert.equal(s.assistant.state().stage,'offline');
  await s.say('comprar pão');assert.equal(s.assistant.state().text,'comprar pão');
  s.assistant.createTask();assert.ok(s.journey.state().local!.taskDetails.tasks.some(task=>task.title==='Comprar pão'));
  s.assistant.close();s.online(true);s.assistant.open('tasks');await settle();s.assistant.decline();
  assert.equal(s.assistant.state().stage,'manual');assert.equal(s.assistant.acceptsVoice(),false);
 } finally {s.close();}
});
