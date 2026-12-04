import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openTestStore} from './support/store.ts';
import {id} from './support/scheduler.ts';
import {operationHash} from '../src/core/sync/operation-hash.ts';
import type {HabitRule} from '../src/core/sync/protocol.ts';

test('only a never-dispatched proposal can be replaced and only an accepted target becomes active',()=>{
 const today='2026-11-28',tomorrow='2026-11-29',at=today+'T12:00:00Z',timeContext={timezone:'UTC',dayStartHour:4};
 const account=id(1),habitId=id(3);
 const store=openTestStore(':memory:',account,id(2));
 const habit=(day=today)=>store.presentation(day).managementHabits[0]!;
 try {
  store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:at,analyticsConsentAt:null,revision:'1'});
  const rule:HabitRule={habitRuleId:id(8),habitId,scheduleKind:'daily',targetAmount:'1.000',effectiveDayKey:today,proposedAt:at,acceptedAt:at,revision:'2'};
  store.applyPull({changes:[{revision:'2',operationResults:[],entities:[
   {kind:'habit',value:{habitId,title:'Beber água',habitType:'quantitative',unit:'L',scheduleKind:'daily',
    startDayKey:today,creationTimeContext:timeContext,iconKey:null,colorToken:null,sortOrder:0,createdAt:at,updatedAt:at,deletedAt:null,revision:'2'}},
   {kind:'habitRule',value:rule},
  ]}],nextCursor:'habit-rules-2',hasMore:false,highWaterRevision:'2',serverTime:at});
  const propose=(targetAmount:string,key:number)=>store.enqueue({type:'habit.proposeRule',habitId,targetAmount},id(key),at);
  const first=propose('2.000',11);
  const edited=propose('2.500',12);
  assert.equal(edited.operationId,first.operationId);
  assert.deepEqual(store.operations(),[edited]);
  assert.deepEqual(habit().targetProposal,{targetAmount:'2.500',replaceable:true});
  assert.equal(habit().quantitative?.target,'1.000');
  assert.equal(habit(tomorrow).quantitative?.target,'1.000');

  store.beginAttempt([edited],Date.parse(at));
  store.cancelAttempt([edited]);
  assert.throws(()=>propose('3.000',13),/habit_rule_waiting/);
  const registration=store.enqueue({type:'habit.addContribution',habitId,contributionId:id(33),amount:'1.000',timeContext,dayKey:today},id(14),at);
  assert.ok(!registration.dependsOn.includes(edited.operationId));
  assert.equal(habit().done,true);

  const accepted={...rule,habitRuleId:id(9),revision:'10',targetAmount:'2.500',effectiveDayKey:tomorrow};
  store.applyAck([{replayed:false,receipt:{operationId:edited.operationId,status:'accepted',acceptedRevision:'10',operationHash:operationHash(edited)},
   projections:[{kind:'habitRule',value:accepted}]}],Date.parse(at));
  assert.equal(habit().targetProposal,undefined);
  assert.equal(habit().quantitative?.target,'1.000');
  assert.deepEqual(habit().quantitative?.nextTarget,{targetAmount:'2.500',effectiveDayKey:tomorrow});

  const delayed={...accepted,habitRuleId:id(10),revision:'9',targetAmount:'2.000'};
  store.applyPull({changes:[{revision:'9',operationResults:[],entities:[{kind:'habitRule',value:delayed}]}],
   nextCursor:'habit-rules-9',hasMore:false,highWaterRevision:'9',serverTime:at});
  assert.equal(habit(tomorrow).quantitative?.target,'2.500');
  assert.equal(habit(tomorrow).quantitative?.nextTarget,undefined);
 } finally {store.close();}
});
