import type {TaskPriority,TaskStatus} from '../sync/protocol.ts';
import {getDayKey} from '../../features/gamification/domain/day-key.ts';
import {dueOnHabitDay,weekStart,weeklyQuotaOn} from '../../features/habits/domain/schedule.ts';
import {civilPlus,zonedInstant} from '../../features/tasks/domain/deadline.ts';
import {civilDueDate} from '../../features/tasks/domain/groups.ts';
import {briefingHeadline} from '../../features/briefing/domain/headline.ts';
import {civilDay} from '../../features/agenda/domain/events.ts';
import type {HabitScheduleVersion} from '../../features/habits/domain/schedule.ts';
import type {DesiredNotification,HabitCompletion,PlanInput,PlanTask} from './types.ts';
// Local notification planner (REQ-HAB-008/008a, REQ-TAR-006/010; spec fatia 8 §4 and §6.1). Pure: projection in,
// the notifications that should be pending out, ordered by instant.
// - Budget (Q110, Q276, Q363): 64 = 40 habits + 23 tasks + 1 morning briefing. Habits never exceed 40 (groups included);
//   tasks take the habit slots left unused. The briefing slot came out of the tasks' 24 (choice of the briefing slice,
//   20/12/2026): it is reserved for the briefing and lent to tasks only while no briefing is planned.
// - Habits (Q249/Q250/Q112/Q275): each reminder time on each due logical day of the horizon (today + 6), in the profile
//   timezone; a day already fulfilled is skipped, and so is a week whose times_per_week quota is met (Q287). Within a day: active streak (optional), time, sort_order.
// - Grouping (Q251/Q275): when the horizon has more habit reminders than habit slots, each day with excess gets one
//   grouped notification at the time of its first excess; its slot is reserved before the individual reminders.
// - Tasks (Q113/Q258/Q260): open, not subtask, reminder on, future instant; nearest first, then priority.
// - Morning briefing (REQ-BRF-006/007, Q148, Q363, Q364): only the next occurrence of its time, never twice on one civil
//   date, with the headline of that occurrence's day; a day with nothing due has no briefing.
// - Only future instants (Q260); no night silence for habits, tasks and the briefing (Q116).

export const NOTIFICATION_BUDGET={total:64,habits:40,tasks:23,briefing:1} as const;
/** Q275: habit reminders are planned for this many logical days, today included. Tasks have no horizon. */
export const HABIT_HORIZON_DAYS=7;
const TASK_TIME='09:00';
const PRIORITY_RANK:Readonly<Record<TaskPriority,number>>={high:0,medium:1,low:2,none:3};
const OPEN:ReadonlySet<TaskStatus>=new Set<TaskStatus>(['todo','doing']);

type Candidate={at:number;notification:DesiredNotification};
type HabitCandidate=Candidate&{dayKey:string;streak:boolean;sortOrder:number;habitId:string};

const isLive=(task:PlanTask)=>OPEN.has(task.status)&&!task.deletedAt&&!task.withdrawnAt;

function taskCandidates({tasks,profile,now}:PlanInput):Candidate[] {
  // Q258: a task with open subtasks has no quick action (it must not bypass the dialog of Q203).
  const withOpenSubtasks=new Set(tasks.flatMap(task=>task.parentId!==null&&isLive(task)?[task.parentId]:[]));
  const candidates=tasks.flatMap(task=>{
    if(task.parentId!==null||!task.reminderEnabled||!isLive(task)) return [];
    const at=task.dueAt!==null?Date.parse(task.dueAt):task.dueDate!==null?zonedInstant(task.dueDate,TASK_TIME,profile.timezone):NaN;
    if(!(at>now.getTime())) return [];
    const iso=new Date(at).toISOString();
    return [{at,priority:PRIORITY_RANK[task.priority],notification:{kind:'task',key:`task:${task.taskId}:${iso}`,at:iso,channel:'tasks',taskId:task.taskId,
      title:task.title,dueDate:task.dueDate,dueAt:task.dueAt,quickAction:!withOpenSubtasks.has(task.taskId)} satisfies DesiredNotification}];
  });
  return candidates.sort((a,b)=>a.at-b.at||a.priority-b.priority||a.notification.key.localeCompare(b.notification.key));
}

/** Q287: a weekly quota already met silences the habit until the next logical Monday. */
function fulfilment(completions:readonly HabitCompletion[]) {
  const done=new Set(completions.map(completion=>completion.habitId+':'+completion.dayKey));
  const weekDone=new Map<string,number>();
  for(const {habitId,dayKey} of completions) weekDone.set(habitId+':'+weekStart(dayKey),(weekDone.get(habitId+':'+weekStart(dayKey))??0)+1);
  const quotaMet=(habit:{habitId:string;scheduleVersions?:readonly HabitScheduleVersion[]},dayKey:string)=>{
    const quota=weeklyQuotaOn(habit.scheduleVersions,dayKey);
    return quota>0&&(weekDone.get(habit.habitId+':'+weekStart(dayKey))??0)>=quota;
  };
  return {done,quotaMet};
}

/**
 * Habit reminders of the horizon in priority order. A reminder belongs to the logical day that contains its instant
 * (suposição 5): with day_start_hour 4, 02:00 of a civil date is the previous logical day, so the walk goes one civil
 * date past the last logical day.
 */
function habitCandidates({habits,completions,profile,now,activeStreakHabitIds}:PlanInput):HabitCandidate[] {
  const withTimes=habits.filter(habit=>habit.reminderTimes.length>0);
  const today=getDayKey(now,profile.timezone,profile.dayStartHour),last=civilPlus(today,HABIT_HORIZON_DAYS-1);
  const {done,quotaMet}=fulfilment(completions);
  const candidates:HabitCandidate[]=[];
  for(let civil=getDayKey(now,profile.timezone,0);civil<=civilPlus(last,1);civil=civilPlus(civil,1)) {
    for(const habit of withTimes) for(const time of new Set(habit.reminderTimes)) {
      const at=zonedInstant(civil,time,profile.timezone),dayKey=getDayKey(new Date(at),profile.timezone,profile.dayStartHour);
      if(at<=now.getTime()||dayKey>last||dayKey<habit.startDayKey||!dueOnHabitDay(habit.scheduleVersions,dayKey)||
        done.has(habit.habitId+':'+dayKey)||quotaMet(habit,dayKey)) continue;
      const iso=new Date(at).toISOString();
      candidates.push({at,dayKey,streak:activeStreakHabitIds?.has(habit.habitId)??false,sortOrder:habit.sortOrder,habitId:habit.habitId,
        notification:{kind:'habit',key:`habit:${habit.habitId}:${dayKey}:${time}`,at:iso,channel:'habits',habitId:habit.habitId,dayKey,title:habit.title,
          // Q313: the answer of a negative habit is either of two, so a tap opens the Briefing instead.
          quickAction:!habit.quantitative&&!habit.negative,...(habit.quantitative?{quantitative:true}:habit.negative?{negative:true}:{})}});
    }
  }
  return candidates.sort((a,b)=>a.dayKey.localeCompare(b.dayKey)||Number(b.streak)-Number(a.streak)||a.at-b.at
    ||a.sortOrder-b.sortOrder||a.habitId.localeCompare(b.habitId)||a.notification.key.localeCompare(b.notification.key));
}

/**
 * Fits the horizon into `room` slots (Q275). Days in order; each later day with reminders keeps one slot in reserve,
 * so it gets at least its group. A day that does not fit keeps `available − 1` individuals and one group at the
 * earliest excess instant.
 */
function fitHabits(candidates:HabitCandidate[],room:number):Candidate[] {
  if(candidates.length<=room) return candidates;
  const days=[...new Set(candidates.map(candidate=>candidate.dayKey))];
  const fitted:Candidate[]=[];
  let left=room;
  days.forEach((dayKey,index)=>{
    const day=candidates.filter(candidate=>candidate.dayKey===dayKey),available=left-(days.length-index-1);
    if(day.length<=available) {fitted.push(...day);left-=day.length;return;}
    const excess=day.slice(available-1),at=Math.min(...excess.map(candidate=>candidate.at)),iso=new Date(at).toISOString();
    fitted.push(...day.slice(0,available-1),{at,notification:{kind:'habitGroup',key:`habit-group:${dayKey}`,at:iso,channel:'habits',dayKey,count:excess.length,quickAction:false}});
    left-=available;
  });
  return fitted;
}

/** `delivered`: keys of briefings already shown, so a change of time never brings a second one on the same date (REQ-BRF-007). */
export function planNotifications(input:PlanInput,delivered:ReadonlySet<string>=new Set()):DesiredNotification[] {
  const tasks=taskCandidates(input);
  const habits=fitHabits(habitCandidates(input),NOTIFICATION_BUDGET.habits);
  const briefing=briefingCandidate(input,delivered);
  const taskRoom=NOTIFICATION_BUDGET.tasks+Math.max(0,NOTIFICATION_BUDGET.habits-habits.length)+(briefing?0:NOTIFICATION_BUDGET.briefing);
  const selected=[...habits,...tasks.slice(0,taskRoom),...(briefing?[briefing]:[])];
  const reminder=selected.length<NOTIFICATION_BUDGET.total?streakCandidate(input):null;
  if(reminder) selected.push(reminder);
  return selected.sort((a,b)=>a.at-b.at||a.notification.key.localeCompare(b.notification.key)).map(candidate=>candidate.notification);
}

function streakCandidate({profile,now,streakReminder}:PlanInput):Candidate|null {
  if(!streakReminder?.atRisk) return null;
  const {timezone,dayStartHour}=profile;
  const dayKey=getDayKey(now,timezone,dayStartHour),civil=getDayKey(now,timezone,0);
  // A manually chosen civil hour can fall on either civil date of the current logical day.
  for(const date of [civil,civilPlus(civil,1)]) {
    const at=zonedInstant(date,streakReminder.time,timezone);
    if(at>now.getTime()&&getDayKey(new Date(at),timezone,dayStartHour)===dayKey) {
      return {at,notification:{kind:'streak',key:'streak:'+dayKey,dayKey,at:new Date(at).toISOString(),channel:'gamification',quickAction:false}};
    }
  }
  return null;
}

export const briefingKey=(date:string)=>'briefing:'+date;

/**
 * REQ-BRF-006 (Q148, Q363, Q364): the next occurrence of the briefing time that was not delivered yet. Its day is the one
 * of the occurrence: the logical day for habits, the civil date for tasks and the Agenda's civil date for events. Only that
 * occurrence is looked at; with nothing due there is no briefing until the next reconciliation (opening, sync or change).
 */
function briefingCandidate({profile,now,tasks,briefing}:PlanInput,delivered:ReadonlySet<string>):Candidate|null {
  if(!briefing) return null;
  const {timezone,dayStartHour}=profile,civil=getDayKey(now,timezone,0);
  const date=[civil,civilPlus(civil,1),civilPlus(civil,2)].find(day=>
    zonedInstant(day,briefing.time,timezone)>now.getTime()&&!delivered.has(briefingKey(day)));
  if(!date) return null;
  const at=zonedInstant(date,briefing.time,timezone),dayKey=getDayKey(new Date(at),timezone,dayStartHour);
  const {done,quotaMet}=fulfilment(briefing.completions);
  const habits=briefing.habits.filter(habit=>habit.startDayKey<=dayKey&&dueOnHabitDay(habit.scheduleVersions,dayKey)&&
    !done.has(habit.habitId+':'+dayKey)&&!quotaMet(habit,dayKey)).length;
  // The "Tarefas de hoje" count: open principal tasks due on that date or overdue.
  const due=tasks.filter(task=>task.parentId===null&&isLive(task)&&(task.dueDate!==null||task.dueAt!==null)&&
    civilDueDate({dueDate:task.dueDate,dueAt:task.dueAt===null?null:Date.parse(task.dueAt)},timezone)!<=date).length;
  const agenda=briefing.agenda,eventDay=agenda?civilDay(at,agenda.timezone):null;
  const headline=briefingHeadline({at,events:agenda?.days.find(day=>day.dayKey===eventDay)?.events??[],eventTimezone:agenda?.timezone??timezone,
    tasks:due,habits});
  if(!headline) return null;
  return {at,notification:{kind:'briefing',key:briefingKey(date),at:new Date(at).toISOString(),channel:'briefing',date,headline,quickAction:false}};
}
