import {civilDueDate,civilDistance} from './groups.ts';
import {compareTasks,type UntimedPlacement} from './order.ts';
import {getDayKey} from '../../gamification/domain/day-key.ts';
import type {ProjectedTask} from './project.ts';
import {wallDeadline} from './deadline.ts';
// Task list presentation (REQ-TAR-003, spec/03 §2, Q202, Q209, REQ-BRF-005/005a): civil groups of the profile
// timezone, independent of the logical XP day.

/**
 * List policy, passed explicitly so the rules stay testable.
 * - `nextDaysThrough`: last civil distance of "Próximos 7 dias"; larger distances go to "Mais tarde".
 * - `untimed`: placement of date-only tasks against timed ones in the same priority.
 */
export type TaskListPolicy={nextDaysThrough:number;untimed:UntimedPlacement};
/**
 * The decided policy of spec/03 §2. Q223 (16/11/2026): Atrasadas, Hoje, Amanhã, Próximos 7 dias (today+2 … today+7),
 * Mais tarde (> today+7), Sem data. Q224 (16/11/2026): in the same priority, timed tasks first by instant, then
 * date-only tasks by `sort_order`.
 */
export const TASK_LIST_POLICY:TaskListPolicy={nextDaysThrough:7,untimed:'timedFirst'};
export type TaskGroupKey='overdue'|'today'|'tomorrow'|'nextDays'|'later'|'noDate';
export const TASK_GROUP_ORDER:readonly TaskGroupKey[]=['overdue','today','tomorrow','nextDays','later','noDate'];
export const DONE_WINDOW_DAYS=30;
export const BRIEFING_TASK_LIMIT=5;

/** `progress` counts the subtasks of a root task ("2/5", REQ-TAR-007); null without subtasks. */
export type SubtaskProgress={done:number;total:number};
/**
 * Q339 (17/12/2026): the deadline under the title. `date` says how much of the date to show: none in Hoje/Amanhã (the group
 * already says the day), day and month in the other groups, and the year too when it is not the current one.
 */
export type TaskWhen={date:string;time:string|null;show:'none'|'dayMonth'|'full'};
export type TaskRow=ProjectedTask&{group:TaskGroupKey;doing:boolean;progress:SubtaskProgress|null;when:TaskWhen|null};
export type TaskListState='empty'|'allDoneToday'|'list';
export type TaskPresentation={
  groups:{key:TaskGroupKey;tasks:TaskRow[]}[];
  done:ProjectedTask[];
  briefing:TaskRow[];
  dueCount:number;
  doneToday:number;
  state:TaskListState;
};

function groupOf(distance:number|null,policy:TaskListPolicy):TaskGroupKey {
  if(distance===null) return 'noDate';
  if(distance<0) return 'overdue';
  if(distance===0) return 'today';
  if(distance===1) return 'tomorrow';
  return distance<=policy.nextDaysThrough?'nextDays':'later';
}

/** `today` is the civil date (YYYY-MM-DD) in `timezone`; subtasks are shown with their parent (issue 04). */
export function presentTasks(tasks:readonly ProjectedTask[],today:string,timezone:string,policy:TaskListPolicy):TaskPresentation {
  const open:TaskRow[]=[],done:ProjectedTask[]=[];let doneToday=0;
  const progress=subtaskProgress(tasks);
  for(const task of tasks) {
    if(task.parentId!==null||task.status==='skipped') continue;
    if(task.status==='done'||task.status==='canceled') {
      // Canceled tasks have no completion instant: their last change dates them (Q202).
      const at=task.status==='done'&&task.completedAt?task.completedAt:task.updatedAt;
      const distance=civilDistance(getDayKey(new Date(at),timezone,0),today);
      if(distance<=0&&distance>-DONE_WINDOW_DAYS) done.push(task);
      if(task.status==='done'&&distance===0) doneToday++;
      continue;
    }
    const due=civilDueDate({dueDate:task.dueDate,dueAt:task.dueAt===null?null:Date.parse(task.dueAt)},timezone);
    const group=groupOf(due===null?null:civilDistance(due,today),policy),wall=wallDeadline(task,timezone);
    const when:TaskWhen|null=wall&&{...wall,show:group==='today'||group==='tomorrow'?'none':wall.date.slice(0,4)===today.slice(0,4)?'dayMonth':'full'};
    open.push({...task,group,doing:task.status==='doing',progress:progress.get(task.taskId)??null,when});
  }
  const order=(a:TaskRow,b:TaskRow)=>compareTasks({id:a.taskId,priority:a.priority,dueAt:a.dueAt===null?null:Date.parse(a.dueAt),sortOrder:a.sortOrder},
    {id:b.taskId,priority:b.priority,dueAt:b.dueAt===null?null:Date.parse(b.dueAt),sortOrder:b.sortOrder},policy.untimed);
  const groups=TASK_GROUP_ORDER.map(key=>({key,tasks:open.filter(task=>task.group===key).sort(order)})).filter(group=>group.tasks.length>0);
  done.sort((a,b)=>(b.completedAt??b.updatedAt).localeCompare(a.completedAt??a.updatedAt)||a.taskId.localeCompare(b.taskId));
  const due=groups.filter(group=>group.key==='overdue'||group.key==='today').flatMap(group=>group.tasks);
  // Q209: nothing open in Atrasadas and Hoje and at least one completed today.
  const state:TaskListState=!due.length&&doneToday>0?'allDoneToday':open.length?'list':'empty';
  return {groups,done,briefing:due.slice(0,BRIEFING_TASK_LIMIT),dueCount:due.length,doneToday,state};
}

/** Subtask progress per parent (REQ-TAR-007): skipped and, since Q269 (21/11/2026), canceled subtasks leave the total. */
export function subtaskProgress(tasks:readonly ProjectedTask[]):Map<string,SubtaskProgress> {
  const result=new Map<string,SubtaskProgress>();
  for(const task of tasks) if(task.parentId!==null&&task.status!=='skipped'&&task.status!=='canceled') {
    const current=result.get(task.parentId)??{done:0,total:0};
    result.set(task.parentId,{done:current.done+(task.status==='done'?1:0),total:current.total+1});
  }
  return result;
}
