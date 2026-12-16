import type {Calendar,Command} from '../../../core/sync/protocol.ts';
import {calendarPalette} from '../../../theme/tokens.ts';

export type CalendarChoice={calendarId:string;name:string;isPrimary:boolean;isSelected:boolean;color:(typeof calendarPalette)[number]|null};

/**
 * REQ-AGD-006 and Q337: the live calendars of the live connection, with the pending selections of this device applied in
 * order (the last intent wins, as on the server). Primary first, then by name; the selected ones take the app palette in that order.
 */
export function calendarChoices(calendars:readonly Calendar[],accountId:string|null,pending:readonly Command[]):CalendarChoice[] {
  const selection=new Map<string,boolean>();
  for(const command of pending) if(command.type==='calendar.select') selection.set(command.calendarId,command.selected);
  const live=calendars.filter(calendar=>calendar.deletedAt===null&&calendar.calendarAccountId===accountId)
    .map(calendar=>({calendarId:calendar.calendarId,name:calendar.name,isPrimary:calendar.isPrimary,isSelected:selection.get(calendar.calendarId)??calendar.isSelected}))
    .sort((a,b)=>Number(b.isPrimary)-Number(a.isPrimary)||a.name.localeCompare(b.name,'pt-BR')||a.calendarId.localeCompare(b.calendarId));
  let next=0;
  return live.map(calendar=>({...calendar,color:calendar.isSelected?calendarPalette[next++%calendarPalette.length]!:null}));
}
