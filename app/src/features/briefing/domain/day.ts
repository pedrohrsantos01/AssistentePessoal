import type {TaskStatus,TimeContext} from '../../../core/sync/protocol.ts';
import {getDayKey} from '../../gamification/domain/day-key.ts';
import {civilDueDate} from '../../tasks/domain/groups.ts';
import {zonedInstant} from '../../tasks/domain/deadline.ts';
// The end and the absence of a day in the Briefing (REQ-BRF-005b, Q147, Q362; spec/08 §7 items 3 and 7). Pure.

/** Q147: the closing card shows from this civil time of the profile zone on. */
export const CLOSING_TIME='21:00';

/** A habit of the Briefing on the current logical day (already due by its schedule); `weekly` marks a times_per_week quota. */
export type DayHabit={done:boolean;weekly?:unknown};
export type DayTask={parentId:string|null;status:TaskStatus;dueDate:string|null;dueAt:string|null;completedAt:string|null;completionDayKey?:string|null};
export type DayClosing={habits:number;tasks:number;xp:number};

/** Q362: 21:00 of the civil date that names the current logical day, so the card stays after midnight until the turn. */
export function closingOpensAt(now:number,{timezone,dayStartHour}:TimeContext):number {
  return zonedInstant(getDayKey(new Date(now),timezone,dayStartHour),CLOSING_TIME,timezone);
}

/**
 * REQ-BRF-005b: from 21:00 on, and only when everything due was done:
 * - habits by the Dia perfeito rule (spec/04): `times_per_week` stays out; a negative habit is done only with an explicit
 *   `resisted`; a quantitative one with its target met; weekdays/interval rest days are not in the list at all;
 * - the principal tasks with a deadline on that civil date, done. Earlier overdue tasks do not block.
 * Choice of this slice: a day with nothing due shows the day-off card instead, so the closing needs one due item.
 * `xp` is the XP of the logical day. Returns null while the card does not show.
 */
export function dayClosing({now,timeContext,habits,tasks,xp}:{now:number;timeContext:TimeContext;habits:readonly DayHabit[];
  tasks:readonly DayTask[];xp:number}):DayClosing|null {
  if(now<closingOpensAt(now,timeContext)) return null;
  const {timezone,dayStartHour}=timeContext,day=getDayKey(new Date(now),timezone,dayStartHour);
  const dueHabits=habits.filter(habit=>habit.weekly===undefined);
  const dueTasks=tasks.filter(task=>task.parentId===null&&task.status!=='canceled'&&task.status!=='skipped'&&
    civilDueDate({dueDate:task.dueDate,dueAt:task.dueAt===null?null:Date.parse(task.dueAt)},timezone)===day);
  if(!dueHabits.length&&!dueTasks.length) return null;
  if(dueHabits.some(habit=>!habit.done)||dueTasks.some(task=>task.status!=='done')) return null;
  const doneTasks=tasks.filter(task=>task.parentId===null&&task.status==='done'&&
    (task.completionDayKey??(task.completedAt?getDayKey(new Date(task.completedAt),timezone,dayStartHour):null))===day).length;
  return {habits:habits.filter(habit=>habit.done).length,tasks:doneTasks,xp};
}

/**
 * Spec/08 §7 item 3 (Q362): nothing due — no habit in today's list, no open task due today or overdue and no event today.
 * An account without an active habit keeps the first-use card instead.
 */
export function isDayOff({activeHabits,dueHabits,dueTasks,eventsToday}:{activeHabits:number;dueHabits:number;dueTasks:number;eventsToday:number}):boolean {
  return activeHabits>0&&dueHabits===0&&dueTasks===0&&eventsToday===0;
}
