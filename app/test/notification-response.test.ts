import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import SQLite from 'better-sqlite3';
import {openTestStore} from './support/store.ts';
import {id,command,day} from './support/scheduler.ts';
import {applyHabitAction,habitActionData} from '../src/core/notifications/response.ts';

// Spike REQ-HAB-008b (Q246/Q257/Q256): the notification action writes the same local intent as the card, offline.
const account=id(1),device=id(2),habit=command.habitId;
// 2026-09-25 13:00 UTC is 10:00 in São Paulo: logical day 2026-09-25 (start 04:00).
const now=new Date('2026-09-25T13:00:00Z');
function setup() {
  const directory=mkdtempSync(join(tmpdir(),'ritmo-notification-')),path=join(directory,'account.db');
  const store=openTestStore(path,account,device);
  store.seedProfile({accountId:account,displayName:'Spike',timeContext:command.timeContext,plan:'free',onboardedAt:'2026-09-18T13:00:00Z',analyticsConsentAt:null,revision:'1'});
  store.enqueue({...command,startDayKey:'2026-09-18'},id(10),'2026-09-18T13:00:00Z');
  let sequence=100;
  return {store,path,next:()=>id(++sequence),close(){store.close();rmSync(directory,{recursive:true,force:true});}};
}
const data=(dayKey:string,accountId=account)=>({kind:'habit.mark' as const,accountId,habitId:habit,dayKey});

test('the action records the reminded day as one durable intent and its projection, offline',()=>{
  const s=setup();
  try {
    const before=s.store.operations().length;
    assert.equal(applyHabitAction(s.store,data(day),now,s.next),'recorded');
    const operations=s.store.operations();
    assert.equal(operations.length,before+1);
    const mark=operations.at(-1)!;
    assert.equal(mark.command.type,'habit.mark');
    assert.deepEqual(mark.command.type==='habit.mark'?[mark.command.habitId,mark.command.dayKey]:[],[habit,day]);
    assert.equal(mark.command.type==='habit.mark'&&mark.command.source,'notification');
    assert.equal(mark.occurredAt,now.toISOString());
    assert.equal(s.store.view(day).habits[0]?.done,true);
    assert.equal(s.store.view(day).totalXp,10);
  } finally {s.close();}
});

test('repeating the same response, or reopening the store, never records a second fulfilment',()=>{
  const s=setup();
  try {
    assert.equal(applyHabitAction(s.store,data(day),now,s.next),'recorded');
    const count=s.store.operations().length;
    assert.equal(applyHabitAction(s.store,data(day),now,s.next),'already_done');
    s.store.close();
    const reopened=openTestStore(s.path,account,device);
    try {
      assert.equal(applyHabitAction(reopened,data(day),now,s.next),'already_done');
      assert.equal(reopened.operations().length,count);
      assert.equal(reopened.view(day).totalXp,10);
    } finally {reopened.close();}
  } finally {rmSync(join(s.path,'..'),{recursive:true,force:true});}
});

test('the intent and its projection commit together: a failed projection leaves no intent behind',()=>{
  const s=setup();let fault:SQLite.Database|undefined;
  try {
    fault=new SQLite(s.path);
    fault.exec("CREATE TRIGGER fail_projection BEFORE INSERT ON projected_views BEGIN SELECT RAISE(ABORT,'test_failure'); END");
    const before=s.store.operations();
    assert.throws(()=>applyHabitAction(s.store,data(day),now,s.next));
    assert.deepEqual(s.store.operations(),before);
    assert.equal(s.store.view(day).habits[0]?.done,false);
  } finally {fault?.close();s.close();}
});

test('a past reminded day inside the 7-day window is recorded on that day, not on today (Q257)',()=>{
  const s=setup();
  try {
    assert.equal(applyHabitAction(s.store,data('2026-09-18'),now,s.next),'recorded');
    assert.equal(s.store.view('2026-09-18').habits[0]?.done,true);
    assert.equal(s.store.view(day).habits[0]?.done,false);
  } finally {s.close();}
});

test('outside the window, from another account, or for an absent habit, the action records nothing (Q256/Q257)',()=>{
  const s=setup();
  try {
    const before=s.store.operations();
    assert.equal(applyHabitAction(s.store,data('2026-09-17'),now,s.next),'out_of_window');
    assert.equal(applyHabitAction(s.store,data('2026-09-26'),now,s.next),'out_of_window');
    assert.equal(applyHabitAction(s.store,data(day,id(99)),now,s.next),'other_account');
    assert.equal(applyHabitAction(s.store,{...data(day),habitId:id(98)},now,s.next),'unavailable');
    s.store.enqueue({type:'habit.delete',habitId:habit},id(11),now.toISOString());
    const afterDelete=s.store.operations();
    assert.equal(applyHabitAction(s.store,data(day),now,s.next),'unavailable');
    assert.deepEqual(s.store.operations(),afterDelete);
    assert.equal(before.length+1,afterDelete.length);
  } finally {s.close();}
});

test('notification data is parsed strictly; anything else is not a habit action',()=>{
  assert.deepEqual(habitActionData({kind:'habit.mark',accountId:account,habitId:habit,dayKey:day,extra:1}),data(day));
  assert.equal(habitActionData({kind:'habit.mark',accountId:account,habitId:habit,dayKey:'25/09/2026'}),null);
  assert.equal(habitActionData({kind:'habit.mark',accountId:account,habitId:habit,dayKey:'2026-02-31'}),null);
  assert.equal(habitActionData({kind:'task.complete',accountId:account,habitId:habit,dayKey:day}),null);
  assert.equal(habitActionData(null),null);
  assert.equal(habitActionData('habit.mark'),null);
});
