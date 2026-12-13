import assert from 'node:assert/strict';
import {test} from 'node:test';
import {currentNegativeStreak,currentStreak,planStreakProtections,projectStreaks} from '../src/features/gamification/domain/streak.ts';

test('an open logical day preserves yesterday’s streak until it closes',()=>{
  const days=new Set(['2026-10-30','2026-10-31']);
  assert.equal(currentStreak('2026-11-01',days),2);
  assert.equal(currentStreak('2026-11-02',days),0);
  days.add('2026-11-01');
  assert.equal(currentStreak('2026-11-02',days),3);
});

test('two days per account can protect several series and the next calendar month gets its own quota',()=>{
  const activity=new Map([
    ['2026-10-27',new Set(['habit-a','habit-b','global'])],
    ['2026-10-31',new Set(['habit-a','habit-b','global'])],
  ]);
  assert.deepEqual([...planStreakProtections('2026-11-04',activity,new Set())].sort(),[
    '2026-10-28','2026-10-29','2026-11-01','2026-11-02',
  ]);
});

test('a partial correction retains the shared protection and a complete one can protect a later absence',()=>{
  const confirmed=new Set(['2026-10-28','2026-10-29']);
  const activity=new Map([['2026-10-27',new Set(['habit-a','habit-b','global'])]]);
  activity.set('2026-10-28',new Set(['habit-a','global']));
  assert.deepEqual(planStreakProtections('2026-10-31',activity,confirmed),confirmed);
  activity.set('2026-10-28',new Set(['habit-a','habit-b','global']));
  assert.deepEqual(planStreakProtections('2026-10-31',activity,confirmed),new Set(['2026-10-29','2026-10-30']));
  assert.deepEqual(planStreakProtections('2026-10-31',activity,confirmed,'2026-10-29'),confirmed);
});

test('years of history cannot extend a current streak past the 400 logical day window',()=>{
  const days=new Set(Array.from({length:402},(_,index)=>{
    const day=new Date(Date.UTC(2026,10,26-index));
    return day.toISOString().slice(0,10);
  }));
  assert.equal(currentStreak('2026-11-26',days,{days:400}),400);
  assert.equal(currentStreak('2026-11-26',days),402);
  assert.equal(currentStreak('2026-11-26',days,{firstDay:'2026-11-25'}),2);
  assert.equal(currentStreak('2026-11-26',days,{firstDay:'2026-11-27'}),0);
});

test('REQ-HAB-012: a negative series needs no record, counts the creation day once closed and only a relapse resets it',()=>{
  const none=new Set<string>(),start='2026-12-01',today='2026-12-08';
  assert.equal(currentNegativeStreak(start,start,none,none),0,'the creation day is still open');
  assert.equal(currentNegativeStreak('2026-12-02',start,none,none),1);
  assert.equal(currentNegativeStreak(today,start,none,none),7,'today without a record neither counts nor breaks');
  assert.equal(currentNegativeStreak(today,start,new Set([today]),none),8);
  assert.equal(currentNegativeStreak(today,start,none,new Set([today])),0);
  assert.equal(currentNegativeStreak(today,start,none,new Set(['2026-12-04'])),3,'a retroactive relapse counts from the next day');
  assert.equal(currentNegativeStreak('2026-12-04',start,none,none,true),4,'a frozen series ends on a closed day');
  assert.equal(currentNegativeStreak('2028-12-01',start,none,none),399,'the window of 400 logical days includes the open one');
});

test('REQ-GAM-010/011, Q319: a negative habit only feeds the global series with explicit records and never uses a protection',()=>{
  const today='2026-12-08',start='2026-12-01';
  const habit=(extra:{days?:string[];relapses?:string[]})=>({habitId:'negative',startDayKey:start,days:new Set(extra.days),
    registeredDays:new Set([...extra.days??[],...extra.relapses??[]]),negative:{relapses:new Set(extra.relapses)}});
  const silent=projectStreaks(today,[habit({})],[],new Set());
  assert.equal(silent.habits.get('negative'),7);
  assert.equal(silent.global,0);
  assert.equal(silent.registeredToday,false);
  assert.equal(silent.monthlyRemaining,2);
  const relapsed=projectStreaks(today,[habit({relapses:['2026-12-06','2026-12-07',today]})],[],new Set());
  assert.equal(relapsed.global,3);
  assert.equal(relapsed.registeredToday,true);
  assert.equal(relapsed.habits.get('negative'),0);
  // The gap after a resisted day belongs to the global series alone; the protection it uses never covers the relapse.
  const gap=projectStreaks(today,[habit({days:['2026-12-05'],relapses:['2026-12-07']})],[],new Set());
  assert.deepEqual([...gap.protectedDays],['2026-12-06']);
  assert.equal(gap.habits.get('negative'),0);
  // A device clock ahead can date the archiving tomorrow: today is still open, as on the server.
  const ahead=projectStreaks(today,[{...habit({}),frozenAt:'2026-12-09'}],[],new Set());
  assert.equal(ahead.habits.get('negative'),7);
});
