import type {Entity,Operation,Task} from '../../../core/sync/protocol.ts';
import {completeTaskXp,revertTaskXp,type TaskXpGrant} from './xp.ts';
import {normalizeTaskTitle} from './title.ts';
// Local task projection (spec/06 §8, ADR-015): canonical tasks plus pending intents, with the task XP of
// module `tasks` projected offline from the pure rules. The server reconciles the valid total on pull.

export type ProjectedTask=Task & {local:boolean;limitReached:boolean};
export type TaskProjection={tasks:ProjectedTask[];xpDelta:number;xpDeltaByDay:ReadonlyMap<string,number>};

type Canonical={grant:TaskXpGrant|null;active:number;day:string|null};

type XpIndex={decisions:Map<string,Extract<Entity,{kind:'xpDecision'}>['value']>;grants:Map<string,Extract<Entity,{kind:'xpGrant'}>['value']>;granted:Map<string,string>};

function indexXp(base:Entity[]):XpIndex {
  const index:XpIndex={decisions:new Map(),grants:new Map(),granted:new Map()};
  for(const e of base) {
    if(e.kind==='xpDecision'&&e.value.sourceType==='task_completion'&&e.value.sourceId) index.decisions.set(e.value.sourceId,e.value);
    if(e.kind==='xpGrant'&&e.value.module==='tasks') index.grants.set(e.value.grantId,e.value);
    if(e.kind==='xpTransition'&&e.value.kind==='grant') index.granted.set(e.value.grantId,e.value.acceptedAt);
  }
  return index;
}

function canonicalXp(index:XpIndex,task:Task|undefined,taskId:string):Canonical {
  const decision=index.decisions.get(taskId);
  if(!decision) return {grant:null,active:0,day:null};
  if(decision.outcome==='limit_reached') return {grant:{decision:'limit_reached',amount:0,dayKey:'',budgetCost:0,anchor:0,active:false},active:0,day:null};
  const grant=decision.grantId?index.grants.get(decision.grantId):undefined;
  if(!grant) return {grant:null,active:0,day:null};
  // The anchor (Q196) is server-internal. Approximate it: the completion of a done task with an active grant;
  // an active grant on a reopened task was preserved after 24 h and is definitive; otherwise the grant instant.
  const granted=index.granted.get(grant.grantId);
  const anchor=task?.status==='done'&&task.completedAt&&grant.active?Date.parse(task.completedAt)
    :grant.active||!granted?Number.NEGATIVE_INFINITY:Date.parse(granted);
  return {grant:{decision:'granted',amount:grant.amount,dayKey:grant.dayKey,budgetCost:grant.budgetCost,anchor,active:grant.active},active:grant.active?grant.amount:0,day:grant.dayKey};
}

type XpState=Canonical&{current:TaskXpGrant|null};
type PatchOrDelete=Extract<Operation['command'],{type:'task.patch'|'task.delete'}>;

/**
 * Issue 04: a patch changes only its fields (LWW per field); leaving `done` by edition reopens the task and reverts
 * its XP within 24 h like an uncompletion (Q95). A deletion removes the task and its subtasks (Q178).
 */
function applyEdit(op:Operation,command:PatchOrDelete,tasks:Map<string,ProjectedTask>,deleted:Set<string>,state:(taskId:string)=>XpState) {
  const task=tasks.get(command.taskId);
  if(!task) return;
  const reopen=()=>{const xpState=state(task.taskId);xpState.current=revertTaskXp(xpState.current,Date.parse(op.occurredAt)).grant;};
  if(command.type==='task.delete') {
    if(task.status==='done') reopen();
    for(const [id,item] of tasks) if(id===task.taskId||item.parentId===task.taskId) {tasks.delete(id);deleted.add(id);}
    return;
  }
  const patch=command.patch;let next:ProjectedTask={...task,generatedUntouched:false,updatedAt:op.occurredAt};
  if(patch.title!==undefined) next.title=normalizeTaskTitle(patch.title);
  if(patch.notes!==undefined) next.notes=patch.notes;
  if(patch.priority!==undefined) next.priority=patch.priority;
  if(patch.reminderEnabled!==undefined) next.reminderEnabled=patch.reminderEnabled;
  if(patch.sortOrder!==undefined) next.sortOrder=patch.sortOrder;
  if(patch.tagIds!==undefined) next.tagIds=patch.tagIds;
  if(patch.dueDate!==undefined) next={...next,dueDate:patch.dueDate,dueAt:patch.dueAt} as ProjectedTask;
  if(patch.status!==undefined&&task.status!=='skipped') {
    if(task.status==='done') {reopen();next.completedAt=null;}
    next.status=patch.status;
  }
  tasks.set(task.taskId,next);
}

export function projectTasks(base:Entity[],pending:Operation[]):TaskProjection {
  const deleted=new Set(base.flatMap(e=>e.kind==='tombstone'&&e.value.entityKind==='task'?[e.value.entityId]:[]));
  const deletedTags=new Set(base.flatMap(e=>e.kind==='tombstone'&&e.value.entityKind==='tag'?[e.value.entityId]:[]));
  const tasks=new Map<string,ProjectedTask>();
  for(const entity of base) if(entity.kind==='task'&&!entity.value.deletedAt&&!deleted.has(entity.value.taskId))
    tasks.set(entity.value.taskId,{...entity.value,local:false,limitReached:false});
  const canonical=new Map<string,Task>([...tasks].map(([id,task])=>[id,task]));
  const index=indexXp(base),consumed=new Map<string,number>();
  for(const entity of base) if(entity.kind==='xpBudget'&&entity.value.module==='tasks') consumed.set(entity.value.dayKey,entity.value.consumed);
  const xp=new Map<string,XpState>();
  const state=(taskId:string)=>{
    let value=xp.get(taskId);
    if(!value) {const known=canonicalXp(index,canonical.get(taskId),taskId);value={...known,current:known.grant};xp.set(taskId,value);}
    return value;
  };
  for(const op of pending) {
    const command=op.command;
    if(command.type==='task.create') {
      if(tasks.has(command.taskId)||deleted.has(command.taskId)||command.parentId!==null&&deleted.has(command.parentId)) continue;
      tasks.set(command.taskId,{taskId:command.taskId,title:normalizeTaskTitle(command.title),notes:command.notes,status:'todo',priority:command.priority,
        dueDate:command.dueDate,dueAt:command.dueAt,parentId:command.parentId,seriesId:null,seriesPosition:null,generatedUntouched:false,
        reminderEnabled:command.reminderEnabled,tagIds:command.tagIds,completedAt:null,sortOrder:command.sortOrder,createdAt:command.createdAt,
        updatedAt:op.occurredAt,deletedAt:null,revision:'0',local:true,limitReached:false} as ProjectedTask);
      continue;
    }
    if(command.type==='tag.delete') {deletedTags.add(command.tagId);continue;}
    if(command.type==='task.patch'||command.type==='task.delete') {applyEdit(op,command,tasks,deleted,state);continue;}
    if(command.type!=='task.complete'&&command.type!=='task.uncomplete') continue;
    const task=tasks.get(command.taskId);
    if(!task) continue;
    const xpState=state(command.taskId);
    if(command.type==='task.complete') {
      if(task.status==='skipped') continue;
      if(task.status!=='done') tasks.set(task.taskId,{...task,status:'done',completedAt:command.completedAt});
      const result=completeTaskXp(xpState.current,{priority:task.priority,subtask:task.parentId!==null,createdAt:Date.parse(task.createdAt),
        completedAt:Date.parse(command.completedAt),dayKey:command.dayKey,consumed:consumed.get(command.dayKey)??0});
      if(result.consumption) consumed.set(command.dayKey,(consumed.get(command.dayKey)??0)+result.consumption);
      xpState.current=result.grant;
    } else if(task.status==='done') {
      tasks.set(task.taskId,{...task,status:'todo',completedAt:null});
      xpState.current=revertTaskXp(xpState.current,Date.parse(op.occurredAt)).grant;
    }
  }
  let xpDelta=0;const xpDeltaByDay=new Map<string,number>();
  for(const [taskId,value] of xp) {
    const projected=value.current?.decision==='granted'&&value.current.active?value.current.amount:0;
    const day=value.current?.dayKey||value.day;
    if(day&&projected!==value.active) {xpDelta+=projected-value.active;xpDeltaByDay.set(day,(xpDeltaByDay.get(day)??0)+projected-value.active);}
    const task=tasks.get(taskId);
    if(task) tasks.set(taskId,{...task,limitReached:value.current?.decision==='limit_reached'});
  }
  for(const [taskId,task] of tasks) if(!xp.has(taskId)) {
    if(index.decisions.get(taskId)?.outcome==='limit_reached') tasks.set(taskId,{...task,limitReached:true});
  }
  // Spec/06 §8.3: a deleted tag leaves every set, even when a pending patch still names it.
  for(const [taskId,task] of tasks) if(task.tagIds.some(tag=>deletedTags.has(tag))) tasks.set(taskId,{...task,tagIds:task.tagIds.filter(tag=>!deletedTags.has(tag))});
  return {tasks:[...tasks.values()],xpDelta,xpDeltaByDay};
}
