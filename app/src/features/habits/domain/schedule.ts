import type {Entity,HabitSchedule,Operation} from '../../../core/sync/protocol.ts';

export type HabitScheduleVersion={effectiveDayKey:string;revision:string;schedule:HabitSchedule};
export const DAILY_HABIT:HabitSchedule={scheduleKind:'daily'};

export function validHabitSchedule(schedule:HabitSchedule) {
 return schedule.scheduleKind==='daily'||(schedule.weekdays.length>0&&schedule.weekdays.length<=7&&
  new Set(schedule.weekdays).size===schedule.weekdays.length&&schedule.weekdays.every(day=>Number.isInteger(day)&&day>=1&&day<=7));
}

export function sameHabitSchedule(left:HabitSchedule,right:HabitSchedule) {
 if(left.scheduleKind==='daily'||right.scheduleKind==='daily') return left.scheduleKind===right.scheduleKind;
 return left.weekdays.length===right.weekdays.length&&left.weekdays.every(day=>right.weekdays.includes(day));
}

export function collectBinarySchedules(base:Entity[],pending:Operation[]) {
 const schedules=new Map<string,Map<string,HabitScheduleVersion>>();
 const add=(habitId:string,effectiveDayKey:string,revision:string,schedule:HabitSchedule)=>{
  const days=schedules.get(habitId)??new Map<string,HabitScheduleVersion>(),prior=days.get(effectiveDayKey);
  if(!prior||BigInt(revision)>BigInt(prior.revision)) days.set(effectiveDayKey,{effectiveDayKey,revision,schedule});
  schedules.set(habitId,days);
 };
 for(const {command} of pending) if(command.type==='habit.create'&&command.scheduleKind==='weekdays')
  add(command.habitId,command.startDayKey,'0',{scheduleKind:'weekdays',weekdays:command.weekdays});
 for(const entity of base) if(entity.kind==='habitRule'&&entity.value.targetAmount===null) {
  const {habitId,effectiveDayKey,revision}=entity.value;
  add(habitId,effectiveDayKey,revision,entity.value.scheduleKind==='weekdays'
   ?{scheduleKind:'weekdays',weekdays:entity.value.weekdays}:DAILY_HABIT);
 }
 return new Map([...schedules].map(([id,days])=>[id,[...days.values()].sort((a,b)=>b.effectiveDayKey.localeCompare(a.effectiveDayKey))]));
}

export function scheduleOn(versions:readonly HabitScheduleVersion[]|undefined,day:string):HabitSchedule {
 return versions?.find(rule=>rule.effectiveDayKey<=day)?.schedule??DAILY_HABIT;
}

export function dueOnHabitDay(versions:readonly HabitScheduleVersion[]|undefined,day:string):boolean {
 const schedule=scheduleOn(versions,day);
 return schedule.scheduleKind==='daily'||schedule.weekdays.includes(new Date(day+'T00:00:00Z').getUTCDay()||7);
}
