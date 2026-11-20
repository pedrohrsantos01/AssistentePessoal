import type {TaskSeries} from '../../../core/sync/protocol.ts';
import {dateOf,dueAtFor,formatRRule,nextOccurrence,parseRRule,type Occurrence,type Recurrence,type Weekday} from './rrule.ts';
import {formatCivilDate,parseCivilDate} from './deadline.ts';
// Task series in the app (REQ-TAR-005/005a, Q101, Q103–Q106, Q193, Q194, Q208): the recurrence editor form, the
// rule it produces, and the successor the client projects offline with the same engine the server runs.

export type RecurrenceKind='none'|'daily'|'weekly'|'monthly';
export type RecurrenceEnd='never'|'count'|'until';
/** Q208: Diária / Semanal (dias) / Mensal (dia), interval and end (never, after N, until a date). */
export type RecurrenceForm={kind:RecurrenceKind;interval:string;byDay:Weekday[];monthDay:string;end:RecurrenceEnd;count:string;until:string};
export type RuleResult={ok:true;rrule:string|null}|{ok:false;error:'invalid'};

export const WEEKDAYS:readonly Weekday[]=['MO','TU','WE','TH','FR','SA','SU'];
export const NO_RECURRENCE:RecurrenceForm={kind:'none',interval:'1',byDay:[],monthDay:'',end:'never',count:'',until:''};

/** Positions left from `position` on (Q103: the new series of a split keeps the remaining COUNT). */
export function remainingCount(count:number|null,position:number|null):number|null {
  return count===null?null:Math.max(1,count-(position??1)+1);
}

/** The editor form of an active series, seen from the occurrence at `position` (COUNT shown as what remains). */
export function formOfSeries(series:Pick<TaskSeries,'rrule'|'endedAt'>|null,position:number|null):RecurrenceForm {
  if(!series||series.endedAt!==null) return NO_RECURRENCE;
  const rule=parseRRule(series.rrule),count=remainingCount(rule.count,position);
  return {kind:rule.freq==='DAILY'?'daily':rule.freq==='WEEKLY'?'weekly':'monthly',interval:String(rule.interval),byDay:[...rule.byDay],
    monthDay:rule.byMonthDay.length?String(rule.byMonthDay[0]):'',end:count!==null?'count':rule.until!==null?'until':'never',
    count:count===null?'':String(count),until:rule.until===null?'':formatCivilDate(rule.until)};
}

function positive(text:string):number|null {
  return /^[1-9][0-9]{0,4}$/.test(text.trim())?Number(text.trim()):null;
}

/**
 * The canonical rule of the form for a series anchored on `anchor` (Q105), or why it cannot be saved. An anchor
 * outside the rule is valid (Q222): the series starts on the first matching date on or after it.
 */
export function ruleOf(form:RecurrenceForm,anchor:string):RuleResult {
  if(form.kind==='none') return {ok:true,rrule:null};
  const interval=positive(form.interval);
  if(interval===null) return {ok:false,error:'invalid'};
  let byMonthDay:number[]=[];
  if(form.kind==='monthly'&&form.monthDay.trim()) {
    const day=positive(form.monthDay);
    if(day===null||day>31) return {ok:false,error:'invalid'};
    byMonthDay=[day];
  }
  if(form.kind==='weekly'&&form.byDay.some(day=>!WEEKDAYS.includes(day))) return {ok:false,error:'invalid'};
  const count=form.end==='count'?positive(form.count):null,until=form.end==='until'?parseCivilDate(form.until):null;
  if(form.end==='count'&&count===null||form.end==='until'&&until===null) return {ok:false,error:'invalid'};
  const rule:Recurrence={freq:form.kind==='daily'?'DAILY':form.kind==='weekly'?'WEEKLY':'MONTHLY',interval,
    byDay:form.kind==='weekly'?WEEKDAYS.filter(day=>form.byDay.includes(day)):[],byMonthDay,count,until};
  return checkRule(formatRRule(rule),anchor);
}

/**
 * A rule text checked by the engine for a series anchored on `anchor`; the canonical text when it is valid. A rule
 * without any date on or after the anchor (UNTIL before the first match) cannot start a series (Q222).
 */
export function checkRule(text:string,anchor:string):RuleResult {
  try {
    const rrule=formatRRule(parseRRule(text));
    return firstDate(rrule,anchor)===null?{ok:false,error:'invalid'}:{ok:true,rrule};
  } catch {
    return {ok:false,error:'invalid'};
  }
}

/**
 * Q222 (16/11/2026): position 1 of a series anchored on `anchor`, the first date on or after it that matches the rule
 * (the anchor itself when it matches); null when the rule has none. The open occurrence is due on that date.
 */
export function firstDate(rrule:string,anchor:string):string|null {
  return dateOf(anchor,parseRRule(rrule),1);
}

const wall=(timezone:string)=>new Intl.DateTimeFormat('en-US-u-ca-iso8601-nu-latn',{timeZone:timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
/** Q193: the local due time of the template (`HH:MM` in the profile timezone), null for a date-only deadline. */
export function localDueTime(dueAt:string|null,timezone:string):string|null {
  if(dueAt===null) return null;
  const parts=wall(timezone).formatToParts(new Date(Date.parse(dueAt))),value=(type:Intl.DateTimeFormatPartTypes)=>parts.find(part=>part.type===type)?.value??'00';
  return `${value('hour')}:${value('minute')}`;
}

/**
 * The successor of the occurrence at `position` completed or skipped when the civil date was `today` (edge cases 2,
 * 3, 15; Q198), or null when the series is ended or exhausted. Mirrors the server generation of issue 07.
 */
export function plannedSuccessor(series:Pick<TaskSeries,'rrule'|'anchorDate'|'endedAt'>,position:number,today:string):Occurrence|null {
  if(series.endedAt!==null) return null;
  try {return nextOccurrence(series.anchorDate,parseRRule(series.rrule),position,today);}
  catch {return null;}
}

/** The series still generating occurrences for this open task, if any (an ended series behaves as no recurrence). */
export function activeSeries<S extends Pick<TaskSeries,'seriesId'|'endedAt'>>(task:{seriesId:string|null;status:string},series:readonly S[]):S|null {
  if(task.seriesId===null||task.status!=='todo'&&task.status!=='doing') return null;
  return series.find(item=>item.seriesId===task.seriesId&&item.endedAt===null)??null;
}

/** The rule of an active series as seen from the occurrence at `position`: COUNT becomes what remains (Q103). */
export function occurrenceRule(series:Pick<TaskSeries,'rrule'>|null,position:number|null):string|null {
  if(!series) return null;
  const rule=parseRRule(series.rrule);
  return formatRRule({...rule,count:remainingCount(rule.count,position)});
}

/** The deadline of a generated occurrence: the template time on its date in the profile timezone, or the date only. */
export function successorDeadline(date:string,templateDueTime:string|null,timezone:string):{dueDate:string;dueAt:null}|{dueDate:null;dueAt:string} {
  return templateDueTime===null?{dueDate:date,dueAt:null}:{dueDate:null,dueAt:dueAtFor(date,templateDueTime,timezone)};
}
