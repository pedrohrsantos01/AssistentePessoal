import {pt} from '../../i18n/pt-BR.ts';
import {civilDay,shiftDay,type AgendaEntry} from './domain/events.ts';

const clocks=new Map<string,Intl.DateTimeFormat>();
/** REQ-AGD-011 (Q144): a time of day in the device's time zone. */
export function clockTime(instant:number,timezone:string):string {
  let format=clocks.get(timezone);
  if(!format) {format=new Intl.DateTimeFormat('pt-BR',{timeZone:timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});clocks.set(timezone,format);}
  return format.format(new Date(instant));
}
const fullDay=new Intl.DateTimeFormat('pt-BR',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
const shortDay=new Intl.DateTimeFormat('pt-BR',{day:'numeric',month:'short',timeZone:'UTC'});
const civil=(dayKey:string)=>new Date(Date.parse(`${dayKey}T00:00:00Z`));
const capitalized=(text:string)=>text.charAt(0).toLocaleUpperCase('pt-BR')+text.slice(1);
/** The header of a day of the list: today, tomorrow and yesterday by name, then the full date. */
export function dayLabel(dayKey:string,today:string):string {
  const full=capitalized(fullDay.format(civil(dayKey)));
  const relative=dayKey===today?pt.agendaToday:dayKey===shiftDay(today,1)?pt.agendaTomorrow:dayKey===shiftDay(today,-1)?pt.agendaYesterday:null;
  return relative?`${relative} · ${full}`:full;
}
const dateTime=(instant:number,timezone:string)=>`${shortDay.format(civil(civilDay(instant,timezone)))} ${clockTime(instant,timezone)}`;
/** When an event happens, as the list and the detail show it. */
export function eventWhen(entry:AgendaEntry,timezone:string):string {
  if(entry.allDay) {
    const last=shiftDay(entry.endDate!,-1);
    return last===entry.startDate?pt.agendaAllDay:pt.agendaDateRange(shortDay.format(civil(entry.startDate!)),shortDay.format(civil(last)));
  }
  if(civilDay(entry.start,timezone)!==civilDay(entry.end-1,timezone)) return pt.agendaTimeRange(dateTime(entry.start,timezone),dateTime(entry.end,timezone));
  const range=pt.agendaTimeRange(clockTime(entry.start,timezone),clockTime(entry.end,timezone));
  return entry.estimatedEnd?`${range} (${pt.agendaEstimatedEnd})`:range;
}
export function eventStatus(entry:AgendaEntry):string {return entry.sync?entry.sync==='pending'?pt.agendaPending:pt.agendaFailed:entry.cancelled?pt.agendaCancelled:entry.tentative?pt.agendaTentative:'';}
/** Google descriptions may carry simple HTML; the detail shows its text. */
export function plainText(text:string):string {
  return text.replace(/<br\s*\/?>/gi,'\n').replace(/<\/(p|div|li)>/gi,'\n').replace(/<[^>]*>/g,'')
    .replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&')
    .replace(/\n{3,}/g,'\n\n').trim();
}
