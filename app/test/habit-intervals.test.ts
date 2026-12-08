import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openTestStore} from './support/store.ts';
import {id} from './support/scheduler.ts';
import {planNotifications} from '../src/core/notifications/plan.ts';
import {dueOnHabitDay,sameHabitSchedule,validHabitSchedule,type HabitScheduleVersion} from '../src/features/habits/domain/schedule.ts';

test('interval schedules accept only whole numbers of days from 2 to 365',()=>{
 for(const intervalDays of [2,3,365]) assert.equal(validHabitSchedule({scheduleKind:'interval',intervalDays}),true);
 for(const intervalDays of [0,1,366,2.5,Number.NaN]) assert.equal(validHabitSchedule({scheduleKind:'interval',intervalDays}),false);
 assert.equal(sameHabitSchedule({scheduleKind:'interval',intervalDays:3},{scheduleKind:'interval',intervalDays:3}),true);
 assert.equal(sameHabitSchedule({scheduleKind:'interval',intervalDays:3},{scheduleKind:'interval',intervalDays:4}),false);
 assert.equal(sameHabitSchedule({scheduleKind:'interval',intervalDays:3},{scheduleKind:'daily'}),false);
});

test('an interval counts from the effective logical day of each rule version',()=>{
 const versions:HabitScheduleVersion[]=[
  {effectiveDayKey:'2026-12-20',revision:'9',schedule:{scheduleKind:'interval',intervalDays:4}},
  {effectiveDayKey:'2026-12-08',revision:'5',schedule:{scheduleKind:'interval',intervalDays:3}},
 ];
 const due=(from:string,to:string)=>{
  const days:string[]=[];
  for(let day=from;day<=to;day=new Date(Date.parse(day+'T00:00:00Z')+86_400_000).toISOString().slice(0,10))
   if(dueOnHabitDay(versions,day)) days.push(day);
  return days;
 };
 assert.deepEqual(due('2026-12-08','2026-12-19'),['2026-12-08','2026-12-11','2026-12-14','2026-12-17']);
 assert.deepEqual(due('2026-12-20','2026-12-28'),['2026-12-20','2026-12-24','2026-12-28']);
 assert.equal(dueOnHabitDay(versions,'2026-12-07'),true,'before any rule the habit keeps the daily default');
 assert.deepEqual(due('2027-03-27','2027-04-03'),['2027-03-30','2027-04-03'],'civil labels ignore DST-length days');
});

test('an interval habit drives the Briefing, reminders, XP and rest-day activity by logical day',()=>{
 const start='2026-12-08',rest='2026-12-09',next='2026-12-11',at=start+'T12:00:00Z';
 const account=id(1),habitId=id(3),timeContext={timezone:'UTC',dayStartHour:4};
 const store=openTestStore(':memory:',account,id(2));
 try {
  store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:at,analyticsConsentAt:null,revision:'1'});
  store.enqueue({type:'habit.create',habitId,title:'Nadar',habitType:'binary',scheduleKind:'interval',intervalDays:3,
   startDayKey:start,timeContext,iconKey:null,colorToken:null,sortOrder:0,reminderTimes:['18:00']},id(4),at);
  const mark=(dayKey:string,key:number)=>store.enqueue({type:'habit.mark',habitId,dayKey,timeContext,observedUndoIds:[]},id(key),dayKey+'T14:00:00Z');
  assert.equal(store.presentation(start).habits.length,1);
  mark(start,5);
  assert.equal(store.presentation(start).todayXp,10);
  const view=store.presentation(rest);
  assert.equal(view.habits.length,0);
  assert.equal(view.managementHabits.length,1);
  const reminders=planNotifications(store.notificationPlan(new Date(rest+'T12:00:00Z'),view));
  assert.equal(reminders[0]?.kind,'habit');
  assert.equal(reminders[0]?.at,next+'T18:00:00.000Z');
  mark(rest,6);
  assert.equal(store.presentation(rest).todayXp,0);
  assert.equal(store.presentation(rest).streaks.registeredToday,true);
  assert.equal(store.presentation(rest).streaks.habits.get(habitId),1);
  assert.equal(store.presentation('2026-12-10').habits.length,0,'a rest-day record does not shift the cadence');
  assert.equal(store.presentation(next).habits.length,1);
  mark(next,7);
  assert.equal(store.presentation(next).todayXp,10);
  assert.equal(store.presentation(next).streaks.habits.get(habitId),2);
 } finally {store.close();}
});
