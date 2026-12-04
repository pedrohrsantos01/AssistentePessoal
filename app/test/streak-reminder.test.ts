import assert from 'node:assert/strict';
import {test} from 'node:test';
import {planNotifications} from '../src/core/notifications/plan.ts';
import type {Entity} from '../src/core/sync/protocol.ts';
import {openTestStore} from './support/store.ts';
import {id} from './support/scheduler.ts';

test('a local notification requires a live global streak, no activity today and exhausted protection',()=>{
 const store=openTestStore(':memory:',id(1),id(2));
 const timeContext={timezone:'UTC',dayStartHour:4},start='2026-11-25',at=start+'T12:00:00Z';
 function pull(revision:string,entities:Entity[],through:string) {
  store.applyPull({changes:[{revision,operationResults:[],entities}],nextCursor:'fixture-'+revision,
   hasMore:false,highWaterRevision:revision,serverTime:at,streakProtectionsThrough:through});
 }
 function reminders(day:string) {
  return planNotifications(store.notificationPlan(new Date(day+'T12:00:00Z'),store.presentation(day))).filter(item=>item.kind==='streak');
 }
 try {
  store.seedProfile({accountId:id(1),displayName:'Pessoa',timeContext,plan:'free',onboardedAt:at,
   analyticsConsentAt:null,revision:'1',streakReminderTime:'19:30'});
  pull('2',[
   {kind:'habit',value:{habitId:id(3),title:'Ler',habitType:'binary',scheduleKind:'daily',startDayKey:start,
    creationTimeContext:timeContext,iconKey:null,colorToken:null,sortOrder:0,createdAt:at,updatedAt:at,deletedAt:null,revision:'2'}},
   {kind:'habitDay',value:{habitDayId:id(4),habitId:id(3),dayKey:start,done:true,knownUndoIds:[],revision:'2'}},
  ],start);
  assert.equal(reminders('2026-11-26').length,0);
  pull('3',['2026-11-26','2026-11-27'].map((dayKey,index)=>({kind:'streakProtection',value:{
   protectionId:id(16+index),dayKey,releasedAt:null,revision:'3',
  }})),'2026-11-27');
  assert.deepEqual(reminders('2026-11-28').map(item=>item.at),['2026-11-28T19:30:00.000Z']);
  assert.equal(reminders('2026-11-29').length,0);
  store.enqueue({type:'habit.mark',habitId:id(3),dayKey:'2026-11-28',timeContext,observedUndoIds:[]},
   id(40),'2026-11-28T12:00:00Z');
  assert.equal(reminders('2026-11-28').length,0);
 } finally {store.close();}
});
