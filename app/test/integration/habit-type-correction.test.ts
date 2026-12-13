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
const today='2026-12-10',start='2026-12-07';
const at=(day:string,time='12:00:00')=>`${day}T${time}Z`;

test('REQ-HAB-007: the type corrected offline converges across two devices and loses to a record made first',async(t)=>{
 const deviceA=id(),deviceB=id(),smoke=id(),run=id(),identity=new HttpIdentity(origin);
 const email=id()+'@example.test',password='fixture-password';
 const first=await identity.register(email,password,'Pessoa A',deviceA);
 const second=await identity.login(email,password,deviceB);
 const apiA=new HttpSync(origin,first.accountId,()=>first.accessToken,id);
 const apiB=new HttpSync(origin,second.accountId,()=>second.accessToken,id);
 const directory=mkdtempSync(join(tmpdir(),'ritmo-habit-type-'));
 const openA=()=>openTestStore(join(directory,'a.db'),first.accountId,deviceA);
 let a=openA();
 const b=openTestStore(join(directory,'b.db'),first.accountId,deviceB);
 t.after(()=>{a.close();b.close();rmSync(directory,{recursive:true,force:true});});
 const habit=(client:typeof a,habitId:string)=>client.presentation(today).managementHabits.find(item=>item.habitId===habitId);
 const streak=(client:typeof a,habitId:string)=>client.presentation(today).streaks.habits.get(habitId);
 const refusals=(client:typeof a)=>client.recovery().map(item=>item.error.code);

 a.enqueue({type:'profile.setOnboarding',timeContext:context,completed:true,analyticsConsent:false},id(),at(start));
 for(const [sortOrder,[habitId,title]] of ([[smoke,'Fumar'],[run,'Correr']] as const).entries())
  a.enqueue({type:'habit.create',habitId,title,habitType:'binary',scheduleKind:'daily',startDayKey:start,timeContext:context,iconKey:null,colorToken:null,sortOrder,reminderTimes:[]},id(),at(start));
 await synchronize(a,apiA);await synchronize(b,apiB);

 // Offline: A corrects and answers under the new type; B still marks the previous one.
 a.enqueue({type:'habit.correctType',habitId:smoke,timeContext:context,habitType:'negative',scheduleKind:'daily'},id(),at(today));
 a.enqueue({type:'habit.recordNegative',habitId:smoke,dayKey:today,timeContext:context,status:'resisted'},id(),at(today,'12:05:00'));
 a.close();a=openA();
 assert.equal(habit(a,smoke)?.negative?.status,'resisted');
 assert.equal(streak(a,smoke),1,'the days before the correction do not count (Q323)');
 const late=b.enqueue({type:'habit.mark',habitId:smoke,dayKey:today,timeContext:context,observedUndoIds:[]},id(),at(today,'12:01:00'));
 await synchronize(a,apiA);await synchronize(b,apiB);
 assert.deepEqual(b.recovery().map(item=>[item.operation.operationId,item.error.code]),[[late.operationId,'habit_type_changed']],'Q326');
 for(const client of [a,b]) {
  assert.equal(habit(client,smoke)?.negative?.status,'resisted');
  assert.equal(habit(client,smoke)?.typeLocked,true);
  assert.equal(streak(client,smoke),1);
  assert.deepEqual(client.habitDetail(smoke,today)?.lastDays.slice(-4).map(day=>day.state),['outside','outside','outside','resisted']);
 }
 assert.equal(a.presentation(today).totalXp,b.presentation(today).totalXp);

 // The other order: B records and undoes, and the correction A made offline is refused (Q130, Q324).
 b.enqueue({type:'habit.mark',habitId:run,dayKey:today,timeContext:context,observedUndoIds:[]},id(),at(today,'12:10:00'));
 b.enqueue({type:'habit.unmark',habitId:run,dayKey:today,timeContext:context},id(),at(today,'12:11:00'));
 a.enqueue({type:'habit.correctType',habitId:run,timeContext:context,habitType:'quantitative',scheduleKind:'daily',targetAmount:'5.000',unit:'km'},id(),at(today,'12:12:00'));
 assert.equal(habit(a,run)?.quantitative?.unit,'km');
 await synchronize(b,apiB);await synchronize(a,apiA);
 assert.deepEqual(refusals(a),['habit_type_locked']);
 for(const client of [a,b]) {
  assert.equal(habit(client,run)?.quantitative,undefined);
  assert.equal(habit(client,run)?.done,false);
  assert.equal(habit(client,run)?.typeLocked,true);
 }
});
