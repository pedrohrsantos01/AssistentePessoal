// Deadline entered in the edit screen (REQ-TAR-002/006, Q94): a civil date and an optional local time in the
// profile timezone. Date only → `dueDate` (preserved across timezones); date and time → the instant `dueAt`.
export type DeadlineDraft={date:string;time:string};
export type Deadline={dueDate:string|null;dueAt:string|null};
export type DeadlineResult={ok:true;value:Deadline}|{ok:false;error:'date'|'time'};

const DATE=/^(\d{2})\/(\d{2})\/(\d{4})$/;
const TIME=/^(\d{2}):(\d{2})$/;

function wallFormatter(timezone:string) {
  return new Intl.DateTimeFormat('en-US-u-ca-iso8601-nu-latn',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
}
function wallAt(instant:number,formatter:Intl.DateTimeFormat):{date:string;time:string;utc:number} {
  const parts=formatter.formatToParts(new Date(instant)),value=(type:Intl.DateTimeFormatPartTypes)=>parts.find(part=>part.type===type)!.value;
  const date=`${value('year')}-${value('month')}-${value('day')}`,time=`${value('hour')}:${value('minute')}`;
  return {date,time,utc:Date.parse(`${date}T${time}:00Z`)};
}

/** The local time (HH:MM) of an instant in `timezone`. */
export function clockIn(instant:number,timezone:string):string {return wallAt(instant,wallFormatter(timezone)).time;}

/** `DD/MM/AAAA` to `YYYY-MM-DD`, or null when it is not a real calendar date. */
export function parseCivilDate(input:string):string|null {
  const match=DATE.exec(input.trim());
  if(!match) return null;
  const iso=`${match[3]}-${match[2]}-${match[1]}`,parsed=new Date(iso+'T00:00:00Z');
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===iso?iso:null;
}
export function formatCivilDate(iso:string):string {return `${iso.slice(8,10)}/${iso.slice(5,7)}/${iso.slice(0,4)}`;}

/** Instant of a local wall time; a time inside a DST gap moves forward by the gap (02:30 → 03:30). */
export function zonedInstant(date:string,time:string,timezone:string):number {
  const formatter=wallFormatter(timezone),target=Date.parse(`${date}T${time}:00Z`);
  const offset=(instant:number)=>wallAt(instant,formatter).utc-instant,before=offset(target-86_400_000),after=offset(target+86_400_000);
  // A repeated hour resolves to its first occurrence; a nonexistent one keeps the offset before the transition.
  const exact=[target-before,target-after].sort((a,b)=>a-b).find(instant=>wallAt(instant,formatter).utc===target);
  return exact??target-before;
}

/** The civil date (YYYY-MM-DD) and, for a timed deadline, the local time (HH:MM) in `timezone`; null without a deadline. */
export function wallDeadline(deadline:Deadline,timezone:string):{date:string;time:string|null}|null {
  if(deadline.dueDate) return {date:deadline.dueDate,time:null};
  if(deadline.dueAt) {const wall=wallAt(Date.parse(deadline.dueAt),wallFormatter(timezone));return {date:wall.date,time:wall.time};}
  return null;
}

export function draftOf(deadline:Deadline,timezone:string):DeadlineDraft {
  if(deadline.dueDate) return {date:formatCivilDate(deadline.dueDate),time:''};
  if(deadline.dueAt) {const wall=wallAt(Date.parse(deadline.dueAt),wallFormatter(timezone));return {date:formatCivilDate(wall.date),time:wall.time};}
  return {date:'',time:''};
}

export function parseDeadline(draft:DeadlineDraft,timezone:string):DeadlineResult {
  const dateText=draft.date.trim(),timeText=draft.time.trim();
  if(!dateText) return timeText?{ok:false,error:'date'}:{ok:true,value:{dueDate:null,dueAt:null}};
  const date=parseCivilDate(dateText);
  if(!date) return {ok:false,error:'date'};
  if(!timeText) return {ok:true,value:{dueDate:date,dueAt:null}};
  const time=TIME.exec(timeText);
  if(!time||Number(time[1])>23||Number(time[2])>59) return {ok:false,error:'time'};
  return {ok:true,value:{dueDate:null,dueAt:new Date(zonedInstant(date,timeText,timezone)).toISOString()}};
}

/** Civil date `days` after `today` (both YYYY-MM-DD), for the "Hoje"/"Amanhã" shortcuts. */
export function civilPlus(today:string,days:number):string {
  const value=new Date(today+'T00:00:00Z');value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);
}
