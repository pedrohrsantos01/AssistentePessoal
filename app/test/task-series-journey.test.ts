import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Journey,TASK_UNDO_WINDOW_MS,type TaskDraft} from '../src/features/journey/journey.ts';
import {SyncScheduler} from '../src/core/sync/scheduler.ts';
import {fixture,id,Clock} from './support/scheduler.ts';
import {pt} from '../src/i18n/pt-BR.ts';
// Issue 07 of slice 6 through the Journey: recurrence set on edit, "só esta" / "esta e as próximas" (Q103),
// completion and skip with client successor ids (Q194) and "Excluir a série" with the 5 s undo (Q98, Q106).
// The fixture clock is 2026-09-25 (Friday) 13:00 UTC; the profile is in UTC.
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
const series=(journey:Journey)=>journey.state().local!.taskDetails.series;
const draftOf=(journey:Journey,taskId:string):TaskDraft=>{
 const task=tasks(journey).find(item=>item.taskId===taskId)!;
 return {title:task.title,notes:task.notes??'',status:task.status==='skipped'?'todo':task.status,priority:task.priority,dueDate:task.dueDate,dueAt:task.dueAt,tagIds:task.tagIds};
};
const commands=(s:ReturnType<typeof setup>)=>s.f.session.account().operationStates().map(item=>item.operation.command);

test('a recurrence set on a task without deadline anchors on today and completing it carries the successor ids (Q105, Q194)',async()=>{
 const s=setup(),journey=s.make();
 try {
  await ready(s,journey);
  journey.createTask('Regar plantas');const task=tasks(journey)[0]!.taskId;
  journey.addSubtask(task,'Encher regador');
  const before=commands(s).length;
  assert.equal(journey.saveTask(task,{...draftOf(journey,task),recurrence:'FREQ=DAILY;COUNT=3'}),true);
  const sent=commands(s).slice(before);
  assert.deepEqual(sent.map(command=>command.type),['task.patch','series.split']);
  assert.deepEqual(sent[0],{type:'task.patch',taskId:task,patch:{dueDate:'2026-09-25',dueAt:null}});
  assert.equal(sent[1]?.type==='series.split'&&sent[1].anchorDate,'2026-09-25');
  assert.deepEqual(series(journey)[0]?.templateSubtasks,['Encher regador']);
  journey.completeTask(task,false);
  const completion=commands(s).at(-1)!;
  assert.equal(completion.type,'task.complete');
  if(completion.type!=='task.complete') return;
  assert.equal(typeof completion.successorTaskId,'string');assert.equal(completion.successorSubtaskIds?.length,1);
  const successor=tasks(journey).find(item=>item.taskId===completion.successorTaskId)!;
  assert.deepEqual([successor.dueDate,successor.seriesPosition,successor.generatedUntouched],['2026-09-26',2,true]);
  assert.equal(tasks(journey).find(item=>item.taskId===completion.successorSubtaskIds?.[0])?.status,'todo');
 } finally {journey.dispose();s.close();}
});

test('"só esta" patches only the occurrence; "esta e as próximas" also splits with the remaining COUNT (Q103)',async()=>{
 const s=setup(),journey=s.make();
 try {
  await ready(s,journey);
  journey.createTask('Regar plantas');const task=tasks(journey)[0]!.taskId;
  journey.saveTask(task,{...draftOf(journey,task),dueDate:'2026-09-25',recurrence:'FREQ=DAILY;COUNT=5'});
  journey.completeTask(task,false);
  const second=tasks(journey).find(item=>item.seriesPosition===2)!.taskId;
  let before=commands(s).length;
  journey.saveTask(second,{...draftOf(journey,second),title:'Regar só hoje'},false,'this');
  assert.deepEqual(commands(s).slice(before).map(command=>command.type),['task.patch']);
  before=commands(s).length;
  journey.saveTask(second,{...draftOf(journey,second),title:'Regar e adubar',recurrence:'FREQ=DAILY;COUNT=4'},false,'following');
  const sent=commands(s).slice(before);
  assert.deepEqual(sent.map(command=>command.type),['task.patch','series.split']);
  assert.equal(sent[1]?.type==='series.split'&&sent[1].rrule,'FREQ=DAILY;COUNT=4');
  assert.equal(sent[1]?.type==='series.split'&&sent[1].anchorDate,'2026-09-26');
  const fresh=series(journey).find(item=>item.endedAt===null)!;
  assert.deepEqual([fresh.templateTitle,fresh.count],['Regar e adubar',4]);
  // "Não repete" ends the series and keeps this occurrence as a plain task.
  before=commands(s).length;
  journey.saveTask(second,{...draftOf(journey,second),recurrence:null});
  assert.deepEqual(commands(s).slice(before),[{type:'series.end',seriesId:fresh.seriesId}]);
 } finally {journey.dispose();s.close();}
});

test('Q222: an anchor outside the rule saves the series; the occurrence moves to the first matching date',async()=>{
 const s=setup(),journey=s.make();
 try {
  await ready(s,journey);
  journey.createTask('Regar plantas');const task=tasks(journey)[0]!.taskId;const before=commands(s).length;
  // 2026-09-25 is a Friday: the first Monday is the 28th.
  assert.equal(journey.saveTask(task,{...draftOf(journey,task),dueDate:'2026-09-25',recurrence:'FREQ=WEEKLY;BYDAY=MO'}),true);
  assert.equal(journey.state().error,null);
  const sent=commands(s).slice(before);
  assert.deepEqual(sent.map(command=>command.type),['task.patch','series.split']);
  assert.equal(sent[1]?.type==='series.split'&&sent[1].anchorDate,'2026-09-25');
  const occurrence=tasks(journey).find(item=>item.taskId===task)!;
  assert.deepEqual([occurrence.dueDate,occurrence.seriesPosition],['2026-09-28',1]);
  // A rule without any date on or after the anchor is the usual validation message and queues nothing.
  const other=commands(s).length;
  assert.equal(journey.saveTask(task,{...draftOf(journey,task),recurrence:'FREQ=WEEKLY;BYDAY=TU;UNTIL=20260928'},false,'following'),false);
  assert.equal(journey.state().error,pt.invalidRecurrence);
  assert.equal(commands(s).length,other);
 } finally {journey.dispose();s.close();}
});

test('Q237: canceling an occurrence by edition carries the successor ids and projects the next one',async()=>{
 const s=setup(),journey=s.make();
 try {
  await ready(s,journey);
  journey.createTask('Regar plantas');const task=tasks(journey)[0]!.taskId;
  journey.saveTask(task,{...draftOf(journey,task),dueDate:'2026-09-25',recurrence:'FREQ=DAILY'});
  const before=commands(s).length;
  assert.equal(journey.saveTask(task,{...draftOf(journey,task),status:'canceled'},false,'this'),true);
  const sent=commands(s).slice(before);
  assert.equal(sent.length,1);
  const cancel=sent[0]!;
  assert.equal(cancel.type==='task.patch'&&cancel.patch.status,'canceled');
  if(cancel.type!=='task.patch') return;
  assert.deepEqual(cancel.timeContext,{timezone:'UTC',dayStartHour:4});
  const next=tasks(journey).find(item=>item.taskId===cancel.successorTaskId)!;
  assert.deepEqual([next.dueDate,next.seriesPosition,next.status],['2026-09-26',2,'todo']);
  // Reopening the canceled occurrence withdraws the untouched successor (one open occurrence).
  assert.equal(journey.saveTask(task,{...draftOf(journey,task),status:'todo'},false,'this'),true);
  assert.equal(tasks(journey).some(item=>item.taskId===next.taskId),false);
  // Canceled again (restores it), then the successor is used: reopening is refused locally, nothing queued.
  journey.saveTask(task,{...draftOf(journey,task),status:'canceled'},false,'this');
  journey.saveTask(next.taskId,{...draftOf(journey,next.taskId),title:'Usada'},false,'this');
  const queued=commands(s).length;
  assert.equal(journey.saveTask(task,{...draftOf(journey,task),status:'doing'},false,'this'),false);
  assert.equal(journey.state().error,pt.undoSuccessorInUse);
  assert.equal(commands(s).length,queued);
 } finally {journey.dispose();s.close();}
});

test('"Pular esta" skips with the successor ids; "Excluir a série" queues series.end and task.delete after 5 s (Q106)',async()=>{
 const s=setup(),journey=s.make();
 try {
  await ready(s,journey);
  journey.createTask('Regar plantas');const task=tasks(journey)[0]!.taskId;
  journey.saveTask(task,{...draftOf(journey,task),dueDate:'2026-09-25',recurrence:'FREQ=DAILY'});
  // Q238: "Pular esta" waits 5 s in memory, hiding the occurrence; undo queues nothing, the window queues one skip.
  const queued=commands(s).length;
  assert.equal(journey.skipOccurrence(task),true);
  assert.equal(commands(s).length,queued);
  assert.deepEqual(journey.state().taskDeletion,{taskId:task,title:'Regar plantas',subtasks:0,kind:'skip'});
  assert.equal(journey.state().local!.tasks.groups.flatMap(group=>group.tasks).some(item=>item.taskId===task),false);
  journey.undoDeletion();
  assert.equal(commands(s).length,queued);
  assert.equal(tasks(journey).find(item=>item.taskId===task)?.status,'todo');
  assert.equal(journey.skipOccurrence(task),true);
  await s.clock.advance(TASK_UNDO_WINDOW_MS);
  assert.equal(commands(s).length,queued+1);
  const skip=commands(s).at(-1)!;
  assert.equal(skip.type,'task.skipOccurrence');
  assert.equal(tasks(journey).find(item=>item.taskId===task)?.status,'skipped');
  const next=tasks(journey).find(item=>item.seriesPosition===2)!;
  const owner=series(journey)[0]!.seriesId,before=commands(s).length;
  assert.equal(journey.deleteSeries(next.taskId),true);
  assert.equal(commands(s).length,before);
  await s.clock.advance(TASK_UNDO_WINDOW_MS);
  assert.deepEqual(commands(s).slice(before),[{type:'series.end',seriesId:owner},{type:'task.delete',taskId:next.taskId}]);
  assert.notEqual(series(journey)[0]?.endedAt,null);
  assert.equal(tasks(journey).filter(item=>item.status==='todo').length,0);
 } finally {journey.dispose();s.close();}
});
