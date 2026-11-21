import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openTestStore} from './support/store.ts';
import type {Command,Entity,Task,TaskSeries} from '../src/core/sync/protocol.ts';
import {projectTasks} from '../src/features/tasks/domain/project.ts';
import {NO_RECURRENCE,firstDate,formOfSeries,occurrenceRule,plannedSuccessor,remainingCount,ruleOf,activeSeries} from '../src/features/tasks/domain/series.ts';
// Issue 07 of slice 6: recurring series in the app (REQ-TAR-005/005a, Q103–Q106, Q177, Q193, Q194, Q208).

const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const account=id(1),device=id(2),first=id(3),series=id(4),second=id(5),child=id(6),secondChild=id(7),third=id(8),tag=id(9);
const TC={timezone:'America/Sao_Paulo',dayStartHour:4};
// 2026-11-16 (Monday) 12:00 in São Paulo.
const T0='2026-11-16T15:00:00.000Z',day='2026-11-16';
const create=(taskId:string,extra:Partial<Extract<Command,{type:'task.create'}>>={}):Command=>({type:'task.create',taskId,title:'Regar plantas',notes:'Varanda',
  priority:'high',dueDate:null,dueAt:null,parentId:null,tagIds:[],reminderEnabled:true,sortOrder:0,createdAt:T0,...extra} as Command);
const complete=(taskId:string,successorTaskId:string|null,successorSubtaskIds:string[]=[],at=T0):Command=>({type:'task.complete',taskId,completedAt:at,dayKey:day,timeContext:TC,
  successorTaskId,successorSubtaskIds});
const profile:Extract<Entity,{kind:'profile'}>['value']={accountId:account,displayName:'Pessoa',timeContext:TC,plan:'free',onboardedAt:'2026-11-01T12:00:00.000Z',analyticsConsentAt:null,revision:'1'};
function withStore(name:string,work:(store:ReturnType<typeof openTestStore>)=>void) {
  const directory=mkdtempSync(join(tmpdir(),'ritmo-task-series-'+name+'-'));
  const store=openTestStore(join(directory,'account.db'),account,device);
  try {store.seedProfile(profile);work(store);} finally {store.close();rmSync(directory,{recursive:true,force:true});}
}
const details=(store:ReturnType<typeof openTestStore>)=>store.presentation(day).taskDetails;
const task=(store:ReturnType<typeof openTestStore>,taskId:string)=>details(store).tasks.find(item=>item.taskId===taskId);

test('the editor form produces the canonical Q208 rule anchored on the deadline',()=>{
  assert.deepEqual(ruleOf(NO_RECURRENCE,day),{ok:true,rrule:null});
  assert.deepEqual(ruleOf({...NO_RECURRENCE,kind:'daily'},day),{ok:true,rrule:'FREQ=DAILY'});
  assert.deepEqual(ruleOf({...NO_RECURRENCE,kind:'weekly',interval:'2',byDay:['TH','MO'],end:'count',count:'10'},day),{ok:true,rrule:'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH;COUNT=10'});
  assert.deepEqual(ruleOf({...NO_RECURRENCE,kind:'monthly',monthDay:'16',end:'until',until:'31/12/2026'},day),{ok:true,rrule:'FREQ=MONTHLY;BYMONTHDAY=16;UNTIL=20261231'});
  assert.deepEqual(ruleOf({...NO_RECURRENCE,kind:'daily',interval:'0'},day),{ok:false,error:'invalid'});
  assert.deepEqual(ruleOf({...NO_RECURRENCE,kind:'monthly',monthDay:'32'},day),{ok:false,error:'invalid'});
  assert.deepEqual(ruleOf({...NO_RECURRENCE,kind:'daily',end:'until',until:'01/11/2026'},day),{ok:false,error:'invalid'});
  assert.deepEqual(ruleOf({...NO_RECURRENCE,kind:'daily',end:'count',count:''},day),{ok:false,error:'invalid'});
});

test('Q222: an anchor outside the rule is valid; position 1 is the first matching date on or after it',()=>{
  // 2026-11-15 is a Sunday; BYMONTHDAY=31 anchored on the 16th.
  assert.deepEqual(ruleOf({...NO_RECURRENCE,kind:'weekly',byDay:['MO']},'2026-11-15'),{ok:true,rrule:'FREQ=WEEKLY;BYDAY=MO'});
  assert.deepEqual(ruleOf({...NO_RECURRENCE,kind:'monthly',monthDay:'31'},day),{ok:true,rrule:'FREQ=MONTHLY;BYMONTHDAY=31'});
  assert.equal(firstDate('FREQ=WEEKLY;BYDAY=MO','2026-11-15'),'2026-11-16');
  assert.equal(firstDate('FREQ=MONTHLY;BYMONTHDAY=31',day),'2026-11-30');
  assert.equal(firstDate('FREQ=DAILY',day),day);
  // A rule without any date on or after the anchor cannot start a series.
  assert.deepEqual(ruleOf({...NO_RECURRENCE,kind:'weekly',byDay:['MO'],end:'until',until:'15/11/2026'},'2026-11-15'),{ok:false,error:'invalid'});
});

test('Q222: offline, the open occurrence moves to position 1 keeping its local time, as the server does',()=>withStore('q222',store=>{
  store.enqueue(create(first,{dueDate:'2026-11-15',series:{seriesId:series,rrule:'FREQ=WEEKLY;BYDAY=MO',anchorDate:'2026-11-15'}}),id(20),T0);
  assert.deepEqual([task(store,first)?.dueDate,task(store,first)?.seriesPosition],['2026-11-16',1]);
  assert.equal(details(store).series.find(item=>item.seriesId===series)?.anchorDate,'2026-11-16');
  store.enqueue(complete(first,second),id(21),T0);
  assert.equal(task(store,second)?.dueDate,'2026-11-23');
  // Timed: Sunday 09:30 in São Paulo becomes the 20th at 09:30.
  store.enqueue(create(third,{dueAt:'2026-11-15T12:30:00.000Z'}),id(22),T0);
  store.enqueue({type:'series.split',taskId:third,seriesId:id(40),rrule:'FREQ=MONTHLY;BYMONTHDAY=20',anchorDate:'2026-11-15'},id(23),T0);
  assert.deepEqual([task(store,third)?.dueDate,task(store,third)?.dueAt],[null,'2026-11-20T12:30:00.000Z']);
  // A rule without position 1 is refused by the server: the projection keeps the task as it was.
  store.enqueue(create(id(41),{dueDate:'2026-11-15'}),id(24),T0);
  store.enqueue({type:'series.split',taskId:id(41),seriesId:id(42),rrule:'FREQ=WEEKLY;BYDAY=MO;UNTIL=20261115',anchorDate:'2026-11-15'},id(25),T0);
  assert.deepEqual([task(store,id(41))?.seriesId,task(store,id(41))?.dueDate],[null,'2026-11-15']);
}));

test('Q237: canceling the open occurrence projects the next one; reopening it follows the undo rule',()=>withStore('q237',store=>{
  store.enqueue(create(first,{dueDate:day,series:{seriesId:series,rrule:'FREQ=WEEKLY',anchorDate:day}}),id(20),T0);
  store.enqueue({type:'task.patch',taskId:first,patch:{status:'canceled'},timeContext:TC,successorTaskId:second,successorSubtaskIds:[]},id(21),T0);
  assert.equal(task(store,first)?.status,'canceled');
  assert.deepEqual([task(store,second)?.dueDate,task(store,second)?.seriesPosition,task(store,second)?.generatedUntouched],['2026-11-23',2,true]);
  // Reopening withdraws the untouched successor; canceling again restores the same one.
  store.enqueue({type:'task.patch',taskId:first,patch:{status:'todo'}},id(22),T0);
  assert.equal(task(store,second),undefined);
  assert.equal(details(store).tasks.filter(item=>item.seriesId===series&&(item.status==='todo'||item.status==='doing')).length,1);
  store.enqueue({type:'task.patch',taskId:first,patch:{status:'canceled'},timeContext:TC,successorTaskId:second,successorSubtaskIds:[]},id(23),T0);
  assert.equal(task(store,second)?.status,'todo');
  // Used successor: reopening the canceled occurrence changes nothing and is blocked for the pre-check.
  store.enqueue({type:'task.patch',taskId:second,patch:{title:'Usada'}},id(24),T0);
  assert.equal(details(store).undoBlocked.has(first),true);
  store.enqueue({type:'task.patch',taskId:first,patch:{status:'doing',title:'Outra'}},id(25),T0);
  assert.deepEqual([task(store,first)?.status,task(store,first)?.title],['canceled','Regar plantas']);
}));

test('leaving done by patch follows the successor rule: never two open occurrences (REQ-TAR-005b)',()=>withStore('reopen',store=>{
  store.enqueue(create(first,{dueDate:day,series:{seriesId:series,rrule:'FREQ=DAILY',anchorDate:day}}),id(20),T0);
  store.enqueue(complete(first,second),id(21),T0);
  store.enqueue({type:'task.patch',taskId:first,patch:{status:'doing'}},id(22),T0);
  assert.equal(task(store,first)?.status,'doing');assert.equal(task(store,second),undefined);
  assert.equal(details(store).withdrawn.some(item=>item.taskId===second),true);
  store.enqueue(complete(first,second),id(23),T0);
  store.enqueue(complete(second,third),id(24),T0);
  assert.equal(details(store).undoBlocked.has(first),true);
  store.enqueue({type:'task.patch',taskId:first,patch:{status:'todo'}},id(25),T0);
  assert.equal(task(store,first)?.status,'done');
  // done -> canceled keeps the successor: it already is the next occurrence.
  store.enqueue({type:'task.patch',taskId:first,patch:{status:'canceled'}},id(26),T0);
  assert.equal(task(store,first)?.status,'canceled');
  assert.equal(details(store).tasks.filter(item=>item.seriesId===series&&(item.status==='todo'||item.status==='doing')).length,1);
}));

test('the form of an occurrence shows the COUNT that remains (Q103) and an ended series edits as no recurrence',()=>{
  const value={rrule:'FREQ=WEEKLY;BYDAY=MO,TH;COUNT=10',endedAt:null};
  assert.equal(remainingCount(10,4),7);assert.equal(remainingCount(null,4),null);
  assert.deepEqual(formOfSeries(value,4),{kind:'weekly',interval:'1',byDay:['MO','TH'],monthDay:'',end:'count',count:'7',until:''});
  assert.equal(occurrenceRule(value,4),'FREQ=WEEKLY;BYDAY=MO,TH;COUNT=7');
  assert.deepEqual(formOfSeries({...value,endedAt:T0},4),NO_RECURRENCE);
  assert.equal(activeSeries({seriesId:series,status:'todo'},[{seriesId:series,endedAt:T0}]),null);
  assert.equal(activeSeries({seriesId:series,status:'done'},[{seriesId:series,endedAt:null}]),null);
});

test('the successor follows the scheduled date, skips overdue positions and stops at COUNT (edge cases 2, 3)',()=>{
  const daily={rrule:'FREQ=DAILY;COUNT=12',anchorDate:'2026-11-05',endedAt:null};
  assert.deepEqual(plannedSuccessor(daily,1,day),{position:12,date:'2026-11-16'});
  assert.equal(plannedSuccessor(daily,12,day),null);
  assert.deepEqual(plannedSuccessor({...daily,anchorDate:day},1,day),{position:2,date:'2026-11-17'});
  assert.equal(plannedSuccessor({...daily,endedAt:T0},1,day),null);
});

test('completing an occurrence projects one successor from the template with reopened subtasks (Q104, Q193, Q194)',()=>withStore('successor',store=>{
  store.enqueue({type:'tag.create',tagId:tag,name:'Casa',colorToken:null},id(20),T0);
  store.enqueue(create(first,{dueAt:'2026-11-16T12:30:00.000Z',tagIds:[tag]}),id(21),T0);
  store.enqueue(create(child,{parentId:first,priority:'none'}),id(22),T0);
  // Recurrence set on edit: the task becomes position 1 and its state the template.
  const made=store.enqueue({type:'series.split',taskId:first,seriesId:series,rrule:'FREQ=DAILY;COUNT=3',anchorDate:day},id(23),T0);
  assert.deepEqual(made.dependsOn,[id(21)]);
  const template=details(store).series.find(item=>item.seriesId===series)!;
  assert.equal(template.templateDueTime,'09:30');assert.deepEqual(template.templateSubtasks,['Regar plantas']);assert.deepEqual(template.templateTagIds,[tag]);
  assert.equal(task(store,first)?.seriesPosition,1);
  store.enqueue(complete(child,null),id(24),T0);
  const done=store.enqueue(complete(first,second,[secondChild]),id(25),T0);
  assert.deepEqual(done.dependsOn,[id(21),id(23)]);
  const successor=task(store,second)!;
  assert.equal(successor.seriesPosition,2);assert.equal(successor.dueAt,'2026-11-17T12:30:00.000Z');assert.equal(successor.generatedUntouched,true);
  assert.equal(successor.notes,'Varanda');assert.deepEqual(successor.tagIds,[tag]);assert.equal(successor.local,true);
  assert.equal(task(store,secondChild)?.status,'todo');assert.equal(task(store,secondChild)?.parentId,second);
  // One open occurrence per series; the completed one is in "Concluídas".
  assert.equal(details(store).tasks.filter(item=>item.seriesId===series&&item.status==='todo').length,1);
  // An edit of the successor depends on the completion that created it, and "só esta" does not reach the template.
  const only=store.enqueue({type:'task.patch',taskId:second,patch:{title:'Regar só hoje'}},id(26),T0);
  assert.deepEqual(only.dependsOn,[id(25)]);
  assert.equal(task(store,second)?.generatedUntouched,false);
  store.enqueue(complete(second,third,[id(30)],'2026-11-16T15:01:00.000Z'),id(27),'2026-11-16T15:01:00.000Z');
  assert.equal(task(store,third)?.title,'Regar plantas');assert.equal(task(store,third)?.seriesPosition,3);
  // Each occurrence is its own grant: 12 + 12 XP (high priority), the subtask gives none.
  assert.equal(store.presentation(day).totalXp,24);
}));

test('ten days without completing a daily keep one overdue occurrence; completing it skips the missed positions',()=>withStore('overdue',store=>{
  store.enqueue(create(first,{dueDate:'2026-11-05',series:{seriesId:series,rrule:'FREQ=DAILY;COUNT=12',anchorDate:'2026-11-05'}}),id(20),T0);
  let view=store.presentation(day);
  assert.equal(view.tasks.groups.find(group=>group.key==='overdue')?.tasks.length,1);
  assert.equal(view.taskDetails.tasks.length,1);
  store.enqueue(complete(first,second),id(21),T0);
  view=store.presentation(day);
  assert.equal(task(store,second)?.seriesPosition,12);assert.equal(task(store,second)?.dueDate,day);
  assert.equal(view.tasks.groups.find(group=>group.key==='today')?.tasks[0]?.taskId,second);
}));

test('"Pular esta" keeps the position as skipped, outside "Concluídas", without XP (Q106, Q177, edge case 15)',()=>withStore('skip',store=>{
  store.enqueue(create(first,{dueDate:day,series:{seriesId:series,rrule:'FREQ=WEEKLY;COUNT=2',anchorDate:day}}),id(20),T0);
  store.enqueue({type:'task.skipOccurrence',taskId:first,timeContext:TC,successorTaskId:second,successorSubtaskIds:[]},id(21),T0);
  const view=store.presentation(day);
  assert.equal(task(store,first)?.status,'skipped');assert.equal(task(store,second)?.dueDate,'2026-11-23');
  assert.equal(view.tasks.done.length,0);assert.equal(view.totalXp,0);
  // The last position ends the series: nothing more is projected.
  store.enqueue({type:'task.skipOccurrence',taskId:second,timeContext:TC,successorTaskId:third,successorSubtaskIds:[]},id(22),T0);
  assert.equal(task(store,third),undefined);
  assert.equal(details(store).tasks.filter(item=>item.status==='todo').length,0);
}));

test('"esta e as próximas" ends the old series and starts a new one on the occurrence (Q103, edge case 11)',()=>withStore('split',store=>{
  store.enqueue(create(first,{dueDate:day,reminderEnabled:false,series:{seriesId:series,rrule:'FREQ=DAILY;COUNT=5',anchorDate:day}}),id(20),T0);
  store.enqueue(complete(first,second),id(21),T0);
  store.enqueue({type:'task.patch',taskId:second,patch:{title:'Regar e adubar'}},id(22),T0);
  store.enqueue({type:'series.split',taskId:second,seriesId:id(40),rrule:'FREQ=WEEKLY;COUNT=4',anchorDate:'2026-11-17'},id(23),T0);
  const all=details(store).series;
  assert.notEqual(all.find(item=>item.seriesId===series)?.endedAt,null);
  assert.deepEqual([all.find(item=>item.seriesId===id(40))?.templateTitle,all.find(item=>item.seriesId===id(40))?.count],['Regar e adubar',4]);
  assert.deepEqual([task(store,second)?.seriesId,task(store,second)?.seriesPosition],[id(40),1]);
  store.enqueue(complete(second,third),id(24),T0);
  assert.deepEqual([task(store,third)?.dueDate,task(store,third)?.reminderEnabled,task(store,third)?.seriesId],['2026-11-24',false,id(40)]);
}));

test('"Excluir a série" ends it and keeps the completed occurrences (Q106)',()=>withStore('end',store=>{
  store.enqueue(create(first,{dueDate:day,series:{seriesId:series,rrule:'FREQ=DAILY',anchorDate:day}}),id(20),T0);
  store.enqueue(complete(first,second),id(21),T0);
  const end=store.enqueue({type:'series.end',seriesId:series},id(22),T0);
  assert.deepEqual(end.dependsOn,[id(20)]);
  store.enqueue({type:'task.delete',taskId:second},id(23),T0);
  const view=store.presentation(day);
  assert.equal(view.taskDetails.series[0]?.endedAt,T0);
  assert.deepEqual(view.tasks.done.map(item=>item.taskId),[first]);
  assert.equal(view.tasks.groups.length,0);assert.equal(view.totalXp,12);
}));

test('a position already generated by another device is never duplicated locally (Q194)',()=>{
  const canonical:Task={taskId:first,title:'Regar plantas',notes:null,status:'todo',priority:'none',dueDate:day,dueAt:null,parentId:null,seriesId:series,seriesPosition:1,
    generatedUntouched:false,reminderEnabled:true,tagIds:[],completedAt:null,sortOrder:0,createdAt:T0,updatedAt:T0,deletedAt:null,revision:'3'};
  const seriesValue:TaskSeries={seriesId:series,rrule:'FREQ=DAILY',anchorDate:day,untilDate:null,count:null,endedAt:null,templateTitle:'Regar plantas',templateNotes:null,
    templatePriority:'none',templateTagIds:[],templateDueTime:null,templateSubtasks:[],createdAt:T0,updatedAt:T0,deletedAt:null,revision:'3'};
  const other:Task={...canonical,taskId:id(50),seriesPosition:2,dueDate:'2026-11-17',generatedUntouched:true,revision:'4'};
  const base:Entity[]=[{kind:'task',value:{...canonical,status:'done',completedAt:T0,revision:'4'}},{kind:'task',value:other},{kind:'taskSeries',value:seriesValue}];
  const pending=[{operationId:id(60),deviceId:device,clientSequence:1,occurredAt:T0,dependsOn:[],command:complete(first,second)}];
  const projection=projectTasks(base,pending,TC.timezone);
  assert.equal(projection.tasks.some(item=>item.taskId===second),false);
  assert.equal(projection.tasks.filter(item=>item.seriesPosition===2).length,1);
});

test('a deleted tag leaves the template of the projected successors (spec/06 §8.3)',()=>withStore('tag',store=>{
  store.enqueue({type:'tag.create',tagId:tag,name:'Casa',colorToken:null},id(20),T0);
  store.enqueue(create(first,{dueDate:day,tagIds:[tag],series:{seriesId:series,rrule:'FREQ=DAILY',anchorDate:day}}),id(21),T0);
  store.enqueue({type:'tag.delete',tagId:tag},id(22),T0);
  store.enqueue(complete(first,second),id(23),T0);
  assert.deepEqual(details(store).series[0]?.templateTagIds,[]);
  assert.deepEqual(task(store,second)?.tagIds,[]);
}));

// Q241 (20/11/2026, issue 11 criterion 1): completing a canceled occurrence whose successor already exists marks it
// done with normal XP and generates no new successor; the series keeps one open occurrence.
test('Q241: completing a canceled occurrence keeps its successor and generates no other',()=>{
  const at='2026-11-30T15:00:00.000Z';
  const op=(n:number,command:Command,occurredAt=T0)=>({operationId:id(30+n),deviceId:device,clientSequence:n,occurredAt,dependsOn:[],command});
  const view=projectTasks([],[op(1,create(first,{dueDate:day,series:{seriesId:series,rrule:'FREQ=WEEKLY',anchorDate:day}})),
    op(2,{type:'task.patch',taskId:first,patch:{status:'canceled'},timeContext:TC,successorTaskId:second,successorSubtaskIds:[]}),
    op(3,{type:'task.complete',taskId:first,completedAt:at,dayKey:'2026-11-30',timeContext:TC,successorTaskId:third,successorSubtaskIds:[]},at)],'America/Sao_Paulo');
  assert.equal(view.tasks.find(item=>item.taskId===first)?.status,'done');
  assert.equal(view.tasks.find(item=>item.taskId===third),undefined);
  assert.equal(view.tasks.filter(item=>item.seriesId===series&&(item.status==='todo'||item.status==='doing')).length,1);
  assert.ok(view.xpDelta>0);
});

// Q266 (21/11/2026, issue 12): a skipped occurrence that receives task.complete from another device offline is
// accepted like Q241: done with normal XP and no new successor; the series keeps one open occurrence.
test('Q266: completing a skipped occurrence marks it done with XP and generates no other successor',()=>{
  const op=(n:number,command:Command,occurredAt=T0)=>({operationId:id(40+n),deviceId:device,clientSequence:n,occurredAt,dependsOn:[],command});
  const view=projectTasks([],[op(1,create(first,{dueDate:day,series:{seriesId:series,rrule:'FREQ=WEEKLY',anchorDate:day}})),
    op(2,{type:'task.skipOccurrence',taskId:first,timeContext:TC,successorTaskId:second,successorSubtaskIds:[]}),
    op(3,complete(first,third))],'America/Sao_Paulo');
  assert.equal(view.tasks.find(item=>item.taskId===first)?.status,'done');
  assert.equal(view.tasks.find(item=>item.taskId===third),undefined);
  assert.equal(view.tasks.filter(item=>item.seriesId===series&&(item.status==='todo'||item.status==='doing')).length,1);
  assert.ok(view.xpDelta>0);
});

// Q265 (21/11/2026, issue 12): skipping or canceling near midnight with the device clock 3 min fast projects the
// successor on the civil date of the instant the device reported, as the server generates it.
test('Q265: skip and cancel project the successor on the device date of the intent',()=>{
  const fast='2026-11-17T03:01:00.000Z',overdue='2026-11-10',other=id(50),canceled=id(51),otherSeries=id(52);
  const op=(n:number,command:Command,occurredAt=T0)=>({operationId:id(53+n),deviceId:device,clientSequence:n,occurredAt,dependsOn:[],command});
  const view=projectTasks([],[op(1,create(first,{dueDate:overdue,series:{seriesId:series,rrule:'FREQ=DAILY',anchorDate:overdue}})),
    op(2,create(canceled,{dueDate:overdue,series:{seriesId:otherSeries,rrule:'FREQ=DAILY',anchorDate:overdue}})),
    op(3,{type:'task.skipOccurrence',taskId:first,timeContext:TC,successorTaskId:second,successorSubtaskIds:[]},fast),
    op(4,{type:'task.patch',taskId:canceled,patch:{status:'canceled'},timeContext:TC,successorTaskId:other,successorSubtaskIds:[]},fast)],'America/Sao_Paulo');
  assert.equal(view.tasks.find(item=>item.taskId===second)?.dueDate,'2026-11-17');
  assert.equal(view.tasks.find(item=>item.taskId===other)?.dueDate,'2026-11-17');
});
