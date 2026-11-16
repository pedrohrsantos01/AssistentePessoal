import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {openTestStore} from '../support/store.ts';
import {HttpSync,synchronize} from '../../src/core/sync/synchronize.ts';
import type {Command} from '../../src/core/sync/protocol.ts';
// Issue 07 of slice 6 against the disposable API: two devices complete the same occurrence offline; one position,
// one successor, and the losing local successor is replaced by the canonical one (Q194, REQ-TAR-005).
const id=()=>{const bytes=randomUUID().split('-');bytes[2]='7'+bytes[2]!.slice(1);return bytes.join('-');};
const root=process.env.RITMO_TEST_API;
assert.ok(root,'RITMO_TEST_API must point to the disposable integration server');
async function register(device:string) {
  const response=await fetch(root+'/api/v1/auth/register',{method:'POST',headers:{'Content-Type':'application/json','X-Ritmo-Protocol':'m1.1','X-App-Version':'0.1.0'},
    body:JSON.stringify({email:id()+'@example.test',password:'fixture-password',displayName:'Pessoa',deviceId:device})});
  assert.equal(response.status,201);
  return await response.json() as {accountId:string;accessToken:string};
}

test('concurrent offline completions of one occurrence converge on a single successor (Q194, REQ-TAR-005)',async()=>{
  const deviceA=id(),deviceB=id(),task=id(),series=id(),directory=mkdtempSync(join(tmpdir(),'ritmo-series-e2e-'));
  const session=await register(deviceA),api=new HttpSync(root!,session.accountId,()=>session.accessToken,id);
  // A fresh account keeps the UTC profile of the registration.
  const now=new Date(),at=now.toISOString(),timeContext={timezone:'UTC',dayStartHour:0},day=at.slice(0,10);
  const created=new Date(now.getTime()-60_000).toISOString();
  const a=openTestStore(join(directory,'a.db'),session.accountId,deviceA);
  const b=openTestStore(join(directory,'b.db'),session.accountId,deviceB);
  const complete=(successorTaskId:string):Command=>({type:'task.complete',taskId:task,completedAt:at,dayKey:day,timeContext,successorTaskId,successorSubtaskIds:[]});
  try {
    a.enqueue({type:'task.create',taskId:task,title:'Regar plantas',notes:null,priority:'high',dueDate:day,dueAt:null,parentId:null,tagIds:[],reminderEnabled:true,
      sortOrder:0,createdAt:created,series:{seriesId:series,rrule:'FREQ=DAILY',anchorDate:day}},id(),created);
    await synchronize(a,api);await synchronize(b,api);
    const fromA=id(),fromB=id();
    a.enqueue(complete(fromA),id(),at);b.enqueue(complete(fromB),id(),at);
    // B edits its local successor before syncing: that edit becomes a recoverable rejection (REQ-SYN-017).
    b.enqueue({type:'task.patch',taskId:fromB,patch:{title:'Regar e adubar'}},id(),at);
    await synchronize(a,api);await synchronize(b,api);await synchronize(a,api);
    for(const store of [a,b]) {
      const open=store.presentation(day).taskDetails.tasks.filter(item=>item.seriesId===series&&item.status==='todo');
      assert.deepEqual(open.map(item=>[item.taskId,item.seriesPosition]),[[fromA,2]]);
      assert.equal(store.view(day).totalXp,12);
    }
    assert.ok(b.operationStates().some(item=>item.operation.command.type==='task.patch'&&item.status==='rejected'));
  } finally {a.close();b.close();rmSync(directory,{recursive:true,force:true});}
});
