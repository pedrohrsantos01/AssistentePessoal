import type {AiQueryDataArgs,AiQueryIntent,TaskStatus} from '../../../core/sync/protocol.ts';
import {civilPlus} from '../../tasks/domain/deadline.ts';
import {civilDueDate} from '../../tasks/domain/groups.ts';
// REQ-IA-002c (Q154): `query_data` is answered here, from the local copy; the model never writes the answer. Pure.

export const WEEK_DAYS=7;
/**
 * The days a question covers. "Semana" looks back for what was done (habits, XP: the last 7 days, today included) and ahead
 * for what is coming (tasks, agenda: today and the next 6 days). `today` is the logical day for habits and XP, the civil date
 * of the profile for tasks and the civil date of the device for the agenda (REQ-AGD-011, Q144).
 */
export function queryDays(args:AiQueryDataArgs,today:string):string[] {
  if(args.range==='date') return [args.date];
  if(args.range==='today') return [today];
  if(args.range==='yesterday') return [civilPlus(today,-1)];
  const ahead=args.intent==='tasks_due'||args.intent==='agenda_day';
  return Array.from({length:WEEK_DAYS},(_,index)=>civilPlus(today,ahead?index:index-WEEK_DAYS+1));
}

type Range=AiQueryDataArgs['range'];
export type QueryAnswer=
  |{intent:'habits_status';range:Range;date:string;done:number;due:number}
  |{intent:'xp_summary';range:Range;date:string;xp:number}
  |{intent:'tasks_due';range:Range;date:string;open:number;overdue:number;titles:string[]}
  |{intent:'agenda_day';range:Range;date:string;events:{title:string|null;start:number;allDay:boolean}[];timezone:string};

/** `date` is the single day asked, or the first day of the week. */
const first=(days:readonly string[])=>days[0]!;

export function answerHabits(args:AiQueryDataArgs&{intent:'habits_status'|'xp_summary'},days:readonly {dayKey:string;due:number;done:number;xp:number}[]):QueryAnswer {
  const keys=days.map(day=>day.dayKey),sum=(pick:(day:typeof days[number])=>number)=>days.reduce((total,day)=>total+pick(day),0);
  return args.intent==='habits_status'?{intent:'habits_status',range:args.range,date:first(keys),done:sum(day=>day.done),due:sum(day=>day.due)}:
    {intent:'xp_summary',range:args.range,date:first(keys),xp:sum(day=>day.xp)};
}

export type QueryTask={title:string;status:TaskStatus;parentId:string|null;dueDate:string|null;dueAt:string|null};
/** Open main tasks due on the days asked; asking about today also counts the overdue ones (REQ-TAR-003). Up to 3 titles. */
export function answerTasks(args:AiQueryDataArgs,days:readonly string[],tasks:readonly QueryTask[],today:string,timezone:string):QueryAnswer {
  const wanted=new Set(days),open=tasks.filter(task=>task.parentId===null&&(task.status==='todo'||task.status==='doing'));
  const dated=open.map(task=>({task,date:civilDueDate({dueDate:task.dueDate,dueAt:task.dueAt===null?null:Date.parse(task.dueAt)},timezone)}));
  const due=dated.filter(item=>item.date!==null&&wanted.has(item.date)).sort((a,b)=>a.date!.localeCompare(b.date!));
  const overdue=args.range==='today'?dated.filter(item=>item.date!==null&&item.date<today).length:0;
  return {intent:'tasks_due',range:args.range,date:first(days),open:due.length,overdue,titles:due.slice(0,3).map(item=>item.task.title)};
}

export type QueryEvent={title:string|null;start:number;allDay:boolean;cancelled:boolean;dayKey:string};
/** Events of the local copy of the Agenda on the days asked, in the zone of the device; cancelled ones stay out. */
export function answerAgenda(args:AiQueryDataArgs,days:readonly string[],events:readonly QueryEvent[],timezone:string):QueryAnswer {
  const wanted=new Set(days);
  const kept=events.filter(event=>!event.cancelled&&wanted.has(event.dayKey)).sort((a,b)=>a.start-b.start);
  return {intent:'agenda_day',range:args.range,date:first(days),events:kept.map(({title,start,allDay})=>({title,start,allDay})),timezone};
}

export const QUERY_INTENTS:readonly AiQueryIntent[]=['habits_status','tasks_due','xp_summary','agenda_day'];
