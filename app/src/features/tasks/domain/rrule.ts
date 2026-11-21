// Pure recurrence engine for task series (REQ-TAR-005/005a, Q105, Q198, Q208).
// Mirrored by api/src/main/java/dev/ritmo/tasks/domain/Recurrence.java; both run
// contracts/primeiro-marco/rrule-fixtures.json. Dates are civil YYYY-MM-DD strings.

export type Frequency='DAILY'|'WEEKLY'|'MONTHLY';
export type Weekday='MO'|'TU'|'WE'|'TH'|'FR'|'SA'|'SU';
export type Recurrence={
  readonly freq:Frequency;
  readonly interval:number;
  readonly byDay:readonly Weekday[];
  readonly byMonthDay:readonly number[];
  readonly count:number|null;
  readonly until:string|null;
};
export type Occurrence={readonly position:number;readonly date:string};
export type RecurrenceErrorCode='validation_failed';

export class RecurrenceError extends Error {
  readonly code:RecurrenceErrorCode;
  constructor(code:RecurrenceErrorCode) {
    super(code);
    this.name='RecurrenceError';
    this.code=code;
  }
}

const WEEKDAYS:readonly Weekday[]=['MO','TU','WE','TH','FR','SA','SU'];
const FREQUENCIES:readonly Frequency[]=['DAILY','WEEKLY','MONTHLY'];
const KEYS=new Set(['FREQ','INTERVAL','BYDAY','BYMONTHDAY','COUNT','UNTIL','WKST']);
const MAX_INT=2147483647;
const DAY_MS=86400000;

function invalid():never { throw new RecurrenceError('validation_failed'); }

function positiveInt(text:string):number {
  if(!/^[1-9][0-9]{0,9}$/.test(text)) invalid();
  const value=Number(text);
  return value>MAX_INT?invalid():value;
}

function list(text:string):string[] {
  const items=text.split(',');
  if(items.some(item=>item==='')||new Set(items).size!==items.length) invalid();
  return items;
}

// Civil dates as epoch days; setUTCFullYear keeps years 1..99 literal.
function daysInMonth(year:number,month:number):number {
  const date=new Date(0);date.setUTCFullYear(year,month,0);
  return date.getUTCDate();
}
function epochDay(year:number,month:number,day:number):number {
  const date=new Date(0);date.setUTCFullYear(year,month-1,day);
  return date.getTime()/DAY_MS;
}
function civilDay(year:number,month:number,day:number):number {
  if(year<1||month<1||month>12||day<1||day>daysInMonth(year,month)) invalid();
  return epochDay(year,month,day);
}
function toDay(text:string):number {
  const match=/^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(text);
  return match?civilDay(Number(match[1]),Number(match[2]),Number(match[3])):invalid();
}
function fromDay(day:number):string {
  const date=new Date(day*DAY_MS);
  return `${String(date.getUTCFullYear()).padStart(4,'0')}-${String(date.getUTCMonth()+1).padStart(2,'0')}-${String(date.getUTCDate()).padStart(2,'0')}`;
}
/** Monday = 0 (WKST=MO); 1970-01-01 was a Thursday. */
function weekdayOf(day:number):number { return ((day%7)+7+3)%7; }
const LAST_DAY=epochDay(9999,12,31);

export function parseRRule(text:string):Recurrence {
  const parts=new Map<string,string>();
  for(const part of text.split(';')) {
    const separator=part.indexOf('=');
    if(separator<=0) invalid();
    const key=part.slice(0,separator);
    if(!KEYS.has(key)||parts.has(key)) invalid();
    parts.set(key,part.slice(separator+1));
  }
  const freq=FREQUENCIES.find(value=>value===parts.get('FREQ'))??invalid();
  const wkst=parts.get('WKST');
  if(wkst!==undefined&&wkst!=='MO') invalid();
  const interval=parts.has('INTERVAL')?positiveInt(parts.get('INTERVAL')!):1;
  const byDayText=parts.get('BYDAY'),byMonthDayText=parts.get('BYMONTHDAY');
  if(byDayText!==undefined&&freq!=='WEEKLY') invalid();
  if(byMonthDayText!==undefined&&freq!=='MONTHLY') invalid();
  const byDay=byDayText===undefined?[]:list(byDayText).map(item=>WEEKDAYS.find(day=>day===item)??invalid())
    .sort((left,right)=>WEEKDAYS.indexOf(left)-WEEKDAYS.indexOf(right));
  const byMonthDay=byMonthDayText===undefined?[]:list(byMonthDayText).map(item=>/^[1-9][0-9]?$/.test(item)&&Number(item)<=31?Number(item):invalid())
    .sort((left,right)=>left-right);
  const countText=parts.get('COUNT'),untilText=parts.get('UNTIL');
  if(countText!==undefined&&untilText!==undefined) invalid();
  const count=countText===undefined?null:positiveInt(countText);
  let until:string|null=null;
  if(untilText!==undefined) {
    const match=/^([0-9]{4})([0-9]{2})([0-9]{2})$/.exec(untilText)??invalid();
    until=fromDay(civilDay(Number(match[1]),Number(match[2]),Number(match[3])));
  }
  return {freq,interval,byDay,byMonthDay,count,until};
}

export function formatRRule(rule:Recurrence):string {
  const parts=[`FREQ=${rule.freq}`];
  if(rule.interval!==1) parts.push(`INTERVAL=${rule.interval}`);
  if(rule.byDay.length>0) parts.push(`BYDAY=${rule.byDay.join(',')}`);
  if(rule.byMonthDay.length>0) parts.push(`BYMONTHDAY=${rule.byMonthDay.join(',')}`);
  if(rule.count!==null) parts.push(`COUNT=${rule.count}`);
  if(rule.until!==null) parts.push(`UNTIL=${rule.until.replaceAll('-','')}`);
  return parts.join(';');
}

/** Candidate days on or after the anchor, in order, before COUNT; bounded by UNTIL and 9999-12-31. */
function* calendar(anchor:number,rule:Recurrence):Generator<number,void,void> {
  const limit=rule.until===null?LAST_DAY:Math.min(toDay(rule.until),LAST_DAY);
  if(rule.freq==='DAILY') {
    for(let day=anchor;day<=limit;day+=rule.interval) yield day;
    return;
  }
  if(rule.freq==='WEEKLY') {
    const offsets=rule.byDay.length>0?rule.byDay.map(day=>WEEKDAYS.indexOf(day)):[weekdayOf(anchor)];
    for(let monday=anchor-weekdayOf(anchor);monday<=limit;monday+=7*rule.interval)
      for(const offset of offsets) {
        const day=monday+offset;
        if(day>limit) return;
        if(day>=anchor) yield day;
      }
    return;
  }
  // MONTHLY: BYMONTHDAY (or the anchor's day) clamped to the month's last day, never skipping a month.
  const start=new Date(anchor*DAY_MS),firstYear=start.getUTCFullYear(),firstMonth=start.getUTCMonth();
  const monthDays=rule.byMonthDay.length>0?rule.byMonthDay:[start.getUTCDate()];
  for(let step=0;;step+=rule.interval) {
    const months=firstMonth+step,year=firstYear+Math.floor(months/12),month=months%12+1;
    if(year>9999) return;
    const last=daysInMonth(year,month);
    for(const monthDay of [...new Set(monthDays.map(day=>Math.min(day,last)))]) {
      const day=epochDay(year,month,monthDay);
      if(day>limit) return;
      if(day>=anchor) yield day;
    }
  }
}

/**
 * Positions 1..COUNT. Q222 (16/11/2026): position 1 is the first date on or after the anchor that matches the rule,
 * which is the anchor itself when it matches.
 */
function* positions(anchorText:string,rule:Recurrence):Generator<[number,number],void,void> {
  const anchor=toDay(anchorText);
  if(rule.until!==null&&toDay(rule.until)<anchor) invalid();
  let position=0;
  for(const day of calendar(anchor,rule)) {
    position+=1;
    if(rule.count!==null&&position>rule.count) return;
    yield [position,day];
  }
}

function requirePosition(position:number):void {
  if(!Number.isSafeInteger(position)||position<1) invalid();
}

export function dateOf(anchor:string,rule:Recurrence,position:number):string|null {
  requirePosition(position);
  for(const [current,day] of positions(anchor,rule)) if(current===position) return fromDay(day);
  return null;
}

export function positionOf(anchor:string,rule:Recurrence,date:string):number|null {
  const target=toDay(date);
  for(const [position,day] of positions(anchor,rule)) {
    if(day===target) return position;
    if(day>target) return null;
  }
  return null;
}

/**
 * Next occurrence after completing or skipping `scheduledPosition` (edge cases 2, 3, 15).
 * Counts from the scheduled position, never from the completion date. Positions whose civil
 * date is before `civilToday` are skipped and consume COUNT (REQ-TAR-005a, Q198).
 * Returns null when the series has no further eligible position.
 */
export function nextOccurrence(anchor:string,rule:Recurrence,scheduledPosition:number,civilToday:string):Occurrence|null {
  requirePosition(scheduledPosition);
  const today=toDay(civilToday);
  let reached=false;
  for(const [position,day] of positions(anchor,rule)) {
    if(position===scheduledPosition) reached=true;
    else if(position>scheduledPosition&&day>=today) return {position,date:fromDay(day)};
  }
  return reached?null:invalid();
}

const INSTANT=/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,3})?Z$/;

function formatterFor(timezone:string):Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat('en-US-u-ca-iso8601-nu-latn',{
      timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',
      hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
    });
  } catch { return invalid(); }
}
function wallAt(instant:number,formatter:Intl.DateTimeFormat):number {
  const parts=formatter.formatToParts(new Date(instant));
  const value=(type:Intl.DateTimeFormatPartTypes)=>Number(parts.find(part=>part.type===type)?.value);
  return epochDay(value('year'),value('month'),value('day'))*DAY_MS+((value('hour')*60+value('minute'))*60+value('second'))*1000;
}

/** Q105: the series anchors on the due civil date, or on today when the task had no due date. */
export function anchorFor(due:{readonly dueDate:string|null;readonly dueAt:string|null},timezone:string,civilToday:string):string {
  if(due.dueDate!==null&&due.dueAt!==null) invalid();
  if(due.dueDate!==null) return fromDay(toDay(due.dueDate));
  if(due.dueAt===null) return fromDay(toDay(civilToday));
  const instant=INSTANT.test(due.dueAt)?Date.parse(due.dueAt):Number.NaN;
  if(!Number.isFinite(instant)) invalid();
  return fromDay(Math.floor(wallAt(instant,formatterFor(timezone))/DAY_MS));
}

/**
 * Due instant for a series' local due time on a civil date, in the profile timezone.
 * A repeated hour uses its first occurrence; a nonexistent hour moves forward by the length of the gap
 * (Q270, 21/11/2026: 02:30 → 03:30, as the deadline typed in the edit screen).
 */
export function dueAtFor(date:string,localTime:string,timezone:string):string {
  const match=/^([01][0-9]|2[0-3]):([0-5][0-9])(?::([0-5][0-9]))?$/.exec(localTime)??invalid();
  const formatter=formatterFor(timezone);
  const target=toDay(date)*DAY_MS+((Number(match[1])*60+Number(match[2]))*60+Number(match[3]??0))*1000;
  const offsets=new Set<number>();
  for(let hours=-48;hours<=48;hours+=6) {
    const sample=target+hours*3600000;
    offsets.add(wallAt(sample,formatter)-sample);
  }
  const candidates=[...offsets].map(offset=>target-offset).sort((left,right)=>left-right);
  const exact=candidates.find(instant=>wallAt(instant,formatter)===target);
  if(exact!==undefined) return new Date(exact).toISOString();
  let before=candidates[0]!,after=candidates[candidates.length-1]!;
  if(wallAt(before,formatter)>=target||wallAt(after,formatter)<target) invalid();
  while(after-before>1) {
    const middle=Math.floor((before+after)/2);
    if(wallAt(middle,formatter)<target) before=middle;else after=middle;
  }
  // `after` is the transition. Q270 (21/11/2026): the nonexistent time moves forward by the length of the gap
  // (02:30 → 03:30), like ZonedDateTime: the wall time is read with the offset in force before the transition.
  const offsetBefore=wallAt(after-1000,formatter)-(after-1000);
  return new Date(target-offsetBefore).toISOString();
}
