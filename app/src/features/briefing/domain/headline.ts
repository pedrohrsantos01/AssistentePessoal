// The headline of the morning briefing (REQ-BRF-006, Q148, Q364). Pure: what is due on the day of the notification in,
// the headline of the card of highest priority out — event > tasks > habits. Text is data; the adapter writes pt-BR.

/** An event of the Agenda as the headline needs it; `allDay` covers the bands of a day or more. */
export type HeadlineEvent={title:string|null;start:number;allDay:boolean;cancelled:boolean};
/** `start` null: an all-day event. `timezone` is the Agenda's (the device's, Q144), in which the start is written. */
export type BriefingHeadline=
  | {kind:'event';title:string|null;start:number|null;timezone:string}
  | {kind:'tasks';count:number}
  | {kind:'habits';count:number};

/**
 * The next timed event from the moment of the notification on; without one, the first all-day event. A timed event that
 * already started is no longer news. Cancelled events never count.
 */
function headlineEvent(events:readonly HeadlineEvent[],at:number):{title:string|null;start:number|null}|null {
  const live=events.filter(event=>!event.cancelled);
  const timed=live.filter(event=>!event.allDay&&event.start>=at).sort((a,b)=>a.start-b.start)[0];
  if(timed) return {title:timed.title,start:timed.start};
  const band=live.find(event=>event.allDay);
  return band?{title:band.title,start:null}:null;
}

/** Q364: null when the day has no event, task or habit due, so no notification is scheduled. */
export function briefingHeadline({at,events,eventTimezone,tasks,habits}:{at:number;events:readonly HeadlineEvent[];eventTimezone:string;
  tasks:number;habits:number}):BriefingHeadline|null {
  const event=headlineEvent(events,at);
  if(event) return {kind:'event',...event,timezone:eventTimezone};
  if(tasks>0) return {kind:'tasks',count:tasks};
  if(habits>0) return {kind:'habits',count:habits};
  return null;
}
