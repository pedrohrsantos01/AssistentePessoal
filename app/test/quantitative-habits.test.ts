import assert from 'node:assert/strict';
import {test} from 'node:test';
import {id} from './support/scheduler.ts';
import {openTestStore} from './support/store.ts';
import {planNotifications} from '../src/core/notifications/plan.ts';
import type {Entity,Receipt} from '../src/core/sync/protocol.ts';
import {operationHash} from '../src/core/sync/operation-hash.ts';

test('the Briefing derives the daily target and provisional XP from distinct offline contributions',()=>{
 const dayKey='2026-11-28',at=dayKey+'T12:00:00Z',timeContext={timezone:'UTC',dayStartHour:4};
 const account=id(1),habitId=id(3),first=id(4),second=id(5);
 const store=openTestStore(':memory:',account,id(2));
 try {
  store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:at,analyticsConsentAt:null,revision:'1'});
  store.enqueue({type:'habit.create',habitId,title:'Beber água',habitType:'quantitative',scheduleKind:'daily',
   startDayKey:dayKey,timeContext,iconKey:null,colorToken:null,sortOrder:0,unit:'L',targetAmount:'1.200',reminderTimes:['18:00']},id(10),at);
  const reminder=()=>planNotifications(store.notificationPlan(new Date(at),store.presentation(dayKey)))
   .find(item=>item.kind==='habit'&&item.dayKey===dayKey);
  const status=()=>{
   const view=store.presentation(dayKey),habit=view.habits[0]!;
   return [habit.quantitative?.amount,habit.done,view.todayXp];
  };
  const add=(contributionId:string,amount:string,operationId:string)=>store.enqueue({
   type:'habit.addContribution',habitId,contributionId,dayKey,timeContext,amount,
  },operationId,at);
  assert.deepEqual(status(),['0.000',false,0]);
  add(first,'0.500',id(11));
  assert.deepEqual(status(),['0.500',false,0]);
  assert.equal(reminder()?.quickAction,false);
  assert.equal(store.presentation(dayKey).streaks.registeredToday,true);
  assert.equal(store.presentation(dayKey).streaks.habits.get(habitId),0);
  add(second,'0.700',id(12));
  assert.deepEqual(status(),['1.200',true,10]);
  assert.equal(reminder(),undefined);
  assert.equal(store.presentation(dayKey).streaks.habits.get(habitId),1);
  assert.equal(store.presentation(dayKey).achievements.find(item=>item.code==='perfect_day')?.pending,true);
  const revert=store.enqueue({type:'habit.revertContribution',habitId,contributionId:first,dayKey,timeContext},id(13),at);
  assert.ok(revert.dependsOn.includes(id(11)));
  assert.deepEqual(status(),['0.700',false,0]);
  assert.ok(reminder());
  assert.equal(store.presentation(dayKey).achievements.some(item=>item.code==='perfect_day'),false);
  add(id(6),'0.600',id(14));
  assert.deepEqual(status(),['1.300',true,10]);
 } finally {store.close();}
});

test('receiving the canonical copy of a pending contribution preserves the total and the grant',()=>{
 const dayKey='2026-11-28',at=dayKey+'T12:00:00Z',timeContext={timezone:'UTC',dayStartHour:4};
 const account=id(1),habitId=id(3),habitDayId=id(4),ownId=id(5),remoteId=id(6),grantId=id(7);
 const store=openTestStore(':memory:',account,id(2));
 const pull=(revision:string,entities:Entity[],operationResults:Receipt[]=[])=>store.applyPull({
  changes:[{revision,entities,operationResults}],nextCursor:'quantitative-'+revision,
  hasMore:false,highWaterRevision:revision,serverTime:at,
 });
 const contribution=(contributionId:string,amount:string,revision:string,revertedAt:string|null=null):Entity=>({
  kind:'habitContribution',value:{contributionId,habitId,dayKey,amount,occurredAt:at,revertedAt,revision},
 });
 const daily=(done:boolean,revision:string):Entity=>({kind:'habitDay',value:{habitDayId,habitId,dayKey,done,knownUndoIds:[],revision}});
 const award=(active:boolean,revision:string):Entity=>({kind:'xpGrant',value:{habitDayId,grantId,amount:10,dayKey,module:'habits',budgetCost:10,active,revision}});
 const status=()=>{
  const view=store.presentation(dayKey);
  return [view.habits[0]?.quantitative?.amount,view.todayXp];
 };
 try {
  store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:at,analyticsConsentAt:null,revision:'1'});
  pull('2',[
   {kind:'habit',value:{habitId,title:'Beber água',habitType:'quantitative',unit:'L',scheduleKind:'daily',
    startDayKey:dayKey,creationTimeContext:timeContext,iconKey:null,colorToken:null,sortOrder:0,createdAt:at,updatedAt:at,deletedAt:null,revision:'2'}},
   {kind:'habitRule',value:{habitRuleId:id(8),habitId,scheduleKind:'daily',targetAmount:'1.200',effectiveDayKey:dayKey,proposedAt:at,acceptedAt:at,revision:'2'}},
  ]);
  const intent=store.enqueue({type:'habit.addContribution',habitId,contributionId:ownId,amount:'0.500',dayKey,timeContext},id(10),at);
  pull('3',[contribution(remoteId,'0.700','3'),daily(false,'3')]);
  assert.deepEqual(status(),['1.200',10]);
  pull('4',[contribution(ownId,'0.500','4'),daily(true,'4'),award(true,'4')],[
   {operationId:intent.operationId,operationHash:operationHash(intent),status:'accepted',acceptedRevision:'4'},
  ]);
  assert.deepEqual(status(),['1.200',10]);
  assert.equal(store.recovery().length,0);
  pull('5',[contribution(remoteId,'0.700','5',at),daily(false,'5'),award(false,'5')]);
  assert.deepEqual(status(),['0.500',0]);
 } finally {store.close();}
});
