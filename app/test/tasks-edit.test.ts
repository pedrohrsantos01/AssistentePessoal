import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openTestStore} from './support/store.ts';
import type {Command,Entity} from '../src/core/sync/protocol.ts';
import {parseDeadline,draftOf,parseCivilDate,zonedInstant} from '../src/features/tasks/domain/deadline.ts';
import {tagNameCounter,tagNameTaken,filterByTag} from '../src/features/tasks/domain/tags.ts';
// Issue 04 of slice 6: local projection of edition, deletion, subtasks and tags (REQ-TAR-002/007/008, Q95, Q178).

const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const account=id(1),device=id(2),parent=id(3),child=id(4),tag=id(5),day='2026-11-16';
const TC={timezone:'America/Sao_Paulo',dayStartHour:4};
const create=(taskId:string,parentId:string|null=null,tagIds:string[]=[]):Command=>({type:'task.create',taskId,title:'Pagar conta',notes:null,priority:'medium',dueDate:null,dueAt:null,
  parentId,tagIds,reminderEnabled:true,sortOrder:0,createdAt:'2026-11-16T15:00:00.000Z'});
const complete=(taskId:string,at='2026-11-16T15:05:00.000Z'):Command=>({type:'task.complete',taskId,completedAt:at,dayKey:day,timeContext:TC});
const profile:Extract<Entity,{kind:'profile'}>['value']={accountId:account,displayName:'Pessoa',timeContext:TC,plan:'free',onboardedAt:'2026-11-01T12:00:00.000Z',analyticsConsentAt:null,revision:'1'};
function withStore(name:string,work:(store:ReturnType<typeof openTestStore>)=>void) {
  const directory=mkdtempSync(join(tmpdir(),'ritmo-tasks-edit-'+name+'-'));
  const store=openTestStore(join(directory,'account.db'),account,device);
  try {store.seedProfile(profile);work(store);} finally {store.close();rmSync(directory,{recursive:true,force:true});}
}

test('a patch changes only its fields and the last intent wins on the same field (edge case 9)',()=>withStore('patch',store=>{
  store.enqueue(create(parent),id(10),'2026-11-16T15:00:00.000Z');
  store.enqueue({type:'task.patch',taskId:parent,patch:{title:'  Pagar luz ',priority:'high'}},id(11),'2026-11-16T15:01:00.000Z');
  const due=store.enqueue({type:'task.patch',taskId:parent,patch:{dueDate:'2026-11-16',dueAt:null,priority:'low'}},id(12),'2026-11-16T15:02:00.000Z');
  assert.deepEqual(due.dependsOn,[id(10),id(11)]);
  const task=store.presentation(day).taskDetails.tasks[0]!;
  assert.equal(task.title,'Pagar luz');assert.equal(task.priority,'low');assert.equal(task.dueDate,'2026-11-16');assert.equal(task.reminderEnabled,true);
  assert.equal(store.presentation(day).tasks.groups[0]?.key,'today');
}));

test('canceling or deleting a done task reverts the projected XP; canceled goes to "Concluídas" (Q95, Q202)',()=>withStore('q95',store=>{
  store.enqueue(create(parent),id(10),'2026-11-16T15:00:00.000Z');
  store.enqueue(create(child),id(11),'2026-11-16T15:00:00.000Z');
  store.enqueue(complete(parent),id(12),'2026-11-16T15:05:00.000Z');
  store.enqueue(complete(child),id(13),'2026-11-16T15:05:00.000Z');
  assert.equal(store.presentation(day).totalXp,16);
  store.enqueue({type:'task.patch',taskId:parent,patch:{status:'canceled'}},id(14),'2026-11-16T16:00:00.000Z');
  let view=store.presentation(day);
  assert.equal(view.totalXp,8);
  assert.equal(view.tasks.done.find(task=>task.taskId===parent)?.status,'canceled');
  assert.equal(view.tasks.done.find(task=>task.taskId===parent)?.completedAt,null);
  store.enqueue({type:'task.delete',taskId:child},id(15),'2026-11-16T16:00:00.000Z');
  view=store.presentation(day);
  assert.equal(view.totalXp,0);
  assert.equal(view.taskDetails.tasks.some(task=>task.taskId===child),false);
}));

test('deleting a parent removes its subtasks; subtasks show progress and depend on the parent (Q178, REQ-TAR-007)',()=>withStore('cascade',store=>{
  store.enqueue(create(parent),id(10),'2026-11-16T15:00:00.000Z');
  const sub=store.enqueue(create(child,parent),id(11),'2026-11-16T15:00:00.000Z');
  store.enqueue(create(id(6),parent),id(12),'2026-11-16T15:00:00.000Z');
  assert.deepEqual(sub.dependsOn,[id(10)]);
  store.enqueue(complete(child),id(13),'2026-11-16T15:05:00.000Z');
  let view=store.presentation(day);
  // Subtasks are listed with their parent only, never as rows of their own, and give no XP (REQ-GAM-005).
  assert.deepEqual(view.tasks.groups.flatMap(group=>group.tasks.map(task=>[task.taskId,task.progress])),[[parent,{done:1,total:2}]]);
  assert.equal(view.totalXp,0);
  // Q98: a hidden deletion window hides the parent and its subtasks without any intent.
  const operations=store.operationStates().length;
  view=store.presentation(day,day,new Set([parent]));
  assert.equal(view.taskDetails.tasks.length,0);assert.equal(store.operationStates().length,operations);
  store.enqueue({type:'task.delete',taskId:parent},id(14),'2026-11-16T15:06:00.000Z');
  view=store.presentation(day);
  assert.equal(view.taskDetails.tasks.length,0);assert.equal(view.tasks.state,'empty');
}));

test('tags project create, rename, colour and delete; a deleted tag leaves every set (REQ-TAR-008, spec/06 §8.3)',()=>withStore('tags',store=>{
  store.enqueue({type:'tag.create',tagId:tag,name:' Casa ',colorToken:'accent'},id(10),'2026-11-16T15:00:00.000Z');
  const tagged=store.enqueue(create(parent,null,[tag]),id(11),'2026-11-16T15:00:00.000Z');
  assert.deepEqual(tagged.dependsOn,[id(10)]);
  store.enqueue({type:'tag.patch',tagId:tag,patch:{name:'Lar',colorToken:'blue'}},id(12),'2026-11-16T15:01:00.000Z');
  let view=store.presentation(day);
  assert.deepEqual(view.taskDetails.tags.map(item=>[item.name,item.colorToken]),[['Lar','blue']]);
  assert.equal(filterByTag(view.tasks,tag).groups.length,1);assert.equal(filterByTag(view.tasks,id(99)).groups.length,0);
  store.enqueue({type:'tag.delete',tagId:tag},id(13),'2026-11-16T15:02:00.000Z');
  store.enqueue({type:'task.patch',taskId:parent,patch:{tagIds:[tag]}},id(14),'2026-11-16T15:03:00.000Z');
  view=store.presentation(day);
  assert.deepEqual(view.taskDetails.tags,[]);
  assert.deepEqual(view.taskDetails.tasks[0]?.tagIds,[]);
  assert.equal(view.taskDetails.tasks.length,1);
}));

test('a canonical tombstone wins over a pending edition of the same task (edge case 10)',()=>withStore('tombstone',store=>{
  const created=store.enqueue(create(parent),id(10),'2026-11-16T15:00:00.000Z');
  store.applyAck([{receipt:{operationId:created.operationId,status:'accepted',acceptedRevision:'1'},replayed:false,projections:[
    {kind:'tombstone',value:{entityKind:'task',entityId:parent,deletedAt:'2026-11-16T15:00:30.000Z',revision:'2'}}]}]);
  store.enqueue({type:'task.patch',taskId:parent,patch:{title:'Editada'}},id(11),'2026-11-16T15:01:00.000Z');
  assert.equal(store.presentation(day).taskDetails.tasks.length,0);
}));

test('deadline drafts: date only is civil, date and time is an instant in the profile timezone (REQ-TAR-006)',()=>{
  assert.equal(parseCivilDate('31/02/2026'),null);assert.equal(parseCivilDate('29/02/2028'),'2028-02-29');
  assert.deepEqual(parseDeadline({date:'20/11/2026',time:''},'America/Sao_Paulo'),{ok:true,value:{dueDate:'2026-11-20',dueAt:null}});
  assert.deepEqual(parseDeadline({date:'20/11/2026',time:'09:30'},'America/Sao_Paulo'),{ok:true,value:{dueDate:null,dueAt:'2026-11-20T12:30:00.000Z'}});
  assert.deepEqual(parseDeadline({date:'',time:''},'UTC'),{ok:true,value:{dueDate:null,dueAt:null}});
  assert.deepEqual(parseDeadline({date:'',time:'09:00'},'UTC'),{ok:false,error:'date'});
  assert.deepEqual(parseDeadline({date:'20/11/2026',time:'25:00'},'UTC'),{ok:false,error:'time'});
  assert.deepEqual(draftOf({dueDate:null,dueAt:'2026-11-20T12:30:00.000Z'},'America/Sao_Paulo'),{date:'20/11/2026',time:'09:30'});
  // DST gap (New York, 2026-03-08 02:30 does not exist): moved forward by the gap, 03:30 EDT.
  assert.equal(new Date(zonedInstant('2026-03-08','02:30','America/New_York')).toISOString(),'2026-03-08T07:30:00.000Z');
});

test('tag names are 1–40 code points and unique by title_key (Q201)',()=>{
  assert.equal(tagNameCounter('  Casa ').name,'Casa');assert.equal(tagNameCounter('x'.repeat(41)).valid,false);assert.equal(tagNameCounter('   ').valid,false);
  const tags=[{tagId:tag,name:'Casa',colorToken:null,createdAt:'',updatedAt:'',deletedAt:null,revision:'1',local:false}];
  assert.equal(tagNameTaken(tags,'CASA',null),true);assert.equal(tagNameTaken(tags,'casa',tag),false);assert.equal(tagNameTaken(tags,'Lar',null),false);
});
