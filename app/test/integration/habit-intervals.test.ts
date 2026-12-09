import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {HttpIdentity} from '../../src/core/identity/http-identity.ts';
import {HttpSync,synchronize} from '../../src/core/sync/synchronize.ts';
import {openTestStore} from '../support/store.ts';

const origin=process.env.RITMO_TEST_API;
assert.ok(origin,'RITMO_TEST_API must point to the disposable integration server');
const id=()=>{const value=randomUUID();return value.slice(0,14)+'7'+value.slice(15);};
const context={timezone:'UTC',dayStartHour:4};
const start='2026-11-25',due='2026-11-28',rest='2026-11-29',acceptance='2026-11-30';
const at=(day:string)=>day+'T12:00:00Z';

test('interval rules, rest-day activity and the original XP survive offline restart and HTTP sync',async(t)=>{
 const deviceA=id(),deviceB=id(),habitId=id(),identity=new HttpIdentity(origin);
 const email=id()+'@example.test',password='fixture-password';
 const first=await identity.register(email,password,'Pessoa A',deviceA);
 const second=await identity.login(email,password,deviceB);
 const apiA=new HttpSync(origin,first.accountId,()=>first.accessToken,id);
 const apiB=new HttpSync(origin,second.accountId,()=>second.accessToken,id);
 const directory=mkdtempSync(join(tmpdir(),'ritmo-habit-intervals-'));
 const openA=()=>openTestStore(join(directory,'a.db'),first.accountId,deviceA);
 let a=openA();
 const b=openTestStore(join(directory,'b.db'),first.accountId,deviceB);
 t.after(()=>{a.close();b.close();rmSync(directory,{recursive:true,force:true});});
 const syncBoth=async()=>{await synchronize(a,apiA);await synchronize(b,apiB);};
 const mark=(dayKey:string,observedUndoIds:string[]=[])=>({
  type:'habit.mark' as const,habitId,dayKey,timeContext:context,observedUndoIds,
 });
 const grants=async()=>{
  const snapshot=await apiB.snapshot();
  const page=await apiB.page(snapshot.snapshotId,snapshot.firstPageCursor);
  assert.equal(page.complete,true);
  return page.entities.flatMap(entity=>entity.kind==='xpGrant'&&entity.value.module==='habits'?[entity.value]:[]);
 };

 // The server profile reaches both devices first, as after a login.
 await syncBoth();
 a.enqueue({type:'profile.setOnboarding',timeContext:context,completed:true,analyticsConsent:false},id(),at(start));
 a.enqueue({type:'habit.create',habitId,title:'Caminhar',habitType:'binary',scheduleKind:'interval',intervalDays:3,
  startDayKey:start,timeContext:context,iconKey:null,colorToken:null,sortOrder:0,reminderTimes:['18:00']},id(),at(start));
 a.enqueue(mark(due),id(),at(due));
 a.enqueue(mark(rest),id(),at(rest));
 a.close();a=openA();
 assert.equal(a.presentation(due).habits[0]?.done,true);
 assert.equal(a.presentation(due).todayXp,10);
 assert.equal(a.presentation(rest).habits.length,0);
 assert.equal(a.presentation(rest).todayXp,0);
 assert.equal(a.presentation(rest).streaks.registeredToday,true);
 assert.equal(a.presentation(rest).streaks.habits.get(habitId),1);
 await syncBoth();
 assert.equal(b.presentation(due).habits[0]?.done,true);
 assert.equal(b.presentation(rest).streaks.registeredToday,true);
 const original=await grants();
 assert.equal(original.length,1);
 assert.equal(original[0]?.dayKey,due);

 a.enqueue({type:'habit.proposeRule',habitId,schedule:{scheduleKind:'interval',intervalDays:4}},id(),at(acceptance));
 a.close();a=openA();
 assert.equal(a.presentation(acceptance).managementHabits[0]?.scheduleProposal?.schedule.scheduleKind,'interval');
 assert.equal(a.presentation('2026-12-04').habits.length,1);
 await syncBoth();
 for(const client of [a,b]) {
  const next=client.presentation(acceptance).managementHabits[0]?.nextSchedule;
  assert.deepEqual(next?.schedule,{scheduleKind:'interval',intervalDays:4});
  assert.equal(next?.effectiveDayKey,'2026-12-01');
  assert.equal(client.presentation(due).habits[0]?.done,true);
  assert.equal(client.presentation(rest).habits.length,0);
  assert.equal(client.presentation('2026-12-01').habits.length,1);
  assert.equal(client.presentation('2026-12-04').habits.length,0);
  assert.equal(client.presentation('2026-12-05').habits.length,1);
 }

 const undo=id();
 b.enqueue({type:'habit.unmark',habitId,dayKey:due,timeContext:context},undo,at(acceptance));
 await synchronize(b,apiB);await synchronize(a,apiA);
 assert.equal(a.presentation(due).habits[0]?.done,false);
 a.enqueue(mark(due,a.observedUndoIds(habitId,due)),id(),at(acceptance));
 await syncBoth();
 assert.equal(b.presentation(due).habits[0]?.done,true);
 const restored=await grants();
 assert.equal(restored.length,1);
 assert.equal(restored[0]?.grantId,original[0]?.grantId);
 assert.equal(restored[0]?.dayKey,due);
 assert.equal(restored[0]?.active,true);
});
