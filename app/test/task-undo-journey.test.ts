import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Journey} from '../src/features/journey/journey.ts';
import {SyncScheduler} from '../src/core/sync/scheduler.ts';
import {fixture,id,Clock} from './support/scheduler.ts';
import {pt} from '../src/i18n/pt-BR.ts';
// Issue 08 of slice 6 through the Journey: the local pre-check of the undo (REQ-TAR-005b) and the redo that carries the
// ids of the withdrawn successor (Q195). The fixture clock is 2026-09-25 13:00 UTC; the profile is in UTC.
function setup() {
 const f=fixture(),clock=new Clock(),scheduler=new SyncScheduler(f.session,'http://fixture.invalid',clock);
 let sequence=200;
 const make=()=>new Journey({session:f.session,sync:scheduler,recovery:()=>f.session.databaseRecovery(),retryDatabase:()=>f.session.retryDatabase(),close:()=>{}},()=>id(++sequence),clock);
 return {f,clock,scheduler,make,close(){scheduler.dispose();f.close();}};
}
const tasks=(journey:Journey)=>journey.state().local!.taskDetails.tasks;
const commands=(s:ReturnType<typeof setup>)=>s.f.session.account().operationStates().map(item=>item.operation.command);
/** A daily task completed once: returns the occurrence and its projected successor. */
async function completedOccurrence(s:ReturnType<typeof setup>,journey:Journey) {
 await s.f.session.login('a','password');journey.confirmTime({timezone:'UTC',dayStartHour:4});journey.skip();
 journey.createTask('Regar plantas');const task=tasks(journey)[0]!.taskId;
 const current=tasks(journey)[0]!;
 assert.equal(journey.saveTask(task,{title:current.title,notes:'',status:'todo',priority:current.priority,dueDate:null,dueAt:null,tagIds:[],recurrence:'FREQ=DAILY'}),true);
 journey.completeTask(task,false);
 const completion=commands(s).at(-1)!;
 assert.equal(completion.type,'task.complete');
 const successor=completion.type==='task.complete'?completion.successorTaskId!:'';
 return {task,successor};
}

test('undoing with an untouched successor withdraws it, and the redo restores it with the same ids (Q195)',async()=>{
 const s=setup(),journey=s.make();
 try {
  const {task,successor}=await completedOccurrence(s,journey);
  assert.equal(journey.toggleTask(task,true),true);
  assert.deepEqual(commands(s).at(-1),{type:'task.uncomplete',taskId:task});
  assert.equal(tasks(journey).some(item=>item.taskId===successor),false);
  assert.equal(journey.state().local!.taskDetails.withdrawn[0]?.taskId,successor);
  journey.completeTask(task,false);
  const redo=commands(s).at(-1)!;
  assert.equal(redo.type==='task.complete'&&redo.successorTaskId,successor);
  assert.equal(tasks(journey).filter(item=>item.seriesPosition===2).length,1);
 } finally {s.close();}
});

test('a successor used on this device blocks the undo before anything is queued, with the reason (edge case 13)',async()=>{
 const s=setup(),journey=s.make();
 try {
  const {task,successor}=await completedOccurrence(s,journey);
  journey.toggleTask(successor,false);
  const before=commands(s).length;
  assert.equal(journey.toggleTask(task,true),false);
  assert.equal(commands(s).length,before);
  assert.equal(journey.state().error,pt.undoSuccessorInUse);
  assert.equal(tasks(journey).find(item=>item.taskId===task)?.status,'done');
  // The edit screen refuses the same way.
  const current=tasks(journey).find(item=>item.taskId===task)!;
  assert.equal(journey.saveTask(task,{title:current.title,notes:'',status:'todo',priority:current.priority,dueDate:current.dueDate,dueAt:current.dueAt,tagIds:[]}),false);
  assert.equal(commands(s).length,before);
 } finally {s.close();}
});
