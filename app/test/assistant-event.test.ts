import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Journey,EVENT_FOLLOW_UP_MS} from '../src/features/journey/journey.ts';
import {SyncScheduler} from '../src/core/sync/scheduler.ts';
import {SyncHttpError} from '../src/core/sync/synchronize.ts';
import {HttpAgenda} from '../src/core/agenda/http-agenda.ts';
import type {ConnectionAccess,ConnectionOutcome} from '../src/core/agenda/consent.ts';
import type {AiCreateEventArgs,AiProposal,CalendarEvent,Entity,Operation} from '../src/core/sync/protocol.ts';
import {ACCESS_WINDOW_MS,ASSISTANT_UNDO_WINDOW_MS} from '../src/features/assistant/assistant.ts';
import {intentOf,inverseOf,reportedEntity} from '../src/features/assistant/domain/actions.ts';
import {confirmationReason,needsConfirmation} from '../src/features/assistant/domain/confirmation.ts';
import {proposalIdOf} from '../src/features/assistant/domain/interpretation.ts';
import {agendaEntries,failedEntries} from '../src/features/agenda/domain/events.ts';
import {eventTimes,withLocalEvents} from '../src/features/agenda/domain/local-events.ts';
import {pt} from '../src/i18n/pt-BR.ts';
import {Clock,credentials,fixture,id,settle} from './support/scheduler.ts';
// Issue 04 of the assistant (Q194; REQ-AGD-002a, 014, 014a): the event from the phrase to the queue, its 10 seconds, the
// permission asked to Google and the failures. The clock is 2026-09-25 13:00 UTC; the profile is in UTC, the device in São Paulo.

const ZONE='America/Sao_Paulo',READ='https://www.googleapis.com/auth/calendar.readonly',WRITE='https://www.googleapis.com/auth/calendar.events.owned';
const proposalOf=(args:AiCreateEventArgs,requestId=id(511)):AiProposal=>({proposalId:proposalIdOf(requestId,0),index:0,tool:'create_event',args,requiresConfirmation:true});
const dentist:AiCreateEventArgs={title:'Dentista',date:'2026-09-28',startTime:'14:00',location:'Rua das Flores'};

test('the times of an event are of the device: no end is one hour, an end not after the start is on the next day (Q144)',()=>{
 const times=(args:Omit<AiCreateEventArgs,'title'>,zone=ZONE)=>eventTimes(args,zone);
 assert.deepEqual(times({date:'2026-09-28',startTime:'14:00'}),{startsAt:'2026-09-28T17:00:00.000Z',endsAt:'2026-09-28T18:00:00.000Z'});
 assert.deepEqual(times({date:'2026-09-28',startTime:'14:00',endTime:'15:30'}),{startsAt:'2026-09-28T17:00:00.000Z',endsAt:'2026-09-28T18:30:00.000Z'});
 assert.deepEqual(times({date:'2026-12-31',startTime:'22:00',endTime:'01:00'}),{startsAt:'2027-01-01T01:00:00.000Z',endsAt:'2027-01-01T04:00:00.000Z'});
 assert.deepEqual(times({date:'2026-09-28',startTime:'14:00',endTime:'14:00'}),{startsAt:'2026-09-28T17:00:00.000Z',endsAt:'2026-09-29T17:00:00.000Z'});
 assert.equal(times({date:'2026-02-30',startTime:'14:00'}),null);
 // The hour that a clock change repeats never leaves an event ending before it starts.
 const {startsAt,endsAt}=times({date:'2026-10-25',startTime:'00:30',endTime:'01:30'},'Europe/Lisbon')!;
 assert.ok(Date.parse(endsAt)>Date.parse(startsAt));
});

test('an event always asks for confirmation, is read in the device zone and is undone in the queue (REQ-IA-003)',()=>{
 const today={civil:'2026-09-25',logical:'2026-09-25'},proposal=proposalOf(dentist);
 assert.equal(confirmationReason({...proposal,requiresConfirmation:false},today),'event');
 assert.equal(needsConfirmation([{...proposal,requiresConfirmation:false}],today),true);
 assert.deepEqual(intentOf(proposal,'UTC',ZONE),{ok:true,intent:{kind:'createEvent',title:'Dentista',startsAt:'2026-09-28T17:00:00.000Z',endsAt:'2026-09-28T18:00:00.000Z',timeZone:ZONE,location:'Rua das Flores'}});
 assert.deepEqual(intentOf(proposalOf({...dentist,date:'2026-02-30'}),'UTC',ZONE),{ok:false,error:'invalid_deadline'});
 const executed={kind:'heldEvent',calendarEventId:id(9)} as const;
 assert.deepEqual(inverseOf(executed),{kind:'cancelEvent',calendarEventId:id(9)});
 assert.deepEqual(reportedEntity(executed),{entityType:'calendarEvent',entityId:id(9)});
});

const event=(n:number,patch:Partial<CalendarEvent>={}):CalendarEvent=>({calendarEventId:id(n),calendarId:id(71),title:'Evento '+n,description:null,location:null,allDay:false,
 startsAt:'2026-09-28T17:00:00.000Z',endsAt:'2026-09-28T18:00:00.000Z',startDate:null,endDate:null,timeZone:ZONE,status:'confirmed',cancelledAt:null,origin:'google',syncStatus:null,
 deletedAt:null,revision:'20',...patch});
const operation=(command:Operation['command']):Operation=>({operationId:id(400),deviceId:id(2),clientSequence:1,occurredAt:'2026-09-25T13:00:00Z',dependsOn:[],command});
const create=(n:number)=>operation({type:'event.create',calendarEventId:id(n),title:'Da fila',startsAt:'2026-09-28T17:00:00.000Z',endsAt:'2026-09-28T18:00:00.000Z',timeZone:ZONE,location:null});

test('the queue completes the confirmed copy: a creation waits or failed, a retry waits, a confirmed row or removal wins',()=>{
 const seen=(canonical:CalendarEvent[],intents:Parameters<typeof withLocalEvents>[1])=>withLocalEvents(canonical,intents).map(item=>[item.calendarEventId,item.syncStatus]);
 assert.deepEqual(seen([],[{operation:create(1),refused:false}]),[[id(1),'pending']]);
 assert.deepEqual(seen([],[{operation:create(1),refused:true}]),[[id(1),'failed']]);
 assert.deepEqual(seen([event(1)],[{operation:create(1),refused:false}]),[[id(1),null]]);
 assert.deepEqual(seen([event(1,{deletedAt:'2026-09-25T13:00:00Z'})],[{operation:create(1),refused:false}]),[]);
 const retry=operation({type:'event.retry',calendarEventId:id(1)}),failed=event(1,{origin:'local',syncStatus:'failed'});
 assert.deepEqual(seen([failed],[{operation:retry,refused:false}]),[[id(1),'pending']]);
 assert.deepEqual(seen([failed],[{operation:retry,refused:true}]),[[id(1),'failed']]);
 // REQ-AGD-014b: given up, it leaves at once; one another device sent meanwhile stays.
 const discard=operation({type:'event.discard',calendarEventId:id(1)});
 assert.deepEqual(seen([failed],[{operation:discard,refused:false}]),[]);
 assert.deepEqual(seen([failed],[{operation:discard,refused:true}]),[[id(1),'failed']]);
 assert.deepEqual(seen([event(1)],[{operation:discard,refused:false}]),[[id(1),null]]);
});

test('an event created here is shown whatever the calendars, marked; a failed one in the past is no longer offered',()=>{
 const now=Date.parse('2026-09-28T17:30:00Z'),off=[{calendarId:id(71),name:'p@example.test',isPrimary:true,isSelected:false,color:null}];
 const local=(n:number,patch:Partial<CalendarEvent>={})=>event(n,{origin:'local',syncStatus:'failed',...patch});
 const entries=agendaEntries([event(1),local(2),local(3,{startsAt:'2026-09-28T15:00:00.000Z',endsAt:'2026-09-28T16:00:00.000Z'}),local(4,{calendarId:'',syncStatus:'pending'})],off,now,ZONE);
 assert.deepEqual(entries.map(entry=>[entry.eventId,entry.sync,entry.primaryCalendar]),[[id(2),'failed',true],[id(3),'failed',true],[id(4),'pending',true]]);
 assert.deepEqual(failedEntries(entries,now).map(entry=>entry.eventId),[id(2)]);
});

test('the permission to write is asked with its own body; the normal connection keeps sending none (REQ-AGD-002a)',async()=>{
 const original=globalThis.fetch,bodies:unknown[]=[];
 globalThis.fetch=(async(_:string|URL|Request,init?:RequestInit)=>{bodies.push(JSON.parse(String(init?.body)));return Response.json({authorizationUrl:'https://accounts.google.com/x'});}) as typeof fetch;
 try {const api=new HttpAgenda('https://api.test',async()=>'token');await api.start();await api.start('read');await api.start('write');}
 finally {globalThis.fetch=original;}
 assert.deepEqual(bodies,[{},{},{access:'write'}]);
});

// ---- Through the Journey ----
type Connect=(access?:ConnectionAccess)=>Promise<ConnectionOutcome>;
function setup(connect:Connect=async()=>'connected') {
 const f=fixture(),clock=new Clock(),scheduler=new SyncScheduler(f.session,'http://fixture.invalid',clock);
 const asked:(ConnectionAccess|undefined)[]=[];let sequence=200,syncs=0,revision=30,args:AiCreateEventArgs[]=[dentist];
 const journey=new Journey({session:f.session,sync:scheduler,
  timezone:{device:()=>ZONE,kept:()=>ZONE,keep:()=>{}},
  agenda:{connect:access=>{asked.push(access);return connect(access);},disconnect:async()=>{}},
  assistant:()=>({async status() {return {provider:{id:'openai',label:'OpenAI',country:'US'},fallback:null,aiConsentAt:'2026-09-20T12:00:00.000Z',aiConsentProvider:'openai',quota:null,available:true};},
   async consent() {throw new Error('unused');},
   async interpret(requestId:string) {return {requestId,proposals:args.map((item,index)=>({...proposalOf(item,requestId),index,proposalId:proposalIdOf(requestId,index)})),clarify:null,usage:{tokensIn:1,tokensOut:1,latencyMs:1}};}}),
  recovery:()=>f.session.databaseRecovery(),retryDatabase:()=>f.session.retryDatabase(),close:()=>{}},()=>id(++sequence),clock);
 const store=()=>f.session.account();
 return {f,clock,journey,asked,store,assistant:journey.assistant,phrase(value:AiCreateEventArgs[]) {args=value;},
  syncs:()=>syncs,
  async ready(scopes:string[]|null=[READ,WRITE]) {
   await f.session.login('a','password');journey.confirmTime({timezone:'UTC',dayStartHour:4});journey.skip();
   f.session.synchronize=async()=>{syncs++;};
   if(scopes) this.pull({kind:'calendarAccount',value:{calendarAccountId:id(70),provider:'google',status:'active',email:'p@example.test',scopes,deletedAt:null,revision:'10'}},
    {kind:'calendar',value:{calendarId:id(71),calendarAccountId:id(70),name:'p@example.test',color:null,isPrimary:true,isSelected:true,deletedAt:null,revision:'10'}});
   scheduler.update({active:true,online:true});await settle();
  },
  pull(...entities:Entity[]) {const next=String(++revision);store().applyPull({changes:[{revision:next,operationResults:[],entities}],nextCursor:'c'+next,hasMore:false,highWaterRevision:next,serverTime:'2026-09-25T13:00:00Z'});},
  async confirm() {
   this.assistant.open('agenda');await settle();this.assistant.setText('dentista segunda às 14h');await this.assistant.send();await settle();
   assert.equal(this.assistant.state().awaitingConfirmation,true);assert.deepEqual(this.queued(),[]);
   this.assistant.confirm();await settle();
  },
  queued:()=>store().operationStates().map(item=>item.operation.command).filter(command=>command.type==='event.create'),
  /** The creations the next synchronization would send. */
  sendable:()=>store().readyOperations(clock.now()).map(item=>item.command).filter(command=>command.type==='event.create'),
  shown:()=>journey.state().agenda!.days.flatMap(day=>day.timed).map(entry=>[entry.title,entry.sync]),
  close(){journey.dispose();scheduler.dispose();f.close();}};
}

test('confirmed, the event is in the Agenda at once and waits 10 seconds; then it is sent',async()=>{
 const s=setup();
 try {
  await s.ready();await s.confirm();
  assert.equal(s.assistant.state().items[0]?.status,'held');
  assert.deepEqual(s.shown(),[['Dentista','pending']]);
  assert.deepEqual(s.asked,[]);
  assert.deepEqual(s.sendable(),[]);
  const before=s.syncs();
  await s.clock.advance(ASSISTANT_UNDO_WINDOW_MS-1);assert.deepEqual(s.sendable(),[]);
  await s.clock.advance(2);
  assert.ok(s.syncs()>before);
  assert.equal(s.sendable().length,1);
  assert.deepEqual(s.sendable()[0],{type:'event.create',calendarEventId:(s.sendable()[0] as {calendarEventId:string}).calendarEventId,title:'Dentista',
   startsAt:'2026-09-28T17:00:00.000Z',endsAt:'2026-09-28T18:00:00.000Z',timeZone:ZONE,location:'Rua das Flores'});
  const report=s.store().operationStates().map(item=>item.operation.command).filter(command=>command.type==='assistantAction.report').at(-1);
  assert.equal(report?.entityType,'calendarEvent');
 } finally {s.close();}
});

test('"Desfazer" within 10 seconds sends nothing and takes the event off the Agenda',async()=>{
 const s=setup();
 try {
  await s.ready();await s.confirm();await s.clock.advance(9000);
  s.assistant.undo(0);await settle();
  assert.equal(s.assistant.state().items[0]?.status,'undone');
  await s.clock.advance(60000);
  assert.deepEqual(s.queued(),[]);assert.deepEqual(s.shown(),[]);
 } finally {s.close();}
});

test('the wait survives closing the app: the event stays in the queue with its instant',async()=>{
 const s=setup();
 try {
  await s.ready();await s.confirm();
  await s.f.restart();
  const store=s.f.session.account();
  assert.equal(store.calendarEvents()[0]?.syncStatus,'pending');
  assert.equal(store.nextHeldEvent(s.clock.now()),s.clock.now()+ASSISTANT_UNDO_WINDOW_MS);
  assert.equal(store.readyOperations(s.clock.now()+ASSISTANT_UNDO_WINDOW_MS+1).some(item=>item.command.type==='event.create'),true);
 } finally {s.close();}
});

test('without a Google account nothing is written; the message offers a task, due at the start and undoable',async()=>{
 const s=setup();
 try {
  await s.ready(null);await s.confirm();
  const [item]=s.assistant.state().items;
  assert.equal(item?.status,'failed');assert.equal(item?.error,pt.assistantFailures.google_not_connected);assert.equal(item?.taskInstead,true);
  assert.deepEqual(s.queued(),[]);assert.deepEqual(s.asked,[]);
  s.assistant.createTaskInstead(0);
  const tasks=()=>s.journey.state().local!.taskDetails.tasks.filter(task=>task.title==='Dentista');
  assert.deepEqual([tasks()[0]?.dueAt,tasks()[0]?.notes],['2026-09-28T17:00:00.000Z','Rua das Flores']);
  s.assistant.createTaskInstead(0);assert.equal(tasks().length,1);
  s.assistant.undoCreated();assert.equal(tasks().length,0);
 } finally {s.close();}
});

test('the first event asks once for the permission; meanwhile nothing goes, and the 10 seconds start again after it',async()=>{
 let answer:(value:ConnectionOutcome)=>void=()=>{};
 const s=setup(()=>new Promise(resolve=>{answer=resolve;}));
 try {
  await s.ready([READ]);s.phrase([dentist,{...dentist,title:'Exame'}]);await s.confirm();
  assert.deepEqual(s.asked,['write']);
  await s.clock.advance(60000);assert.deepEqual(s.sendable(),[]);
  answer('connected');await settle();await settle();
  assert.equal(s.journey.state().agenda?.notice,'access');
  assert.equal(s.assistant.state().items[0]?.undoUntil,s.clock.now()+ASSISTANT_UNDO_WINDOW_MS);
  await s.clock.advance(ASSISTANT_UNDO_WINDOW_MS-1);assert.deepEqual(s.sendable(),[]);
  await s.clock.advance(2);assert.equal(s.sendable().length,2);
 } finally {s.close();}
});

test('a consent never answered does not keep the event forever',async()=>{
 const s=setup(()=>new Promise(()=>{}));
 try {await s.ready([READ]);await s.confirm();await s.clock.advance(ACCESS_WINDOW_MS+1);assert.equal(s.sendable().length,1);}
 finally {s.close();}
});

for(const [name,connect] of [['refused',async()=>'denied'],['closed',async()=>'cancelled'],['not granted by the server',async()=>{throw new SyncHttpError(400,'validation_failed');}]] as [string,Connect][])
 test(`the permission ${name}: the connection stays, the event says why and still goes, to be marked by the server`,async()=>{
  const s=setup(connect);
  try {
   await s.ready([READ]);await s.confirm();
   const {agenda}=s.journey.state();
   assert.equal(agenda?.notice,'accessRefused');assert.equal(agenda?.connection?.status,'active');
   assert.equal(s.assistant.state().items[0]?.error,pt.assistantEventNoAccess);
   await s.clock.advance(ASSISTANT_UNDO_WINDOW_MS+1);assert.equal(s.sendable().length,1);
  } finally {s.close();}
 });

test('"Dar acesso" sends the ones that failed again; "Tentar de novo" sends one, once (REQ-AGD-014a)',async()=>{
 let outcome:ConnectionOutcome='denied';const s=setup(async()=>outcome);
 try {
  await s.ready([READ]);
  s.pull(...[1,2].map((n):Entity=>({kind:'calendarEvent',value:event(80+n,{origin:'local',syncStatus:'failed',revision:'31'})})));await settle();
  const retries=()=>s.store().operationStates().map(item=>item.operation.command).filter(command=>command.type==='event.retry').map(command=>command.calendarEventId);
  assert.equal(s.journey.state().agenda?.failed.length,2);assert.equal(s.journey.state().agenda?.writable,false);
  assert.equal(await s.journey.giveEventAccess(),false);assert.deepEqual(retries(),[]);
  s.journey.retryEvent(id(81));s.journey.retryEvent(id(81));
  assert.deepEqual(retries(),[id(81)]);assert.deepEqual(s.journey.state().agenda?.failed.map(item=>item.eventId),[id(82)]);
  outcome='connected';assert.equal(await s.journey.giveEventAccess(),true);
  assert.deepEqual(retries(),[id(81),id(82)]);assert.equal(s.journey.state().agenda?.failed.length,0);
 } finally {s.close();}
});

test('"Descartar" gives up a failed event offline, once, and leaves the others (REQ-AGD-014b)',async()=>{
 const s=setup();
 try {
  await s.ready([READ]);
  s.pull(...[1,2].map((n):Entity=>({kind:'calendarEvent',value:event(80+n,{origin:'local',syncStatus:'failed',revision:'31'})})),{kind:'calendarEvent',value:event(83,{revision:'31'})});await settle();
  const sent=()=>s.store().operationStates().map(item=>item.operation.command).filter(command=>command.type==='event.discard').map(command=>command.calendarEventId);
  s.journey.discardEvent(id(81));s.journey.discardEvent(id(81));s.journey.discardEvent(id(83));s.journey.discardEvent(id(99));
  assert.deepEqual(sent(),[id(81)]);
  assert.deepEqual(s.journey.state().agenda?.failed.map(item=>item.eventId),[id(82)]);
  assert.deepEqual(s.shown(),[['Evento 82','failed'],['Evento 83',null]]);
 } finally {s.close();}
});

test('while the server creates the event, one more synchronization follows, and its answer clears the mark',async()=>{
 const s=setup();
 try {
  await s.ready();
  s.pull({kind:'calendarEvent',value:event(81,{origin:'local',syncStatus:'pending',revision:'31'})});await settle();
  const before=s.syncs();
  await s.clock.advance(EVENT_FOLLOW_UP_MS+1);assert.equal(s.syncs(),before+1);
  await s.clock.advance(EVENT_FOLLOW_UP_MS*3);assert.equal(s.syncs(),before+1);
  s.pull({kind:'calendarEvent',value:event(81,{revision:'32'})});await settle();
  assert.deepEqual(s.shown(),[['Evento 81',null]]);
 } finally {s.close();}
});

test('an event of an account is never seen by another on the same device (§5)',async()=>{
 const s=setup();
 try {
  await s.ready();await s.confirm();s.assistant.close();
  assert.notEqual(credentials(id(1)).accountId,credentials(id(99)).accountId);
  await s.f.session.logout();await s.f.session.login('b','password');
  assert.deepEqual(s.store().calendarEvents(),[]);assert.equal(s.store().nextHeldEvent(0),null);
 } finally {s.close();}
});
