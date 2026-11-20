import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {openTestStore} from '../support/store.ts';
import {HttpSync,synchronize} from '../../src/core/sync/synchronize.ts';
import type {Command} from '../../src/core/sync/protocol.ts';
// Issue 08 of slice 6 against the disposable API: device A undoes the previous occurrence while device B already used
// the successor. The refused undo is a recoverable rejection and A incorporates task, series and XP (REQ-TAR-005b).
const id=()=>{const bytes=randomUUID().split('-');bytes[2]='7'+bytes[2]!.slice(1);return bytes.join('-');};
const root=process.env.RITMO_TEST_API;
assert.ok(root,'RITMO_TEST_API must point to the disposable integration server');
async function register(device:string) {
  const response=await fetch(root+'/api/v1/auth/register',{method:'POST',headers:{'Content-Type':'application/json','X-Ritmo-Protocol':'m1.1','X-App-Version':'0.1.0'},
    body:JSON.stringify({email:id()+'@example.test',password:'fixture-password',displayName:'Pessoa',deviceId:device})});
  assert.equal(response.status,201);
  return await response.json() as {accountId:string;accessToken:string};
}

test('an undo refused because another device used the successor converges on the canonical state (REQ-TAR-005b, REQ-SYN-017)',async()=>{
  const deviceA=id(),deviceB=id(),task=id(),series=id(),successor=id(),directory=mkdtempSync(join(tmpdir(),'ritmo-undo-e2e-'));
  const session=await register(deviceA),api=new HttpSync(root!,session.accountId,()=>session.accessToken,id);
  const now=new Date(),at=now.toISOString(),timeContext={timezone:'UTC',dayStartHour:0},day=at.slice(0,10);
  const created=new Date(now.getTime()-60_000).toISOString();
  const a=openTestStore(join(directory,'a.db'),session.accountId,deviceA);
  const b=openTestStore(join(directory,'b.db'),session.accountId,deviceB);
  const complete=(taskId:string,successorTaskId:string|null):Command=>({type:'task.complete',taskId,completedAt:at,dayKey:day,timeContext,successorTaskId,successorSubtaskIds:[]});
  try {
    a.enqueue({type:'task.create',taskId:task,title:'Regar plantas',notes:null,priority:'high',dueDate:day,dueAt:null,parentId:null,tagIds:[],reminderEnabled:true,
      sortOrder:0,createdAt:created,series:{seriesId:series,rrule:'FREQ=DAILY',anchorDate:day}},id(),created);
    a.enqueue(complete(task,successor),id(),at);
    await synchronize(a,api);await synchronize(b,api);
    // A undoes offline (its successor is untouched locally); B edits the successor and syncs first.
    const undo=a.enqueue({type:'task.uncomplete',taskId:task},id(),at);
    assert.equal(a.presentation(day).taskDetails.tasks.find(item=>item.taskId===task)?.status,'todo');
    b.enqueue({type:'task.patch',taskId:successor,patch:{title:'Regar e adubar'}},id(),at);
    await synchronize(b,api);await synchronize(a,api);
    const rejected=a.operationStates().find(item=>item.operation.operationId===undo.operationId);
    assert.equal(rejected?.status,'rejected');
    assert.equal(a.recovery().find(item=>item.operation.operationId===undo.operationId)?.error.code,'successor_in_use');
    for(const store of [a,b]) {
      const tasks=store.presentation(day).taskDetails.tasks;
      assert.equal(tasks.find(item=>item.taskId===task)?.status,'done');
      assert.equal(tasks.find(item=>item.taskId===successor)?.title,'Regar e adubar');
      assert.equal(store.view(day).totalXp,12);
    }
  } finally {a.close();b.close();rmSync(directory,{recursive:true,force:true});}
});

test('an accepted undo withdraws the successor and the other device\'s edit of it becomes a recoverable rejection (Q195)',async()=>{
  const deviceA=id(),deviceB=id(),task=id(),series=id(),successor=id(),directory=mkdtempSync(join(tmpdir(),'ritmo-undo-e2e-'));
  const session=await register(deviceA),api=new HttpSync(root!,session.accountId,()=>session.accessToken,id);
  const now=new Date(),at=now.toISOString(),timeContext={timezone:'UTC',dayStartHour:0},day=at.slice(0,10);
  const created=new Date(now.getTime()-60_000).toISOString();
  const a=openTestStore(join(directory,'a.db'),session.accountId,deviceA);
  const b=openTestStore(join(directory,'b.db'),session.accountId,deviceB);
  try {
    a.enqueue({type:'task.create',taskId:task,title:'Regar plantas',notes:null,priority:'high',dueDate:day,dueAt:null,parentId:null,tagIds:[],reminderEnabled:true,
      sortOrder:0,createdAt:created,series:{seriesId:series,rrule:'FREQ=DAILY',anchorDate:day}},id(),created);
    a.enqueue({type:'task.complete',taskId:task,completedAt:at,dayKey:day,timeContext,successorTaskId:successor,successorSubtaskIds:[]},id(),at);
    await synchronize(a,api);await synchronize(b,api);
    a.enqueue({type:'task.uncomplete',taskId:task},id(),at);
    const edit=b.enqueue({type:'task.patch',taskId:successor,patch:{title:'Outra'}},id(),at);
    await synchronize(a,api);await synchronize(b,api);
    assert.equal(b.operationStates().find(item=>item.operation.operationId===edit.operationId)?.status,'rejected');
    for(const store of [a,b]) {
      const tasks=store.presentation(day).taskDetails.tasks;
      assert.equal(tasks.find(item=>item.taskId===task)?.status,'todo');
      assert.equal(tasks.find(item=>item.taskId===successor),undefined);
      assert.equal(store.presentation(day).taskDetails.withdrawn.find(item=>item.taskId===successor)?.title,'Regar plantas');
      assert.equal(store.view(day).totalXp,0);
    }
  } finally {a.close();b.close();rmSync(directory,{recursive:true,force:true});}
});
