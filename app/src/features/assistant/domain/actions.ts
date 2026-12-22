import type {AiCreateHabitArgs,AiProposal,AiQueryDataArgs,HabitSchedule,NegativeStatus,TaskPriority} from '../../../core/sync/protocol.ts';
import {eventTimes} from '../../agenda/domain/local-events.ts';
import {formatCivilDate,parseDeadline} from '../../tasks/domain/deadline.ts';
// REQ-IA-002 (G278): each tool becomes the intent of a screen, and each executed intent has its inverse (REQ-IA-004, G279). Pure.

export type Deadline={dueDate:string|null;dueAt:string|null};
export type TaskChanges={title?:string;notes?:string|null;status?:'todo'|'doing'|'canceled';priority?:TaskPriority;deadline?:Deadline};
export type HabitType={habitType:'binary';schedule:HabitSchedule}|{habitType:'negative'}|{habitType:'quantitative';targetAmount:string;unit:string};
/** What the screens would do; ids of new entities, instants and contexts are filled by the journey at execution. */
export type Intent=
  |{kind:'createTask';title:string;notes:string|null;priority:TaskPriority;deadline:Deadline}
  |{kind:'completeTask';taskId:string}
  |{kind:'updateTask';taskId:string;changes:TaskChanges}
  |{kind:'markHabit';habitId:string;dayKey:string|null}
  |{kind:'addAmount';habitId:string;amount:string;dayKey:string|null}
  |{kind:'recordNegative';habitId:string;status:NegativeStatus;dayKey:string|null}
  |{kind:'createHabit';title:string;type:HabitType;reminderTimes:string[]}
  |{kind:'deleteTask';taskId:string}
  |{kind:'deleteHabit';habitId:string}
  |{kind:'createEvent';title:string;startsAt:string;endsAt:string;timeZone:string;location:string|null}
  |{kind:'query';args:AiQueryDataArgs};

/**
 * Spec/05 §2: the deadline of a tool is the form's date and optional time in the profile zone. It goes through the form's own
 * parser (`parseDeadline`, Q94): date alone → `dueDate`; date and time → the instant `dueAt`. Null when it does not parse.
 */
export function deadlineOf(dueDate:string|null|undefined,dueTime:string|null|undefined,timezone:string):Deadline|null {
  if(!dueDate) return dueTime?null:{dueDate:null,dueAt:null};
  const parsed=parseDeadline({date:formatCivilDate(dueDate),time:dueTime??''},timezone);
  return parsed.ok?parsed.value:null;
}

function habitType(args:AiCreateHabitArgs):HabitType {
  if(args.habitType==='quantitative') return {habitType:'quantitative',targetAmount:args.targetAmount,unit:args.unit};
  if(args.habitType==='negative') return {habitType:'negative'};
  const schedule:HabitSchedule=args.scheduleKind==='weekdays'?{scheduleKind:'weekdays',weekdays:[...args.weekdays]}:
    args.scheduleKind==='interval'?{scheduleKind:'interval',intervalDays:args.intervalDays}:
    args.scheduleKind==='times_per_week'?{scheduleKind:'times_per_week',timesPerWeek:args.timesPerWeek}:{scheduleKind:'daily'};
  return {habitType:'binary',schedule};
}

/**
 * The intent of a valid proposal, built only from known fields; an unparseable deadline is a failure of that proposal.
 * Tasks use the profile zone; an event, the device's (`eventZone`, Q144).
 */
export function intentOf(proposal:AiProposal,timezone:string,eventZone:string=timezone):{ok:true;intent:Intent}|{ok:false;error:'invalid_deadline'} {
  switch(proposal.tool) {
    case 'create_task': {
      const {title,notes,priority,dueDate,dueTime}=proposal.args,deadline=deadlineOf(dueDate,dueTime,timezone);
      if(!deadline) return {ok:false,error:'invalid_deadline'};
      return {ok:true,intent:{kind:'createTask',title,notes:notes??null,priority:priority??'none',deadline}};
    }
    case 'complete_task': return {ok:true,intent:{kind:'completeTask',taskId:proposal.args.taskId}};
    case 'update_task': {
      const {patch}=proposal.args,changes:TaskChanges={};
      if(patch.title!==undefined) changes.title=patch.title;
      if(patch.notes!==undefined) changes.notes=patch.notes;
      if(patch.status!==undefined) changes.status=patch.status;
      if(patch.priority!==undefined) changes.priority=patch.priority;
      if(patch.dueDate!==undefined) {
        const deadline=deadlineOf(patch.dueDate,patch.dueTime,timezone);
        if(!deadline) return {ok:false,error:'invalid_deadline'};
        changes.deadline=deadline;
      }
      return {ok:true,intent:{kind:'updateTask',taskId:proposal.args.taskId,changes}};
    }
    case 'log_habit': {
      const args=proposal.args,dayKey=args.dayKey??null;
      if(args.habitType==='quantitative') return {ok:true,intent:{kind:'addAmount',habitId:args.habitId,amount:args.amount,dayKey}};
      if(args.habitType==='negative') return {ok:true,intent:{kind:'recordNegative',habitId:args.habitId,status:args.status,dayKey}};
      return {ok:true,intent:{kind:'markHabit',habitId:args.habitId,dayKey}};
    }
    case 'create_habit': return {ok:true,intent:{kind:'createHabit',title:proposal.args.title,type:habitType(proposal.args),reminderTimes:[...(proposal.args.reminderTimes??[])]}};
    case 'delete_entity': return {ok:true,intent:proposal.args.entityType==='task'?{kind:'deleteTask',taskId:proposal.args.entityId}:{kind:'deleteHabit',habitId:proposal.args.entityId}};
    case 'create_event': {
      const {title,location}=proposal.args,times=eventTimes(proposal.args,eventZone);
      return times?{ok:true,intent:{kind:'createEvent',title,...times,timeZone:eventZone,location:location??null}}:{ok:false,error:'invalid_deadline'};
    }
    case 'query_data': return {ok:true,intent:{kind:'query',args:proposal.args}};
  }
}

/**
 * What an executed intent left, enough to emit its inverse. An edit keeps the previous value of the fields it changed only
 * (the inverse patch). `held` ones were not queued yet (G279).
 */
export type Executed=
  |{kind:'createTask';taskId:string}
  |{kind:'completeTask';taskId:string}
  |{kind:'updateTask';taskId:string;before:TaskChanges}
  |{kind:'markHabit';habitId:string;dayKey:string}
  |{kind:'addAmount';habitId:string;dayKey:string;contributionId:string}
  |{kind:'createHabit';habitId:string}
  |{kind:'heldTaskDeletion';taskId:string}
  |{kind:'heldHabitDeletion';habitId:string}
  |{kind:'heldNegative';habitId:string;dayKey:string}
  |{kind:'heldEvent';calendarEventId:string}
  |{kind:'answered'};
export type Inverse=
  |{kind:'deleteTask';taskId:string}
  |{kind:'uncompleteTask';taskId:string}
  |{kind:'restoreTask';taskId:string;before:TaskChanges}
  |{kind:'unmarkHabit';habitId:string;dayKey:string}
  |{kind:'revertAmount';habitId:string;dayKey:string;contributionId:string}
  |{kind:'deleteHabit';habitId:string}
  |{kind:'cancelTaskDeletion';taskId:string}
  |{kind:'cancelHabitDeletion';habitId:string}
  |{kind:'cancelNegative';habitId:string;dayKey:string}
  |{kind:'cancelEvent';calendarEventId:string};

/**
 * REQ-IA-004 (Q155): undoing never restores a snapshot; it emits the inverse domain command through the screens' path:
 * `task.uncomplete` for a completion, a deletion for a creation, the reversal of the contribution, the previous fields for an
 * edit. G279: what has no inverse on the server was held here, so undoing only cancels it. A query has nothing to undo.
 */
export function inverseOf(executed:Executed):Inverse|null {
  switch(executed.kind) {
    case 'createTask': return {kind:'deleteTask',taskId:executed.taskId};
    case 'completeTask': return {kind:'uncompleteTask',taskId:executed.taskId};
    case 'updateTask': return {kind:'restoreTask',taskId:executed.taskId,before:executed.before};
    case 'markHabit': return {kind:'unmarkHabit',habitId:executed.habitId,dayKey:executed.dayKey};
    case 'addAmount': return {kind:'revertAmount',habitId:executed.habitId,dayKey:executed.dayKey,contributionId:executed.contributionId};
    case 'createHabit': return {kind:'deleteHabit',habitId:executed.habitId};
    case 'heldTaskDeletion': return {kind:'cancelTaskDeletion',taskId:executed.taskId};
    case 'heldHabitDeletion': return {kind:'cancelHabitDeletion',habitId:executed.habitId};
    case 'heldNegative': return {kind:'cancelNegative',habitId:executed.habitId,dayKey:executed.dayKey};
    case 'heldEvent': return {kind:'cancelEvent',calendarEventId:executed.calendarEventId};
    case 'answered': return null;
  }
}

/** The entity of the report (REQ-IA-004a): a contribution is its own entity; a query touches none. */
export function reportedEntity(executed:Executed):{entityType:'task'|'habit'|'habitContribution'|'calendarEvent'|null;entityId:string|null} {
  switch(executed.kind) {
    case 'createTask': case 'completeTask': case 'updateTask': case 'heldTaskDeletion': return {entityType:'task',entityId:executed.taskId};
    case 'addAmount': return {entityType:'habitContribution',entityId:executed.contributionId};
    case 'markHabit': case 'createHabit': case 'heldHabitDeletion': case 'heldNegative': return {entityType:'habit',entityId:executed.habitId};
    case 'heldEvent': return {entityType:'calendarEvent',entityId:executed.calendarEventId};
    case 'answered': return {entityType:null,entityId:null};
  }
}

/** The previous values of exactly the fields an edit changes, read from the task before the edit. */
export function previousValues(changes:TaskChanges,task:{title:string;notes:string|null;status:string;priority:TaskPriority;dueDate:string|null;dueAt:string|null}):TaskChanges {
  const before:TaskChanges={};
  if(changes.title!==undefined) before.title=task.title;
  if(changes.notes!==undefined) before.notes=task.notes;
  if(changes.status!==undefined&&(task.status==='todo'||task.status==='doing'||task.status==='canceled')) before.status=task.status;
  if(changes.priority!==undefined) before.priority=task.priority;
  if(changes.deadline!==undefined) before.deadline={dueDate:task.dueDate,dueAt:task.dueAt};
  return before;
}
