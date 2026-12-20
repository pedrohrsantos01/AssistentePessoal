import assert from 'node:assert/strict';
import {test} from 'node:test';
import {planNotifications} from '../src/core/notifications/plan.ts';
import {openTestStore} from './support/store.ts';
import {id} from './support/scheduler.ts';

// REQ-BRF-004/006 (Q146, Q148, Q361): the Briefing preferences of the profile in the local store and the notification plan.
test('the briefing time defaults to 07:00, follows local patches and covers habits without reminder times',()=>{
 const store=openTestStore(':memory:',id(1),id(2));
 const timeContext={timezone:'UTC',dayStartHour:4},at='2026-12-20T12:00:00Z';
 try {
  // A profile cached before V33 has no briefing fields: the server default applies.
  store.seedProfile({accountId:id(1),displayName:'Pessoa',timeContext,plan:'free',onboardedAt:at,analyticsConsentAt:null,revision:'1'});
  store.enqueue({type:'habit.create',habitId:id(3),title:'Ler',habitType:'binary',scheduleKind:'daily',startDayKey:'2026-12-20',timeContext,
   iconKey:null,colorToken:null,sortOrder:0},id(4),at);
  const plan=(now='2026-12-20T12:00:00Z')=>store.notificationPlan(new Date(now),store.presentation('2026-12-20'));
  assert.deepEqual(plan().briefing,{time:'07:00',habits:[{habitId:id(3),startDayKey:'2026-12-20'}],completions:[]});
  assert.deepEqual(planNotifications(plan()).map(item=>item.key),['briefing:2026-12-21']);
  store.enqueue({type:'profile.patch',patch:{briefingTime:null}},id(5),at);
  assert.equal(plan().briefing,undefined,'turned off');
  assert.deepEqual(planNotifications(plan()),[]);
  store.enqueue({type:'profile.patch',patch:{briefingTime:'13:15'}},id(6),at);
  assert.equal(plan().briefing?.time,'13:15');
  store.enqueue({type:'habit.mark',habitId:id(3),dayKey:'2026-12-20',timeContext,observedUndoIds:[]},id(7),at);
  assert.deepEqual(plan().briefing?.completions,[{habitId:id(3),dayKey:'2026-12-20'}]);
  assert.deepEqual(planNotifications(plan()),[],'the only habit of today is done');
  assert.equal(store.profile().briefingLayout,undefined);
  store.enqueue({type:'profile.patch',patch:{briefingLayout:[{card:'tasks.today',hidden:false},{card:'agenda.today',hidden:true}]}},id(8),at);
  assert.deepEqual(store.profile().briefingLayout,[{card:'tasks.today',hidden:false},{card:'agenda.today',hidden:true}]);
  store.enqueue({type:'profile.patch',patch:{briefingLayout:null}},id(9),at);
  assert.equal(store.profile().briefingLayout,null);
 } finally {store.close();}
});
