import assert from 'node:assert/strict';
import {test} from 'node:test';
import {currentStreak,planStreakProtections} from '../src/features/gamification/domain/streak.ts';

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
