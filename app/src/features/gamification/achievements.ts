import {shiftDayKey} from './domain/streak.ts';

export const ACHIEVEMENTS={
 first_week:50,streak_7:50,streak_30:200,streak_100:500,habits_100:100,
 tasks_100:100,tasks_500:300,perfect_day:30,active_days_30:200,
} as const;
export type AchievementCode=keyof typeof ACHIEVEMENTS;
export function isAchievementCode(code:string):code is AchievementCode {return Object.hasOwn(ACHIEVEMENTS,code);}
export type AchievementProgress={code:AchievementCode;day:string;pending:boolean};
export const DAILY_MILESTONES={7:50,30:200,100:500,365:2000} as const;

type HabitHistory={habitId:string;startDayKey:string;days:ReadonlySet<string>;registeredDays?:ReadonlySet<string>;isDue?:(day:string)=>boolean;
 seriesStartDayKey?:string;frozenAt?:string;negative?:{relapses:ReadonlySet<string>}};
type Milestone={habitId:string;days:number;amount:number;day:string};

function streakThresholds(days:readonly string[],protection:ReadonlySet<string>,isDue:(day:string)=>boolean=()=>true) {
 const crossings=new Map<number,string>();
 let length=0;
 let previous:string|undefined;
 for(const day of days) {
  if(previous!==undefined) {
   let between=shiftDayKey(previous,1);
   while(between<day&&(!isDue(between)||protection.has(between))) between=shiftDayKey(between,1);
   if(between<day) length=0;
  }
  length++;
  if(!crossings.has(length)) crossings.set(length,day);
  previous=day;
 }
 return crossings;
}

/** REQ-HAB-012: the same daily milestones, from closed days without a relapse; today only with an explicit `resisted`. */
function negativeThresholds(today:string,habit:HabitHistory,relapses:ReadonlySet<string>) {
 const crossings=new Map<number,string>(),end=habit.frozenAt!==undefined&&habit.frozenAt<=today?shiftDayKey(habit.frozenAt,-1):today;
 let length=0;
 for(let day=habit.seriesStartDayKey??habit.startDayKey;day<=end;day=shiftDayKey(day,1)) {
  if(relapses.has(day)) length=0;
  else if(day<today||habit.days.has(day)) {length++;if(!crossings.has(length)) crossings.set(length,day);}
 }
 return crossings;
}

/** Evaluate retained, eligible history. Protecting a gap connects its neighbors without adding a registration. */
export function evaluateRewards(today:string,habits:readonly HabitHistory[],taskDays:Iterable<string>,
 principalCompletions:readonly (string|null)[],protection:ReadonlySet<string>) {
 const catalog=new Map<AchievementCode,string>(),milestones:Milestone[]=[];
 const habitCountByDay=new Map<string,number>();
 const registrationsByDay=new Map<string,number>();
 const explicitDays=new Set(taskDays);
 for(const habit of habits) {
  const days=[...habit.days].filter(day=>day>=habit.startDayKey&&day<=today).sort();
  for(const day of habit.registeredDays??days) if(day>=habit.startDayKey&&day<=today) {
   explicitDays.add(day);
   registrationsByDay.set(day,(registrationsByDay.get(day)??0)+1);
  }
  for(const day of days) habitCountByDay.set(day,(habitCountByDay.get(day)??0)+1);
  const crossings=habit.negative?negativeThresholds(today,habit,habit.negative.relapses):streakThresholds(days,protection,habit.isDue);
  for(const [length,amount] of Object.entries(DAILY_MILESTONES)) {
   const day=crossings.get(Number(length));
   if(day) milestones.push({habitId:habit.habitId,days:Number(length),amount,day});
  }
 }
 const explicit=[...explicitDays].filter(day=>day<=today).sort();
 const record=(code:AchievementCode,day:string|undefined)=>{if(day) catalog.set(code,day);};
 record('first_week',explicit[6]);
 const global=streakThresholds(explicit,protection);
 record('streak_7',global.get(7));record('streak_30',global.get(30));record('streak_100',global.get(100));

 const starts=habits.filter(habit=>!habit.isDue).map(habit=>habit.startDayKey).sort();
 const scheduled=habits.filter(habit=>habit.isDue);
 let due=0,habitsRecorded=0;
 let nextStart=starts[due];
 for(const [day,count] of [...registrationsByDay].sort(([a],[b])=>a.localeCompare(b))) {
  while(nextStart!==undefined&&nextStart<=day) nextStart=starts[++due];
  habitsRecorded+=count;
  if(habitsRecorded>=100&&!catalog.has('habits_100')) catalog.set('habits_100',day);
  const completed=habitCountByDay.get(day)??0;
  if(completed>0&&!catalog.has('perfect_day')&&
   completed===due+scheduled.filter(habit=>habit.startDayKey<=day&&habit.isDue?.(day)).length) catalog.set('perfect_day',day);
 }
 const datedTasks=principalCompletions.flatMap(day=>day!==null&&day<=today?[day]:[]).sort();
 const taskCount=datedTasks.length+principalCompletions.filter(day=>day===null).length;
 if(taskCount>=100) record('tasks_100',datedTasks[99]??today);
 if(taskCount>=500) record('tasks_500',datedTasks[499]??today);
 record('active_days_30',explicit[29]);
 return [catalog,milestones] as const;
}
