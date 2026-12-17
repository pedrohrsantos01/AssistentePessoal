import {test} from 'node:test';
import assert from 'node:assert/strict';
import {presentTasks,subtaskProgress,TASK_LIST_POLICY,type TaskListPolicy} from '../src/features/tasks/domain/present.ts';
import {projectTasks,type ProjectedTask} from '../src/features/tasks/domain/project.ts';
import type {Entity,Operation,Task} from '../src/core/sync/protocol.ts';

const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const policy:TaskListPolicy={nextDaysThrough:7,untimed:'timedFirst'};
const base:Task={taskId:id(1),title:'Tarefa',notes:null,status:'todo',priority:'none',dueDate:null,dueAt:null,parentId:null,seriesId:null,seriesPosition:null,
  generatedUntouched:false,reminderEnabled:true,tagIds:[],completedAt:null,sortOrder:0,createdAt:'2026-11-10T12:00:00.000Z',updatedAt:'2026-11-10T12:00:00.000Z',deletedAt:null,revision:'1'};
const task=(n:number,patch:Partial<Task>={}):ProjectedTask=>({...base,taskId:id(n),...patch,local:false,limitReached:false} as ProjectedTask);
const ids=(rows:{taskId:string}[])=>rows.map(row=>row.taskId);

test('civil groups follow the fixed order, overdue first, completed and canceled leave the list (REQ-TAR-003, Q202)',()=>{
  const view=presentTasks([task(1,{dueDate:'2026-11-17'}),task(2,{dueDate:'2026-11-15'}),task(3),task(4,{dueDate:'2026-11-16'}),task(5,{dueDate:'2026-11-20'}),
    task(6,{status:'done',completedAt:'2026-11-16T12:00:00.000Z'}),task(7,{status:'canceled',updatedAt:'2026-11-14T12:00:00.000Z'}),task(8,{status:'doing',dueDate:'2026-11-16'})],
    '2026-11-16','America/Sao_Paulo',policy);
  assert.deepEqual(view.groups.map(group=>group.key),['overdue','today','tomorrow','nextDays','noDate']);
  assert.deepEqual(ids(view.groups[1]!.tasks),[id(4),id(8)]);
  assert.equal(view.groups[1]!.tasks[1]!.doing,true);
  assert.deepEqual(ids(view.done),[id(6),id(7)]);
  assert.deepEqual(ids(view.briefing),[id(2),id(4),id(8)]);
  assert.equal(view.dueCount,3);assert.equal(view.state,'list');
});

test('a timed deadline groups by its civil date in the profile timezone; date-only keeps its date (REQ-TAR-006)',()=>{
  // 02:30Z on the 17th is still the 16th in São Paulo, and already the 17th in Tokyo.
  const timed=task(1,{dueAt:'2026-11-17T02:30:00.000Z'}),dated=task(2,{dueDate:'2026-11-17'});
  assert.deepEqual(presentTasks([timed,dated],'2026-11-16','America/Sao_Paulo',policy).groups.map(g=>[g.key,ids(g.tasks)]),[['today',[id(1)]],['tomorrow',[id(2)]]]);
  assert.deepEqual(presentTasks([timed,dated],'2026-11-17','Asia/Tokyo',policy).groups.map(g=>[g.key,ids(g.tasks)]),[['today',[id(1),id(2)]]]);
});

test('edge case 1: at 00:30 a date-only task of yesterday is already overdue',()=>{
  const view=presentTasks([task(1,{dueDate:'2026-11-15'})],'2026-11-16','America/Sao_Paulo',policy);
  assert.equal(view.groups[0]!.key,'overdue');
});

test('within a group: priority, then time, then sort_order, then id',()=>{
  const view=presentTasks([task(1,{dueDate:'2026-11-16',sortOrder:2}),task(2,{dueDate:'2026-11-16',priority:'high'}),task(3,{dueDate:'2026-11-16',sortOrder:1}),
    task(4,{dueAt:'2026-11-16T20:00:00.000Z'}),task(5,{dueAt:'2026-11-16T18:00:00.000Z'})],'2026-11-16','America/Sao_Paulo',policy);
  assert.deepEqual(ids(view.groups[0]!.tasks),[id(2),id(5),id(4),id(3),id(1)]);
});

test('Q209: all done today needs nothing open in Atrasadas and Hoje and one completion today',()=>{
  const done=task(1,{status:'done',completedAt:'2026-11-16T15:00:00.000Z'});
  assert.equal(presentTasks([done,task(2,{dueDate:'2026-11-18'})],'2026-11-16','America/Sao_Paulo',policy).state,'allDoneToday');
  assert.equal(presentTasks([done,task(2,{dueDate:'2026-11-16'})],'2026-11-16','America/Sao_Paulo',policy).state,'list');
  assert.equal(presentTasks([task(1,{status:'done',completedAt:'2026-11-15T15:00:00.000Z'})],'2026-11-16','America/Sao_Paulo',policy).state,'empty');
  assert.equal(presentTasks([],'2026-11-16','America/Sao_Paulo',policy).state,'empty');
});

test('the Concluídas tab keeps 30 civil days and the briefing card at most five items',()=>{
  const done=[task(1,{status:'done',completedAt:'2026-10-18T12:00:00.000Z'}),task(2,{status:'done',completedAt:'2026-10-17T12:00:00.000Z'})];
  assert.deepEqual(ids(presentTasks(done,'2026-11-16','America/Sao_Paulo',policy).done),[id(1)]);
  const many=Array.from({length:8},(_,index)=>task(index+1,{dueDate:'2026-11-16'}));
  assert.equal(presentTasks(many,'2026-11-16','America/Sao_Paulo',policy).briefing.length,5);
});

test('the list policy is explicit: the cut-off of the next days decides what is later',()=>{
  const view=presentTasks([task(1,{dueDate:'2026-11-23'}),task(2,{dueDate:'2026-11-24'})],'2026-11-16','America/Sao_Paulo',{nextDaysThrough:7,untimed:'timedFirst'});
  assert.deepEqual(view.groups.map(g=>[g.key,ids(g.tasks)]),[['nextDays',[id(1)]],['later',[id(2)]]]);
  const narrow=presentTasks([task(1,{dueDate:'2026-11-23'})],'2026-11-16','America/Sao_Paulo',{nextDaysThrough:6,untimed:'timedFirst'});
  assert.equal(narrow.groups[0]!.key,'later');
});

test('Q223: Atrasadas, Hoje, Amanhã, Próximos 7 dias (today+2 … today+7), Mais tarde (> today+7), Sem data',()=>{
  const view=presentTasks([task(1,{dueDate:'2026-11-24'}),task(2,{dueDate:'2026-11-23'}),task(3,{dueDate:'2026-11-18'}),task(4,{dueDate:'2026-11-17'}),
    task(5,{dueDate:'2026-11-16'}),task(6,{dueDate:'2026-11-15'}),task(7),task(8,{dueAt:'2026-11-24T02:30:00.000Z'}),task(9,{dueAt:'2026-11-24T03:30:00.000Z'})],
    '2026-11-16','America/Sao_Paulo',TASK_LIST_POLICY);
  // 02:30Z on the 24th is still the 23rd (today+7) in São Paulo; 03:30Z is already the 24th (today+8).
  assert.deepEqual(view.groups.map(group=>[group.key,ids(group.tasks)]),[['overdue',[id(6)]],['today',[id(5)]],['tomorrow',[id(4)]],
    ['nextDays',[id(8),id(2),id(3)]],['later',[id(9),id(1)]],['noDate',[id(7)]]]);
});
test('Q224: in the same priority, timed tasks first by instant, then date-only tasks by sort_order',()=>{
  const view=presentTasks([task(1,{dueDate:'2026-11-16',sortOrder:0}),task(2,{dueDate:'2026-11-16',sortOrder:5}),task(3,{dueAt:'2026-11-16T22:00:00.000Z',sortOrder:0}),
    task(4,{dueAt:'2026-11-16T12:00:00.000Z',sortOrder:9}),task(5,{dueDate:'2026-11-16',sortOrder:1,priority:'low'}),task(6,{dueAt:'2026-11-16T23:00:00.000Z',priority:'low'})],
    '2026-11-16','America/Sao_Paulo',TASK_LIST_POLICY);
  assert.deepEqual(ids(view.groups[0]!.tasks),[id(6),id(5),id(4),id(3),id(1),id(2)]);
});

const TC={timezone:'America/Sao_Paulo',dayStartHour:4};
let sequence=0;
const op=(occurredAt:string,command:Operation['command']):Operation=>({operationId:id(1000+(++sequence)),deviceId:id(99),clientSequence:sequence,occurredAt,dependsOn:[],command});
const create=(n:number,priority:Task['priority'],at:string)=>op(at,{type:'task.create',taskId:id(n),title:' Pagar ',notes:null,priority,dueDate:null,dueAt:null,parentId:null,tagIds:[],reminderEnabled:true,sortOrder:0,createdAt:at});
const complete=(n:number,at:string,day='2026-11-16')=>op(at,{type:'task.complete',taskId:id(n),completedAt:at,dayKey:day,timeContext:TC});
const uncomplete=(n:number,at:string)=>op(at,{type:'task.uncomplete',taskId:id(n)});

test('offline projection: create, complete, undo and redo give one grant with its original value (edge case 5)',()=>{
  const pending=[create(1,'high','2026-11-16T15:00:00.000Z'),complete(1,'2026-11-16T15:01:00.000Z')];
  let view=projectTasks([],pending);
  assert.equal(view.tasks[0]!.title,'Pagar');assert.equal(view.tasks[0]!.status,'done');assert.equal(view.xpDelta,12);
  assert.equal(view.xpDeltaByDay.get('2026-11-16'),12);
  view=projectTasks([],[...pending,uncomplete(1,'2026-11-16T15:02:00.000Z')]);
  assert.equal(view.tasks[0]!.status,'todo');assert.equal(view.xpDelta,0);
  view=projectTasks([],[...pending,uncomplete(1,'2026-11-16T15:02:00.000Z'),complete(1,'2026-11-16T15:03:00.000Z'),complete(1,'2026-11-16T15:04:00.000Z')]);
  assert.equal(view.xpDelta,12);
});

test('offline projection respects the cap with the doubled cost and marks limit_reached (Q197)',()=>{
  const budget:Entity={kind:'xpBudget',value:{dayKey:'2026-11-16',module:'tasks',consumed:141,dueHabitCount:0,limit:150,revision:'3'}};
  const view=projectTasks([budget],[create(1,'low','2026-11-16T15:00:00.000Z'),complete(1,'2026-11-16T15:00:05.000Z')]);
  assert.equal(view.xpDelta,0);assert.equal(view.tasks[0]!.limitReached,true);
  assert.deepEqual([...view.recordedDays],['2026-11-16']);
});

test('a legacy cached task contributes the logical day only when its original XP grant proves the same completion',()=>{
  const completedAt='2026-11-16T01:00:00.000Z';
  const done:Task={...base,status:'done',completedAt,revision:'2'};
  const grants:Entity[]=[
    {kind:'xpGrant',value:{grantId:id(50),sourceType:'task_completion',sourceId:done.taskId,amount:5,
      dayKey:'2026-11-15',module:'tasks',budgetCost:5,active:true,revision:'2',anchorAt:completedAt}},
    {kind:'xpDecision',value:{sourceType:'task_completion',sourceId:done.taskId,outcome:'granted',grantId:id(50),revision:'2'}},
    {kind:'xpTransition',value:{operationId:id(51),grantId:id(50),kind:'grant',acceptedAt:completedAt,revision:'2'}},
  ];
  assert.deepEqual([...projectTasks([{kind:'task',value:done},...grants],[],'Asia/Tokyo').recordedDays],['2026-11-15']);
  assert.equal(projectTasks([{kind:'task',value:{...done,revision:'3'}},...grants],[]).recordedDays.size,0);
  assert.deepEqual([...projectTasks([{kind:'task',value:{...done,revision:'3',completionDayKey:'2026-11-16'}}],[]).recordedDays],['2026-11-16']);
});

test('a canonical grant is reverted offline only within 24 h of its completion',()=>{
  const done:Entity={kind:'task',value:{...base,status:'done',completedAt:'2026-11-15T15:00:00.000Z',revision:'2'}};
  const grant:Entity={kind:'xpGrant',value:{grantId:id(50),sourceType:'task_completion',sourceId:id(1),amount:5,dayKey:'2026-11-15',module:'tasks',budgetCost:5,active:true,revision:'2'}};
  const decision:Entity={kind:'xpDecision',value:{sourceType:'task_completion',sourceId:id(1),outcome:'granted',grantId:id(50),revision:'2'}};
  assert.equal(projectTasks([done,grant,decision],[uncomplete(1,'2026-11-16T14:00:00.000Z')]).xpDelta,-5);
  assert.equal(projectTasks([done,grant,decision],[uncomplete(1,'2026-11-16T16:00:00.000Z')]).xpDelta,0);
  // A reopened task whose grant stayed active was preserved after 24 h: it is definitive.
  const reopened:Entity={kind:'task',value:{...base,status:'todo',revision:'3'}};
  assert.equal(projectTasks([reopened,grant,decision],[complete(1,'2026-11-16T15:00:00.000Z'),uncomplete(1,'2026-11-16T15:01:00.000Z')]).xpDelta,0);
});

test('Q269: canceled (and skipped) subtasks leave the progress total, 2 done of 5 with 1 canceled is 2/4 (REQ-TAR-007)',()=>{
  const parent=id(1),child=(n:number,status:Task['status'])=>task(n,{parentId:parent,status});
  const progress=subtaskProgress([task(1),child(2,'done'),child(3,'done'),child(4,'todo'),child(5,'doing'),child(6,'canceled')]);
  assert.deepEqual(progress.get(parent),{done:2,total:4});
});

test('Q339: the row says the deadline without repeating the day of Hoje/Amanhã; another year shows the year',()=>{
  const view=presentTasks([task(1,{dueAt:'2026-11-16T17:30:00.000Z'}),task(2,{dueDate:'2026-11-17'}),task(3,{dueDate:'2026-11-20'}),
    task(4,{dueAt:'2026-11-20T12:00:00.000Z'}),task(5,{dueDate:'2025-12-30'}),task(6)],'2026-11-16','America/Sao_Paulo',policy);
  const when=new Map(view.groups.flatMap(group=>group.tasks).map(row=>[row.taskId,row.when]));
  assert.deepEqual(when.get(id(1)),{date:'2026-11-16',time:'14:30',show:'none'});
  assert.deepEqual(when.get(id(2)),{date:'2026-11-17',time:null,show:'none'});
  assert.deepEqual(when.get(id(3)),{date:'2026-11-20',time:null,show:'dayMonth'});
  assert.deepEqual(when.get(id(4)),{date:'2026-11-20',time:'09:00',show:'dayMonth'});
  assert.deepEqual(when.get(id(5)),{date:'2025-12-30',time:null,show:'full'});
  assert.equal(when.get(id(6)),null);
});
