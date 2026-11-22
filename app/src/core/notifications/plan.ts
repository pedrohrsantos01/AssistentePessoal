import type {TaskPriority,TaskStatus} from '../sync/protocol.ts';
import {getDayKey} from '../../features/gamification/domain/day-key.ts';
import {civilPlus,zonedInstant} from '../../features/tasks/domain/deadline.ts';
import type {DesiredNotification,PlanHabit,PlanInput,PlanTask} from './types.ts';
// Local notification planner (REQ-HAB-008/008a, REQ-TAR-006/010; spec fatia 8 §4 and §6.1). Pure: projection in,
// the notifications that should be pending out, ordered by instant.
// - Budget (Q110): 64 = 40 habits + 24 tasks; a quota lends what it does not use to the other.
// - Habits (Q249/Q250/Q112): each reminder time on each due logical day, in the profile timezone, from today on until
//   the budget runs out; a day already fulfilled is skipped. Within a day: active streak (optional), time, sort_order.
// - Tasks (Q113/Q258/Q260): open, not subtask, reminder on, future instant; nearest first, then priority.
// - Only future instants (Q260); no night silence for habits and tasks (Q116).
// Grouping of the excess habits (Q251) is not here: BLOQUEIO in issue 03.

export const NOTIFICATION_BUDGET={total:64,habits:40,tasks:24} as const;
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

/**
 * Habit reminders in priority order, at least `limit` of them when they exist. A reminder belongs to the logical day
 * that contains its instant (suposição 5): with day_start_hour 4, 02:00 of a civil date is the previous logical day.
 * Civil dates are walked from today; a logical day is complete once the next civil date was walked.
 */
function habitCandidates({habits,completions,profile,now,activeStreakHabitIds}:PlanInput,limit:number):HabitCandidate[] {
  const withTimes=habits.filter(habit=>habit.reminderTimes.length>0);
  if(withTimes.length===0) return [];
  const done=new Set(completions.map(completion=>completion.habitId+':'+completion.dayKey));
  const reminder=(habit:PlanHabit,civil:string,time:string):HabitCandidate[]=>{
    const at=zonedInstant(civil,time,profile.timezone),dayKey=getDayKey(new Date(at),profile.timezone,profile.dayStartHour);
    if(at<=now.getTime()||dayKey<habit.startDayKey||done.has(habit.habitId+':'+dayKey)) return [];
    const iso=new Date(at).toISOString();
    return [{at,dayKey,streak:activeStreakHabitIds?.has(habit.habitId)??false,sortOrder:habit.sortOrder,habitId:habit.habitId,
      notification:{kind:'habit',key:`habit:${habit.habitId}:${dayKey}:${time}`,at:iso,channel:'habits',habitId:habit.habitId,dayKey,title:habit.title,quickAction:true}}];
  };
  const candidates:HabitCandidate[]=[];
  for(let civil=getDayKey(now,profile.timezone,0);;civil=civilPlus(civil,1)) {
    for(const habit of withTimes) for(const time of new Set(habit.reminderTimes)) candidates.push(...reminder(habit,civil,time));
    if(candidates.filter(candidate=>candidate.dayKey<civil).length>=limit) break;
  }
  return candidates.sort((a,b)=>a.dayKey.localeCompare(b.dayKey)||Number(b.streak)-Number(a.streak)||a.at-b.at
    ||a.sortOrder-b.sortOrder||a.habitId.localeCompare(b.habitId)||a.notification.key.localeCompare(b.notification.key));
}

export function planNotifications(input:PlanInput):DesiredNotification[] {
  const tasks=taskCandidates(input),habits=habitCandidates(input,NOTIFICATION_BUDGET.total);
  const habitRoom=NOTIFICATION_BUDGET.habits+Math.max(0,NOTIFICATION_BUDGET.tasks-tasks.length);
  const taskRoom=NOTIFICATION_BUDGET.tasks+Math.max(0,NOTIFICATION_BUDGET.habits-habits.length);
  return [...habits.slice(0,habitRoom),...tasks.slice(0,taskRoom)]
    .sort((a,b)=>a.at-b.at||a.notification.key.localeCompare(b.notification.key)).map(candidate=>candidate.notification);
}
