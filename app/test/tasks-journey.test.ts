import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Journey,TASK_UNDO_WINDOW_MS,type TaskDraft} from '../src/features/journey/journey.ts';
import {SyncScheduler} from '../src/core/sync/scheduler.ts';
import {fixture,id,Clock} from './support/scheduler.ts';
import {pt} from '../src/i18n/pt-BR.ts';
// Issue 04 of slice 6 through the Journey: 5 s local undo of deletion (Q98, edge case 14), edition intents
// (REQ-TAR-002, Q97), parent completion (Q203), subtasks (Q201) and tags (REQ-TAR-008).
function setup() {
 const f=fixture(),clock=new Clock(),scheduler=new SyncScheduler(f.session,'http://fixture.invalid',clock);
 let sequence=200;
 const make=()=>new Journey({session:f.session,sync:scheduler,recovery:()=>f.session.databaseRecovery(),retryDatabase:()=>f.session.retryDatabase(),close:()=>{}},()=>id(++sequence),clock);
 return {f,clock,scheduler,make,close(){scheduler.dispose();f.close();}};
}
async function ready(s:ReturnType<typeof setup>,journey:Journey) {
 await s.f.session.login('a','password');journey.confirmTime({timezone:'UTC',dayStartHour:4});journey.skip();
}
const tasks=(journey:Journey)=>journey.state().local!.taskDetails.tasks;
const draftOf=(journey:Journey,taskId:string):TaskDraft=>{
 const task=tasks(journey).find(item=>item.taskId===taskId)!;
 return {title:task.title,notes:task.notes??'',status:task.status==='skipped'?'todo':task.status,priority:task.priority,dueDate:task.dueDate,dueAt:task.dueAt,tagIds:task.tagIds};
};
const commands=(s:ReturnType<typeof setup>)=>s.f.session.account().operationStates().map(item=>item.operation.command);

test('a deletion undone inside 5 s queues nothing; after 5 s exactly one task.delete (Q98, edge case 14, Q178)',async()=>{
 const s=setup();let journey=s.make();
 try {
  await ready(s,journey);
  journey.createTask('Pagar conta');const parent=tasks(journey)[0]!.taskId;
  assert.equal(journey.addSubtask(parent,'Separar boleto'),true);
  const before=s.f.session.account().operationStates().length;
  assert.equal(journey.deleteTask(parent),true);
  assert.deepEqual(journey.state().taskDeletion,{taskId:parent,title:'Pagar conta',subtasks:1,kind:'delete'});
  assert.equal(tasks(journey).length,0);assert.equal(journey.state().local!.tasks.state,'empty');
  assert.equal(s.f.session.account().operationStates().length,before);
  await s.clock.advance(TASK_UNDO_WINDOW_MS-1);
  journey.undoDeletion();
  assert.equal(journey.state().taskDeletion,null);assert.equal(tasks(journey).length,2);
  await s.clock.advance(TASK_UNDO_WINDOW_MS*2);
  assert.equal(s.f.session.account().operationStates().length,before);
  // Closing the app inside the window sends nothing.
  journey.deleteTask(parent);journey.dispose();
  await s.f.restart();journey=s.make();await s.clock.advance(TASK_UNDO_WINDOW_MS*2);
  assert.equal(s.f.session.account().operationStates().length,before);assert.equal(tasks(journey).length,2);
  // After the window: one task.delete for the parent; the cascade is the server's (Q178).
  journey.deleteTask(parent);await s.clock.advance(TASK_UNDO_WINDOW_MS);
  assert.deepEqual(commands(s).slice(before),[{type:'task.delete',taskId:parent}]);
  assert.equal(tasks(journey).length,0);assert.equal(journey.state().taskDeletion,null);
 } finally {journey.dispose();s.close();}
});

test('a second deletion commits the first one; another account never sees the hidden task',async()=>{
 const s=setup(),journey=s.make();
 try {
  await ready(s,journey);
  journey.createTask('Um');journey.createTask('Dois');
  const [first,second]=tasks(journey).map(task=>task.taskId);
  journey.deleteTask(first!);journey.deleteTask(second!);
  assert.deepEqual(commands(s).filter(command=>command.type==='task.delete'),[{type:'task.delete',taskId:first}]);
  assert.equal(journey.state().taskDeletion?.taskId,second);
  await s.f.session.logout();
  assert.equal(journey.state().taskDeletion??null,null);
  await s.clock.advance(TASK_UNDO_WINDOW_MS*2);
  await s.f.session.login('a','password');
  assert.deepEqual(commands(s).filter(command=>command.type==='task.delete'),[{type:'task.delete',taskId:first}]);
 } finally {journey.dispose();s.close();}
});

test('saving the edit screen sends only changed fields; done, reopen, doing and canceled use their own intents (REQ-TAR-002, Q97)',async()=>{
 const s=setup(),journey=s.make();
 try {
  await ready(s,journey);
  journey.createTask('Pagar conta');const task=tasks(journey)[0]!.taskId,start=commands(s).length;
  assert.equal(journey.saveTask(task,draftOf(journey,task)),true);
  assert.equal(commands(s).length,start);
  assert.equal(journey.saveTask(task,{...draftOf(journey,task),title:'Pagar luz',dueDate:'2026-11-20',status:'doing'}),true);
  assert.deepEqual(commands(s).slice(start),[{type:'task.patch',taskId:task,patch:{title:'Pagar luz',dueDate:'2026-11-20',dueAt:null,status:'doing'}}]);
  assert.equal(tasks(journey)[0]?.reminderEnabled,true);
  journey.saveTask(task,{...draftOf(journey,task),status:'done'});
  assert.equal(commands(s).at(-1)?.type,'task.complete');
  journey.saveTask(task,{...draftOf(journey,task),status:'todo'});
  assert.deepEqual(commands(s).at(-1),{type:'task.uncomplete',taskId:task});
  journey.saveTask(task,{...draftOf(journey,task),status:'canceled'});
  assert.deepEqual(commands(s).at(-1),{type:'task.patch',taskId:task,patch:{status:'canceled'}});
  assert.equal(journey.saveTask(task,{...draftOf(journey,task),notes:'x'.repeat(5001)}),false);
  assert.equal(journey.state().error,pt.invalidNotes);
 } finally {journey.dispose();s.close();}
});

test('"Concluir todas" completes open subtasks with the parent; reopening the parent keeps them done (Q203)',async()=>{
 const s=setup(),journey=s.make();
 try {
  await ready(s,journey);
  journey.createTask('Mudança');const parent=tasks(journey)[0]!.taskId;
  journey.addSubtask(parent,'Caixas');journey.addSubtask(parent,'Fita');
  journey.completeTask(parent,true);
  assert.deepEqual(tasks(journey).map(task=>task.status),['done','done','done']);
  journey.toggleTask(parent,true);
  assert.deepEqual(tasks(journey).map(task=>[task.parentId===null,task.status]),[[true,'todo'],[false,'done'],[false,'done']]);
  // Completing every subtask never completes the parent.
  assert.equal(journey.state().local!.tasks.groups[0]?.tasks[0]?.status,'todo');
  journey.completeTask(parent,false);
  assert.equal(tasks(journey)[0]?.status,'done');
 } finally {journey.dispose();s.close();}
});

test('subtasks stop at 50 and tags are unique, renamed and deleted without deleting tasks (Q201, REQ-TAR-008)',async()=>{
 const s=setup(),journey=s.make();
 try {
  await ready(s,journey);
  journey.createTask('Pai');const parent=tasks(journey)[0]!.taskId;
  for(let index=0;index<50;index++) assert.equal(journey.addSubtask(parent,'Item '+index),true);
  assert.equal(journey.addSubtask(parent,'Demais'),false);assert.equal(journey.state().error,pt.subtaskLimit);
  assert.equal(journey.createTag('Casa','accent'),true);
  assert.equal(journey.createTag(' casa ',null),false);assert.equal(journey.state().error,pt.tagNameTaken);
  const tag=journey.state().local!.taskDetails.tags[0]!.tagId;
  journey.saveTask(parent,{...draftOf(journey,parent),tagIds:[tag]});
  assert.equal(journey.patchTag(tag,{name:'Lar',colorToken:'blue'}),true);
  assert.deepEqual(journey.state().local!.taskDetails.tags.map(item=>[item.name,item.colorToken]),[['Lar','blue']]);
  assert.equal(journey.deleteTag(tag),true);
  assert.deepEqual(journey.state().local!.taskDetails.tags,[]);
  assert.deepEqual(tasks(journey)[0]?.tagIds,[]);assert.equal(tasks(journey).length,51);
 } finally {journey.dispose();s.close();}
});
