import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {openTestStore} from '../support/store.ts';
import {HttpSync,synchronize} from '../../src/core/sync/synchronize.ts';
import type {Command} from '../../src/core/sync/protocol.ts';
const id=()=>{const bytes=randomUUID().split('-');bytes[2]='7'+bytes[2]!.slice(1);return bytes.join('-');};
const root=process.env.RITMO_TEST_API;
assert.ok(root,'RITMO_TEST_API must point to the disposable integration server');
async function register(device:string) {
  const response=await fetch(root+'/api/v1/auth/register',{method:'POST',headers:{'Content-Type':'application/json','X-Ritmo-Protocol':'m1.1','X-App-Version':'0.1.0'},
    body:JSON.stringify({email:id()+'@example.test',password:'fixture-password',displayName:'Pessoa',deviceId:device})});
  assert.equal(response.status,201);
  return await response.json() as {accountId:string;accessToken:string};
}

test('a task created and completed offline converges on a second client with a single grant (REQ-TAR-001/004, REQ-GAM-001)',async()=>{
  const deviceA=id(),deviceB=id(),task=id(),directory=mkdtempSync(join(tmpdir(),'ritmo-tasks-e2e-'));
  const session=await register(deviceA),api=new HttpSync(root!,session.accountId,()=>session.accessToken,id);
  const now=new Date(),at=now.toISOString(),timeContext={timezone:'UTC',dayStartHour:0},day=at.slice(0,10);
  const created=new Date(now.getTime()-60_000).toISOString();
  let a=openTestStore(join(directory,'a.db'),session.accountId,deviceA);
  const b=openTestStore(join(directory,'b.db'),session.accountId,deviceB);
  const complete=(completedAt:string):Command=>({type:'task.complete',taskId:task,completedAt,dayKey:day,timeContext});
  try {
    a.enqueue({type:'task.create',taskId:task,title:'Pagar conta',notes:null,priority:'high',dueDate:null,dueAt:null,parentId:null,tagIds:[],reminderEnabled:true,sortOrder:0,createdAt:created},id(),created);
    a.enqueue(complete(at),id(),at);
    a.close();a=openTestStore(join(directory,'a.db'),session.accountId,deviceA);
    assert.equal(a.view(day).totalXp,12);
    await synchronize(a,api);await synchronize(b,api);
    assert.equal(b.presentation(day).tasks.done[0]?.taskId,task);
    assert.equal(b.view(day).totalXp,12);
    // The second client completes the same task again: no new grant.
    b.enqueue(complete(at),id(),at);
    await synchronize(b,api);await synchronize(a,api);
    assert.equal(a.view(day).totalXp,12);assert.equal(b.view(day).totalXp,12);
    // Undo within 24 h reverts on both, redo restores the original grant.
    a.enqueue({type:'task.uncomplete',taskId:task},id(),new Date().toISOString());
    await synchronize(a,api);await synchronize(b,api);
    assert.equal(b.view(day).totalXp,0);
    assert.equal(b.presentation(day).tasks.groups[0]?.tasks[0]?.taskId,task);
    b.enqueue(complete(new Date().toISOString()),id(),new Date().toISOString());
    await synchronize(b,api);await synchronize(a,api);
    assert.equal(a.view(day).totalXp,12);assert.equal(a.view(day).pendingCount,0);
    // Leak check: another account never receives the task.
    const other=await register(id()),otherStore=openTestStore(':memory:',other.accountId,id());
    try {
      await synchronize(otherStore,new HttpSync(root!,other.accountId,()=>other.accessToken,id));
      assert.equal(otherStore.presentation(day).tasks.state,'empty');
    } finally {otherStore.close();}
  } finally {a.close();b.close();rmSync(directory,{recursive:true,force:true});}
});
