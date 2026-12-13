type StreakWindow = {firstDay?:string;days?:number;protection?:ReadonlySet<string>;isDue?:(day:string)=>boolean};
const MONTHLY_PROTECTIONS=2;
const GLOBAL='global';
/** Q135: the current streak is calculated on the device over this window. */
const STREAK_WINDOW_DAYS=400;
const EMPTY:ReadonlySet<string>=new Set();

export function shiftDayKey(day:string,offset:number) {
  const date=new Date(day+'T00:00:00Z');
  date.setUTCDate(date.getUTCDate()+offset);
  return date.toISOString().slice(0,10);
}

/** Replay closed days. Retain a confirmed reservation while at least one series still needs it. */
export function planStreakProtections(today:string,activity:ReadonlyMap<string,ReadonlySet<string>>,confirmed:ReadonlySet<string>,sealedThrough?:string,
 isDue:(series:string,day:string)=>boolean=()=>true) {
  const protectedDays=new Set(confirmed);
  const dates=[...new Set([...activity.keys(),...confirmed])].filter(day=>day<today).sort();
  const used=new Map<string,number>();
  const adjust=(day:string,delta:number)=>{const month=day.slice(0,7);used.set(month,(used.get(month)??0)+delta);};
  protectedDays.forEach(day=>adjust(day,1));
  let released:boolean;
  do {
    const active=new Set<string>();
    released=false;
    const step=(day:string)=>{
      const done=activity.get(day)??EMPTY;
      const missing=[...active].filter(series=>isDue(series,day)&&!done.has(series));
      const needed=missing.length>0;
      if(!sealedThrough||day>sealedThrough) {
        const reserved=protectedDays.has(day);
        if(reserved&&!needed) {protectedDays.delete(day);adjust(day,-1);released=true;}
        if(!reserved&&needed&&(used.get(day.slice(0,7))??0)<MONTHLY_PROTECTIONS) {protectedDays.add(day);adjust(day,1);}
      }
      if(!protectedDays.has(day)) for(const series of missing) active.delete(series);
      for(const series of done) active.add(series);
    };
    let next=dates[0];
    // Empty periods with no live series cannot use protection. Jump to the next fact or reservation.
    for(const target of [...dates,today]) {
      for(;next!==undefined&&next<target&&active.size;next=shiftDayKey(next,1)) step(next);
      if(target<today) {step(target);next=shiftDayKey(target,1);}
    }
    // A released reservation can free room for an earlier gap in the same month.
  } while(released);
  return protectedDays;
}

/** `today` is still open. Its absence breaks the sequence only after the next logical rollover. */
export function currentStreak(today:string,registered:ReadonlySet<string>,window:StreakWindow={}) {
  const cursor=new Date(today+'T00:00:00Z');
  let streak=0;
  for(let offset=0;offset<(window.days??Infinity);offset++) {
    const day=cursor.toISOString().slice(0,10);
    if(window.firstDay!==undefined&&day<window.firstDay) break;
    if(window.isDue?.(day)!==false) {
      if(registered.has(day)) streak++;
      else if(offset>0&&!window.protection?.has(day)) break;
    }
    cursor.setUTCDate(cursor.getUTCDate()-1);
  }
  return streak;
}

/**
 * REQ-HAB-012: a negative series needs no record. Closed days count back until a relapse (Q133/Q314); the open day counts
 * only with an explicit `resisted` and zeroes the series with a relapse (Q311). No protection covers a relapse.
 */
export function currentNegativeStreak(asOf:string,firstDay:string,resisted:ReadonlySet<string>,relapses:ReadonlySet<string>,closed=false) {
  let streak=0;
  for(let offset=0,day=asOf;offset<STREAK_WINDOW_DAYS&&day>=firstDay&&!relapses.has(day);offset++,day=shiftDayKey(day,-1))
    if(offset>0||closed||resisted.has(day)) streak++;
  return streak;
}

type WeeklyHistory={days:ReadonlySet<string>;quota:(day:string)=>number};

/**
 * Q288: weeks reaching N, counted back from the open week. The open week adds once N is reached and never breaks;
 * a closed week below N, or a week outside a weekly rule, ends the series. The partial first week is not evaluated (Q279).
 */
export function currentWeeklyStreak(today:string,startDayKey:string,weekly:WeeklyHistory) {
  const firstMonday=mondayOf(shiftDayKey(startDayKey,6));
  let streak=0;
  for(let monday=mondayOf(today),open=true;monday>=firstMonday;monday=shiftDayKey(monday,-7),open=false) {
    const quota=weekly.quota(monday);
    if(!quota) break;
    let done=0;
    for(let day=monday;day<=shiftDayKey(monday,6)&&day<=today;day=shiftDayKey(day,1)) if(weekly.days.has(day)) done++;
    if(done>=quota) streak++;
    else if(!open) break;
  }
  return streak;
}

function mondayOf(day:string) {
  const date=new Date(day+'T00:00:00Z');
  return shiftDayKey(day,-((date.getUTCDay()+6)%7));
}

export function projectStreaks(today:string,habits:readonly {habitId:string;startDayKey:string;days:ReadonlySet<string>;registeredDays?:ReadonlySet<string>;isDue?:(day:string)=>boolean;weekly?:WeeklyHistory;
  seriesStartDayKey?:string;frozenAt?:string;negative?:{relapses:ReadonlySet<string>}}[],taskDays:Iterable<string>,
  confirmed:ReadonlySet<string>,sealedThrough?:string) {
  const activity=new Map<string,Set<string>>();
  const record=(day:string,series:string)=>{
    const existing=activity.get(day);
    if(existing) {existing.add(series);existing.add(GLOBAL);}
    else activity.set(day,new Set([series,GLOBAL]));
  };
  for(const day of taskDays) record(day,GLOBAL);
  for(const habit of habits) {
    // A negative habit only adds its explicit records to the global series: its own never has a gap to protect.
    if(!habit.negative) for(const day of habit.days) record(day,habit.habitId);
    for(const day of habit.registeredDays??[]) record(day,GLOBAL);
  }
  const schedules=new Map(habits.flatMap(habit=>habit.isDue?[[habit.habitId,habit.isDue] as const]:[]));
  const protection=planStreakProtections(today,activity,confirmed,sealedThrough,(series,day)=>schedules.get(series)?.(day)??true);
  const habitsById=new Map<string,number>(),weeklyHabits=new Set<string>();
  for(const habit of habits) {
    // Q134: an archived series is frozen on the day before its archiving; Q301: a reactivation starts a new one.
    // A device clock ahead can date the archiving after today, which is then still open.
    const frozen=habit.frozenAt!==undefined&&habit.frozenAt<=today;
    const asOf=frozen?shiftDayKey(habit.frozenAt!,-1):today,firstDay=habit.seriesStartDayKey??habit.startDayKey;
    if(habit.negative) {
      habitsById.set(habit.habitId,currentNegativeStreak(asOf,firstDay,habit.days,habit.negative.relapses,frozen));
      continue;
    }
    if(habit.weekly&&habit.weekly.quota(asOf)) {
      weeklyHabits.add(habit.habitId);
      habitsById.set(habit.habitId,currentWeeklyStreak(asOf,firstDay,habit.weekly));
      continue;
    }
    habitsById.set(habit.habitId,currentStreak(asOf,habit.days,{
      firstDay,days:STREAK_WINDOW_DAYS,protection,...(habit.isDue?{isDue:habit.isDue}:{}),
    }));
  }
  const month=today.slice(0,7),yesterday=shiftDayKey(today,-1);
  const used=[...protection].filter(day=>day.startsWith(month));
  const recent=[...used,yesterday].filter(day=>day<today&&protection.has(day)).sort().at(-1)??null;
  return {global:currentStreak(today,new Set(activity.keys()),{protection}),habits:habitsById,weeklyHabits,protectedDays:protection,registeredToday:activity.has(today),
    monthlyRemaining:MONTHLY_PROTECTIONS-used.length,recent:recent===null?null:{day:recent,provisional:!confirmed.has(recent)}};
}
