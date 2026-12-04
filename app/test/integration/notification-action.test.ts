import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {openTestStore} from '../support/store.ts';
import {HttpSync,synchronize} from '../../src/core/sync/synchronize.ts';
import {applyHabitAction} from '../../src/core/notifications/response.ts';
import {getDayKey} from '../../src/features/gamification/domain/day-key.ts';
const id=()=>{const bytes=randomUUID().split('-');bytes[2]='7'+bytes[2]!.slice(1);return bytes.join('-');};
const root=process.env.RITMO_TEST_API;
assert.ok(root,'RITMO_TEST_API must point to the disposable integration server');
async function register(device:string) {
  const response=await fetch(root+'/api/v1/auth/register',{method:'POST',headers:{'Content-Type':'application/json','X-Ritmo-Protocol':'m1.1','X-App-Version':'0.1.0'},
    body:JSON.stringify({email:id()+'@example.test',password:'fixture-password',displayName:'Pessoa',deviceId:device})});
  assert.equal(response.status,201);
  return await response.json() as {accountId:string;accessToken:string};
}

test('two offline answers to a notification converge as one fulfilment and one confirmed achievement (REQ-HAB-008b)',async()=>{
  const deviceA=id(),deviceB=id(),habit=id(),directory=mkdtempSync(join(tmpdir(),'ritmo-notification-e2e-'));
  const session=await register(deviceA),api=new HttpSync(root!,session.accountId,()=>session.accessToken,id);
  const now=new Date(),created=new Date(now.getTime()-60_000).toISOString();
  let a=openTestStore(join(directory,'a.db'),session.accountId,deviceA);
  const b=openTestStore(join(directory,'b.db'),session.accountId,deviceB);
  try {
    // The server profile (and its time context) reaches both devices first, as after a login.
    await synchronize(a,api);await synchronize(b,api);
    const timeContext=a.profile().timeContext,day=getDayKey(new Date(created),timeContext.timezone,timeContext.dayStartHour);
    const action={kind:'habit.mark' as const,accountId:session.accountId,habitId:habit,dayKey:day};
    const times=(store:ReturnType<typeof openTestStore>)=>store.presentation(day).managementHabits[0]?.reminderTimes;
    a.enqueue({type:'habit.create',habitId:habit,title:'Beber água',habitType:'binary',scheduleKind:'daily',startDayKey:day,timeContext,iconKey:null,colorToken:null,sortOrder:0,
      reminderTimes:['07:30']},id(),created);
    assert.deepEqual(times(a),['07:30']);
    await synchronize(a,api);await synchronize(b,api);
    assert.deepEqual(times(b),['07:30']);
    b.enqueue({type:'habit.patchMetadata',habitId:habit,patch:{reminderTimes:['09:15','20:00']}},id(),created);
    assert.deepEqual(times(b),['09:15','20:00']);
    await synchronize(b,api);await synchronize(a,api);
    assert.deepEqual(times(a),['09:15','20:00']);
    // Both devices answer the same reminder while offline; each records locally once.
    assert.equal(applyHabitAction(a,action,now,id),'recorded');
    assert.equal(applyHabitAction(a,action,now,id),'already_done');
    assert.equal(applyHabitAction(b,action,now,id),'recorded');
    a.close();a=openTestStore(join(directory,'a.db'),session.accountId,deviceA);
    assert.equal(applyHabitAction(a,action,now,id),'already_done');
    await synchronize(a,api);await synchronize(b,api);await synchronize(a,api);
    for(const store of [a,b]) {
      assert.equal(store.view(day).habits[0]?.done,true);
      assert.equal(store.view(day).totalXp,40);
      assert.deepEqual(store.presentation(day).achievements.map(({code,pending})=>[code,pending]),[['perfect_day',false]]);
      assert.equal(store.view(day).pendingCount,0);
      assert.equal(store.recovery().length,0);
    }
    // Leak check: another account never receives the fulfilment.
    const other=await register(id()),otherStore=openTestStore(':memory:',other.accountId,id());
    try {
      await synchronize(otherStore,new HttpSync(root!,other.accountId,()=>other.accessToken,id));
      assert.equal(otherStore.view(day).habits.length,0);assert.equal(otherStore.view(day).totalXp,0);
    } finally {otherStore.close();}
  } finally {a.close();b.close();rmSync(directory,{recursive:true,force:true});}
});
