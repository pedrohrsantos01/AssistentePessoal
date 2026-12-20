import type {DesiredNotification,ReconcileOperations,ScheduledNotification} from './types.ts';
// Reconciliation of the local schedule (REQ-HAB-008 item 4, spec/03 edge 11, Q256): what is pending × what should be.
// Idempotent: applying the operations and diffing again yields nothing. Never duplicates a key.
// Partition by account (Q256): entries of another account are always canceled; `accountId` null (logout) cancels all.

/** Every field of the item in a fixed order, so a stored copy compares equal whatever its key order. */
function fingerprint(item:DesiredNotification):string {
  const common=[item.kind,item.key,item.at,item.channel,item.quickAction];
  if(item.kind==='habitGroup') return JSON.stringify([...common,item.dayKey,item.count]);
  if(item.kind==='streak') return JSON.stringify([...common,item.dayKey]);
  // The headline is part of the identity: a change of what is due schedules the briefing again (Q148, §7 item 9).
  if(item.kind==='briefing') {
    const {headline}=item;
    return JSON.stringify([...common,item.date,headline.kind,...(headline.kind==='event'?[headline.title,headline.start,headline.timezone]:[headline.count])]);
  }
  return JSON.stringify(item.kind==='habit'?[...common,item.title,item.habitId,item.dayKey]:[...common,item.title,item.taskId,item.dueDate,item.dueAt]);
}

export function diff(desired:readonly DesiredNotification[],scheduled:readonly ScheduledNotification[],accountId:string|null):ReconcileOperations {
  const wanted=new Map(desired.map(item=>[item.key,fingerprint(item)]));
  const kept=new Set<string>(),cancel:string[]=[];
  for(const entry of scheduled) {
    const {key}=entry.notification;
    if(entry.accountId===accountId&&!kept.has(key)&&wanted.get(key)===fingerprint(entry.notification)) kept.add(key);
    else cancel.push(entry.notificationId);
  }
  return {cancel,schedule:desired.filter(item=>!kept.has(item.key))};
}
