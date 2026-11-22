import type {AccountStore} from '../db/account-store.ts';
import {getDayKey} from '../../features/gamification/domain/day-key.ts';

// Spike REQ-HAB-008b prototype (Q246/Q256/Q257). Issue 04/06 either adopts this translator or discards it.
// It writes through the same AccountStore API as the Briefing card: one durable intent plus projection, no network.
export type HabitActionData={kind:'habit.mark';accountId:string;habitId:string;dayKey:string};
export type HabitActionOutcome='recorded'|'already_done'|'unavailable'|'out_of_window'|'other_account';

const DAY=/^\d{4}-\d{2}-\d{2}$/;
const RETROACTIVE_DAYS=7; // REQ-HAB-006 window, also enforced by the server.

export function habitActionData(value:unknown):HabitActionData|null {
  if(typeof value!=='object'||value===null) return null;
  const {kind,accountId,habitId,dayKey}=value as Record<string,unknown>;
  if(kind!=='habit.mark'||typeof accountId!=='string'||typeof habitId!=='string'||typeof dayKey!=='string'||!DAY.test(dayKey)) return null;
  return {kind,accountId,habitId,dayKey};
}

function daysBetween(from:string,to:string) {
  return Math.round((Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86_400_000);
}

export function applyHabitAction(store:AccountStore,data:HabitActionData,now:Date,nextId:()=>string):HabitActionOutcome {
  // Q256: a response from another account's notification is ignored.
  if(store.accountId!==data.accountId) return 'other_account';
  const timeContext=store.profile().timeContext;
  const distance=daysBetween(data.dayKey,getDayKey(now,timeContext.timezone,timeContext.dayStartHour));
  if(distance<0||distance>RETROACTIVE_DAYS) return 'out_of_window';
  const habit=store.view(data.dayKey).habits.find(item=>item.habitId===data.habitId);
  if(!habit) return 'unavailable';
  if(habit.done) return 'already_done';
  store.enqueue({type:'habit.mark',habitId:data.habitId,dayKey:data.dayKey,timeContext,observedUndoIds:store.observedUndoIds(data.habitId,data.dayKey)},
    nextId(),now.toISOString());
  return 'recorded';
}
