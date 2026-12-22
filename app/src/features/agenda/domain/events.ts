import type {CalendarEvent} from '../../../core/sync/protocol.ts';
import type {CalendarChoice} from './calendars.ts';

/** REQ-AGD-009/017a: the list goes 30 days back and up to 90 ahead of the device's today. */
export const AGENDA_BEHIND_DAYS=30;
export const AGENDA_AHEAD_DAYS=90;
const HOUR=3_600_000,DAY=24*HOUR;

/** One event as the Agenda shows it, already in the color of its calendar (Q337). */
export type AgendaEntry={
  eventId:string;calendarName:string;
  /** Q340: the primary calendar is shown as "Principal", not by the name Google gives it (the account e-mail). */
  primaryCalendar:boolean;color:CalendarChoice['color'];title:string|null;description:string|null;location:string|null;
  allDay:boolean;
  /** Instants of a timed event; for an all-day event, the UTC midnights of its civil dates (used only to sort). */
  start:number;end:number;
  /** Spec/12 §8.12: no end at Google, shown as one hour and marked. */
  estimatedEnd:boolean;
  /** All-day events: civil dates, the end exclusive. */
  startDate:string|null;endDate:string|null;
  /** REQ-AGD-011: the time zone of origin, only when it differs from the device's. */
  originZone:string|null;
  tentative:boolean;cancelled:boolean;
  /** REQ-AGD-014/014a: created here and not at Google yet, or not taken by it; null for an event of Google. */
  sync:'pending'|'failed'|null;
};
export type AgendaDay={dayKey:string;bands:AgendaEntry[];timed:AgendaEntry[]};

const formats=new Map<string,Intl.DateTimeFormat>();
/** The civil date of an instant in a time zone, as YYYY-MM-DD. */
export function civilDay(instant:number,timezone:string):string {
  let format=formats.get(timezone);
  if(!format) {format=new Intl.DateTimeFormat('en-US-u-ca-iso8601-nu-latn',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'});formats.set(timezone,format);}
  const parts=Object.fromEntries(format.formatToParts(new Date(instant)).map(part=>[part.type,part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
export function shiftDay(dayKey:string,days:number):string {
  return new Date(Date.parse(`${dayKey}T00:00:00Z`)+days*DAY).toISOString().slice(0,10);
}

/**
 * The events of the selected calendars that the Agenda shows. A cancelled event stays, struck, for 24 hours after it was
 * cancelled (spec/12 §8.3), then leaves. A removed event, or one of an unselected calendar, is not shown. One created here
 * is shown until Google has it, whatever the selection: it would otherwise wait or fail in silence (REQ-AGD-014).
 */
export function agendaEntries(events:readonly CalendarEvent[],calendars:readonly CalendarChoice[],now:number,timezone:string):AgendaEntry[] {
  const selected=new Map(calendars.filter(calendar=>calendar.isSelected).map(calendar=>[calendar.calendarId,calendar]));
  const primary=calendars.find(calendar=>calendar.isPrimary);
  return events.flatMap((event):AgendaEntry[]=>{
    const local=event.origin==='local',calendar=selected.get(event.calendarId)??(local?primary??{name:'',isPrimary:true,color:null}:undefined);
    if(!calendar||event.deletedAt!==null) return [];
    if(event.status==='cancelled'&&(event.cancelledAt===null||now-Date.parse(event.cancelledAt)>=DAY)) return [];
    const common={eventId:event.calendarEventId,calendarName:calendar.name,primaryCalendar:calendar.isPrimary,color:calendar.color,title:event.title,description:event.description,
      location:event.location,tentative:event.status==='tentative',cancelled:event.status==='cancelled',sync:local?event.syncStatus:null};
    if(event.allDay) {
      if(event.startDate===null||event.endDate===null) return [];
      return [{...common,allDay:true,start:Date.parse(`${event.startDate}T00:00:00Z`),end:Date.parse(`${event.endDate}T00:00:00Z`),estimatedEnd:false,
        startDate:event.startDate,endDate:event.endDate,originZone:null}];
    }
    if(event.startsAt===null) return [];
    const start=Date.parse(event.startsAt);
    return [{...common,allDay:false,start,end:event.endsAt===null?start+HOUR:Date.parse(event.endsAt),estimatedEnd:event.endsAt===null,
      startDate:null,endDate:null,originZone:event.timeZone!==null&&event.timeZone!==timezone?event.timeZone:null}];
  });
}

/** The events Google did not take and that are still to come: what the person may resend (REQ-AGD-014a). */
export const failedEntries=(entries:readonly AgendaEntry[],now:number)=>entries.filter(entry=>entry.sync==='failed'&&entry.end>now).sort((a,b)=>a.start-b.start||a.eventId.localeCompare(b.eventId));

const byTitle=(a:AgendaEntry,b:AgendaEntry)=>(a.title??'').localeCompare(b.title??'','pt-BR')||a.eventId.localeCompare(b.eventId);
/** All-day events and those of a day or more are bands on top of each day they cross (REQ-AGD-010, §8.8). */
export const isBand=(entry:AgendaEntry)=>entry.allDay||entry.end-entry.start>=DAY;

/**
 * REQ-AGD-009/011: the days of the window in the device's time zone that have events, and always today. Bands come
 * first, by title; timed events follow by start.
 */
export function agendaDays(entries:readonly AgendaEntry[],now:number,timezone:string):{today:string;days:AgendaDay[]} {
  const today=civilDay(now,timezone),first=shiftDay(today,-AGENDA_BEHIND_DAYS),last=shiftDay(today,AGENDA_AHEAD_DAYS);
  const days=new Map<string,AgendaDay>();
  const at=(dayKey:string)=>{let day=days.get(dayKey);if(!day) {day={dayKey,bands:[],timed:[]};days.set(dayKey,day);}return day;};
  at(today);
  for(const entry of entries) {
    if(isBand(entry)) {
      const from=entry.allDay?entry.startDate!:civilDay(entry.start,timezone);
      const to=entry.allDay?shiftDay(entry.endDate!,-1):civilDay(entry.end-1,timezone);
      for(let day=from<first?first:from;day<=to&&day<=last;day=shiftDay(day,1)) at(day).bands.push(entry);
    } else {
      const day=civilDay(entry.start,timezone);
      if(day>=first&&day<=last) at(day).timed.push(entry);
    }
  }
  return {today,days:[...days.values()].sort((a,b)=>a.dayKey.localeCompare(b.dayKey)).map(day=>({
    dayKey:day.dayKey,bands:[...day.bands].sort(byTitle),timed:[...day.timed].sort((a,b)=>a.start-b.start||byTitle(a,b))}))};
}
