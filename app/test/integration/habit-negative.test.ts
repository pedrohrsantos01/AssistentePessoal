import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {HttpIdentity} from '../../src/core/identity/http-identity.ts';
import {HttpSync,synchronize} from '../../src/core/sync/synchronize.ts';
import type {NegativeStatus} from '../../src/core/sync/protocol.ts';
import {openTestStore} from '../support/store.ts';

const origin=process.env.RITMO_TEST_API;
assert.ok(origin,'RITMO_TEST_API must point to the disposable integration server');
const id=()=>{const value=randomUUID();return value.slice(0,14)+'7'+value.slice(15);};
const context={timezone:'UTC',dayStartHour:4};
const yesterday='2026-12-09',today='2026-12-10',start='2026-12-07';
const at=(day:string)=>day+'T12:00:00Z';

test('REQ-HAB-012: the answers of a negative habit converge across two devices and keep the XP already earned',async(t)=>{
 const deviceA=id(),deviceB=id(),habitId=id(),identity=new HttpIdentity(origin);
 const email=id()+'@example.test',password='fixture-password';
 const first=await identity.register(email,password,'Pessoa A',deviceA);
 const second=await identity.login(email,password,deviceB);
 const apiA=new HttpSync(origin,first.accountId,()=>first.accessToken,id);
 const apiB=new HttpSync(origin,second.accountId,()=>second.accessToken,id);
 const directory=mkdtempSync(join(tmpdir(),'ritmo-habit-negative-'));
 const openA=()=>openTestStore(join(directory,'a.db'),first.accountId,deviceA);
 let a=openA();
 const b=openTestStore(join(directory,'b.db'),first.accountId,deviceB);
 t.after(()=>{a.close();b.close();rmSync(directory,{recursive:true,force:true});});
 const record=(dayKey:string,status:NegativeStatus)=>({type:'habit.recordNegative' as const,habitId,dayKey,status,timeContext:context});
 const view=(client:typeof a)=>{const shown=client.presentation(today);return {status:shown.habits[0]?.negative?.status,xp:shown.totalXp,streak:shown.streaks.habits.get(habitId),global:shown.streaks.global};};

 await synchronize(a,apiA);await synchronize(b,apiB);
 a.enqueue({type:'profile.setOnboarding',timeContext:context,completed:true,analyticsConsent:false},id(),at(start));
 a.enqueue({type:'habit.create',habitId,title:'Fumar',habitType:'negative',scheduleKind:'daily',startDayKey:start,timeContext:context,
  iconKey:null,colorToken:null,sortOrder:0,reminderTimes:['20:00']},id(),at(start));
 a.enqueue(record(today,'resisted'),id(),at(today));
 a.close();a=openA();
 assert.deepEqual(view(a),{status:'resisted',xp:10,streak:4,global:1});
 await synchronize(a,apiA);await synchronize(b,apiB);
 // Q282: the explicit answer also fulfils the perfect day (30 XP), confirmed by the server.
 for(const client of [a,b]) assert.deepEqual(view(client),{status:'resisted',xp:40,streak:4,global:1});

 // Both answer offline: the last one accepted prevails (Q133) and the ten points stay.
 b.enqueue(record(today,'relapse'),id(),at(today));
 assert.deepEqual(view(b),{status:'relapse',xp:40,streak:0,global:1});
 await synchronize(b,apiB);await synchronize(a,apiA);
 for(const client of [a,b]) {
  assert.deepEqual(view(client),{status:'relapse',xp:40,streak:0,global:1});
  assert.equal(client.habitDetail(habitId,today)?.record,4,'Q316: the record already reached stays');
 }
 a.enqueue(record(today,'resisted'),id(),at(today));
 a.enqueue(record(yesterday,'relapse'),id(),at(today));
 await synchronize(a,apiA);await synchronize(b,apiB);
 for(const client of [a,b]) {
  assert.deepEqual(view(client),{status:'resisted',xp:40,streak:1,global:2});
  assert.deepEqual(client.habitDetail(habitId,today)?.lastDays.slice(-4).map(day=>day.state),['clean','clean','relapse','resisted']);
 }

 // Q134: the kept instant of the old series lets the other device tell its clean days from the pause.
 a.enqueue({type:'habit.patchMetadata',habitId,patch:{archivedAt:'2026-12-10T12:30:00Z'}},id(),'2026-12-10T12:30:00Z');
 a.enqueue({type:'habit.patchMetadata',habitId,patch:{archivedAt:null}},id(),'2026-12-10T12:40:00Z');
 await synchronize(a,apiA);await synchronize(b,apiB);
 assert.deepEqual(b.habitDetail(habitId,today)?.lastDays.slice(-4).map(day=>day.state),['clean','clean','relapse','resisted']);
 assert.equal(view(b).streak,view(a).streak);
});
