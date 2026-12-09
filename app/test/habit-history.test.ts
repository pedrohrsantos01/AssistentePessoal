import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openTestStore} from './support/store.ts';
import {id} from './support/scheduler.ts';
import {complianceRate,habitDayState,heatmapCells,heatmapStart,monthTotals,type HabitHistoryInput} from '../src/features/habits/domain/history.ts';
import type {HabitScheduleVersion} from '../src/features/habits/domain/schedule.ts';

const timeContext={timezone:'UTC',dayStartHour:4};
// 2026-12-09 is a Wednesday.
const today='2026-12-09';
const weekdays=(days:number[],effectiveDayKey='2026-11-01'):HabitScheduleVersion[]=>[{effectiveDayKey,revision:'1',schedule:{scheduleKind:'weekdays',weekdays:days}}];

test('each day of the heatmap distinguishes fulfilment, a missed due day, a day off, a record on it and partial quantities',()=>{
 const input:HabitHistoryInput={today,startDayKey:'2026-12-01',fulfilled:new Set(['2026-12-02','2026-12-06']),registered:new Set(['2026-12-04']),
  versions:weekdays([1,2,3,4,5])};
 const states=Object.fromEntries(['2026-11-30','2026-12-01','2026-12-02','2026-12-04','2026-12-05','2026-12-06','2026-12-09','2026-12-10']
  .map(day=>[day,habitDayState(input,day)]));
 assert.deepEqual(states,{'2026-11-30':'outside','2026-12-01':'missed','2026-12-02':'done','2026-12-04':'partial','2026-12-05':'rest',
  '2026-12-06':'restDone','2026-12-09':'open','2026-12-10':'outside'});
 // Q132: under a weekly quota a day without a record is neither missed nor a day off.
 const weekly:HabitHistoryInput={today,startDayKey:'2026-12-01',fulfilled:new Set(['2026-12-02']),
  versions:[{effectiveDayKey:'2026-12-01',revision:'1',schedule:{scheduleKind:'times_per_week',timesPerWeek:2}}]};
 assert.equal(habitDayState(weekly,'2026-12-03'),'none');
 assert.equal(habitDayState(weekly,'2026-12-02'),'done');
});

test('Q294: the grid covers 53 Monday-first weeks ending in the current week, with monthly totals for its description',()=>{
 const input:HabitHistoryInput={today,startDayKey:'2026-11-20',fulfilled:new Set(['2026-11-20','2026-12-01','2026-12-08'])};
 const cells=heatmapCells(input);
 assert.equal(cells.length,53*7);
 assert.equal(cells[0]?.dayKey,heatmapStart(today));
 assert.equal(new Date(cells[0]!.dayKey+'T00:00:00Z').getUTCDay(),1);
 assert.equal(cells.at(-1)?.dayKey,'2026-12-13');
 assert.deepEqual(monthTotals(input),[{month:'2026-11',done:1},{month:'2026-12',done:2}]);
});

test('Q291/Q292: the rate uses due days, or complete weeks that met the quota, and counts the open period only once fulfilled',()=>{
 const daily:HabitHistoryInput={today,startDayKey:'2026-12-01',fulfilled:new Set(['2026-12-01','2026-12-02','2026-12-03']),versions:weekdays([1,2,3,4,5])};
 // Due Mon–Fri from 01 to 08 (6 days) plus today still open: 3 of 6.
 assert.deepEqual(complianceRate(daily),{done:3,total:6,unit:'days'});
 assert.deepEqual(complianceRate({...daily,fulfilled:new Set([...daily.fulfilled,today])}),{done:4,total:7,unit:'days'});
 const versions:HabitScheduleVersion[]=[{effectiveDayKey:'2026-11-18',revision:'1',schedule:{scheduleKind:'times_per_week',timesPerWeek:2}}];
 // Created on Wednesday 18: weeks of 23 and 30 are complete; 23 met the quota, 30 did not; the open week of 07 already met it.
 const weekly:HabitHistoryInput={today,startDayKey:'2026-11-18',versions,
  fulfilled:new Set(['2026-11-18','2026-11-19','2026-11-23','2026-11-25','2026-12-01','2026-12-07','2026-12-08'])};
 assert.deepEqual(complianceRate(weekly),{done:2,total:3,unit:'weeks'});
 assert.deepEqual(complianceRate({...weekly,fulfilled:new Set([...weekly.fulfilled].filter(day=>day!=='2026-12-08'))}),{done:1,total:2,unit:'weeks'});
});

test('Q301: the archived period and the gap before a new series are not due, so they are never missed',()=>{
 // Daily from 01, archived on the logical day 04 and still archived today.
 const archived:HabitHistoryInput={today,startDayKey:'2026-12-01',fulfilled:new Set(['2026-12-01','2026-12-02','2026-12-03']),archivedFrom:'2026-12-04'};
 assert.deepEqual(['2026-12-03','2026-12-04','2026-12-08',today].map(day=>habitDayState(archived,day)),['done','rest','rest','rest']);
 assert.deepEqual(complianceRate(archived),{done:3,total:3,unit:'days'});
 // Reactivated on 07: 02 stays missed in the old series; 04–06 lie between its last fulfilment and the new series.
 const reactivated:HabitHistoryInput={today,startDayKey:'2026-12-01',fulfilled:new Set(['2026-12-01','2026-12-03','2026-12-08']),seriesStartDayKey:'2026-12-07'};
 assert.deepEqual(['2026-12-02','2026-12-04','2026-12-06','2026-12-07','2026-12-08',today].map(day=>habitDayState(reactivated,day)),
  ['missed','rest','rest','missed','done','open']);
 assert.deepEqual(complianceRate(reactivated),{done:3,total:5,unit:'days'});
 assert.ok(heatmapCells(reactivated).every(({dayKey,state})=>dayKey<'2026-12-04'||dayKey>='2026-12-07'||state==='rest'));
 assert.deepEqual(monthTotals(reactivated).at(-1),{month:'2026-12',done:3});
 // Weekly: a week cut by the archive or by the gap counts only once met, like the open week.
 const versions:HabitScheduleVersion[]=[{effectiveDayKey:'2026-11-16',revision:'1',schedule:{scheduleKind:'times_per_week',timesPerWeek:2}}];
 const weeks=new Set(['2026-11-16','2026-11-17','2026-11-23','2026-11-24','2026-11-30']);
 assert.deepEqual(complianceRate({today,startDayKey:'2026-11-16',versions,fulfilled:weeks,archivedFrom:'2026-12-01'}),{done:2,total:2,unit:'weeks'});
 assert.deepEqual(complianceRate({today,startDayKey:'2026-11-16',versions,fulfilled:new Set([...weeks,'2026-12-07','2026-12-08']),seriesStartDayKey:'2026-12-03'}),
  {done:3,total:3,unit:'weeks'});
});

test('REQ-HAB-006: the store exposes the last 7 days and the server record of a habit, retroactive marks included',()=>{
 const account=id(1),habitId=id(3),store=openTestStore(':memory:',account,id(2));
 try {
  store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:'2026-11-30T12:00:00Z',analyticsConsentAt:null,revision:'1'});
  store.enqueue({type:'habit.create',habitId,title:'Ler',habitType:'binary',scheduleKind:'daily',startDayKey:'2026-11-30',timeContext,
   iconKey:null,colorToken:null,sortOrder:0,reminderTimes:[]},id(4),'2026-11-30T12:00:00Z');
  store.enqueue({type:'habit.mark',habitId,dayKey:'2026-12-05',timeContext,observedUndoIds:[]},id(5),today+'T12:00:00Z');
  const detail=store.habitDetail(habitId,today)!;
  assert.deepEqual(detail.lastDays.map(day=>day.dayKey),['2026-12-03','2026-12-04','2026-12-05','2026-12-06','2026-12-07','2026-12-08',today]);
  assert.equal(detail.lastDays.find(day=>day.dayKey==='2026-12-05')?.state,'done');
  assert.equal(detail.lastDays.find(day=>day.dayKey==='2026-12-04')?.state,'missed');
  assert.equal(detail.record,0);
  assert.equal(store.presentation('2026-12-05').todayXp,10,'a retroactive record earns XP on its own day');
  store.applyPull({changes:[{revision:'9',operationResults:[],entities:[{kind:'habitStreak',value:{habitId,longestStreak:4,revision:'9'}}]}],
   nextCursor:'fixture',hasMore:false,highWaterRevision:'9',serverTime:today+'T12:00:00Z'});
  assert.equal(store.habitDetail(habitId,today)?.record,4);
  assert.equal(store.habitDetail(id(99),today),null);
 } finally {store.close();}
});
