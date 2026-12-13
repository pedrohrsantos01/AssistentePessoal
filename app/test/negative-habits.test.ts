import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openTestStore} from './support/store.ts';
import {Clock,fixture,id} from './support/scheduler.ts';
import {Journey,TASK_UNDO_WINDOW_MS} from '../src/features/journey/journey.ts';
import {SyncScheduler} from '../src/core/sync/scheduler.ts';
import {planNotifications} from '../src/core/notifications/plan.ts';
import {applyHabitAction} from '../src/core/notifications/response.ts';
import {shiftDayKey} from '../src/features/gamification/domain/streak.ts';
import type {Entity,NegativeStatus} from '../src/core/sync/protocol.ts';
import {pt} from '../src/i18n/pt-BR.ts';

// REQ-HAB-012 (Q133, Q310–Q316, Q319): the negative habit offline, from the local store to the journey.
const timeContext={timezone:'UTC',dayStartHour:4},today='2026-12-09',start=shiftDayKey(today,-8),account=id(1),habitId=id(3);

function openStore(path=':memory:') {
 const store=openTestStore(path,account,id(2));
 let key=100;
 const enqueue=(command:Parameters<typeof store.enqueue>[0],at:string)=>store.enqueue(command,id(key++),at);
 return {store,enqueue,
  create(startDayKey=start) {
   store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:start+'T12:00:00Z',analyticsConsentAt:null,revision:'1'});
   enqueue({type:'habit.create',habitId,title:'Fumar',habitType:'negative',scheduleKind:'daily',startDayKey,timeContext,iconKey:null,colorToken:null,
    sortOrder:0,reminderTimes:['18:00']},startDayKey+'T12:00:00Z');
  },
  record:(dayKey:string,status:NegativeStatus,at=today+'T14:00:00Z')=>enqueue({type:'habit.recordNegative',habitId,dayKey,timeContext,status},at),
  row:(day=today)=>store.presentation(day).habits[0],
  streak:(day=today)=>store.presentation(day).streaks.habits.get(habitId)};
}
const pulled=(entities:Entity[],revision:string)=>({changes:[{revision,operationResults:[],entities}],nextCursor:'fixture',hasMore:false,
 highWaterRevision:revision,serverTime:today+'T12:00:00Z'});

test('Q133/Q315: the last action prevails, a relapse zeroes the series and keeps the XP, and everything survives a restart',()=>{
 const directory=mkdtempSync(join(tmpdir(),'ritmo-negative-')),path=join(directory,'account.db');
 let s=openStore(path);
 try {
  s.create();
  assert.deepEqual(s.row()?.negative,{status:null});
  assert.equal(s.streak(),8);
  assert.equal(s.store.presentation(today).totalXp,0);
  assert.equal(s.store.presentation(today).streaks.global,0,'silence is not a registration (R5-Q21)');
  s.record(today,'resisted');
  assert.equal(s.row()?.done,true);
  assert.equal(s.streak(),9);
  assert.equal(s.store.presentation(today).todayXp,10);
  s.record(today,'relapse');
  assert.equal(s.row()?.done,false);
  assert.equal(s.streak(),0);
  assert.equal(s.store.presentation(today).totalXp,10);
  assert.equal(s.store.presentation(today).streaks.global,1,'Q319');
  s.store.close();s=openStore(path);
  assert.deepEqual(s.row()?.negative,{status:'relapse'});
  assert.equal(s.store.presentation(today).totalXp,10);
 } finally {s.store.close();rmSync(directory,{recursive:true,force:true});}
});

test('a relapse alone earns nothing and a later resisted on the same day earns the ten points once',()=>{
 const s=openStore();
 try {
  s.create();
  s.record(today,'relapse');
  assert.equal(s.store.presentation(today).totalXp,0);
  s.record(today,'resisted');s.record(today,'relapse');s.record(today,'resisted');
  assert.equal(s.store.presentation(today).totalXp,10);
  assert.equal(s.streak(),9);
 } finally {s.store.close();}
});

test('the server day and its grant keep the XP after a relapse from another device, and the cap never turns into XP',()=>{
 const s=openStore(),dayId=id(50);
 const habit:Entity={kind:'habit',value:{habitId,title:'Fumar',habitType:'negative',scheduleKind:'daily',startDayKey:start,creationTimeContext:timeContext,
  iconKey:null,colorToken:null,sortOrder:0,reminderTimes:[],createdAt:start+'T12:00:00.000Z',updatedAt:start+'T12:00:00.000Z',deletedAt:null,revision:'2'}};
 const day=(status:NegativeStatus,revision:string):Entity=>({kind:'habitDay',value:{habitDayId:dayId,habitId,dayKey:today,done:status==='resisted',knownUndoIds:[],revision,status}});
 try {
  s.store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:start+'T12:00:00Z',analyticsConsentAt:null,revision:'1'});
  s.store.applyPull(pulled([habit,day('resisted','3'),
   {kind:'xpGrant',value:{habitDayId:dayId,grantId:id(51),amount:10,dayKey:today,module:'habits',budgetCost:10,active:true,revision:'3'}},
   {kind:'xpDecision',value:{habitDayId:dayId,outcome:'granted',grantId:id(51),revision:'3'}}],'3'));
  assert.equal(s.store.presentation(today).totalXp,10);
  s.store.applyPull(pulled([day('relapse','4')],'4'));
  assert.deepEqual(s.row()?.negative,{status:'relapse'});
  assert.equal(s.store.presentation(today).totalXp,10);
  s.record(today,'resisted');
  assert.equal(s.store.presentation(today).totalXp,10,'a granted day never earns twice');
 } finally {s.store.close();}
 const capped=openStore();
 try {
  capped.store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:start+'T12:00:00Z',analyticsConsentAt:null,revision:'1'});
  capped.store.applyPull(pulled([habit,day('resisted','3'),{kind:'xpDecision',value:{habitDayId:dayId,outcome:'limit_reached',grantId:null,revision:'3'}}],'3'));
  assert.equal(capped.store.presentation(today).totalXp,0);
  assert.equal(capped.row()?.limitReached,true);
 } finally {capped.store.close();}
});

test('Q311/Q314/Q316: the history separates resisted, relapse and the days without a relapse, and only closed days enter the rate',()=>{
 const s=openStore();
 try {
  s.create(shiftDayKey(today,-5));
  s.record(shiftDayKey(today,-3),'relapse');s.record(shiftDayKey(today,-1),'resisted');
  const detail=s.store.habitDetail(habitId,today)!;
  assert.deepEqual(detail.lastDays.map(day=>day.state),['outside','clean','clean','relapse','clean','resisted','open']);
  assert.deepEqual(detail.rate,{done:4,total:5,unit:'days'});
  assert.equal(detail.months.at(-1)?.done,4);
  assert.equal(s.streak(),2);
  s.record(today,'resisted');
  assert.deepEqual(s.store.habitDetail(habitId,today)?.rate,{done:5,total:6,unit:'days'});
  s.record(today,'relapse');
  assert.deepEqual(s.store.habitDetail(habitId,today)?.rate,{done:4,total:5,unit:'days'},'Q292: the open day enters only once fulfilled');
 } finally {s.store.close();}
});

test('Q134/Q301: archiving freezes the series at its eve and an offline reactivation keeps the clean days of the old one',()=>{
 const s=openStore(),archivedOn=shiftDayKey(today,-2);
 try {
  s.create();
  s.enqueue({type:'habit.patchMetadata',habitId,patch:{archivedAt:archivedOn+'T12:00:00Z'}},archivedOn+'T12:00:00Z');
  assert.equal(s.streak(),6);
  assert.equal(s.streak(shiftDayKey(today,30)),6);
  assert.deepEqual(s.store.habitDetail(habitId,today)?.lastDays.slice(-4).map(day=>day.state),['clean','rest','rest','rest']);
  s.enqueue({type:'habit.patchMetadata',habitId,patch:{archivedAt:null}},today+'T12:00:00Z');
  assert.equal(s.streak(),0);
  const detail=s.store.habitDetail(habitId,today)!;
  assert.deepEqual(detail.lastDays.slice(-4).map(day=>day.state),['clean','rest','rest','open']);
  assert.deepEqual(detail.rate,{done:6,total:6,unit:'days'});
 } finally {s.store.close();}
});

test('Q313: the reminder is neutral, has no quick action and stays silent on a day with any explicit record',()=>{
 const s=openStore(),now=new Date(today+'T12:00:00Z');
 const reminders=()=>planNotifications(s.store.notificationPlan(now,s.store.presentation(today))).flatMap(item=>item.kind==='habit'?[item]:[]);
 try {
  s.create();
  const first=reminders()[0]!;
  assert.equal(first.dayKey,today);
  assert.equal(first.negative,true);
  assert.equal(first.quickAction,false);
  assert.equal(pt.negativeReminderTitle(first.title),'Como foi hoje com Fumar?');
  const before=s.store.operations();
  assert.equal(applyHabitAction(s.store,{kind:'habit.mark',accountId:account,habitId,dayKey:today},now,()=>id(900)),'unavailable');
  assert.deepEqual(s.store.operations(),before);
  s.record(today,'relapse');
  assert.equal(reminders()[0]?.dayKey,shiftDayKey(today,1));
 } finally {s.store.close();}
});

async function journeySetup() {
 const f=fixture(),clock=new Clock(),scheduler=new SyncScheduler(f.session,'http://fixture.invalid',clock);
 let sequence=200;
 const make=()=>new Journey({session:f.session,sync:scheduler,recovery:()=>f.session.databaseRecovery(),retryDatabase:()=>f.session.retryDatabase(),close:()=>{}},()=>id(++sequence),clock);
 const journey=make();
 await f.session.login('a','password');journey.skip();
 assert.equal(journey.create('Fumar','target','blue',false,[],undefined,undefined,true),true);
 return {f,clock,journey,make,scheduler,habitId:journey.state().local!.habits[0]!.habitId,
  records:()=>f.session.account().operations().filter(operation=>operation.command.type==='habit.recordNegative'),
  close(){journey.dispose();scheduler.dispose();f.close();}};
}

test('Q312/Q98: a relapse shows at once, is undone without a trace and is queued with the instant of the tap',async()=>{
 const s=await journeySetup(),{journey}=s;
 try {
  assert.equal(journey.recordNegative(s.habitId,'relapse'),true);
  assert.deepEqual(journey.state().local?.habits[0]?.negative,{status:'relapse'});
  assert.equal(journey.state().relapse?.title,'Fumar');
  assert.equal(journey.state().local?.streaks.global,1);
  assert.equal(s.records().length,0);
  journey.undoRelapse();
  assert.equal(journey.state().relapse,null);
  assert.deepEqual(journey.state().local?.habits[0]?.negative,{status:null});
  await s.clock.advance(TASK_UNDO_WINDOW_MS);
  assert.equal(s.records().length,0);
  const tapped=new Date(s.clock.now()).toISOString();
  journey.recordNegative(s.habitId,'relapse');
  assert.equal(journey.recordNegative(s.habitId,'relapse'),true,'a repeated tap keeps the same window');
  await s.clock.advance(TASK_UNDO_WINDOW_MS);
  assert.equal(journey.state().relapse,null);
  assert.deepEqual(s.records().map(({occurredAt,command})=>[occurredAt,command.type==='habit.recordNegative'&&command.status]),[[tapped,'relapse']]);
  assert.deepEqual(journey.state().local?.habits[0]?.negative,{status:'relapse'});
 } finally {s.close();}
});

test('resisting inside the window replaces the relapse, and closing the app inside it keeps the relapse',async()=>{
 const s=await journeySetup(),{journey}=s;
 try {
  journey.recordNegative(s.habitId,'resisted');
  journey.recordNegative(s.habitId,'relapse');
  journey.recordNegative(s.habitId,'resisted');
  await s.clock.advance(TASK_UNDO_WINDOW_MS);
  assert.equal(s.records().length,1,'the day was already resisted');
  assert.equal(journey.state().local?.totalXp,10);
  journey.recordNegative(s.habitId,'relapse');
  journey.dispose();await s.f.restart();
  await s.clock.advance(TASK_UNDO_WINDOW_MS);
  assert.equal(s.records().length,2,'Q320: the day never turns into one without a relapse');
  const reopened=s.make();
  assert.deepEqual(reopened.state().local?.habits[0]?.negative,{status:'relapse'});
  assert.equal(reopened.state().local?.totalXp,10);
  reopened.dispose();
 } finally {s.close();}
});

test('another relapse or an archiving commits the open one, a deletion drops it and another account never receives it',async()=>{
 const s=await journeySetup(),{journey}=s;
 try {
  journey.create('Roer unhas','target','blue',false,[],undefined,undefined,true);
  const other=journey.state().local!.habits.find(habit=>habit.title==='Roer unhas')!.habitId;
  journey.recordNegative(s.habitId,'relapse');journey.recordNegative(other,'relapse');
  assert.equal(s.records().length,1);
  assert.equal(journey.state().relapse?.habitId,other);
  journey.archiveHabit(other);
  assert.equal(s.records().length,2,'made before the archiving');
  journey.undoArchive();
  journey.recordNegative(other,'resisted');journey.recordNegative(other,'relapse');
  journey.delete(other);
  assert.equal(journey.state().relapse,null);
  await s.clock.advance(TASK_UNDO_WINDOW_MS);
  assert.equal(s.records().length,3);
  journey.recordNegative(s.habitId,'resisted');journey.recordNegative(s.habitId,'relapse');journey.archiveHabit(s.habitId);journey.undoArchive();
  journey.recordNegative(s.habitId,'resisted');journey.recordNegative(s.habitId,'relapse');
  await s.f.session.logout();await s.f.session.login('b','password');
  await s.clock.advance(TASK_UNDO_WINDOW_MS);
  assert.deepEqual(s.f.session.account().operations(),[]);
  assert.equal(journey.state().relapse,null);
 } finally {s.close();}
});

test('an archiving inside its undo window never reaches the next account',async()=>{
 const s=await journeySetup(),{journey}=s;
 try {
  journey.archiveHabit(s.habitId);
  await s.f.session.logout();await s.f.session.login('b','password');
  await s.clock.advance(TASK_UNDO_WINDOW_MS);
  assert.deepEqual(s.f.session.account().operations(),[]);
  assert.equal(journey.state().habitArchival,null);
 } finally {s.close();}
});

test('a negative habit refuses marks and schedules, and its records stay inside the habit and the last 7 days',async()=>{
 const s=await journeySetup(),{journey}=s,baseline={title:'Fumar',iconKey:'target',colorToken:'blue'};
 try {
  const created=journey.state().day!,before=s.f.session.account().operations();
  journey.toggle(s.habitId,false);
  assert.equal(journey.toggleDay(s.habitId,created,false),false);
  assert.equal(journey.edit(s.habitId,baseline,baseline,undefined,{scheduleKind:'interval',intervalDays:2}),false);
  assert.equal(journey.recordNegative(s.habitId,'relapse',shiftDayKey(created,-1)),false,'before the habit started');
  assert.equal(journey.recordNegative(s.habitId,'resisted',shiftDayKey(created,1)),false,'a future day');
  assert.deepEqual(s.f.session.account().operations(),before);
  journey.create('Ler','reading','blue',false);
  assert.equal(journey.recordNegative(journey.state().local!.habits.find(habit=>habit.title==='Ler')!.habitId,'resisted'),false,'another type');
  // Eight logical days later the creation day left the window, and a relapse two days ago cuts the series there (Q316).
  await s.clock.advance(8*86_400_000);
  const now=journey.state().day!;
  assert.equal(journey.state().local?.streaks.habits.get(s.habitId),8);
  assert.equal(journey.recordNegative(s.habitId,'relapse',created),false);
  assert.equal(journey.recordNegative(s.habitId,'relapse',shiftDayKey(now,-2)),true);
  assert.equal(journey.state().local?.streaks.habits.get(s.habitId),1);
  journey.undoRelapse();
  assert.equal(journey.state().local?.streaks.habits.get(s.habitId),8);
  assert.equal(journey.recordNegative(s.habitId,'resisted',shiftDayKey(now,-2)),true);
  assert.equal(journey.state().local?.totalXp,10);
 } finally {s.close();}
});

test('Q134/Q311: a second archiving keeps the clean days of the first series in the history and in the rate',()=>{
 const s=openStore(),first=shiftDayKey(today,-40),patch=(archivedAt:string|null,at:string)=>s.enqueue({type:'habit.patchMetadata',habitId,patch:{archivedAt}},at);
 try {
  s.store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:first+'T12:00:00Z',analyticsConsentAt:null,revision:'1'});
  const habit=(value:object):Entity=>({kind:'habit',value:{habitId,title:'Fumar',habitType:'negative',scheduleKind:'daily',startDayKey:first,creationTimeContext:timeContext,
   iconKey:null,colorToken:null,sortOrder:0,reminderTimes:[],createdAt:first+'T12:00:00.000Z',updatedAt:first+'T12:00:00.000Z',deletedAt:null,revision:'2',...value}});
  s.store.applyPull(pulled([habit({previousArchivedAt:shiftDayKey(today,-15)+'T12:00:00.000Z',seriesStartDayKey:shiftDayKey(today,-10)})],'2'));
  const state=(offset:number)=>s.store.habitDetail(habitId,today)!.cells.find(cell=>cell.dayKey===shiftDayKey(today,offset))!.state;
  assert.equal(state(-30),'clean');assert.equal(state(-12),'rest');
  assert.deepEqual(s.store.habitDetail(habitId,today)!.rate,{done:35,total:35,unit:'days'});
  patch(today+'T12:00:00Z',today+'T12:00:00Z');
  assert.equal(state(-30),'clean','still there while archived again');
  // Only the last archiving is kept (Q309), so the days of an earlier pause read as days without a relapse.
  assert.deepEqual(s.store.habitDetail(habitId,today)!.rate,{done:40,total:40,unit:'days'});
  patch(null,today+'T13:00:00Z');
  assert.equal(state(-30),'clean');
  assert.deepEqual(s.store.habitDetail(habitId,today)!.rate,{done:40,total:40,unit:'days'},'the history does not change with the archiving');
 } finally {s.store.close();}
});

test('Q301: a day the server accepted without any XP never earns it on the device',()=>{
 const s=openStore(),dayId=id(50);
 try {
  s.store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:start+'T12:00:00Z',analyticsConsentAt:null,revision:'1'});
  // Recorded offline before an archiving on the same day that another device synchronized first.
  s.store.applyPull(pulled([{kind:'habit',value:{habitId,title:'Fumar',habitType:'negative',scheduleKind:'daily',startDayKey:start,creationTimeContext:timeContext,
   iconKey:null,colorToken:null,sortOrder:0,reminderTimes:[],createdAt:start+'T12:00:00.000Z',updatedAt:start+'T12:00:00.000Z',deletedAt:null,revision:'2',archivedAt:today+'T18:00:00.000Z'}},
   {kind:'habitDay',value:{habitDayId:dayId,habitId,dayKey:today,done:true,knownUndoIds:[],revision:'3',status:'resisted'}}],'3'));
  assert.equal(s.store.presentation(today).totalXp,0);
 } finally {s.store.close();}
});

test('Q312: an undo window that closes during another action waits for it instead of losing the record',async()=>{
 const s=await journeySetup(),{journey}=s;
 let finish=()=>{};
 const login=s.f.identity.login;
 s.f.identity.login=async(...args)=>{await new Promise<void>(resolve=>{finish=resolve;});return login(...args);};
 try {
  journey.create('Roer unhas','target','blue',false,[],undefined,undefined,true);
  const other=journey.state().local!.habits.find(habit=>habit.title==='Roer unhas')!.habitId;
  const archivings=()=>s.f.session.account().operations().filter(({command})=>command.type==='habit.patchMetadata').length;
  journey.recordNegative(s.habitId,'relapse');journey.archiveHabit(other);
  s.f.session.synchronize=async()=>undefined;s.scheduler.update({active:false,online:true});
  const signingIn=journey.authenticate('login','a@example.test','password','');
  assert.equal(journey.state().busy,true);
  await s.clock.advance(TASK_UNDO_WINDOW_MS);
  assert.equal(s.records().length,0);
  assert.deepEqual(journey.state().local?.habits[0]?.negative,{status:'relapse'},'still shown');
  assert.equal(journey.state().habitArchival?.habitId,other);
  finish();await signingIn;
  await s.clock.advance(TASK_UNDO_WINDOW_MS);
  assert.equal(s.records().length,1);
  assert.equal(archivings(),1);
 } finally {s.close();}
});

test('Q299: a habit inside the undo window of its archiving is already read-only',async()=>{
 const s=await journeySetup(),{journey}=s;
 try {
  journey.create('Ler','reading','blue',false);
  const reading=journey.state().local!.habits.find(habit=>habit.title==='Ler')!.habitId,day=journey.state().day!;
  const before=s.f.session.account().operations().length;
  journey.archiveHabit(s.habitId);
  assert.equal(journey.habitDetail(s.habitId)?.archived,true);
  assert.equal(journey.recordNegative(s.habitId,'relapse',day),false);
  assert.equal(journey.recordNegative(s.habitId,'resisted',day),false);
  assert.equal(journey.reactivateHabit(s.habitId),true,'the same as undoing');
  assert.equal(journey.state().habitArchival,null);
  assert.equal(journey.habitDetail(s.habitId)?.archived,false);
  journey.archiveHabit(reading);
  assert.equal(journey.toggleDay(reading,day,false),false);
  journey.undoArchive();
  assert.equal(s.f.session.account().operations().length,before);
 } finally {s.close();}
});

test('Q301/Q318: the days archived stay out of the history even with a record made offline after the reactivation',()=>{
 const offset=(days:number)=>shiftDayKey(today,days);
 for(const habitType of ['negative','binary'] as const) {
  const {store}=openStore();
  try {
   store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:start+'T12:00:00Z',analyticsConsentAt:null,revision:'1'});
   const done=(dayKey:string,n:number):Entity=>({kind:'habitDay',value:{habitDayId:id(n),habitId,dayKey,done:true,knownUndoIds:[],revision:'3',...(habitType==='negative'?{status:'resisted' as const}:{})}});
   store.applyPull(pulled([{kind:'habit',value:{habitId,title:'Fumar',habitType,scheduleKind:'daily',startDayKey:start,creationTimeContext:timeContext,
    iconKey:null,colorToken:null,sortOrder:0,reminderTimes:[],createdAt:start+'T12:00:00.000Z',updatedAt:start+'T12:00:00.000Z',deletedAt:null,revision:'3',
    previousArchivedAt:offset(-4)+'T12:00:00.000Z',seriesStartDayKey:today}},done(offset(-5),60),done(offset(-1),61)],'3'));
   const detail=store.habitDetail(habitId,today)!,recorded=habitType==='negative'?'resisted':'done';
   assert.deepEqual(detail.lastDays.slice(-6).map(day=>day.state),[recorded,'rest','rest','rest',recorded,'open']);
   assert.deepEqual(detail.rate,habitType==='negative'?{done:5,total:5,unit:'days'}:{done:2,total:5,unit:'days'});
  } finally {store.close();}
 }
});

test('Q300: closing the app inside the undo window of an archiving queues nothing',async()=>{
 const s=await journeySetup(),{journey}=s,before=s.f.session.account().operations().length;
 try {
  journey.archiveHabit(s.habitId);journey.dispose();
  await s.clock.advance(TASK_UNDO_WINDOW_MS);
  assert.equal(s.f.session.account().operations().length,before);
 } finally {s.close();}
});

test('Q320: going to the background queues the open relapse once, with the instant of the tap, even during another action',async()=>{
 const s=await journeySetup(),{journey}=s;
 let finish=()=>{};
 const login=s.f.identity.login;
 s.f.identity.login=async(...args)=>{await new Promise<void>(resolve=>{finish=resolve;});return login(...args);};
 s.f.session.synchronize=async()=>undefined;s.scheduler.update({active:false,online:true});
 try {
  journey.leave();
  assert.equal(s.records().length,0,'nothing open');
  const tapped=new Date(s.clock.now()).toISOString();
  journey.recordNegative(s.habitId,'relapse');
  await s.clock.advance(1000);
  const signingIn=journey.authenticate('login','a@example.test','password','');
  journey.leave();
  assert.equal(journey.state().relapse,null);
  assert.deepEqual(s.records().map(({occurredAt})=>occurredAt),[tapped]);
  finish();await signingIn;
  await s.clock.advance(TASK_UNDO_WINDOW_MS);
  assert.equal(s.records().length,1);
  assert.deepEqual(journey.state().local?.habits[0]?.negative,{status:'relapse'});
  journey.recordNegative(s.habitId,'resisted');journey.recordNegative(s.habitId,'relapse');journey.undoRelapse();journey.leave();
  assert.deepEqual(journey.state().local?.habits[0]?.negative,{status:'resisted'},'an undone relapse stays undone');
 } finally {s.close();}
});
