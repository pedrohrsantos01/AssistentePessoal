import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openTestStore} from './support/store.ts';
import {id} from './support/scheduler.ts';
import {planNotifications} from '../src/core/notifications/plan.ts';
import {shiftDayKey} from '../src/features/gamification/domain/streak.ts';

const timeContext={timezone:'UTC',dayStartHour:4};
const today='2026-12-09',start=shiftDayKey(today,-5);

const habit=(habitId:string,revision:string,extra:{seriesStartDayKey?:string}={})=>({habitId,title:'Ler',habitType:'binary' as const,
 scheduleKind:'daily' as const,startDayKey:start,creationTimeContext:timeContext,iconKey:null,colorToken:null,sortOrder:0,reminderTimes:['18:00'],
 createdAt:start+'T12:00:00.000Z',updatedAt:start+'T12:00:00.000Z',deletedAt:null,revision,...extra});

function archivedStore() {
 const account=id(1),habitId=id(3),store=openTestStore(':memory:',account,id(2));
 store.seedProfile({accountId:account,displayName:'Pessoa',timeContext,plan:'free',onboardedAt:start+'T12:00:00Z',analyticsConsentAt:null,revision:'1'});
 // The habit is already confirmed by the server, as it is when someone archives or reactivates it.
 store.applyPull({changes:[{revision:'2',operationResults:[],entities:[{kind:'habit',value:habit(habitId,'2')}]}],
  nextCursor:'fixture',hasMore:false,highWaterRevision:'2',serverTime:start+'T12:00:00Z'});
 let key=10;
 for(let offset=-5;offset<=-2;offset++) {
  const dayKey=shiftDayKey(today,offset);
  store.enqueue({type:'habit.mark',habitId,dayKey,timeContext,observedUndoIds:[]},id(key++),dayKey+'T14:00:00Z');
 }
 return {store,habitId,next:()=>id(key++)};
}

test('Q134: an archived habit leaves the Briefing and its reminders, stays in management and freezes its series',()=>{
 const {store,habitId,next}=archivedStore();
 try {
  assert.equal(store.presentation(shiftDayKey(today,-2)).streaks.habits.get(habitId),4);
  store.enqueue({type:'habit.patchMetadata',habitId,patch:{archivedAt:shiftDayKey(today,-1)+'T12:00:00Z'}},next(),shiftDayKey(today,-1)+'T12:00:00Z');
  const view=store.presentation(today);
  assert.equal(view.habits.length,0);
  assert.equal(view.managementHabits[0]?.archived,true);
  assert.equal(planNotifications(store.notificationPlan(new Date(today+'T12:00:00Z'),view)).filter(notice=>notice.kind==='habit').length,0);
  // The series is frozen on the day before archiving, however long it stays archived, and no protection is used.
  assert.equal(view.streaks.habits.get(habitId),4);
  assert.equal(store.presentation(shiftDayKey(today,20)).streaks.habits.get(habitId),4);
  const detail=store.habitDetail(habitId,today)!;
  assert.equal(detail.archived,true);
  assert.equal(detail.cells.find(cell=>cell.dayKey===shiftDayKey(today,-3))?.state,'done','the history stays readable');
 } finally {store.close();}
});

test('Q301/Q302: a reactivation starts a new series on its day; the server dates it and the old record stays',()=>{
 const {store,habitId,next}=archivedStore();
 try {
  store.enqueue({type:'habit.patchMetadata',habitId,patch:{archivedAt:shiftDayKey(today,-1)+'T12:00:00Z'}},next(),shiftDayKey(today,-1)+'T12:00:00Z');
  store.enqueue({type:'habit.patchMetadata',habitId,patch:{archivedAt:null}},next(),today+'T12:00:00Z');
  let view=store.presentation(today);
  assert.equal(view.habits.length,1,'back in the Briefing');
  assert.equal(view.managementHabits[0]?.archived,undefined);
  assert.equal(view.streaks.habits.get(habitId),0,'offline, the new series starts on the presentation day');
  assert.equal(store.habitDetail(habitId,today)?.retroFrom,today);
  store.enqueue({type:'habit.mark',habitId,dayKey:today,timeContext,observedUndoIds:[]},next(),today+'T14:00:00Z');
  assert.equal(store.presentation(today).streaks.habits.get(habitId),1);
  // The server dates the restart; days before it never join the new series.
  store.applyPull({changes:[{revision:'50',operationResults:[],entities:[
   {kind:'habit',value:habit(habitId,'50',{seriesStartDayKey:shiftDayKey(today,-1)})},
   {kind:'habitStreak',value:{habitId,longestStreak:4,revision:'50'}}]}],nextCursor:'fixture',hasMore:false,highWaterRevision:'50',serverTime:today+'T12:00:00Z'});
  view=store.presentation(today);
  assert.equal(view.streaks.habits.get(habitId),1);
  assert.equal(store.habitDetail(habitId,today)?.retroFrom,shiftDayKey(today,-1));
  assert.equal(store.habitDetail(habitId,today)?.record,4);
 } finally {store.close();}
});

test('Q301: the detail treats the archived period and the gap before the new series as not due, never missed',()=>{
 const {store,habitId,next}=archivedStore();
 try {
  store.enqueue({type:'habit.patchMetadata',habitId,patch:{archivedAt:shiftDayKey(today,-1)+'T12:00:00Z'}},next(),shiftDayKey(today,-1)+'T12:00:00Z');
  let detail=store.habitDetail(habitId,today)!;
  assert.deepEqual(detail.lastDays.slice(-3).map(day=>day.state),['done','rest','rest']);
  assert.deepEqual(detail.rate,{done:4,total:4,unit:'days'});
  // Reactivated two days later: the days since the last fulfilment stay out of the rate and the grid.
  const later=shiftDayKey(today,2);
  store.enqueue({type:'habit.patchMetadata',habitId,patch:{archivedAt:null}},next(),later+'T12:00:00Z');
  detail=store.habitDetail(habitId,later)!;
  assert.deepEqual(detail.lastDays.slice(-4).map(day=>day.state),['rest','rest','rest','open']);
  assert.deepEqual(detail.rate,{done:4,total:4,unit:'days'});
 } finally {store.close();}
});
