import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openTestStore} from './support/store.ts';
import {operationHash} from '../src/core/sync/operation-hash.ts';
import type {Command,Entity,Operation,Task,TaskSeries} from '../src/core/sync/protocol.ts';
import {projectTasks} from '../src/features/tasks/domain/project.ts';
import {undoOutcome} from '../src/features/tasks/domain/undo.ts';
import {pt} from '../src/i18n/pt-BR.ts';
// Issue 08 of slice 6: undoing the completion of an occurrence whose successor exists (REQ-TAR-005b, Q102, Q195).

const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const account=id(1),device=id(2),first=id(3),series=id(4),second=id(5),child=id(6),secondChild=id(7),third=id(8);
const TC={timezone:'America/Sao_Paulo',dayStartHour:4};
const T0='2026-11-16T15:00:00.000Z',later='2026-11-16T15:10:00.000Z',day='2026-11-16';
const op=(n:number,command:Command,at=T0):Operation=>({operationId:id(100+n),deviceId:device,clientSequence:n,occurredAt:at,dependsOn:[],command});
const create=(taskId:string,extra:Partial<Extract<Command,{type:'task.create'}>>={}):Command=>({type:'task.create',taskId,title:'Regar plantas',notes:null,
  priority:'high',dueDate:null,dueAt:null,parentId:null,tagIds:[],reminderEnabled:true,sortOrder:0,createdAt:T0,...extra} as Command);
const complete=(taskId:string,successorTaskId:string|null,successorSubtaskIds:string[]=[],at=T0):Command=>({type:'task.complete',taskId,completedAt:at,dayKey:day,timeContext:TC,
  successorTaskId,successorSubtaskIds});
const uncomplete=(taskId:string):Command=>({type:'task.uncomplete',taskId});
/** A daily series whose template has one subtask, the first occurrence completed with `second` (+ `secondChild`). */
const completed=():Operation[]=>[op(1,create(first,{dueDate:day})),op(2,create(child,{parentId:first,priority:'none'})),
  op(3,{type:'series.split',taskId:first,seriesId:series,rrule:'FREQ=DAILY',anchorDate:day}),op(4,complete(first,second,[secondChild]))];
const find=(tasks:readonly Task[],taskId:string)=>tasks.find(item=>item.taskId===taskId);

test('an untouched successor is withdrawn with its subtasks and the previous occurrence reopens (REQ-TAR-005b, Q195)',()=>{
  const view=projectTasks([],[...completed(),op(5,uncomplete(first),later)],'America/Sao_Paulo');
  assert.equal(find(view.tasks,first)?.status,'todo');
  assert.equal(find(view.tasks,second),undefined);
  assert.equal(find(view.tasks,secondChild),undefined);
  assert.deepEqual(view.withdrawn.map(item=>[item.taskId,item.withdrawnAt]).sort(),[[second,later],[secondChild,later]].sort());
  // At most one open occurrence, and the XP of the first is reverted within 24 h.
  assert.equal(view.tasks.filter(item=>item.seriesId===series&&item.status==='todo').length,1);
  assert.equal(view.xpDelta,0);
});

test('redo restores the same successor, id and position, without a new grant (Q195, REQ-GAM-003a)',()=>{
  const view=projectTasks([],[...completed(),op(5,uncomplete(first),later),op(6,complete(first,second,[secondChild],later),later)],'America/Sao_Paulo');
  assert.equal(find(view.tasks,second)?.seriesPosition,2);
  assert.equal(find(view.tasks,second)?.generatedUntouched,true);
  assert.equal(find(view.tasks,second)?.withdrawnAt,null);
  assert.equal(find(view.tasks,secondChild)?.parentId,second);
  assert.equal(view.withdrawn.length,0);
  assert.equal(view.tasks.filter(item=>item.seriesId===series).length,2);
  // A redo with another successor id (another device) still restores the withdrawn row: no second position.
  const foreign=projectTasks([],[...completed(),op(5,uncomplete(first),later),op(6,complete(first,third,[],later),later)],'America/Sao_Paulo');
  assert.equal(find(foreign.tasks,third),undefined);
  assert.equal(find(foreign.tasks,second)?.seriesPosition,2);
  // Repeating the undo/redo pair never duplicates a position.
  const twice=projectTasks([],[...completed(),op(5,uncomplete(first),later),op(6,complete(first,second,[secondChild],later),later),op(7,uncomplete(first),later),
    op(8,complete(first,second,[secondChild],later),later)],'America/Sao_Paulo');
  assert.equal(twice.tasks.filter(item=>item.seriesId===series).length,2);
});

test('any use of the successor on this device blocks the undo: nothing reopens, no XP changes (edge case 13, Q102)',()=>{
  const touches:[string,Command][]=[
    ['title',{type:'task.patch',taskId:second,patch:{title:'Regar só hoje'}}],
    ['status',{type:'task.patch',taskId:second,patch:{status:'doing'}}],
    ['complete',complete(second,third)],
    ['skip',{type:'task.skipOccurrence',taskId:second,timeContext:TC,successorTaskId:third,successorSubtaskIds:[]}],
    ['delete',{type:'task.delete',taskId:second}],
    ['subtask complete',complete(secondChild,null)],
    ['subtask patch',{type:'task.patch',taskId:secondChild,patch:{title:'Outra'}}],
    ['subtask create',create(id(50),{parentId:second,priority:'none'})]];
  const before=projectTasks([],completed(),'America/Sao_Paulo').xpDelta;
  for(const [name,touch] of touches) {
    const used=projectTasks([],[...completed(),op(5,touch)],'America/Sao_Paulo');
    assert.ok(used.undoBlocked.has(first),name);
    const view=projectTasks([],[...completed(),op(5,touch),op(6,uncomplete(first),later)],'America/Sao_Paulo');
    assert.equal(find(view.tasks,first)?.status,'done',name);
    assert.equal(view.withdrawn.length,0,name);
    assert.equal(view.xpDelta,used.xpDelta,name);
  }
  assert.ok(before>0);
  assert.equal(projectTasks([],completed(),'America/Sao_Paulo').undoBlocked.has(first),false);
});

test('the undo outcome is plain without a successor and follows the canonical mark (G22)',()=>{
  const occurrence={taskId:first,parentId:null,seriesId:series,seriesPosition:1,status:'done' as const,generatedUntouched:false,withdrawnAt:null};
  const successor={...occurrence,taskId:second,seriesPosition:2,status:'todo' as const,generatedUntouched:true};
  assert.deepEqual(undoOutcome([occurrence],occurrence),{kind:'plain'});
  assert.deepEqual(undoOutcome([occurrence,successor],occurrence),{kind:'withdraw',successorId:second});
  assert.deepEqual(undoOutcome([occurrence,{...successor,generatedUntouched:false}],occurrence),{kind:'blocked'});
  assert.deepEqual(undoOutcome([occurrence,{...successor,withdrawnAt:T0}],occurrence),{kind:'plain'});
  assert.deepEqual(undoOutcome([occurrence],occurrence,[2]),{kind:'blocked'});
});

const canonical=(task:Partial<Task>&{taskId:string}):Entity=>({kind:'task',value:{title:'Regar plantas',notes:null,status:'todo',priority:'high',dueDate:day,dueAt:null,
  parentId:null,seriesId:series,seriesPosition:1,generatedUntouched:false,reminderEnabled:true,tagIds:[],completedAt:null,sortOrder:0,createdAt:T0,updatedAt:T0,
  deletedAt:null,revision:'3',withdrawnAt:null,...task} as Task});
const seriesEntity:Entity={kind:'taskSeries',value:{seriesId:series,rrule:'FREQ=DAILY',anchorDate:day,untilDate:null,count:null,endedAt:null,templateTitle:'Regar plantas',
  templateNotes:null,templatePriority:'high',templateTagIds:[],templateDueTime:null,templateSubtasks:[],createdAt:T0,updatedAt:T0,deletedAt:null,revision:'3'} as TaskSeries};

test('a canonical withdrawn successor is hidden and a pending redo restores it',()=>{
  const base=[seriesEntity,canonical({taskId:first}),canonical({taskId:second,seriesPosition:2,dueDate:'2026-11-17',generatedUntouched:true,withdrawnAt:later})];
  const view=projectTasks(base,[],'America/Sao_Paulo');
  assert.equal(find(view.tasks,second),undefined);
  assert.equal(view.withdrawn[0]?.taskId,second);
  const redo=projectTasks(base,[op(1,complete(first,second,[],later),later)],'America/Sao_Paulo');
  assert.equal(find(redo.tasks,second)?.seriesPosition,2);
  // Intents on the withdrawn successor do not apply (the server answers resource_inaccessible).
  const edited=projectTasks(base,[op(1,{type:'task.patch',taskId:second,patch:{title:'Outra'}})],'America/Sao_Paulo');
  assert.equal(edited.withdrawn[0]?.title,'Regar plantas');
});

test('a late successor_in_use rejection is recoverable and the canonical completion stays (REQ-SYN-017)',()=>{
  const directory=mkdtempSync(join(tmpdir(),'ritmo-task-undo-'));
  const store=openTestStore(join(directory,'account.db'),account,device);
  try {
    store.seedProfile({accountId:account,displayName:'Pessoa',timeContext:TC,plan:'free',onboardedAt:'2026-11-01T12:00:00.000Z',analyticsConsentAt:null,revision:'1'});
    for(const item of completed()) store.enqueue(item.command,item.operationId,item.occurredAt);
    const xp=store.view(day).totalXp;
    // The undo is projected offline (the successor is untouched here) ...
    const undo=store.enqueue(uncomplete(first),id(120),later);
    assert.equal(store.presentation(day).taskDetails.tasks.find(item=>item.taskId===first)?.status,'todo');
    // ... and the server refuses it because another device used the successor: no apparent acceptance.
    store.applyAck([{receipt:{operationId:undo.operationId,operationHash:operationHash(undo),status:'rejected',error:{code:'successor_in_use',fields:[],dependencyIds:[]}},replayed:false}]);
    assert.equal(store.presentation(day).taskDetails.tasks.find(item=>item.taskId===first)?.status,'done');
    assert.ok(store.presentation(day).taskDetails.tasks.some(item=>item.taskId===second));
    assert.equal(store.view(day).totalXp,xp);
    const item=store.recovery().find(entry=>entry.operation.operationId===undo.operationId);
    assert.equal(item?.error.code,'successor_in_use');
    assert.ok(pt.rejectionReasons.successor_in_use.length>0);
  } finally {store.close();rmSync(directory,{recursive:true,force:true});}
});

// Issue 11 of slice 6 (review findings): the projection reaches the same result as the server.

// Q242 (20/11/2026, issue 11 criterion 2): "esta e as próximas" is an edit of the successor (REQ-TAR-005b), so the undo
// of the previous completion is refused once its series was ended by series.split after it; "não repete" is not a split.
test('undo after a split finds the moved successor and refuses it (Q242, REQ-TAR-005b, issue 11 criterion 2)',()=>{
  const split=[...completed(),op(5,{type:'task.patch',taskId:second,patch:{title:'Regar e adubar'}}),
    op(6,{type:'series.split',taskId:second,seriesId:id(60),rrule:'FREQ=WEEKLY',anchorDate:'2026-11-17'})];
  const view=projectTasks([],[...split,op(7,uncomplete(first),later)],'America/Sao_Paulo');
  assert.equal(find(view.tasks,first)?.status,'done');
  assert.ok(view.undoBlocked.has(first));
  assert.equal(projectTasks([],[...split,op(7,{type:'task.patch',taskId:first,patch:{status:'todo'}},later)],'America/Sao_Paulo').tasks.find(item=>item.taskId===first)?.status,'done');
  // The same from the pull: the old series ended at the instant the new one was created.
  const ended='2026-11-16T15:05:00.000Z';
  const pulled:Entity[]=[{kind:'taskSeries',value:{...seriesEntity.value as TaskSeries,endedAt:ended,endReason:'split'}},
    {kind:'taskSeries',value:{...seriesEntity.value as TaskSeries,seriesId:id(60),rrule:'FREQ=WEEKLY',anchorDate:'2026-11-17',createdAt:ended}},
    canonical({taskId:first,status:'done',completedAt:T0}),canonical({taskId:second,seriesId:id(60),seriesPosition:1,dueDate:'2026-11-17'})];
  assert.ok(projectTasks(pulled,[],'America/Sao_Paulo').undoBlocked.has(first));
  // "Não repete" then completing: the series ended without a split, the undo is the plain one.
  const alone:Entity[]=[{kind:'taskSeries',value:{...seriesEntity.value as TaskSeries,endedAt:ended,endReason:'ended'}},canonical({taskId:first,status:'done',completedAt:later})];
  assert.equal(projectTasks(alone,[],'America/Sao_Paulo').undoBlocked.has(first),false);
  assert.equal(find(projectTasks(alone,[op(1,uncomplete(first),later)],'America/Sao_Paulo').tasks,first)?.status,'todo');
});

// Q243 (20/11/2026): the split is the explicit `endReason` of the old series, never an equality of instants. A series
// ended by series.end while another series was created at the same instant is not a split.
test('an end and a new series at the same instant are not a split (Q243)',()=>{
  const at='2026-11-16T15:05:00.000Z';
  const base:Entity[]=[{kind:'taskSeries',value:{...seriesEntity.value as TaskSeries,endedAt:at,endReason:'ended'}},
    {kind:'taskSeries',value:{...seriesEntity.value as TaskSeries,seriesId:id(61),createdAt:at}},
    canonical({taskId:first,status:'done',completedAt:later}),canonical({taskId:id(62),seriesId:id(61),seriesPosition:1})];
  assert.equal(projectTasks(base,[],'America/Sao_Paulo').undoBlocked.has(first),false);
  assert.equal(find(projectTasks(base,[op(1,uncomplete(first),later)],'America/Sao_Paulo').tasks,first)?.status,'todo');
  // The local intents record the reason too.
  const split=projectTasks([],[...completed(),op(5,{type:'series.split',taskId:second,seriesId:id(60),rrule:'FREQ=WEEKLY',anchorDate:'2026-11-17'})],'America/Sao_Paulo');
  assert.equal(split.series.find(item=>item.seriesId===series)?.endReason,'split');
  const ended=projectTasks([],[...completed(),op(5,{type:'series.end',seriesId:series})],'America/Sao_Paulo');
  assert.equal(ended.series.find(item=>item.seriesId===series)?.endReason,'ended');
});

// Criterion 3 (Q196): the 24 h window counts from the completion that produced the grant, carried by the pull as
// `anchorAt`, never from the completedAt of a later re-completion.
test('the 24 h window of a re-completed task counts from the grant anchor, as on the server (Q196, issue 11 criterion 3)',()=>{
  const anchor='2026-11-16T15:00:00.000Z',redo='2026-11-17T10:00:00.000Z',grant=id(70),task=id(71);
  const base:Entity[]=[canonical({taskId:task,seriesId:null,seriesPosition:null,status:'done',completedAt:redo}),
    {kind:'xpDecision',value:{sourceType:'task_completion',sourceId:task,outcome:'granted',grantId:grant,revision:'3'}},
    {kind:'xpGrant',value:{sourceType:'task_completion',sourceId:task,grantId:grant,amount:12,dayKey:day,module:'tasks',budgetCost:12,active:true,anchorAt:anchor,revision:'3'}}];
  // More than 24 h after the anchor, less than 24 h after the re-completion: the server preserves the grant.
  const view=projectTasks(base,[op(1,uncomplete(task),'2026-11-17T16:00:00.000Z')],'America/Sao_Paulo');
  assert.equal(find(view.tasks,task)?.status,'todo');
  assert.equal(view.xpDelta,0);
  // Within 24 h of the anchor the grant is reverted.
  assert.equal(projectTasks(base,[op(1,uncomplete(task),'2026-11-17T14:00:00.000Z')],'America/Sao_Paulo').xpDelta,-12);
});

// Criterion 4: a successor deleted on another device (known from the pull) refuses the undo, as the server does.
test('a canonically deleted successor blocks the undo like the server (successor_in_use, issue 11 criterion 4)',()=>{
  const base:Entity[]=[seriesEntity,canonical({taskId:first,status:'done',completedAt:T0}),
    canonical({taskId:second,seriesPosition:2,dueDate:'2026-11-17',generatedUntouched:true,revision:'4'}),
    {kind:'tombstone',value:{entityKind:'task',entityId:second,deletedAt:later,revision:'5'}}];
  assert.ok(projectTasks(base,[],'America/Sao_Paulo').undoBlocked.has(first));
  const view=projectTasks(base,[op(1,uncomplete(first),later)],'America/Sao_Paulo');
  assert.equal(find(view.tasks,first)?.status,'done');
  assert.equal(find(view.tasks,second),undefined);
});

// Criterion 4 after a full snapshot: the deleted successor is only a tombstone. Q271 (21/11/2026): the tombstone keeps
// its seriesId/seriesPosition, so the projection applies the server rule (a later row that is not free, even deleted).
test('after a snapshot a deleted successor still blocks the undo (issue 11 criterion 4, Q271)',()=>{
  const base:Entity[]=[seriesEntity,canonical({taskId:first,status:'done',completedAt:T0}),
    {kind:'tombstone',value:{entityKind:'task',entityId:second,deletedAt:later,revision:'5',seriesId:series,seriesPosition:2}}];
  assert.ok(projectTasks(base,[],'America/Sao_Paulo').undoBlocked.has(first));
  assert.equal(find(projectTasks(base,[op(1,uncomplete(first),later)],'America/Sao_Paulo').tasks,first)?.status,'done');
  // An exhausted series generated nothing: the undo is the plain one.
  const exhausted:Entity[]=[{kind:'taskSeries',value:{...seriesEntity.value as TaskSeries,rrule:'FREQ=DAILY;COUNT=1',count:1}},
    canonical({taskId:first,status:'done',completedAt:T0})];
  assert.equal(projectTasks(exhausted,[],'America/Sao_Paulo').undoBlocked.has(first),false);
  // Overdue positions past UNTIL are skipped: nothing was generated either.
  const overdue:Entity[]=[{kind:'taskSeries',value:{...seriesEntity.value as TaskSeries,rrule:'FREQ=DAILY;UNTIL=20261117',untilDate:'2026-11-17'}},
    canonical({taskId:first,status:'done',completedAt:'2026-11-20T15:00:00.000Z'})];
  assert.equal(projectTasks(overdue,[],'America/Sao_Paulo').undoBlocked.has(first),false);
});

// Q271 (21/11/2026): no estimate from the canonical completedAt. A daily series with UNTIL on day D, its overdue
// occurrence completed at 23:58 of D with the device clock 3 min fast: the server dated the completion D+1, generated
// no successor and accepts the undo; the projection does the same although completedAt (clamped) is still on D.
test('Q271: with no later row and no split the undo is plain, whatever the canonical completedAt says',()=>{
  const until:Entity={kind:'taskSeries',value:{...seriesEntity.value as TaskSeries,anchorDate:'2026-11-14',rrule:'FREQ=DAILY;UNTIL=20261116',untilDate:'2026-11-16'}};
  const base:Entity[]=[until,canonical({taskId:first,dueDate:'2026-11-14',status:'done',completedAt:'2026-11-17T02:58:00.000Z'})];
  assert.equal(projectTasks(base,[],'America/Sao_Paulo').undoBlocked.has(first),false);
  assert.equal(find(projectTasks(base,[op(1,uncomplete(first),'2026-11-17T03:02:00.000Z')],'America/Sao_Paulo').tasks,first)?.status,'todo');
});

// Q271: "Excluir a série" (series.end + delete of the open occurrence) seen only after a snapshot. The tombstone keeps the
// position, so the projection refuses the undo of the previous occurrence like the server (no longer the Q244 divergence).
test('Q271: an ended series whose successor was deleted blocks the undo after a snapshot, as the server',()=>{
  const ended:Entity={kind:'taskSeries',value:{...seriesEntity.value as TaskSeries,endedAt:later,endReason:'ended'}};
  const base:Entity[]=[ended,canonical({taskId:first,status:'done',completedAt:T0}),
    {kind:'tombstone',value:{entityKind:'task',entityId:second,deletedAt:later,revision:'5',seriesId:series,seriesPosition:2}}];
  assert.ok(projectTasks(base,[],'America/Sao_Paulo').undoBlocked.has(first));
  assert.equal(find(projectTasks(base,[op(1,uncomplete(first),later)],'America/Sao_Paulo').tasks,first)?.status,'done');
});
