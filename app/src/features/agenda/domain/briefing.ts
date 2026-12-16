import {civilDay,isBand,type AgendaEntry} from './events.ts';

/** REQ-AGD-008: at most four events with a time in the card; all-day ones do not count (Q338). */
export const AGENDA_CARD_LIMIT=4;
const HOUR=3_600_000,MINUTE=60_000;

export type AgendaCard={
  /** Q338: one compact line on top, outside the limit. */
  allDay:AgendaEntry[];
  /** Today's events with a time that have not ended, by start, at most {@link AGENDA_CARD_LIMIT}. */
  events:AgendaEntry[];
  /** The next event to start, when it starts within one hour, with the whole minutes left (at least 1). */
  next:{eventId:string;minutes:number}|null;
};

const today=(entry:AgendaEntry,day:string,timezone:string)=>entry.allDay?entry.startDate!<=day&&day<entry.endDate!:
  civilDay(entry.start,timezone)<=day&&day<=civilDay(entry.end-1,timezone);

/**
 * REQ-AGD-008/011 (Q144, Q338): the Agenda card of the Briefing, in the device's time zone. Cancelled events leave the
 * card (spec/12 §8.3); with nothing left today, there is no card (§8.11).
 */
export function agendaCard(entries:readonly AgendaEntry[],now:number,timezone:string):AgendaCard|null {
  const day=civilDay(now,timezone),live=entries.filter(entry=>!entry.cancelled);
  const allDay=live.filter(entry=>isBand(entry)&&today(entry,day,timezone))
    .sort((a,b)=>(a.title??'').localeCompare(b.title??'','pt-BR')||a.eventId.localeCompare(b.eventId));
  const timed=live.filter(entry=>!isBand(entry)&&civilDay(entry.start,timezone)===day&&entry.end>now)
    .sort((a,b)=>a.start-b.start||a.eventId.localeCompare(b.eventId));
  if(!allDay.length&&!timed.length) return null;
  const upcoming=timed.find(entry=>entry.start>now);
  return {allDay,events:timed.slice(0,AGENDA_CARD_LIMIT),
    next:upcoming&&upcoming.start-now<=HOUR?{eventId:upcoming.eventId,minutes:Math.ceil((upcoming.start-now)/MINUTE)}:null};
}

/**
 * The next instant at which the card changes besides the device's midnight: an event enters the hour before it, starts
 * or ends, or the countdown loses a minute. The Briefing is redrawn then, without polling every minute.
 */
export function agendaCardChange(entries:readonly AgendaEntry[],now:number,timezone:string):number {
  const day=civilDay(now,timezone);
  let next=Infinity;
  for(const entry of entries) {
    if(entry.cancelled||isBand(entry)||civilDay(entry.start,timezone)!==day) continue;
    for(const instant of [entry.start-HOUR,entry.start,entry.end]) if(instant>now&&instant<next) next=instant;
  }
  const countdown=agendaCard(entries,now,timezone)?.next,highlighted=countdown?entries.find(entry=>entry.eventId===countdown.eventId):undefined;
  if(countdown&&highlighted) next=Math.min(next,highlighted.start-(countdown.minutes-1)*MINUTE);
  return next;
}
