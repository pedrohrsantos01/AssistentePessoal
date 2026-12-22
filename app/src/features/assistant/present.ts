import type {AiProposal} from '../../core/sync/protocol.ts';
import {pt} from '../../i18n/pt-BR.ts';
import {formatCivilDate,wallDeadline} from '../tasks/domain/deadline.ts';
import {civilPlus} from '../tasks/domain/deadline.ts';
import {clockTime} from '../agenda/format.ts';
import {endClock,eventTimes} from '../agenda/domain/local-events.ts';
import {habitScheduleLabel} from '../habits/schedule-controls.tsx';
import {confirmationReason} from './domain/confirmation.ts';
import {deadlineOf,type Deadline} from './domain/actions.ts';
import type {QueryAnswer} from './domain/query.ts';
// What the person reads about each proposal: written by the app from the local copy, never by the model (REQ-IA-014).

export type Lookup={taskTitle(taskId:string):string|null;habit(habitId:string):{title:string;unit:string|null}|null;
  /** Issue 04: an event is written in the device's zone; `hidden` when its calendar is not shown in the Ritmo. */
  agenda?:{timezone:string;today:string;hidden:boolean}};
type Today={civil:string;logical:string};

/** A civil date close to today by name ("hoje", "amanhã"); others as DD/MM, with the year when it is another one. */
export function dateText(date:string,today:string):string {
  if(date===today) return pt.assistantToday;
  if(date===civilPlus(today,1)) return pt.assistantTomorrow;
  if(date===civilPlus(today,-1)) return pt.assistantYesterday;
  const full=formatCivilDate(date);
  return date.slice(0,4)===today.slice(0,4)?full.slice(0,5):full;
}
/** Spec/05 §10 item 2: the interpreted hour is shown before anything is saved. */
export function deadlineText(deadline:Deadline,timezone:string,today:string):string {
  const wall=wallDeadline(deadline,timezone);
  if(!wall) return pt.assistantNoDue;
  const date=dateText(wall.date,today);
  return pt.assistantDue(wall.time?pt.assistantAt(date,wall.time):date);
}

/** The line of a proposal and its details, as the list and the confirmation show them. */
export function describe(proposal:AiProposal,lookup:Lookup,timezone:string,today:Today):{summary:string;details:string[]} {
  const task=(taskId:string)=>lookup.taskTitle(taskId)??pt.assistantUnknownTask;
  const habit=(habitId:string)=>lookup.habit(habitId)?.title??pt.assistantUnknownHabit;
  const day=(dayKey:string|undefined)=>dayKey&&dayKey!==today.logical?[pt.assistantOnDay(dateText(dayKey,today.logical))]:[];
  const reason=confirmationReason(proposal,today);
  const why=reason?[pt.assistantConfirmWhy[reason]]:[];
  switch(proposal.tool) {
    case 'create_task': {
      const deadline=deadlineOf(proposal.args.dueDate,proposal.args.dueTime,timezone);
      const details=deadline&&(deadline.dueDate||deadline.dueAt)?[deadlineText(deadline,timezone,today.civil)]:[];
      if(proposal.args.priority&&proposal.args.priority!=='none') details.push(pt.assistantNewPriority(pt.taskPriorities[proposal.args.priority]));
      return {summary:pt.assistantItems.createTask(proposal.args.title),details:[...details,...why]};
    }
    case 'complete_task': return {summary:pt.assistantItems.completeTask(task(proposal.args.taskId)),details:why};
    case 'update_task': {
      const patch=proposal.args.patch,details:string[]=[];
      if(patch.title!==undefined) details.push(pt.assistantNewTitle(patch.title));
      if(patch.dueDate!==undefined) {const deadline=deadlineOf(patch.dueDate,patch.dueTime,timezone);if(deadline) details.push(deadlineText(deadline,timezone,today.civil));}
      if(patch.priority!==undefined) details.push(pt.assistantNewPriority(pt.taskPriorities[patch.priority]));
      if(patch.status!==undefined) details.push(pt.assistantNewStatus(pt.taskStatuses[patch.status]));
      if(patch.notes!==undefined) details.push(pt.assistantNotesChanged);
      return {summary:pt.assistantItems.updateTask(task(proposal.args.taskId)),details:[...details,...why]};
    }
    case 'log_habit': {
      const args=proposal.args,title=habit(args.habitId);
      const summary=args.habitType==='quantitative'?pt.assistantItems.addAmount(title,pt.habitAmount(args.amount),lookup.habit(args.habitId)?.unit??''):
        args.habitType==='negative'?pt.assistantItems[args.status](title):pt.assistantItems.markHabit(title);
      return {summary,details:[...day(args.dayKey),...why]};
    }
    case 'create_habit': {
      const args=proposal.args,details=[pt.assistantHabitKind[args.habitType]];
      if(args.habitType==='quantitative') details.push(pt.assistantHabitGoal(pt.habitAmount(args.targetAmount),args.unit));
      if(args.habitType==='binary') details.push(habitScheduleLabel(args));
      if(args.reminderTimes?.length) details.push(pt.assistantReminders(args.reminderTimes.join(', ')));
      return {summary:pt.assistantItems.createHabit(args.title),details:[...details,...why]};
    }
    case 'delete_entity': return {summary:proposal.args.entityType==='task'?pt.assistantItems.deleteTask(task(proposal.args.entityId)):
      pt.assistantItems.deleteHabit(habit(proposal.args.entityId)),details:why};
    case 'create_event': {
      const args=proposal.args,zone=lookup.agenda?.timezone??timezone,times=eventTimes(args,zone);
      const details=times?[pt.assistantEventWhen(dateText(args.date,lookup.agenda?.today??today.civil),args.startTime,endClock(times.endsAt,zone),args.endTime!==undefined&&args.endTime<=args.startTime)]:[];
      if(args.location) details.push(pt.assistantEventWhere(args.location));
      if(lookup.agenda?.hidden) details.push(pt.assistantEventHidden);
      return {summary:pt.assistantItems.createEvent(args.title),details:[...details,...why]};
    }
    case 'query_data': return {summary:pt.assistantItems.query,details:[]};
  }
}

/** REQ-IA-002c: the answer of a question, by template; the model never writes it. */
export function answerText(answer:QueryAnswer,today:string):string[] {
  const week=answer.range==='week';
  const when=answer.range==='today'?pt.assistantRanges.today:answer.range==='yesterday'?pt.assistantRanges.yesterday:
    pt.assistantRanges.date(dateText(answer.date,today));
  switch(answer.intent) {
    case 'habits_status': return [week?pt.assistantHabitsWeek(answer.done,answer.due):pt.assistantHabitsAnswer(when,answer.done,answer.due)];
    case 'xp_summary': return [week?pt.assistantXpWeek(answer.xp):pt.assistantXpAnswer(when,answer.xp)];
    case 'tasks_due': return [week?pt.assistantTasksWeek(answer.open):pt.assistantTasksAnswer(when,answer.open,answer.overdue),
      ...answer.titles.map(title=>pt.assistantListItem(title))];
    case 'agenda_day': return [week?pt.assistantAgendaWeek(answer.events.length):pt.assistantAgendaAnswer(when,answer.events.length),
      ...answer.events.slice(0,3).map(event=>pt.assistantListItem([event.allDay?pt.agendaAllDay:clockTime(event.start,answer.timezone),event.title??pt.agendaUntitled].join(pt.symbols.separator)))];
  }
}
