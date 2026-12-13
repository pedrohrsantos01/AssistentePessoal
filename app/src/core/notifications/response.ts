import type {AccountStore} from '../db/account-store.ts';
import {getDayKey} from '../../features/gamification/domain/day-key.ts';

// Shared by the spike and the notification response flow. The OS decides how to deliver the response.
export type HabitActionData={kind:'habit.mark';accountId:string;habitId:string;dayKey:string};
export type HabitActionOutcome='recorded'|'already_done'|'unavailable'|'out_of_window'|'other_account';

const DAY=/^\d{4}-\d{2}-\d{2}$/;
const RETROACTIVE_DAYS=7; // REQ-HAB-006 window, also enforced by the server.
function isDay(value:string) {
  if(!DAY.test(value)) return false;
  const instant=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(instant)&&new Date(instant).toISOString().slice(0,10)===value;
}

export function habitActionData(value:unknown):HabitActionData|null {
  if(typeof value!=='object'||value===null) return null;
  const {kind,accountId,habitId,dayKey}=value as Record<string,unknown>;
  if(kind!=='habit.mark'||typeof accountId!=='string'||typeof habitId!=='string'||typeof dayKey!=='string'||!isDay(dayKey)) return null;
  return {kind,accountId,habitId,dayKey};
}

function daysBetween(from:string,to:string) {
  return Math.round((Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86_400_000);
}

export function applyHabitAction(store:AccountStore,data:HabitActionData,now:Date,nextId:()=>string):HabitActionOutcome {
  // Q256: a response from another account's notification is ignored.
  if(store.accountId!==data.accountId) return 'other_account';
  if(!isDay(data.dayKey)) return 'out_of_window';
  let outcome:HabitActionOutcome='unavailable';
  const operation=store.enqueueNotification(()=>{
    const timeContext=store.profile().timeContext;
    const distance=daysBetween(data.dayKey,getDayKey(now,timeContext.timezone,timeContext.dayStartHour));
    if(distance<0||distance>RETROACTIVE_DAYS) {outcome='out_of_window';return null;}
    const habit=store.view(data.dayKey).habits.find(item=>item.habitId===data.habitId);
    if(!habit||habit.quantitative||habit.negative) return null;
    if(habit.done) {outcome='already_done';return null;}
    return {type:'habit.mark',habitId:data.habitId,dayKey:data.dayKey,timeContext,
      observedUndoIds:store.observedUndoIds(data.habitId,data.dayKey),source:'notification'};
  },nextId,now.toISOString());
  return operation?'recorded':outcome;
}
