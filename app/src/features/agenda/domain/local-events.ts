import type {AiCreateEventArgs,CalendarEvent,Operation} from '../../../core/sync/protocol.ts';
import {clockIn,civilPlus,zonedInstant} from '../../tasks/domain/deadline.ts';
// Issue 04 of the assistant (Q194; REQ-AGD-002a, 014, 014a): events created in the Ritmo, before Google has them. Pure.

const HOUR=3_600_000;
/**
 * The instants of a `create_event`: its date and times are local to the device's zone (Q144). An end at or before the start
 * is on the next day; without an end the event lasts one hour. Null when the date is not a real calendar day.
 */
export function eventTimes(args:Pick<AiCreateEventArgs,'date'|'startTime'|'endTime'>,timezone:string):{startsAt:string;endsAt:string}|null {
  const day=new Date(args.date+'T00:00:00Z');
  if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==args.date) return null;
  const start=zonedInstant(args.date,args.startTime,timezone);
  const end=args.endTime===undefined?start+HOUR:zonedInstant(args.endTime<=args.startTime?civilPlus(args.date,1):args.date,args.endTime,timezone);
  // A clock change may bring the end of a short event back to its start.
  return {startsAt:new Date(start).toISOString(),endsAt:new Date(end>start?end:start+HOUR).toISOString()};
}
/** The end of an event as the confirmation shows it, in the same zone. */
export const endClock=(endsAt:string,timezone:string)=>clockIn(Date.parse(endsAt),timezone);

/** An intent about an event still on this device: `refused` when it will not be sent again without the person. */
export type EventIntent={operation:Operation;refused:boolean};
/**
 * The events of the local copy with what this device still has in the queue. A creation not confirmed yet is an event of
 * local origin, waiting; refused, it failed. Trying again shows a failed event as waiting at once; giving it up hides it. A confirmed row always
 * replaces the queue, even a removal.
 */
export function withLocalEvents(canonical:readonly CalendarEvent[],intents:readonly EventIntent[]):CalendarEvent[] {
  const events=new Map(canonical.map(event=>[event.calendarEventId,event]));
  for(const {operation:{command},refused} of intents) {
    if(command.type==='event.create'&&!events.has(command.calendarEventId)) events.set(command.calendarEventId,{calendarEventId:command.calendarEventId,calendarId:'',
      title:command.title,description:null,location:command.location,allDay:false,startsAt:command.startsAt,endsAt:command.endsAt,startDate:null,endDate:null,
      timeZone:command.timeZone,status:'confirmed',cancelledAt:null,origin:'local',syncStatus:refused?'failed':'pending',deletedAt:null,revision:'0'});
    const known=(command.type==='event.retry'||command.type==='event.discard')&&!refused?events.get(command.calendarEventId):undefined;
    if(known?.syncStatus!=='failed') continue;
    if(command.type==='event.discard') events.delete(known.calendarEventId);
    else events.set(known.calendarEventId,{...known,syncStatus:'pending'});
  }
  return [...events.values()].filter(event=>event.deletedAt===null);
}
