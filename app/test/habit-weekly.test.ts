import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openTestStore} from './support/store.ts';
import {id} from './support/scheduler.ts';
import {planNotifications} from '../src/core/notifications/plan.ts';
import {evaluateRewards} from '../src/features/gamification/achievements.ts';
import {currentWeeklyStreak} from '../src/features/gamification/domain/streak.ts';
import {sameHabitSchedule,validHabitSchedule,weekStart} from '../src/features/habits/domain/schedule.ts';

const timeContext={timezone:'UTC',dayStartHour:4};
// 2026-12-07 is a Monday; the habit starts on Wednesday 09, so its first week is partial.
const start='2026-12-09';

function weeklyStore(times:number,reminderTimes:string[]=[]) {
 const account=id(1),habitId=id(3),store=openTestStore(':memory:',account,id(2));
 store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:start+'T12:00:00Z',analyticsConsentAt:null,revision:'1'});
 store.enqueue({type:'habit.create',habitId,title:'Nadar',habitType:'binary',scheduleKind:'times_per_week',timesPerWeek:times,
  startDayKey:start,timeContext,iconKey:null,colorToken:null,sortOrder:0,reminderTimes},id(4),start+'T12:00:00Z');
 let key=10;
 const mark=(dayKey:string)=>store.enqueue({type:'habit.mark',habitId,dayKey,timeContext,observedUndoIds:[]},id(key++),dayKey+'T14:00:00Z');
 const unmark=(dayKey:string)=>store.enqueue({type:'habit.unmark',habitId,dayKey,timeContext},id(key++),dayKey+'T15:00:00Z');
 return {store,habitId,mark,unmark};
}

test('a weekly quota accepts only whole numbers from 1 to 6 and weeks start on Monday',()=>{
 for(const timesPerWeek of [1,3,6]) assert.equal(validHabitSchedule({scheduleKind:'times_per_week',timesPerWeek}),true);
 for(const timesPerWeek of [0,7,2.5,Number.NaN]) assert.equal(validHabitSchedule({scheduleKind:'times_per_week',timesPerWeek}),false);
 assert.equal(sameHabitSchedule({scheduleKind:'times_per_week',timesPerWeek:3},{scheduleKind:'times_per_week',timesPerWeek:3}),true);
 assert.equal(sameHabitSchedule({scheduleKind:'times_per_week',timesPerWeek:3},{scheduleKind:'times_per_week',timesPerWeek:2}),false);
 assert.deepEqual(['2026-12-07','2026-12-09','2026-12-13','2026-12-14'].map(weekStart),['2026-12-07','2026-12-07','2026-12-07','2026-12-14']);
});

test('the partial first week grants XP to the first N fulfilments; extras are accepted without XP and the row collapses',()=>{
 const {store,habitId,mark}=weeklyStore(3);
 try {
  for(const day of ['2026-12-09','2026-12-10']) {mark(day);assert.equal(store.presentation(day).todayXp,10);}
  assert.deepEqual(store.presentation('2026-12-10').habits[0]?.weekly,{done:2,quota:3,earnsXp:true});
  mark('2026-12-11');
  assert.deepEqual(store.presentation('2026-12-11').habits[0]?.weekly,{done:3,quota:3,earnsXp:true});
  // Q132: the habit stays in the Briefing every day; once met it is shown collapsed, still tappable.
  const saturday=store.presentation('2026-12-12');
  assert.equal(saturday.habits.length,1);
  assert.deepEqual(saturday.habits[0]?.weekly,{done:3,quota:3,earnsXp:false});
  mark('2026-12-12');
  assert.equal(store.presentation('2026-12-12').todayXp,0,'an extra fulfilment earns no XP');
  assert.deepEqual(store.presentation('2026-12-12').habits[0]?.weekly,{done:4,quota:3,earnsXp:false});
  assert.equal(store.presentation('2026-12-12').streaks.registeredToday,true,'an extra still counts as activity');
  // Q279: the partial first week is outside the weekly streak even though it reached the quota.
  assert.equal(store.presentation('2026-12-12').streaks.habits.get(habitId),0);
  assert.equal(store.presentation('2026-12-12').streaks.weeklyHabits.has(habitId),true);
  // A new week reopens the quota.
  assert.deepEqual(store.presentation('2026-12-14').habits[0]?.weekly,{done:0,quota:3,earnsXp:false});
 } finally {store.close();}
});

test('Q288: the weekly streak adds the open week once met and breaks only after a closed week below the quota',()=>{
 const weeks=(days:string[])=>({days:new Set(days),quota:()=>2});
 const full=['2026-12-14','2026-12-16','2026-12-21','2026-12-23'];
 assert.equal(currentWeeklyStreak('2026-12-16',start,weeks(full.slice(0,2))),1,'week of 14 met on Wednesday');
 assert.equal(currentWeeklyStreak('2026-12-22',start,weeks(full.slice(0,3))),1,'open week below quota does not break');
 assert.equal(currentWeeklyStreak('2026-12-23',start,weeks(full)),2);
 assert.equal(currentWeeklyStreak('2026-12-29',start,weeks(full.slice(0,3))),0,'closed week below quota breaks');
 assert.equal(currentWeeklyStreak('2026-12-10',start,weeks(['2026-12-09','2026-12-10'])),0,'partial first week not evaluated');
 assert.equal(currentWeeklyStreak('2026-12-16',start,{days:new Set(full.slice(0,2)),quota:day=>day>='2026-12-14'?2:0}),1);
});

test('reminders stop once the weekly quota is met and return on the next logical Monday',()=>{
 const {store,mark}=weeklyStore(2,['18:00']);
 try {
  mark('2026-12-09');
  const plan=(day:string)=>planNotifications(store.notificationPlan(new Date(day+'T12:00:00Z'),store.presentation(day)))
   .flatMap(notice=>notice.kind==='habit'?[notice.dayKey]:[]);
  assert.deepEqual(plan('2026-12-09').slice(0,2),['2026-12-10','2026-12-11'],'below the quota every day keeps its reminder');
  mark('2026-12-10');
  assert.equal(plan('2026-12-10')[0],'2026-12-14','Q287: silent until Monday after the quota');
 } finally {store.close();}
});

test('Q281: a weekly quota stays outside the Perfect day while daily habits decide it',()=>{
 const today='2026-12-15';
 const daily={habitId:'daily',startDayKey:start,days:new Set([today])};
 const weekly={habitId:'weekly',startDayKey:start,days:new Set<string>(),registeredDays:new Set<string>(),isDue:()=>false,
  weekly:{days:new Set<string>(),quota:()=>3}};
 assert.equal(evaluateRewards(today,[daily,weekly],[],[],new Set())[0].get('perfect_day'),today);
 assert.equal(evaluateRewards(today,[weekly],[],[],new Set())[0].has('perfect_day'),false,'a weekly quota alone is never a Perfect day');
});
