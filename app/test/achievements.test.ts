import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateRewards} from '../src/features/gamification/achievements.ts';
import {shiftDayKey} from '../src/features/gamification/domain/streak.ts';

const days=['2026-11-01','2026-11-02','2026-11-03','2026-11-05','2026-11-06','2026-11-07','2026-11-08'] as const;

test('historical and distinct-day rewards use eligible registrations and bridge a protected gap without counting it',()=>{
 const [catalog,milestones]=evaluateRewards('2026-11-27',[
  {habitId:'habit-a',startDayKey:days[0],days:new Set(days)},
  {habitId:'habit-b',startDayKey:days[0],days:new Set<string>()},
 ],[],[],new Set(['2026-11-04']));
 assert.deepEqual([...catalog.entries()],[['first_week','2026-11-08'],['streak_7','2026-11-08']]);
 assert.deepEqual(milestones,[{habitId:'habit-a',days:7,amount:50,day:'2026-11-08'}]);
});

test('a perfect day requires at least one due habit and all due habits, without using protection as a completion',()=>{
 const today='2026-11-08';
 assert.equal(evaluateRewards(today,[],[today],[],new Set())[0].has('perfect_day'),false);
 assert.equal(evaluateRewards(today,[{habitId:'a',startDayKey:today,days:new Set([today])},
  {habitId:'b',startDayKey:'2026-11-09',days:new Set<string>()}],[],[],new Set())[0].get('perfect_day'),today);
});

test('task rewards count known valid principal tasks without requiring a proved logical day',()=>{
 const today='2026-11-08';
 assert.equal(evaluateRewards(today,[],[],Array<null>(99).fill(null),new Set())[0].has('tasks_100'),false);
 assert.equal(evaluateRewards(today,[],[],Array<null>(100).fill(null),new Set())[0].get('tasks_100'),today);
});

test('a quantitative habit counts once per logical day for the catalog even below its target',()=>{
 const start='2026-08-01',today=shiftDayKey(start,99);
 const binary={habitId:'binary',startDayKey:start,days:new Set(Array.from({length:99},(_,i)=>shiftDayKey(start,i)))};
 const quantitative={habitId:'quantitative',startDayKey:start,days:new Set<string>(),registeredDays:new Set([today,today])};
 const [catalog,milestones]=evaluateRewards(today,[binary,quantitative],[],[],new Set());
 assert.equal(catalog.get('habits_100'),today);
 assert.equal(catalog.has('perfect_day'),false);
 assert.equal(milestones.some(item=>item.habitId==='quantitative'),false);
 const afterReversal={...quantitative,registeredDays:new Set<string>()};
 assert.equal(evaluateRewards(today,[binary,afterReversal],[],[],new Set())[0].has('habits_100'),false);
});

test('the daily habit and global streak recognize every catalog threshold at its original day',()=>{
 const start='2025-11-01';
 const days=Array.from({length:365},(_,index)=>shiftDayKey(start,index));
 const [catalog,milestones]=evaluateRewards('2026-11-08',[{habitId:'a',startDayKey:start,days:new Set(days)}],
  [],Array<string>(500).fill('2026-11-01'),new Set());
 assert.equal(catalog.get('active_days_30'),days[29]);
 assert.equal(catalog.get('streak_100'),days[99]);
 assert.equal(catalog.get('habits_100'),days[99]);
 assert.equal(catalog.get('tasks_500'),'2026-11-01');
 assert.deepEqual(milestones.map(({days,amount})=>[days,amount]),[[7,50],[30,200],[100,500],[365,2000]]);
});

test('REQ-HAB-012/Q282/Q319: a negative habit earns its milestones in silence, but a perfect day needs the explicit resisted',()=>{
 const start='2026-12-01',today='2026-12-08';
 const negative=(days:string[],relapses:string[],extra={})=>({habitId:'negative',startDayKey:start,days:new Set(days),
  registeredDays:new Set([...days,...relapses]),negative:{relapses:new Set(relapses)},...extra});
 const other={habitId:'walk',startDayKey:today,days:new Set([today])};
 const evaluate=(habit:ReturnType<typeof negative>)=>evaluateRewards(today,[habit,other],[],[],new Set());
 const [silent,milestones]=evaluate(negative([],[]));
 assert.deepEqual(milestones,[{habitId:'negative',days:7,amount:50,day:'2026-12-07'}]);
 assert.equal(silent.has('perfect_day'),false);
 assert.equal(silent.has('first_week'),false,'silence is not a registration');
 assert.equal(evaluate(negative([],[today]))[0].has('perfect_day'),false);
 assert.equal(evaluate(negative([today],[]))[0].get('perfect_day'),today);
 assert.deepEqual(evaluate(negative([],['2026-12-04']))[1],[]);
 // Q134: the archiving day freezes the series before the seventh day.
 assert.deepEqual(evaluate(negative([],[],{frozenAt:'2026-12-07'}))[1],[]);
 const relapses=Array.from({length:7},(_,index)=>shiftDayKey(start,index+1));
 assert.equal(evaluate(negative([],relapses))[0].get('first_week'),today,'an explicit relapse is a registration');
});
