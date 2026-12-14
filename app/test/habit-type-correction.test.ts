import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openTestStore} from './support/store.ts';
import {Clock,fixture,id} from './support/scheduler.ts';
import {Journey} from '../src/features/journey/journey.ts';
import {SyncScheduler} from '../src/core/sync/scheduler.ts';
import {operationHash} from '../src/core/sync/operation-hash.ts';
import {shiftDayKey} from '../src/features/gamification/domain/streak.ts';
import type {Command,Entity,Habit} from '../src/core/sync/protocol.ts';
import {pt} from '../src/i18n/pt-BR.ts';

// REQ-HAB-007 (Q130, Q323–Q326): type and unit corrected before the first record.
const timeContext={timezone:'UTC',dayStartHour:4},today='2026-12-09',start=shiftDayKey(today,-30),account=id(1),habitId=id(3);
const noon=(day:string)=>day+'T12:00:00Z';

function openStore(path=':memory:') {
 const store=openTestStore(path,account,id(2));
 let key=100;
 const enqueue=(command:Command,at=noon(today))=>store.enqueue(command,id(key++),at);
 return {store,enqueue,
  create() {
   store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:noon(start),analyticsConsentAt:null,revision:'1'});
   enqueue({type:'habit.create',habitId,title:'Fumar',habitType:'binary',scheduleKind:'weekdays',weekdays:[1],startDayKey:start,timeContext,iconKey:null,colorToken:null,
    sortOrder:0,reminderTimes:['18:00']},noon(start));
  },
  row:(day=today)=>store.presentation(day).managementHabits[0],
  streak:(day=today)=>store.presentation(day).streaks.habits.get(habitId)};
}
const pulled=(entities:Entity[],revision:string)=>({changes:[{revision,operationResults:[],entities}],nextCursor:'fixture-'+revision,hasMore:false,
 highWaterRevision:revision,serverTime:noon(today)});
const toNegative:Command={type:'habit.correctType',habitId,timeContext,habitType:'negative',scheduleKind:'daily'};
const toQuantity=(unit:string,targetAmount:string):Command=>({type:'habit.correctType',habitId,timeContext,habitType:'quantitative',scheduleKind:'daily',unit,targetAmount});
const canonical=(value:Partial<Habit>&{habitType:'negative'|'binary'}):Entity=>({kind:'habit',value:{habitId,title:'Fumar',scheduleKind:'daily',startDayKey:start,
 creationTimeContext:timeContext,iconKey:null,colorToken:null,sortOrder:0,createdAt:noon(start),updatedAt:noon(start),deletedAt:null,revision:'2',...value} as Habit});

test('Q323: the new type applies at once on the device and the previous days never become a streak',()=>{
 const directory=mkdtempSync(join(tmpdir(),'ritmo-type-')),path=join(directory,'account.db');
 let s=openStore(path);
 try {
  s.create();
  assert.equal(s.row()?.typeLocked,false);
  assert.equal(s.store.presentation(today).habits.length,0,'a Wednesday is a day off of the fixed weekdays');
  s.enqueue(toNegative);
  s.store.close();s=openStore(path);
  assert.deepEqual(s.store.presentation(today).habits[0]?.negative,{status:null},'negative habits are daily (Q310)');
  assert.equal(s.streak(),0);
  assert.equal(s.store.presentation(today).totalXp,0);
  const detail=s.store.habitDetail(habitId,today);
  assert.deepEqual(detail?.rate,{done:0,total:0,unit:'days'});
  assert.equal(detail?.lastDays.filter(day=>day.state!=='outside').length,1);
  assert.equal(detail?.retroFrom,today);
  assert.deepEqual(s.row()?.reminderTimes,['18:00'],'reminders stay');
 } finally {s.store.close();rmSync(directory,{recursive:true,force:true});}
});

test('only the last correction is sent while none left the device, and its target is in force today',()=>{
 const s=openStore();
 try {
  s.create();
  const first=s.enqueue(toNegative),second=s.enqueue(toQuantity('km','5.000'));
  assert.equal(second.operationId,first.operationId);
  assert.equal(s.store.operations().length,2);
  assert.deepEqual([s.row()?.quantitative?.target,s.row()?.quantitative?.unit],['5.000','km']);
  // Once sent it can no longer be replaced: the next one follows it.
  s.store.beginAttempt(s.store.operations(),Date.parse(noon(today)));
  const third=s.enqueue(toQuantity('min','30.000'));
  assert.ok(third.dependsOn.includes(first.operationId));
  assert.equal(s.row()?.quantitative?.unit,'min');
  // A goal edited later depends on the correction that gave the habit a goal.
  const goal=s.enqueue({type:'habit.proposeRule',habitId,targetAmount:'40.000'});
  assert.ok(goal.dependsOn.includes(third.operationId));
  assert.equal(s.row()?.quantitative?.target,'30.000');
  s.enqueue(toNegative);
  assert.equal(s.row()?.targetProposal,undefined,'the correction voids the earlier proposal');
 } finally {s.store.close();}
});

test('Q324: any record, undone or still in the undo window, fixes the type',()=>{
 const s=openStore();
 try {
  s.create();
  s.enqueue({type:'habit.mark',habitId,dayKey:today,timeContext,observedUndoIds:[]});
  s.enqueue({type:'habit.unmark',habitId,dayKey:today,timeContext});
  assert.equal(s.row()?.typeLocked,true);
 } finally {s.store.close();}
 const other=openStore();
 try {
  other.create();other.enqueue(toNegative);
  other.store.setDraft({type:'habit.recordNegative',habitId,dayKey:today,timeContext,status:'relapse'},noon(today));
  assert.equal(other.row()?.typeLocked,true);
  other.store.setDraft(null);
  assert.equal(other.row()?.typeLocked,false,'a relapse undone in its 5 s was never made');
 } finally {other.store.close();}
});

test('Q326: a day received before the correction is accepted keeps the stored type until the server refuses it',()=>{
 const s=openStore();
 try {
  s.store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:noon(start),analyticsConsentAt:null,revision:'1'});
  s.store.applyPull(pulled([canonical({habitType:'binary'})],'2'));
  s.enqueue(toNegative);
  assert.ok(s.row()?.negative);
  s.store.applyPull(pulled([{kind:'habitDay',value:{habitDayId:id(50),habitId,dayKey:today,done:true,knownUndoIds:[],revision:'3'}}],'3'));
  assert.equal(s.row()?.negative,undefined);
  assert.equal(s.row()?.done,true);
  assert.equal(s.row()?.typeLocked,true);
 } finally {s.store.close();}
});

test('Q323: an accepted correction voids the rules before it and counts from its day, except what was recorded offline',()=>{
 const s=openStore(),corrected=shiftDayKey(today,-4),accepted=shiftDayKey(today,-2);
 const rule=(key:number,effectiveDayKey:string,revision:string):Entity=>({kind:'habitRule',value:{habitRuleId:id(key),habitId,targetAmount:null,scheduleKind:'times_per_week',
  timesPerWeek:2,effectiveDayKey,proposedAt:noon(start),acceptedAt:noon(start),revision}});
 try {
  s.store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:noon(start),analyticsConsentAt:null,revision:'1'});
  s.store.applyPull(pulled([canonical({habitType:'binary'}),rule(40,shiftDayKey(today,-2),'3')],'3'));
  assert.equal(s.row()?.weekly?.quota,2);
  s.store.applyPull(pulled([canonical({habitType:'negative',startDayKey:corrected,seriesStartDayKey:accepted,typeStartDayKey:accepted,typeRevision:'4',revision:'4'}),
   {kind:'habitDay',value:{habitDayId:id(51),habitId,dayKey:corrected,done:true,status:'resisted',knownUndoIds:[],revision:'4'}}],'4'));
  assert.equal(s.row()?.weekly,undefined);
  assert.equal(s.streak(),2,'the series starts on the day of acceptance');
  assert.deepEqual(s.store.habitDetail(habitId,today)?.lastDays.map(day=>day.state),['outside','outside','resisted','rest','clean','clean','open']);
  assert.deepEqual(s.store.habitDetail(habitId,today)?.rate,{done:3,total:3,unit:'days'});
 } finally {s.store.close();}
});

test('Q325: the record stays after a correction and is not read as weeks under a weekly quota',()=>{
 const s=openStore();
 try {
  s.store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:noon(start),analyticsConsentAt:null,revision:'1'});
  s.store.applyPull(pulled([canonical({habitType:'negative'}),{kind:'habitStreak',value:{habitId,longestStreak:12,revision:'2'}}],'2'));
  s.enqueue({type:'habit.correctType',habitId,timeContext,habitType:'binary',scheduleKind:'daily'});
  assert.equal(s.store.habitDetail(habitId,today)?.record,12);
  assert.equal(s.streak(),0);
  s.enqueue({type:'habit.correctType',habitId,timeContext,habitType:'binary',scheduleKind:'times_per_week',timesPerWeek:3});
  assert.equal(s.store.habitDetail(habitId,today)?.record,0);
 } finally {s.store.close();}
});

test('REQ-HAB-007: the journey corrects the type, keeps the title edit apart and refuses once there is a record',async()=>{
 const f=fixture(),clock=new Clock(),scheduler=new SyncScheduler(f.session,'http://fixture.invalid',clock);
 let sequence=200;
 const journey=new Journey({session:f.session,sync:scheduler,recovery:()=>f.session.databaseRecovery(),retryDatabase:()=>f.session.retryDatabase(),close:()=>{}},()=>id(++sequence),clock);
 try {
  await f.session.login('a','password');journey.skip();
  assert.ok(journey.create('Fumar','target','blue',false,['18:00']));
  const habit=()=>journey.state().local!.managementHabits[0]!,draft=(title:string)=>({title,iconKey:'target',colorToken:'blue',reminderTimes:['18:00']});
  const types=()=>f.session.account().operations().map(operation=>operation.command.type);
  assert.equal(journey.edit(habit().habitId,draft('Fumar'),draft('Correr'),undefined,undefined,{habitType:'quantitative',targetAmount:'0',unit:'km'}),false);
  assert.equal(journey.state().error,pt.invalidHabitAmount);
  assert.equal(journey.edit(habit().habitId,draft('Fumar'),draft('Correr'),undefined,undefined,{habitType:'quantitative',targetAmount:'5',unit:'  '}),false);
  assert.equal(journey.state().error,pt.invalidHabitUnit);
  assert.ok(!types().includes('habit.patchMetadata'),'an invalid correction saves nothing');
  assert.ok(journey.edit(habit().habitId,draft('Fumar'),draft('Correr'),undefined,undefined,{habitType:'quantitative',targetAmount:'5',unit:' km '}));
  assert.deepEqual(types().slice(-2),['habit.patchMetadata','habit.correctType']);
  assert.equal(habit().title,'Correr');
  assert.equal(habit().quantitative?.unit,'km');
  assert.ok(journey.addHabitContribution(habit().habitId,'5'));
  assert.equal(habit().done,true);
  assert.equal(journey.edit(habit().habitId,draft('Correr'),draft('Correr'),undefined,undefined,{habitType:'negative'}),false);
  assert.equal(journey.state().error,pt.habitTypeLocked);
 } finally {journey.dispose();scheduler.dispose();f.close();}
});

test('Q130: after the refusal the app archives the habit and creates another with the intended type',async()=>{
 const f=fixture(),clock=new Clock(),scheduler=new SyncScheduler(f.session,'http://fixture.invalid',clock);
 let sequence=200;
 const journey=new Journey({session:f.session,sync:scheduler,recovery:()=>f.session.databaseRecovery(),retryDatabase:()=>f.session.retryDatabase(),close:()=>{}},()=>id(++sequence),clock);
 try {
  await f.session.login('a','password');journey.skip();
  assert.ok(journey.create('Correr','target','blue',false,['18:00']));
  const store=f.session.account(),old=journey.state().local!.habits[0]!.habitId,draft={title:'Correr',iconKey:'target',colorToken:'blue',reminderTimes:['18:00']};
  assert.ok(journey.edit(old,draft,draft,undefined,undefined,{habitType:'quantitative',targetAmount:'5',unit:'km'}));
  const correction=store.operations().at(-1)!;
  assert.equal(journey.replaceHabit(correction.operationId),false,'only a refused correction');
  store.beginAttempt([correction],clock.now());
  store.applyAck([{receipt:{operationId:correction.operationId,operationHash:operationHash(correction),status:'rejected',
   error:{code:'habit_type_locked',fields:[],dependencyIds:[]}},replayed:false}]);
  assert.equal(journey.state().local!.habits[0]!.quantitative,undefined,'the habit goes back to its stored type');
  assert.ok(journey.replaceHabit(correction.operationId));
  const [archived,created]=store.operations().slice(-2).map(operation=>operation.command);
  assert.equal(archived?.type==='habit.patchMetadata'&&archived.habitId===old&&typeof archived.patch.archivedAt,'string');
  assert.ok(created?.type==='habit.create'&&created.habitType==='quantitative');
  assert.deepEqual([created.title,created.unit,created.targetAmount,created.iconKey,created.colorToken,created.reminderTimes],['Correr','km','5.000','target','blue',['18:00']]);
  const shown=journey.state().local!;
  assert.deepEqual(shown.habits.map(habit=>habit.quantitative?.unit),['km']);
  assert.equal(shown.managementHabits.find(habit=>habit.habitId===old)?.archived,true);
  assert.deepEqual(store.recovery().map(item=>item.resolution?.kind),['discarded']);
  assert.equal(journey.replaceHabit(correction.operationId),false,'once');
 } finally {journey.dispose();scheduler.dispose();f.close();}
});
