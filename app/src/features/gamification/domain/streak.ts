type StreakWindow = {firstDay?:string;days?:number};

/** `today` is still open. Its absence breaks the sequence only after the next logical rollover. */
export function currentStreak(today:string,registered:ReadonlySet<string>,window:StreakWindow={}) {
  const cursor=new Date(today+'T00:00:00Z');
  let streak=0;
  for(let offset=0;offset<(window.days??Infinity);offset++) {
    const day=cursor.toISOString().slice(0,10);
    if(window.firstDay!==undefined&&day<window.firstDay) break;
    if(registered.has(day)) streak++;
    else if(offset>0) break;
    cursor.setUTCDate(cursor.getUTCDate()-1);
  }
  return streak;
}

export function projectStreaks(today:string,habits:readonly {habitId:string;startDayKey:string;days:ReadonlySet<string>}[],taskDays:Iterable<string>) {
  const registered=new Set(taskDays);
  const habitsById=new Map<string,number>();
  for(const habit of habits) {
    for(const day of habit.days) registered.add(day);
    habitsById.set(habit.habitId,currentStreak(today,habit.days,{firstDay:habit.startDayKey,days:400}));
  }
  return {global:currentStreak(today,registered),habits:habitsById};
}
