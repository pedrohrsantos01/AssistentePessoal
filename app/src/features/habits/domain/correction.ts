import type {Command,Entity,HabitRule,Operation} from '../../../core/sync/protocol.ts';
import {getDayKey} from '../../gamification/domain/day-key.ts';

export type CorrectHabitType=Extract<Command,{type:'habit.correctType'}>;
export type TypeCorrections={
 /** The last correction of each habit still on its way to the server, with the day the habit exists from under its new type. */
 pending:ReadonlyMap<string,{command:CorrectHabitType;startDayKey:string}>;
 /** Q323: a rule accepted before a type correction no longer exists, whatever day it was due to start on. */
 inForce:(rule:HabitRule)=>boolean;
};

const RECORDS:ReadonlySet<Command['type']>=new Set<Command['type']>(
 ['habit.mark','habit.unmark','habit.recordNegative','habit.addContribution','habit.revertContribution']);

/** Q130/Q324: the habits with any record already made, undone ones included, whose type and unit are fixed. */
export function recordedHabits(base:readonly Entity[],pending:readonly Operation[]):Set<string> {
 const recorded=new Set<string>();
 for(const entity of base) if(entity.kind==='habitDay') recorded.add(entity.value.habitId);
 for(const {command} of pending) if(RECORDS.has(command.type)&&'habitId' in command) recorded.add(command.habitId);
 return recorded;
}

export function typeCorrections(base:readonly Entity[],pending:readonly Operation[]):TypeCorrections {
 const corrections=new Map<string,{command:CorrectHabitType;startDayKey:string}>();
 const starts=new Map<string,string>(),revisions=new Map<string,bigint>();
 for(const entity of base) if(entity.kind==='habit') {
  starts.set(entity.value.habitId,entity.value.startDayKey);
  if(entity.value.typeRevision!==undefined) revisions.set(entity.value.habitId,BigInt(entity.value.typeRevision));
 }
 if(pending.some(({command})=>command.type==='habit.correctType')) {
  // A day already confirmed came from another device before this correction, which the server will refuse (Q130).
  const recorded=recordedHabits(base,[]);
  for(const {command,occurredAt} of pending) {
   if(command.type==='habit.create') starts.set(command.habitId,command.startDayKey);
   if(command.type!=='habit.correctType'||recorded.has(command.habitId)) continue;
   const {timezone,dayStartHour}=command.timeContext,previous=starts.get(command.habitId);
   const day=getDayKey(new Date(occurredAt),timezone,dayStartHour),startDayKey=previous!==undefined&&previous>day?previous:day;
   starts.set(command.habitId,startDayKey);
   corrections.set(command.habitId,{command,startDayKey});
  }
 }
 return {pending:corrections,
  inForce:({habitId,revision})=>!corrections.has(habitId)&&BigInt(revision)>=(revisions.get(habitId)??0n)};
}
