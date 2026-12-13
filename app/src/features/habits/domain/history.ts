import {shiftDayKey} from '../../gamification/domain/streak.ts';
import {dueOnHabitDay,weekStart,weeklyQuotaOn,type HabitScheduleVersion} from './schedule.ts';

// REQ-HAB-009 (Q135/Q291/Q292/Q294): pure history of one habit for the detail screen. Days, never instants.
export type HabitDayState='done'|'missed'|'open'|'rest'|'restDone'|'partial'|'none'|'outside'|'resisted'|'relapse'|'clean';
export type HabitHistoryInput={today:string;startDayKey:string;fulfilled:ReadonlySet<string>;registered?:ReadonlySet<string>|undefined;
 versions?:readonly HabitScheduleVersion[]|undefined;archivedFrom?:string|undefined;seriesStartDayKey?:string|undefined;
 previousArchivedFrom?:string|undefined;typeStartDayKey?:string|undefined;negative?:{relapses:ReadonlySet<string>}|undefined};
export type HabitRate={done:number;total:number;unit:'days'|'weeks'};

/** Q294: 53 weeks ending in the current one, Monday first; days outside the habit's life are 'outside'. */
export const HEATMAP_WEEKS=53;

export function heatmapStart(today:string) {return shiftDayKey(weekStart(today),-7*(HEATMAP_WEEKS-1));}

/**
 * Q134/Q301: no day is due from the logical day of the archiving on, nor in the gap before a new series; the same archiving
 * and series start freeze the streak. The gap starts at the archiving the reactivation undid. An own record inside it was
 * made offline after reactivating (Q318) and still belongs to the old series. Before it, the old series goes up to its last
 * fulfilment, or up to the archiving for a negative habit, which advances without records. Without that archiving, unknown
 * before V23 and once archived again (Q309), only the records tell where the old series ended. Before the acceptance of a type
 * correction, only the days recorded offline after it count (Q323).
 */
function paused({fulfilled,archivedFrom,seriesStartDayKey,previousArchivedFrom,typeStartDayKey,negative}:HabitHistoryInput,day:string) {
 if(archivedFrom!==undefined&&day>=archivedFrom) return true;
 if(typeStartDayKey!==undefined&&day<typeStartDayKey&&!fulfilled.has(day)&&!negative?.relapses.has(day)) return true;
 if(seriesStartDayKey===undefined||day>=seriesStartDayKey||fulfilled.has(day)||negative?.relapses.has(day)) return false;
 if(previousArchivedFrom!==undefined&&day>=previousArchivedFrom) return true;
 if(negative) return false;
 const end=previousArchivedFrom!==undefined&&previousArchivedFrom<seriesStartDayKey?previousArchivedFrom:seriesStartDayKey;
 for(const fulfilledDay of fulfilled) if(fulfilledDay>=day&&fulfilledDay<end) return false;
 return true;
}

export function habitDayState(input:HabitHistoryInput,day:string):HabitDayState {
 const {today,startDayKey,fulfilled,registered,versions,negative}=input;
 if(day>today||day<startDayKey) return 'outside';
 // Q311: a closed day without a record was fulfilled ("sem recaída"), apart from an explicit "resisti".
 if(negative) {
  if(negative.relapses.has(day)) return 'relapse';
  if(fulfilled.has(day)) return 'resisted';
  return paused(input,day)?'rest':day===today?'open':'clean';
 }
 // Q132: a weekly quota has no due day, so a day without a record is never a day off.
 if(weeklyQuotaOn(versions,day)) return fulfilled.has(day)?'done':'none';
 const due=dueOnHabitDay(versions,day)&&!paused(input,day);
 if(fulfilled.has(day)) return due?'done':'restDone';
 if(registered?.has(day)) return 'partial';
 if(!due) return 'rest';
 return day===today?'open':'missed';
}

export function heatmapCells(input:HabitHistoryInput) {
 const cells:{dayKey:string;state:HabitDayState}[]=[];
 for(let day=heatmapStart(input.today),end=shiftDayKey(weekStart(input.today),6);day<=end;day=shiftDayKey(day,1))
  cells.push({dayKey:day,state:habitDayState(input,day)});
 return cells;
}

const FULFILLED:ReadonlySet<HabitDayState>=new Set<HabitDayState>(['done','restDone','resisted','clean']);

/** Fulfilled days per calendar month of the window, for the accessible description of each month (Q294). */
export function monthTotals(input:HabitHistoryInput) {
 const months=new Map<string,number>();
 for(const {dayKey,state} of heatmapCells(input)) {
  if(state==='outside') continue;
  const month=dayKey.slice(0,7);
  months.set(month,(months.get(month)??0)+(FULFILLED.has(state)?1:0));
 }
 return [...months].map(([month,done])=>({month,done}));
}

/**
 * Q291/Q292: compliance over the heatmap window from the habit start, in the unit of the rule in force. Due days of daily
 * series; under a weekly quota, complete weeks that reached it (the partial first week is out, Q279). The open day or
 * week counts only once fulfilled.
 */
export function complianceRate(input:HabitHistoryInput):HabitRate {
 const {today,startDayKey,fulfilled,versions,negative}=input,from=heatmapStart(today);
 if(weeklyQuotaOn(versions,today)) {
  let done=0,total=0;
  const firstMonday=weekStart(shiftDayKey(startDayKey,6));
  for(let monday=from>firstMonday?from:firstMonday,current=weekStart(today);monday<=current;monday=shiftDayKey(monday,7)) {
   const quota=weeklyQuotaOn(versions,monday);
   if(!quota) continue;
   let count=0;
   for(let day=monday;day<=shiftDayKey(monday,6)&&day<=today;day=shiftDayKey(day,1)) if(fulfilled.has(day)) count++;
   const met=count>=quota;
   // A week cut by the archiving or by the gap before a new series counts only once met, like the open week (Q301).
   let cut=false;
   for(let day=monday;day<=shiftDayKey(monday,6)&&!cut;day=shiftDayKey(day,1)) cut=paused(input,day);
   if((monday===current||cut)&&!met) continue;
   total++;if(met) done++;
  }
  return {done,total,unit:'weeks'};
 }
 let done=0,total=0;
 for(let day=from>startDayKey?from:startDayKey;day<=today;day=shiftDayKey(day,1)) {
  if(weeklyQuotaOn(versions,day)||!dueOnHabitDay(versions,day)||paused(input,day)) continue;
  if(fulfilled.has(day)||negative&&day<today&&!negative.relapses.has(day)) {done++;total++;}
  else if(day<today) total++;
 }
 return {done,total,unit:'days'};
}
