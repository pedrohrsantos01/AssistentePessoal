import type {AiContext,AiContextHabit,AiContextTask,AiScreen,TaskStatus,TimeContext} from '../../../core/sync/protocol.ts';
import {zonedInstant} from '../../tasks/domain/deadline.ts';
// REQ-IA-012: the minimal context sent with a request. Only what resolves the phrase; never notes, tags, history, name or e-mail. Pure.

export const CONTEXT_TASKS=20;
export const CONTEXT_HABITS=100;

export type HabitSource={habitId:string;title:string;archived:boolean;quantitative?:{unit:string}|null|undefined;negative?:unknown};
export type TaskSource={taskId:string;title:string;status:TaskStatus;parentId:string|null;dueDate:string|null;dueAt:string|null;sortOrder:number;createdAt:string};

const open=(task:TaskSource)=>task.status==='todo'||task.status==='doing';
/** The instant a deadline sorts by: a date without time counts from the start of its civil day, in the profile zone. */
function dueKey(task:TaskSource,timezone:string):number {
  if(task.dueAt!==null) return Date.parse(task.dueAt);
  if(task.dueDate!==null) return zonedInstant(task.dueDate,'00:00',timezone);
  return Infinity;
}

/**
 * The 20 most relevant tasks: open main tasks (subtasks and closed occurrences stay out), those due earlier first, then the
 * ones without a date in the order of the list. In a series only the open occurrence exists as a task, so the assistant can
 * only reach it (G278).
 */
export function relevantTasks(tasks:readonly TaskSource[],timezone:string):AiContextTask[] {
  return tasks.filter(task=>task.parentId===null&&open(task))
    .map(task=>({task,due:dueKey(task,timezone)}))
    .sort((a,b)=>a.due-b.due||a.task.sortOrder-b.task.sortOrder||b.task.createdAt.localeCompare(a.task.createdAt))
    .slice(0,CONTEXT_TASKS)
    .map(({task})=>({taskId:task.taskId,title:task.title,dueDate:task.dueDate,dueAt:task.dueAt}));
}

/** Active habits only (archived ones cannot be recorded), with the type and unit the tools need. */
export function activeHabits(habits:readonly HabitSource[]):AiContextHabit[] {
  return habits.filter(habit=>!habit.archived).slice(0,CONTEXT_HABITS).map(habit=>({habitId:habit.habitId,title:habit.title,
    habitType:habit.quantitative?'quantitative':habit.negative?'negative':'binary',unit:habit.quantitative?.unit??null}));
}

/** Built field by field, so a property that exists locally (notes, tags, e-mail, name) can never slip into the request. */
export function assistantContext({screen,now,timeContext,habits,tasks}:{screen:AiScreen;now:number;timeContext:TimeContext;
  habits:readonly HabitSource[];tasks:readonly TaskSource[]}):AiContext {
  return {screen,now:new Date(now).toISOString(),timeContext:{timezone:timeContext.timezone,dayStartHour:timeContext.dayStartHour},
    habits:activeHabits(habits),tasks:relevantTasks(tasks,timeContext.timezone)};
}
