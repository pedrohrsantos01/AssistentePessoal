import {getDayKey,nextLogicalDayAt} from '../../gamification/domain/day-key.ts';
// Due-date groups (REQ-TAR-003, REQ-TAR-006, R4-Q18): civil date in the profile timezone,
// changing at local midnight, independent of the logical XP day.
// The cut-off of "Próximos 7 dias" and the group of dues beyond it are not defined by spec/03:
// every civil date after tomorrow is returned as `future` with its distance (BLOQUEIO in issue 02).
export type TaskDue={dueDate?:string|null;dueAt?:number|null};
export type TaskGroup={group:'overdue'|'today'|'tomorrow'|'noDate'}|{group:'future';daysAhead:number};

const DAY_MS=86_400_000;
const CIVIL=/^(\d{4})-(\d{2})-(\d{2})$/;

function civilDays(date:string):number {
  const match=CIVIL.exec(date);
  const days=match?Date.UTC(Number(match[1]),Number(match[2])-1,Number(match[3]))/DAY_MS:NaN;
  if(!Number.isInteger(days)||new Date(days*DAY_MS).toISOString().slice(0,10)!==date) throw new RangeError('due_invalid');
  return days;
}

/** due_date is already civil and never converted; due_at becomes the profile's civil date. */
export function civilDueDate(due:TaskDue,timezone:string):string|null {
  const dueDate=due.dueDate??null,dueAt=due.dueAt??null;
  if(dueDate!==null&&dueAt!==null) throw new RangeError('due_invalid');
  if(dueDate!==null) {civilDays(dueDate);return dueDate;}
  if(dueAt===null) return null;
  if(!Number.isFinite(dueAt)) throw new RangeError('due_invalid');
  return getDayKey(new Date(dueAt),timezone,0);
}

/** Whole civil days from `today` to `date` (both YYYY-MM-DD); negative in the past. */
export function civilDistance(date:string,today:string):number {
  return civilDays(date)-civilDays(today);
}

export function taskGroup(due:TaskDue,now:number,timezone:string):TaskGroup {
  const today=getDayKey(new Date(now),timezone,0);
  const date=civilDueDate(due,timezone);
  if(date===null) return {group:'noDate'};
  const distance=civilDays(date)-civilDays(today);
  if(distance<0) return {group:'overdue'};
  if(distance===0) return {group:'today'};
  if(distance===1) return {group:'tomorrow'};
  return {group:'future',daysAhead:distance};
}

/** Instant of the next local midnight (first valid instant of the next civil day), for the regroup timer. */
export function nextGroupBoundaryAt(now:number,timezone:string):number {
  return nextLogicalDayAt(new Date(now),timezone,0);
}
