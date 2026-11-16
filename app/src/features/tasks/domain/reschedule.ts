import {dueAtFor} from './rrule.ts';
// "Muitas atrasadas" (spec/03 §2, edge case 6, Q199): above 20 overdue tasks the list offers "reagendar todas para
// hoje". A date-only deadline moves to today; a timed one keeps its local time of day on today's date in the profile
// timezone (same DST convention as the series due time). On a recurring occurrence the patch is "só esta" and is
// a user intervention: `task.patch` clears `generated_untouched` (REQ-TAR-005b).
export const MANY_OVERDUE_THRESHOLD=20;
export type OverdueTask={taskId:string;dueDate:string|null;dueAt:string|null};
export type ReschedulePatch={taskId:string;patch:{dueDate:string;dueAt:null}|{dueDate:null;dueAt:string}};

export function manyOverdue(count:number):boolean {return count>MANY_OVERDUE_THRESHOLD;}

const formatters=new Map<string,Intl.DateTimeFormat>();
function localTimeOf(instant:string,timezone:string):string {
  let formatter=formatters.get(timezone);
  if(!formatter) {
    formatter=new Intl.DateTimeFormat('en-US',{timeZone:timezone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
    formatters.set(timezone,formatter);
  }
  const parts=formatter.formatToParts(new Date(instant)),part=(type:Intl.DateTimeFormatPartTypes)=>parts.find(item=>item.type===type)!.value;
  return `${part('hour')}:${part('minute')}:${part('second')}`;
}

/** `today` is the civil date (YYYY-MM-DD) of the profile; tasks without a deadline are not overdue and are skipped. */
export function rescheduleToToday(tasks:readonly OverdueTask[],today:string,timezone:string):ReschedulePatch[] {
  return tasks.flatMap((task):ReschedulePatch[]=>{
    if(task.dueDate!==null) return task.dueDate===today?[]:[{taskId:task.taskId,patch:{dueDate:today,dueAt:null}}];
    if(task.dueAt===null) return [];
    const dueAt=dueAtFor(today,localTimeOf(task.dueAt,timezone),timezone);
    return Date.parse(dueAt)===Date.parse(task.dueAt)?[]:[{taskId:task.taskId,patch:{dueDate:null,dueAt}}];
  });
}
