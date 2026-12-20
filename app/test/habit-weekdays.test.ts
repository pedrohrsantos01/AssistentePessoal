import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openTestStore} from './support/store.ts';
import {id} from './support/scheduler.ts';
import {planNotifications} from '../src/core/notifications/plan.ts';
import {planStreakProtections} from '../src/features/gamification/domain/streak.ts';

test('a fixed-weekday habit uses logical dates for the Briefing, reminders, XP and explicit activity',()=>{
 const friday='2026-11-27',sunday='2026-11-29',monday='2026-11-30',at=friday+'T12:00:00Z';
 const account=id(1),habitId=id(3),timeContext={timezone:'UTC',dayStartHour:4};
 const store=openTestStore(':memory:',account,id(2));
 try {
  store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:at,analyticsConsentAt:null,revision:'1',
   // Only the habit reminders are looked at here; the morning briefing has its own tests.
   briefingTime:null});
  store.enqueue({type:'habit.create',habitId,title:'Caminhar',habitType:'binary',scheduleKind:'weekdays',weekdays:[1,3,5],
   startDayKey:friday,timeContext,iconKey:null,colorToken:null,sortOrder:0,reminderTimes:['18:00']},id(4),at);
  const mark=(dayKey:string,key:number)=>store.enqueue({type:'habit.mark',habitId,dayKey,timeContext,observedUndoIds:[]},id(key),dayKey+'T14:00:00Z');
  mark(friday,5);
  const view=store.presentation(sunday);
  assert.equal(view.habits.length,0);
  assert.equal(view.managementHabits.length,1);
  assert.equal(view.streaks.habits.get(habitId),1);
  assert.equal(store.presentation(monday).habits.length,1);
  const reminders=planNotifications(store.notificationPlan(new Date(sunday+'T12:00:00Z'),view));
  assert.equal(reminders[0]?.kind,'habit');
  assert.equal(reminders[0]?.at,monday+'T18:00:00.000Z');
  mark(sunday,6);
  assert.equal(store.presentation(sunday).todayXp,0);
  assert.equal(store.presentation(sunday).streaks.registeredToday,true);
  assert.equal(store.presentation(sunday).streaks.habits.get(habitId),1);
 } finally {store.close();}
});

test('habit folgas require no protection while a separate global streak stays active',()=>{
 const activity=new Map([
  ['2026-11-27',new Set(['walk','global'])],['2026-11-28',new Set(['global'])],
  ['2026-11-29',new Set(['global'])],['2026-11-30',new Set(['walk','global'])],
 ]);
 const isDue=(series:string,day:string)=>series==='global'||!['2026-11-28','2026-11-29'].includes(day);
 assert.deepEqual([...planStreakProtections('2026-12-01',activity,new Set(),undefined,isDue)],[]);
});
