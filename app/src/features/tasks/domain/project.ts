import type {Entity,Operation,Task,TaskSeries} from '../../../core/sync/protocol.ts';
import {completeTaskXp,revertTaskXp,type TaskXpGrant} from './xp.ts';
import {normalizeTaskTitle} from './title.ts';
import {getDayKey} from '../../gamification/domain/day-key.ts';
import {dateOf,formatRRule,parseRRule,type Recurrence} from './rrule.ts';
import {localDueTime,plannedSuccessor,successorDeadline} from './series.ts';
import {undoOutcome,withdrawnSuccessor} from './undo.ts';
// Local task projection (spec/06 §8, ADR-015): canonical tasks plus pending intents, with the task XP of
// module `tasks` projected offline from the pure rules. The server reconciles the valid total on pull.

export type ProjectedTask=Task & {local:boolean;limitReached:boolean};
export type ProjectedSeries=TaskSeries&{local:boolean};
/**
 * `tasks` are the visible tasks; `withdrawn` the successors withdrawn by an undo and their subtasks (Q195), kept for
 * the redo; `undoBlocked` the done (or canceled) occurrences whose reopening is refused because the successor was used (REQ-TAR-005b).
 */
export type TaskProjection={tasks:ProjectedTask[];withdrawn:ProjectedTask[];undoBlocked:ReadonlySet<string>;series:ProjectedSeries[];
  xpDelta:number;xpDeltaByDay:ReadonlyMap<string,number>;recordedDays:ReadonlySet<string>;principalCompletionDays:(string|null)[]};

/** Q102 (issue 08): a user change to a subtask is a change to its parent, which stops being an untouched successor. */
function touchParent(tasks:Map<string,ProjectedTask>,task:ProjectedTask) {
  const parent=task.parentId===null?undefined:tasks.get(task.parentId);
  if(parent?.generatedUntouched) tasks.set(parent.taskId,{...parent,generatedUntouched:false});
}
/** Q195: the successor and its subtasks leave (or come back) together. */
function setWithdrawn(tasks:Map<string,ProjectedTask>,successorId:string,at:string|null) {
  for(const [id,item] of tasks) if(id===successorId||item.parentId===successorId) tasks.set(id,{...item,withdrawnAt:at});
}

/**
 * The successor of `task` left its series without a trace in the tasks. Q242/Q243 (20/11/2026): its series was ended by
 * series.split (`endReason`), an edit of the successor (REQ-TAR-005b), and the server refuses the undo. Q271 (21/11/2026):
 * this is the only case; a deleted successor is a used position (its tombstone keeps it), never an estimate.
 */
function successorMoved(series:Map<string,ProjectedSeries>,task:ProjectedTask):boolean {
  const owner=task.seriesId===null?undefined:series.get(task.seriesId);
  return owner!==undefined&&task.seriesPosition!==null&&owner.endedAt!==null&&owner.endReason==='split';
}

type Canonical={grant:TaskXpGrant|null;active:number;day:string|null};

type XpIndex={decisions:Map<string,Extract<Entity,{kind:'xpDecision'}>['value']>;grants:Map<string,Extract<Entity,{kind:'xpGrant'}>['value']>;
  granted:Map<string,Extract<Entity,{kind:'xpTransition'}>['value']>};

function indexXp(base:Entity[]):XpIndex {
  const index:XpIndex={decisions:new Map(),grants:new Map(),granted:new Map()};
  for(const e of base) {
    if(e.kind==='xpDecision'&&e.value.sourceType==='task_completion'&&e.value.sourceId) index.decisions.set(e.value.sourceId,e.value);
    if(e.kind==='xpGrant'&&e.value.module==='tasks') index.grants.set(e.value.grantId,e.value);
    if(e.kind==='xpTransition'&&e.value.kind==='grant') index.granted.set(e.value.grantId,e.value);
  }
  return index;
}

function canonicalXp(index:XpIndex,task:Task|undefined,taskId:string):Canonical {
  const decision=index.decisions.get(taskId);
  if(!decision) return {grant:null,active:0,day:null};
  if(decision.outcome==='limit_reached') return {grant:{decision:'limit_reached',amount:0,dayKey:'',budgetCost:0,anchor:0,active:false},active:0,day:null};
  const grant=decision.grantId?index.grants.get(decision.grantId):undefined;
  if(!grant) return {grant:null,active:0,day:null};
  // The anchor (Q196) comes with the grant (issue 11), so a re-completion never moves it. Without it (older server),
  // approximate: the completion of a done task with an active grant; an active grant on a reopened task was preserved
  // after 24 h and is definitive; otherwise the grant instant.
  const granted=index.granted.get(grant.grantId);
  const anchor=grant.module==='tasks'&&grant.anchorAt?Date.parse(grant.anchorAt)
    :task?.status==='done'&&task.completedAt&&grant.active?Date.parse(task.completedAt)
    :grant.active||!granted?Number.NEGATIVE_INFINITY:Date.parse(granted.acceptedAt);
  return {grant:{decision:'granted',amount:grant.amount,dayKey:grant.dayKey,budgetCost:grant.budgetCost,anchor,active:grant.active},active:grant.active?grant.amount:0,day:grant.dayKey};
}

type XpState=Canonical&{current:TaskXpGrant|null};
type PatchOrDelete=Extract<Operation['command'],{type:'task.patch'|'task.delete'}>;

/**
 * Issue 04: a patch changes only its fields (LWW per field); leaving `done` by edition reopens the task and reverts
 * its XP within 24 h like an uncompletion (Q95). A deletion removes the task and its subtasks (Q178).
 */
function applyEdit(op:Operation,command:PatchOrDelete,tasks:Map<string,ProjectedTask>,deleted:Set<string>,state:(taskId:string)=>XpState,used:Map<string,number[]>) {
  const task=tasks.get(command.taskId);
  // A withdrawn successor is out of reach (the server answers resource_inaccessible).
  if(!task||task.withdrawnAt) return;
  touchParent(tasks,task);
  const reopen=()=>{const xpState=state(task.taskId);xpState.current=revertTaskXp(xpState.current,Date.parse(op.occurredAt)).grant;};
  if(command.type==='task.delete') {
    if(task.status==='done') reopen();
    if(task.seriesId!==null&&task.seriesPosition!==null) used.set(task.seriesId,[...used.get(task.seriesId)??[],task.seriesPosition]);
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
    if(task.status==='done') {reopen();next.completedAt=null;next.completionDayKey=null;}
    next.status=patch.status;
  }
  tasks.set(task.taskId,next);
}

type SeriesCommand=Extract<Operation['command'],{type:'task.complete'|'task.skipOccurrence'|'series.split'|'series.end'}>;

/**
 * Issue 07: a series is born from its first occurrence (Q193: the occurrence as it stands is the template). The
 * successor of a completed or skipped occurrence is projected offline with the client ids of the command (Q194),
 * exactly as the server generates it; a position already known stays as it is (the server reconciles).
 */
function applySeries(op:Operation,command:SeriesCommand,tasks:Map<string,ProjectedTask>,series:Map<string,ProjectedSeries>,timezone:string) {
  // Q243: the reason mirrors the server; a split of the occurrence left by "Não repete" still records `split`.
  const end=(seriesId:string,reason:'split'|'ended')=>{
    const current=series.get(seriesId);
    if(current&&current.endedAt===null) series.set(seriesId,{...current,endedAt:op.occurredAt,endReason:reason});
    else if(current&&reason==='split') series.set(seriesId,{...current,endReason:'split'});
  };
  if(command.type==='series.end') {end(command.seriesId,'ended');return;}
  const task=tasks.get(command.taskId);
  if(!task) return;
  if(command.type==='series.split') {
    if(task.parentId!==null||task.status!=='todo'&&task.status!=='doing') return;
    // Q222 (16/11/2026): position 1 is the first date on or after the anchor that matches the rule; the open occurrence
    // is due there (same local time) and the series is kept from that date, as the server stores it. A rule without
    // any such date is refused by the server, so nothing changes.
    let rule:Recurrence,first:string|null;
    try {rule=parseRRule(command.rrule);first=dateOf(command.anchorDate,rule,1);} catch {return;}
    if(first===null) return;
    if(task.seriesId!==null) end(task.seriesId,'split');
    const children=[...tasks.values()].filter(item=>item.parentId===task.taskId).sort((a,b)=>a.sortOrder-b.sortOrder||a.createdAt.localeCompare(b.createdAt));
    const dueTime=localDueTime(task.dueAt,timezone);
    series.set(command.seriesId,{seriesId:command.seriesId,rrule:formatRRule(rule),anchorDate:first,untilDate:rule.until,count:rule.count,endedAt:null,
      templateTitle:task.title,templateNotes:task.notes,templatePriority:task.priority,templateTagIds:[...task.tagIds].sort(),templateDueTime:dueTime,
      templateSubtasks:children.map(child=>child.title),createdAt:op.occurredAt,updatedAt:op.occurredAt,deletedAt:null,revision:'0',local:true});
    tasks.set(task.taskId,{...task,generatedUntouched:false,seriesId:command.seriesId,seriesPosition:1,
      ...(first===command.anchorDate?{}:successorDeadline(first,dueTime,timezone))});
    return;
  }
  const owner=task.seriesId===null?undefined:series.get(task.seriesId);
  if(!owner||task.seriesPosition===null) return;
  // Q195 (issue 08): after an accepted undo, completing again restores the withdrawn successor, never a new position.
  const restored=owner.endedAt===null?withdrawnSuccessor(tasks.values(),task):null;
  if(restored) {setWithdrawn(tasks,restored.taskId,null);return;}
  if(command.successorTaskId===undefined||command.successorTaskId===null) return;
  const at=command.type==='task.complete'?command.completedAt:op.occurredAt,zone=command.timeContext.timezone;
  const next=plannedSuccessor(owner,task.seriesPosition,getDayKey(new Date(Date.parse(at)),zone,0));
  if(!next||[...tasks.values()].some(item=>item.seriesId===owner.seriesId&&item.seriesPosition===next.position)||tasks.has(command.successorTaskId)) return;
  const id=command.successorTaskId;
  tasks.set(id,{taskId:id,title:owner.templateTitle,notes:owner.templateNotes,status:'todo',priority:owner.templatePriority,parentId:null,seriesId:owner.seriesId,
    seriesPosition:next.position,generatedUntouched:true,reminderEnabled:task.reminderEnabled,tagIds:[...owner.templateTagIds],completedAt:null,sortOrder:0,
    createdAt:at,updatedAt:op.occurredAt,deletedAt:null,revision:'0',local:true,limitReached:false,...successorDeadline(next.date,owner.templateDueTime,zone)});
  // Q104: the template subtasks are copied reopened, with the client ids in template order.
  owner.templateSubtasks.forEach((title,index)=>{
    const child=command.successorSubtaskIds?.[index];
    if(child===undefined||tasks.has(child)) return;
    tasks.set(child,{taskId:child,title,notes:null,status:'todo',priority:'none',parentId:id,seriesId:null,seriesPosition:null,generatedUntouched:false,
      reminderEnabled:true,tagIds:[],completedAt:null,sortOrder:index,createdAt:at,updatedAt:op.occurredAt,deletedAt:null,revision:'0',local:true,limitReached:false,
      dueDate:null,dueAt:null});
  });
}

/** `timezone` is the profile timezone: the local due time of a new template (Q193) is read in it. */
export function projectTasks(base:Entity[],pending:Operation[],timezone='UTC'):TaskProjection {
  const used=new Map<string,number[]>();
  const deleted=new Set(base.flatMap(e=>e.kind==='tombstone'&&e.value.entityKind==='task'?[e.value.entityId]:[]));
  const deletedTags=new Set(base.flatMap(e=>e.kind==='tombstone'&&e.value.entityKind==='tag'?[e.value.entityId]:[]));
  const tasks=new Map<string,ProjectedTask>();
  for(const entity of base) if(entity.kind==='task'&&!entity.value.deletedAt&&!deleted.has(entity.value.taskId))
    tasks.set(entity.value.taskId,{...entity.value,local:false,limitReached:false});
  // Issue 11: an occurrence deleted canonically (another device) still holds its position; the server refuses the undo
  // of the previous one with successor_in_use, so the projection does too.
  for(const entity of base) if(entity.kind==='task'&&(entity.value.deletedAt||deleted.has(entity.value.taskId))&&entity.value.parentId===null
    &&entity.value.seriesId!==null&&entity.value.seriesPosition!==null)
    used.set(entity.value.seriesId,[...used.get(entity.value.seriesId)??[],entity.value.seriesPosition]);
  // Q271 (21/11/2026): after a snapshot only the tombstone of a deleted occurrence arrives; it keeps the position.
  for(const entity of base) if(entity.kind==='tombstone'&&entity.value.entityKind==='task'&&entity.value.seriesId!==undefined&&entity.value.seriesPosition!==undefined)
    used.set(entity.value.seriesId,[...used.get(entity.value.seriesId)??[],entity.value.seriesPosition]);
  const canonical=new Map<string,Task>([...tasks].map(([id,task])=>[id,task]));
  const series=new Map<string,ProjectedSeries>();
  for(const entity of base) if(entity.kind==='taskSeries'&&!entity.value.deletedAt) series.set(entity.value.seriesId,{...entity.value,local:false});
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
      if(tasks.has(command.taskId)||deleted.has(command.taskId)||command.parentId!==null&&(deleted.has(command.parentId)||tasks.get(command.parentId)?.withdrawnAt)) continue;
      tasks.set(command.taskId,{taskId:command.taskId,title:normalizeTaskTitle(command.title),notes:command.notes,status:'todo',priority:command.priority,
        dueDate:command.dueDate,dueAt:command.dueAt,parentId:command.parentId,seriesId:null,seriesPosition:null,generatedUntouched:false,
        reminderEnabled:command.reminderEnabled,tagIds:command.tagIds,completedAt:null,sortOrder:command.sortOrder,createdAt:command.createdAt,
        updatedAt:op.occurredAt,deletedAt:null,revision:'0',local:true,limitReached:false} as ProjectedTask);
      const created=tasks.get(command.taskId);
      if(created) touchParent(tasks,created);
      if(command.series&&created&&command.parentId===null&&!series.has(command.series.seriesId))
        applySeries(op,{type:'series.split',taskId:command.taskId,seriesId:command.series.seriesId,rrule:command.series.rrule,anchorDate:command.series.anchorDate},tasks,series,timezone);
      continue;
    }
    if(command.type==='series.split'||command.type==='series.end') {
      if(command.type==='series.split'&&series.has(command.seriesId)) continue;
      applySeries(op,command,tasks,series,timezone);continue;
    }
    if(command.type==='task.skipOccurrence') {
      const task=tasks.get(command.taskId);
      if(!task||task.withdrawnAt||task.seriesId===null||task.status!=='todo'&&task.status!=='doing') continue;
      tasks.set(task.taskId,{...task,status:'skipped',generatedUntouched:false});
      applySeries(op,command,tasks,series,timezone);continue;
    }
    if(command.type==='tag.delete') {deletedTags.add(command.tagId);continue;}
    if(command.type==='task.patch'&&command.patch.status!==undefined) {
      const task=tasks.get(command.taskId);
      if(task&&!task.withdrawnAt&&task.status!=='skipped') {
        const closed=task.status==='done'||task.status==='canceled',reopening=closed&&(command.patch.status==='todo'||command.patch.status==='doing');
        // Spec invariant (REQ-TAR-005b): reopening a closed occurrence follows the undo rule, so a series never has two
        // open occurrences. A used successor refuses the whole patch on the server; nothing changes here either.
        if(reopening) {
          const outcome=undoOutcome(tasks.values(),task,task.seriesId===null?[]:used.get(task.seriesId)??[],successorMoved(series,task));
          if(outcome.kind==='blocked') continue;
          if(outcome.kind==='withdraw') setWithdrawn(tasks,outcome.successorId,op.occurredAt);
        }
        applyEdit(op,command,tasks,deleted,state,used);
        // Q237 (16/11/2026): canceling the open occurrence generates the next one like "pular esta".
        if(!closed&&command.patch.status==='canceled'&&task.seriesId!==null)
          applySeries(op,{type:'task.skipOccurrence',taskId:task.taskId,timeContext:command.timeContext??{timezone,dayStartHour:0},
            successorTaskId:command.successorTaskId??null,successorSubtaskIds:command.successorSubtaskIds??[]},tasks,series,timezone);
        continue;
      }
    }
    if(command.type==='task.patch'||command.type==='task.delete') {applyEdit(op,command,tasks,deleted,state,used);continue;}
    if(command.type!=='task.complete'&&command.type!=='task.uncomplete') continue;
    const task=tasks.get(command.taskId);
    if(!task||task.withdrawnAt) continue;
    const xpState=state(command.taskId);
    if(command.type==='task.complete') {
      if(task.status!=='done') {
        tasks.set(task.taskId,{...task,status:'done',completedAt:command.completedAt,completionDayKey:command.dayKey,generatedUntouched:false});
        touchParent(tasks,task);
        // Q241 (20/11/2026) / Q266 (21/11/2026): a canceled or skipped occurrence already generated its successor
        // (Q237, Q177); completing it (another device, offline) marks it done with normal XP and adds none.
        if(task.status!=='canceled'&&task.status!=='skipped') applySeries(op,command,tasks,series,timezone);
      }
      const result=completeTaskXp(xpState.current,{priority:task.priority,subtask:task.parentId!==null,createdAt:Date.parse(task.createdAt),
        completedAt:Date.parse(command.completedAt),dayKey:command.dayKey,consumed:consumed.get(command.dayKey)??0});
      if(result.consumption) consumed.set(command.dayKey,(consumed.get(command.dayKey)??0)+result.consumption);
      xpState.current=result.grant;
    } else if(task.status==='done') {
      // REQ-TAR-005b: a used successor refuses the undo (no reopening, no XP change); an untouched one is withdrawn.
      const outcome=undoOutcome(tasks.values(),task,task.seriesId===null?[]:used.get(task.seriesId)??[],successorMoved(series,task));
      if(outcome.kind==='blocked') continue;
      if(outcome.kind==='withdraw') setWithdrawn(tasks,outcome.successorId,op.occurredAt);
      tasks.set(task.taskId,{...task,status:'todo',completedAt:null,completionDayKey:null,generatedUntouched:false});
      touchParent(tasks,task);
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
  // Spec/06 §8.3 also holds for the templates: a deleted tag never reaches a successor.
  for(const [seriesId,item] of series) if(item.templateTagIds.some(tag=>deletedTags.has(tag)))
    series.set(seriesId,{...item,templateTagIds:item.templateTagIds.filter(tag=>!deletedTags.has(tag))});
  const all=[...tasks.values()],visible=all.filter(task=>!task.withdrawnAt),undoBlocked=new Set<string>();
  for(const task of visible) if((task.status==='done'||task.status==='canceled')&&task.seriesId!==null&&undoOutcome(visible,task,used.get(task.seriesId)??[],successorMoved(series,task)).kind==='blocked') undoBlocked.add(task.taskId);
  const recordedDays=new Set<string>(),principalCompletionDays:(string|null)[]=[];
  for(const task of visible) if(task.status==='done'&&task.completedAt) {
    let day=task.completionDayKey??null;
    if(day===null) {
      // Legacy snapshots may predate the explicit day. The XP anchor must represent this very completion.
      const grantId=index.decisions.get(task.taskId)?.grantId;
      const grant=grantId?index.grants.get(grantId):undefined;
      if(grant?.module==='tasks'&&grant.sourceId===task.taskId&&grant.anchorAt&&Date.parse(grant.anchorAt)===Date.parse(task.completedAt)
        &&index.granted.get(grant.grantId)?.revision===task.revision) day=grant.dayKey;
    }
    if(day!==null) recordedDays.add(day);
    if(task.parentId===null) principalCompletionDays.push(day);
  }
  return {tasks:visible,withdrawn:all.filter(task=>task.withdrawnAt),undoBlocked,series:[...series.values()],xpDelta,xpDeltaByDay,recordedDays,principalCompletionDays};
}
