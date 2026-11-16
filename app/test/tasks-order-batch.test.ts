import SQLite from 'better-sqlite3';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openTestStore} from './support/store.ts';
import {reorderWithinGroup,type ReorderableTask} from '../src/features/tasks/domain/reorder.ts';
import {manyOverdue,rescheduleToToday} from '../src/features/tasks/domain/reschedule.ts';
import {projectTasks} from '../src/features/tasks/domain/project.ts';
import type {Entity,Task} from '../src/core/sync/protocol.ts';

const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const account=id(1),device=id(2),day='2026-11-16';
const TZ='America/Sao_Paulo';
const profile:Extract<Entity,{kind:'profile'}>['value']={accountId:account,displayName:'Pessoa',timeContext:{timezone:TZ,dayStartHour:4},plan:'free',
  onboardedAt:'2026-11-01T12:00:00.000Z',analyticsConsentAt:null,revision:'1'};
const value=(n:number,patch:Partial<Task>={}):Task=>({taskId:id(n),title:'Tarefa '+n,notes:null,status:'todo',priority:'none',dueDate:null,dueAt:null,parentId:null,
  seriesId:null,seriesPosition:null,generatedUntouched:false,reminderEnabled:true,tagIds:[],completedAt:null,sortOrder:0,createdAt:'2026-11-10T12:00:00.000Z',
  updatedAt:'2026-11-10T12:00:00.000Z',deletedAt:null,revision:'1',...patch} as Task);
const entity=(n:number,patch:Partial<Task>={}):Entity=>({kind:'task',value:value(n,patch)});
const pull=(entities:Entity[])=>({changes:[{revision:'1',operationResults:[],entities}],nextCursor:'cursor',hasMore:false,highWaterRevision:'1',serverTime:'2026-11-16T15:00:00.000Z'});
const slot=(n:number,patch:Partial<ReorderableTask>={}):ReorderableTask=>({taskId:id(n),priority:'none',dueAt:null,sortOrder:0,...patch});
function withStore(name:string,work:(path:string)=>void) {
  const directory=mkdtempSync(join(tmpdir(),'ritmo-order-'+name+'-'));
  try {work(join(directory,'account.db'));} finally {rmSync(directory,{recursive:true,force:true});}
}

test('a drag renumbers only its slot and patches only changed positions (REQ-TAR-003)',()=>{
  const group=[slot(1),slot(2),slot(3)];
  assert.deepEqual(reorderWithinGroup(group,id(3),1),{kind:'moved',patches:[{taskId:id(3),sortOrder:1},{taskId:id(2),sortOrder:2}]});
  assert.deepEqual(reorderWithinGroup(group,id(1),2),{kind:'moved',patches:[{taskId:id(3),sortOrder:1},{taskId:id(1),sortOrder:2}]});
  assert.deepEqual(reorderWithinGroup([slot(1,{sortOrder:0}),slot(2,{sortOrder:1})],id(2),0),{kind:'moved',patches:[{taskId:id(2),sortOrder:0},{taskId:id(1),sortOrder:1}]});
  assert.deepEqual(reorderWithinGroup(group,id(2),1),{kind:'unchanged'});
});

test('a drag across priority or time is refused (Q207)',()=>{
  const group=[slot(1,{priority:'high'}),slot(2),slot(3),slot(4,{dueAt:'2026-11-16T12:00:00.000Z'}),slot(5,{dueAt:'2026-11-16T12:00:00Z'}),slot(6,{dueAt:'2026-11-16T13:00:00.000Z'})];
  assert.deepEqual(reorderWithinGroup(group,id(2),0),{kind:'refused'});
  assert.deepEqual(reorderWithinGroup(group,id(3),3),{kind:'refused'});
  assert.deepEqual(reorderWithinGroup(group,id(5),5),{kind:'refused'});
  assert.deepEqual(reorderWithinGroup(group,id(5),3),{kind:'moved',patches:[{taskId:id(4),sortOrder:1}]});
  assert.deepEqual(reorderWithinGroup(group,id(2),-1),{kind:'refused'});
  assert.deepEqual(reorderWithinGroup(group,id(2),9),{kind:'refused'});
  assert.deepEqual(reorderWithinGroup(group,id(99),0),{kind:'refused'});
});

test('reschedule: date-only to today, timed keeps the local time today, across DST (Q199)',()=>{
  assert.equal(manyOverdue(20),false);assert.equal(manyOverdue(21),true);
  assert.deepEqual(rescheduleToToday([{taskId:id(1),dueDate:'2026-11-10',dueAt:null},{taskId:id(2),dueDate:null,dueAt:'2026-11-12T11:30:00.000Z'},
    {taskId:id(3),dueDate:null,dueAt:null}],day,TZ),
    [{taskId:id(1),patch:{dueDate:day,dueAt:null}},{taskId:id(2),patch:{dueDate:null,dueAt:'2026-11-16T11:30:00.000Z'}}]);
  // 09:00 in New York before the DST change stays 09:00 local after it (13:00Z → 14:00Z).
  assert.deepEqual(rescheduleToToday([{taskId:id(1),dueDate:null,dueAt:'2026-10-30T13:00:00.000Z'}],'2026-11-02','America/New_York'),
    [{taskId:id(1),patch:{dueDate:null,dueAt:'2026-11-02T14:00:00.000Z'}}]);
});

test('the single task.patch branch of the projection keeps other fields, replaces the deadline and clears generated_untouched (REQ-TAR-005b)',()=>{
  const op=(n:number,patch:import('../src/core/sync/protocol.ts').TaskPatch)=>({operationId:id(n),deviceId:device,clientSequence:n,occurredAt:'2026-11-16T15:00:00.000Z',dependsOn:[],
    command:{type:'task.patch' as const,taskId:id(1),patch}});
  const base=[entity(1,{dueDate:'2026-11-10',generatedUntouched:true,title:'Série'})];
  const [patched]=projectTasks(base,[op(10,{dueDate:null,dueAt:'2026-11-16T12:00:00.000Z'})]).tasks;
  assert.deepEqual([patched!.title,patched!.dueDate,patched!.dueAt,patched!.generatedUntouched,patched!.updatedAt],['Série',null,'2026-11-16T12:00:00.000Z',false,'2026-11-16T15:00:00.000Z']);
  const [sorted]=projectTasks(base,[op(11,{sortOrder:3})]).tasks;
  assert.deepEqual([sorted!.dueDate,sorted!.sortOrder,sorted!.generatedUntouched],['2026-11-10',3,false]);
});

test('reordering persists sort_order through task.patch and survives reopening',()=>withStore('reorder',path=>{
  let store=openTestStore(path,account,device);
  try {
    store.seedProfile(profile);
    store.applyPull(pull([entity(1),entity(2),entity(3)]));
    const group=store.presentation(day).tasks.groups[0]!.tasks;
    const result=reorderWithinGroup(group,id(3),0);
    assert.equal(result.kind,'moved');
    if(result.kind==='moved') store.enqueueBatch(result.patches.map((patch,index)=>({command:{type:'task.patch' as const,taskId:patch.taskId,patch:{sortOrder:patch.sortOrder}},operationId:id(50+index),occurredAt:'2026-11-16T15:00:00.000Z'})));
    store.close();store=openTestStore(path,account,device);
    assert.deepEqual(store.presentation(day).tasks.groups[0]!.tasks.map(task=>task.taskId),[id(3),id(1),id(2)]);
    assert.deepEqual(store.operations().map(op=>op.command.type==='task.patch'?[op.command.taskId,op.command.patch]:null),[[id(1),{sortOrder:1}],[id(2),{sortOrder:2}]]);
  } finally {store.close();}
}));

test('500 overdue tasks are rescheduled offline in one transaction; a storage failure keeps nothing (edge case 6, spec/13 §3)',()=>withStore('batch',path=>{
  const store=openTestStore(path,account,device),fault=new SQLite(path);
  try {
    store.seedProfile(profile);
    store.applyPull(pull(Array.from({length:500},(_,index)=>entity(1000+index,index%2?{dueDate:'2026-11-0'+(1+index%9)}:{dueAt:'2026-11-0'+(1+index%9)+'T12:00:00.000Z',seriesId:null,generatedUntouched:true}))));
    const overdue=store.presentation(day).tasks.groups.find(group=>group.key==='overdue')!.tasks;
    assert.equal(overdue.length,500);
    const intents=rescheduleToToday(overdue,day,TZ).map((item,index)=>({command:{type:'task.patch' as const,taskId:item.taskId,patch:item.patch},operationId:id(5000+index),occurredAt:'2026-11-16T15:00:00.000Z'}));
    fault.exec("CREATE TRIGGER fail_batch BEFORE INSERT ON projected_views BEGIN SELECT RAISE(ABORT,'test_batch_failure'); END");
    assert.throws(()=>store.enqueueBatch(intents));
    fault.exec('DROP TRIGGER fail_batch');
    assert.equal(store.operations().length,0);
    assert.equal(store.presentation(day).tasks.groups.find(group=>group.key==='overdue')?.tasks.length,500);
    const started=performance.now();
    store.enqueueBatch(intents);
    const elapsed=performance.now()-started;
    const view=store.presentation(day).tasks;
    assert.deepEqual(view.groups.map(group=>[group.key,group.tasks.length]),[['today',500]]);
    assert.ok(view.groups[0]!.tasks.every(task=>!task.generatedUntouched));
    assert.equal(store.operations().length,500);
    assert.ok(elapsed<5000,`batch ${elapsed} ms`);
  } finally {fault.close();store.close();}
}));
