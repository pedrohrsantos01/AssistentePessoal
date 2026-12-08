import type {Entity,HabitSchedule,Operation} from '../../../core/sync/protocol.ts';

export type HabitScheduleVersion={effectiveDayKey:string;revision:string;schedule:HabitSchedule};
export const DAILY_HABIT:HabitSchedule={scheduleKind:'daily'};
const MILLISECONDS_PER_DAY=86_400_000;

export function validHabitSchedule(schedule:HabitSchedule) {
 switch(schedule.scheduleKind) {
  case 'daily':return true;
  case 'weekdays':return schedule.weekdays.length>0&&schedule.weekdays.length<=7&&
   new Set(schedule.weekdays).size===schedule.weekdays.length&&schedule.weekdays.every(day=>Number.isInteger(day)&&day>=1&&day<=7);
  case 'interval':return Number.isInteger(schedule.intervalDays)&&schedule.intervalDays>=2&&schedule.intervalDays<=365;
 }
}

export function sameHabitSchedule(left:HabitSchedule,right:HabitSchedule) {
 switch(left.scheduleKind) {
  case 'daily':return right.scheduleKind==='daily';
  case 'weekdays':return right.scheduleKind==='weekdays'&&left.weekdays.length===right.weekdays.length&&
   left.weekdays.every(day=>right.weekdays.includes(day));
  case 'interval':return right.scheduleKind==='interval'&&left.intervalDays===right.intervalDays;
 }
}

function scheduleFields(schedule:HabitSchedule):HabitSchedule {
 switch(schedule.scheduleKind) {
  case 'daily':return DAILY_HABIT;
  case 'weekdays':return {scheduleKind:'weekdays',weekdays:schedule.weekdays};
  case 'interval':return {scheduleKind:'interval',intervalDays:schedule.intervalDays};
 }
}

export function collectBinarySchedules(base:Entity[],pending:Operation[]) {
 const schedules=new Map<string,Map<string,HabitScheduleVersion>>();
 const add=(habitId:string,effectiveDayKey:string,revision:string,schedule:HabitSchedule)=>{
  const days=schedules.get(habitId)??new Map<string,HabitScheduleVersion>(),prior=days.get(effectiveDayKey);
  if(!prior||BigInt(revision)>BigInt(prior.revision)) days.set(effectiveDayKey,{effectiveDayKey,revision,schedule});
  schedules.set(habitId,days);
 };
 for(const {command} of pending) if(command.type==='habit.create'&&command.scheduleKind!=='daily')
  add(command.habitId,command.startDayKey,'0',scheduleFields(command));
 for(const entity of base) if(entity.kind==='habitRule'&&entity.value.targetAmount===null) {
  const {habitId,effectiveDayKey,revision}=entity.value;
  add(habitId,effectiveDayKey,revision,scheduleFields(entity.value));
 }
 return new Map([...schedules].map(([id,days])=>[id,[...days.values()].sort((a,b)=>b.effectiveDayKey.localeCompare(a.effectiveDayKey))]));
}

function versionOn(versions:readonly HabitScheduleVersion[]|undefined,day:string) {
 return versions?.find(rule=>rule.effectiveDayKey<=day);
}

export function scheduleOn(versions:readonly HabitScheduleVersion[]|undefined,day:string):HabitSchedule {
 return versionOn(versions,day)?.schedule??DAILY_HABIT;
}

export function dueOnHabitDay(versions:readonly HabitScheduleVersion[]|undefined,day:string):boolean {
 const version=versionOn(versions,day);
 if(!version) return true;
 const {schedule,effectiveDayKey}=version;
 switch(schedule.scheduleKind) {
  case 'daily':return true;
  case 'weekdays':return schedule.weekdays.includes(new Date(day+'T00:00:00Z').getUTCDay()||7);
  case 'interval': {
   // UTC midnights represent the civil labels, independent of logical-day duration.
   const days=(Date.parse(day+'T00:00:00Z')-Date.parse(effectiveDayKey+'T00:00:00Z'))/MILLISECONDS_PER_DAY;
   return days%schedule.intervalDays===0;
  }
 }
}
