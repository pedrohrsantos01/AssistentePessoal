import SQLite from 'better-sqlite3';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openTestStore} from './support/store.ts';
import type {Command,Entity} from '../src/core/sync/protocol.ts';

const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const account=id(1),device=id(2),task=id(3),day='2026-11-16';
const TC={timezone:'America/Sao_Paulo',dayStartHour:4};
const create=(taskId:string,title='Pagar conta',at='2026-11-16T15:00:00.000Z'):Command=>({type:'task.create',taskId,title,notes:null,priority:'medium',dueDate:null,dueAt:null,
  parentId:null,tagIds:[],reminderEnabled:true,sortOrder:0,createdAt:at});
const profile:Extract<Entity,{kind:'profile'}>['value']={accountId:account,displayName:'Pessoa',timeContext:TC,plan:'free',onboardedAt:'2026-11-01T12:00:00.000Z',analyticsConsentAt:null,revision:'1'};
function withStore(name:string,work:(path:string)=>void) {
  const directory=mkdtempSync(join(tmpdir(),'ritmo-tasks-'+name+'-'));
  try {work(join(directory,'account.db'));} finally {rmSync(directory,{recursive:true,force:true});}
}

test('a task created offline without deadline goes to "Sem data" and survives reopening (REQ-TAR-001)',()=>withStore('create',path=>{
  let store=openTestStore(path,account,device);
  try {
    store.seedProfile(profile);
    store.enqueue(create(task,'  Pagar conta  '),id(10),'2026-11-16T15:00:00.000Z');
    store.close();store=openTestStore(path,account,device);
    const view=store.presentation(day).tasks;
    assert.deepEqual(view.groups.map(group=>[group.key,group.tasks.map(item=>[item.title,item.local])]),[['noDate',[['Pagar conta',true]]]]);
    assert.equal(view.state,'list');
    assert.equal(store.operations().length,1);
  } finally {store.close();}
}));

test('complete, undo and redo are durable intents with projected XP in total and today (REQ-TAR-004)',()=>withStore('xp',path=>{
  const store=openTestStore(path,account,device);
  try {
    store.seedProfile(profile);
    store.enqueue(create(task),id(10),'2026-11-16T15:00:00.000Z');
    const done=store.enqueue({type:'task.complete',taskId:task,completedAt:'2026-11-16T15:05:00.000Z',dayKey:day,timeContext:TC},id(11),'2026-11-16T15:05:00.000Z');
    // A later intent on the same task depends on the unconfirmed earlier ones, as with habits.
    assert.deepEqual(done.dependsOn,[id(10)]);
    let view=store.presentation(day);
    assert.equal(view.totalXp,8);assert.equal(view.todayXp,8);
    assert.equal(view.tasks.state,'allDoneToday');assert.equal(view.tasks.done[0]?.taskId,task);
    store.enqueue({type:'task.uncomplete',taskId:task},id(12),'2026-11-16T15:06:00.000Z');
    view=store.presentation(day);
    assert.equal(view.totalXp,0);assert.equal(view.tasks.groups[0]?.tasks[0]?.status,'todo');
    store.enqueue({type:'task.complete',taskId:task,completedAt:'2026-11-16T15:07:00.000Z',dayKey:day,timeContext:TC},id(13),'2026-11-16T15:07:00.000Z');
    assert.equal(store.presentation(day).totalXp,8);
    assert.equal(store.view(day).totalXp,8);
  } finally {store.close();}
}));

test('the acknowledgement replaces the provisional projection by the canonical task and XP (ADR-015)',()=>withStore('ack',path=>{
  const store=openTestStore(path,account,device);
  try {
    store.seedProfile(profile);
    const created=store.enqueue(create(task),id(10),'2026-11-16T15:00:00.000Z');
    const canonical:Entity={kind:'task',value:{taskId:task,title:'Pagar conta',notes:null,status:'done',priority:'medium',dueDate:null,dueAt:null,parentId:null,seriesId:null,
      seriesPosition:null,generatedUntouched:false,reminderEnabled:true,tagIds:[],completedAt:'2026-11-16T15:05:00.000Z',sortOrder:0,createdAt:'2026-11-16T15:00:00.000Z',
      updatedAt:'2026-11-16T15:05:01.000Z',deletedAt:null,revision:'2'}};
    store.applyAck([{receipt:{operationId:created.operationId,status:'accepted',acceptedRevision:'1'},replayed:false,projections:[canonical,
      {kind:'xpGrant',value:{grantId:id(50),sourceType:'task_completion',sourceId:task,amount:8,dayKey:day,module:'tasks',budgetCost:8,active:true,revision:'2'}},
      {kind:'xpDecision',value:{sourceType:'task_completion',sourceId:task,outcome:'granted',grantId:id(50),revision:'2'}},
      {kind:'xpBudget',value:{dayKey:day,module:'tasks',consumed:8,dueHabitCount:0,limit:150,revision:'2'}}]}]);
    const view=store.presentation(day);
    assert.equal(view.totalXp,8);assert.equal(view.todayXp,8);assert.equal(view.pendingCount,0);
    assert.equal(view.tasks.done[0]?.local,false);
    // A second completion offline never adds XP to a granted decision (REQ-GAM-001).
    store.enqueue({type:'task.complete',taskId:task,completedAt:'2026-11-16T15:10:00.000Z',dayKey:day,timeContext:TC},id(11),'2026-11-16T15:10:00.000Z');
    assert.equal(store.presentation(day).totalXp,8);
  } finally {store.close();}
}));

test('a failed projection write rolls back the task intent (spec/13 §3)',()=>withStore('rollback',path=>{
  const store=openTestStore(path,account,device),fault=new SQLite(path);
  try {
    store.seedProfile(profile);
    fault.exec("CREATE TRIGGER fail_tasks BEFORE INSERT ON projected_views BEGIN SELECT RAISE(ABORT,'test_projection_failure'); END");
    assert.throws(()=>store.enqueue(create(task),id(10),'2026-11-16T15:00:00.000Z'));
    fault.exec('DROP TRIGGER fail_tasks');
    assert.equal(store.operations().length,0);
    assert.equal(store.presentation(day).tasks.state,'empty');
  } finally {fault.close();store.close();}
}));

test('an account with 5,000 synchronized tasks keeps the list and one completion fast',()=>withStore('volume',path=>{
  const store=openTestStore(path,account,device);
  try {
    store.seedProfile(profile);
    const entities:Entity[]=Array.from({length:5000},(_,index)=>({kind:'task',value:{taskId:id(10000+index),title:'Tarefa '+index,notes:null,status:'todo',priority:'none',dueDate:null,dueAt:null,
      parentId:null,seriesId:null,seriesPosition:null,generatedUntouched:false,reminderEnabled:true,tagIds:[],completedAt:null,sortOrder:0,createdAt:'2026-11-10T12:00:00.000Z',
      updatedAt:'2026-11-10T12:00:00.000Z',deletedAt:null,revision:'1'}}));
    store.applyPull({changes:[{revision:'1',operationResults:[],entities}],nextCursor:'cursor',hasMore:false,highWaterRevision:'1',serverTime:'2026-11-16T15:00:00.000Z'});
    let started=performance.now();
    assert.equal(store.presentation(day).tasks.groups[0]?.tasks.length,5000);
    const list=performance.now()-started;
    started=performance.now();
    store.enqueue({type:'task.complete',taskId:id(10000),completedAt:'2026-11-16T15:05:00.000Z',dayKey:day,timeContext:TC},id(11),'2026-11-16T15:05:00.000Z');
    const completion=performance.now()-started;
    assert.equal(store.presentation(day).totalXp,5);
    assert.ok(list<2000&&completion<2000,`list ${list} ms, completion ${completion} ms`);
  } finally {store.close();}
}));
