import {shiftDayKey} from '../gamification/domain/streak.ts';

export function shouldWelcomeBack(today:string,habits:readonly {days:Iterable<string>;registeredDays?:Iterable<string>}[],taskDays:Iterable<string>) {
 const firstClosedDay=shiftDayKey(today,-7);
 let hasHistory=false;
 for(const days of [taskDays,...habits.map(habit=>habit.registeredDays??habit.days)]) {
  for(const day of days) {
   if(day>today) continue;
   if(day>=firstClosedDay) return false;
   hasHistory=true;
  }
 }
 return hasHistory;
}
