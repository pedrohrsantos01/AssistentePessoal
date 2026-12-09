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
// 2026-12-07 is a Monday; the server clock of RuntimeTests is Thursday 2026-12-10.
const monday='2026-12-07',tuesday='2026-12-08',wednesday='2026-12-09',thursday='2026-12-10';
const at=(day:string)=>day+'T12:00:00Z';

test('a weekly quota converges across two devices in server acceptance order, with reserved slots and offline restart',async(t)=>{
 const deviceA=id(),deviceB=id(),habitId=id(),identity=new HttpIdentity(origin);
 const email=id()+'@example.test',password='fixture-password';
 const first=await identity.register(email,password,'Pessoa A',deviceA);
 const second=await identity.login(email,password,deviceB);
 const apiA=new HttpSync(origin,first.accountId,()=>first.accessToken,id);
 const apiB=new HttpSync(origin,second.accountId,()=>second.accessToken,id);
 const directory=mkdtempSync(join(tmpdir(),'ritmo-habit-weekly-'));
 const openA=()=>openTestStore(join(directory,'a.db'),first.accountId,deviceA);
 let a=openA();
 const b=openTestStore(join(directory,'b.db'),first.accountId,deviceB);
 t.after(()=>{a.close();b.close();rmSync(directory,{recursive:true,force:true});});
 const mark=(dayKey:string,observedUndoIds:string[]=[])=>({type:'habit.mark' as const,habitId,dayKey,timeContext:context,observedUndoIds});
 const habitXp=async()=>{
  const snapshot=await apiB.snapshot();
  const page=await apiB.page(snapshot.snapshotId,snapshot.firstPageCursor);
  assert.equal(page.complete,true);
  const days=new Map(page.entities.flatMap(entity=>entity.kind==='habitDay'?[[entity.value.habitDayId,entity.value.dayKey] as const]:[]));
  return {
   grants:page.entities.flatMap(entity=>entity.kind==='xpGrant'&&entity.value.module==='habits'?[{...entity.value,day:days.get(entity.value.habitDayId)}]:[]),
   denied:page.entities.flatMap(entity=>entity.kind==='xpDecision'&&entity.value.outcome==='limit_reached'&&entity.value.habitDayId?[days.get(entity.value.habitDayId)]:[]).sort(),
  };
 };

 // The server profile reaches both devices first, as after a login.
 await synchronize(a,apiA);await synchronize(b,apiB);
 a.enqueue({type:'profile.setOnboarding',timeContext:context,completed:true,analyticsConsent:false},id(),at(monday));
 a.enqueue({type:'habit.create',habitId,title:'Nadar',habitType:'binary',scheduleKind:'times_per_week',timesPerWeek:2,
  startDayKey:monday,timeContext:context,iconKey:null,colorToken:null,sortOrder:0,reminderTimes:[]},id(),at(monday));
 a.enqueue(mark(tuesday),id(),at(thursday));
 a.close();a=openA();
 assert.deepEqual(a.presentation(tuesday).habits[0]?.weekly,{done:1,quota:2,earnsXp:true});
 assert.equal(a.presentation(tuesday).todayXp,10);
 await synchronize(a,apiA);await synchronize(b,apiB);

 // Device B takes the second slot first; device A's offline mark is accepted later and becomes an extra.
 b.enqueue(mark(wednesday),id(),at(thursday));
 a.enqueue(mark(thursday),id(),at(thursday));
 assert.equal(a.presentation(thursday).todayXp,10,'offline, A only knows one used slot');
 await synchronize(b,apiB);await synchronize(a,apiA);await synchronize(b,apiB);
 for(const client of [a,b]) {
  assert.equal(client.presentation(thursday).todayXp,0,'Q280: the slot goes to the first fulfilment accepted');
  assert.equal(client.presentation(wednesday).todayXp,10);
  assert.deepEqual(client.presentation(thursday).habits[0]?.weekly,{done:3,quota:2,earnsXp:false});
 }

 // A retroactive Monday received after the others does not move any grant.
 b.enqueue(mark(monday),id(),at(thursday));
 await synchronize(b,apiB);await synchronize(a,apiA);
 let xp=await habitXp();
 assert.deepEqual(xp.grants.filter(grant=>grant.active).map(grant=>grant.day).sort(),[tuesday,wednesday]);
 assert.deepEqual(xp.denied,[monday,thursday]);
 const original=xp.grants.find(grant=>grant.day===tuesday);

 // Q284: undoing Tuesday reverses only its grant and keeps the slot; redoing it restores the same grant.
 const undo=id();
 b.enqueue({type:'habit.unmark',habitId,dayKey:tuesday,timeContext:context},undo,at(thursday));
 await synchronize(b,apiB);await synchronize(a,apiA);
 assert.equal(a.presentation(tuesday).habits[0]?.done,false);
 assert.equal(a.presentation(thursday).todayXp,0,'the reserved slot is not handed to an extra');
 a.enqueue(mark(tuesday,a.observedUndoIds(habitId,tuesday)),id(),at(thursday));
 await synchronize(a,apiA);await synchronize(b,apiB);
 xp=await habitXp();
 const restored=xp.grants.find(grant=>grant.day===tuesday);
 assert.equal(restored?.grantId,original?.grantId);
 assert.equal(restored?.active,true);
 assert.equal(xp.grants.filter(grant=>grant.active).length,2);
 assert.equal(b.presentation(tuesday).todayXp,10);
 // Q135/Q295: the server record arrives through sync, in weeks; the week of Monday 07 already met the quota.
 assert.equal(b.habitDetail(habitId,thursday)?.record,1);
});
