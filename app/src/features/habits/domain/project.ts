import type { Entity, Operation } from '../../../core/sync/protocol.ts';
import {projectQuantities} from './quantitative.ts';
import {collectBinarySchedules,dueOnHabitDay} from './schedule.ts';

function habitState(base: Entity[], pending: Operation[]) {
  const deleted=new Set(base.flatMap(e=>e.kind==='tombstone'?[e.value.entityId]:e.kind==='habit'&&e.value.deletedAt?[e.value.habitId]:[]));
  for(const op of pending) if(op.command.type==='habit.delete') deleted.add(op.command.habitId);
  const habits = new Map(base.filter(e=>e.kind==='habit').map(e=>[e.value.habitId,e.value]));
  const canonicalDays = base.filter(e=>e.kind==='habitDay').map(e=>e.value);
  const deletedDays=new Set(canonicalDays.filter(d=>deleted.has(d.habitId)).map(d=>d.habitDayId));
  const days = new Map(canonicalDays.filter(d=>!deleted.has(d.habitId)).map(d=>[d.habitId+':'+d.dayKey,{...d,undos:new Set(d.knownUndoIds),marks:[] as string[][],localUndo:false}]));
  for (const op of pending) {
    const c = op.command;
    if('habitId' in c&&deleted.has(c.habitId)) continue;
    if(c.type==='habit.create') habits.set(c.habitId,{
      habitId:c.habitId,title:c.title.normalize('NFC').trim(),scheduleKind:c.scheduleKind,
      ...(c.habitType==='quantitative'?{habitType:'quantitative',unit:c.unit}:{habitType:'binary'}),
      startDayKey:c.startDayKey,creationTimeContext:c.timeContext,iconKey:c.iconKey,colorToken:c.colorToken,
      sortOrder:c.sortOrder,reminderTimes:c.reminderTimes??[],createdAt:op.occurredAt,updatedAt:op.occurredAt,deletedAt:null,revision:'0',
    });
    if(c.type==='habit.patchMetadata') {
      const habit = habits.get(c.habitId);
      if(habit) habits.set(c.habitId,{...habit,...c.patch});
    }
    if(c.type==='habit.mark'||c.type==='habit.unmark') {
      const key=c.habitId+':'+c.dayKey;
      const state=days.get(key)??{habitDayId:key,habitId:c.habitId,dayKey:c.dayKey,done:false,knownUndoIds:[],revision:'0',undos:new Set<string>(),marks:[] as string[][],localUndo:false};
      if(c.type==='habit.unmark') {state.undos.add(op.operationId);state.localUndo=true;}
      else state.marks.push(c.observedUndoIds);
      days.set(key,state);
    }
  }
  const quantities=projectQuantities(base,pending);
  for(const [key,{habitId,dayKey}] of quantities.days) {
    if(deleted.has(habitId)||days.has(key)) continue;
    days.set(key,{habitDayId:key,habitId,dayKey,done:false,knownUndoIds:[],revision:'0',undos:new Set<string>(),marks:[],localUndo:false});
  }
  const done = new Map([...days].map(([key,s])=>[key,habits.get(s.habitId)?.habitType==='quantitative'
    ?quantities.done(s.habitId,s.dayKey):(!s.localUndo&&s.done)||s.marks.some(m=>[...s.undos].every(id=>m.includes(id)))]));
  return {deleted,habits,deletedDays,days,done,quantities,schedules:collectBinarySchedules(base,pending)};
}

export function projectHabitReminders(base:Entity[],pending:Operation[]) {
  const {deleted,habits,days,done,schedules}=habitState(base,pending);
  const reminders=[...habits.values()].flatMap(({habitId,title,startDayKey,sortOrder,deletedAt,reminderTimes,habitType})=>
    !deleted.has(habitId)&&!deletedAt&&reminderTimes?.length?[{habitId,title,startDayKey,sortOrder,reminderTimes,
      ...(habitType==='quantitative'?{quantitative:true as const}:{}),
      ...(schedules.has(habitId)?{scheduleVersions:schedules.get(habitId)!}:{})}]:[]);
  const activeIds=new Set(reminders.map(habit=>habit.habitId));
  const completions=[...days].flatMap(([key,{habitId,dayKey}])=>activeIds.has(habitId)&&done.get(key)?[{habitId,dayKey}]:[]);
  return {habits:reminders,completions};
}

export function project(base: Entity[], pending: Operation[], day: string, includeNotStarted=false) {
  return projectHabitState(base,pending,day,includeNotStarted).view;
}

export function projectHabitState(base: Entity[], pending: Operation[], day: string, includeNotStarted=false) {
  const {deleted,habits,deletedDays,days,done,quantities,schedules}=habitState(base,pending);
  let totalXp=0;
  const activeHabitXp=new Map<string,number>(),denied=new Set<string>(),recorded=new Map<string,Set<string>>();
  for(const entity of base) {
    if(entity.kind==='xpGrant'&&entity.value.active) {
      const grant=entity.value;
      if(grant.module==='habits') {
        if(deletedDays.has(grant.habitDayId)) continue;
        activeHabitXp.set(grant.habitDayId,grant.amount);
      }
      totalXp+=grant.amount;
    }
    if(entity.kind==='xpDecision'&&entity.value.habitDayId&&entity.value.outcome==='limit_reached') denied.add(entity.value.habitDayId);
  }
  const registered=new Map<string,Set<string>>();
  const record=(into:Map<string,Set<string>>,habitId:string,dayKey:string)=>{
    const dates=into.get(habitId)??new Set<string>();
    dates.add(dayKey);
    into.set(habitId,dates);
  };
  for(const [key,state] of days) {
    const fulfilled=done.get(key),versions=schedules.get(state.habitId),due=dueOnHabitDay(versions,state.dayKey);
    totalXp+=(fulfilled&&due&&!denied.has(state.habitDayId)?10:0)-(activeHabitXp.get(state.habitDayId)??0);
    const habit=habits.get(state.habitId);
    if(fulfilled&&habit&&state.dayKey>=habit.startDayKey) {
      if(due) record(recorded,state.habitId,state.dayKey);
      if(versions) record(registered,state.habitId,state.dayKey);
    }
  }
  const active=[...habits.values()].filter(habit=>!deleted.has(habit.habitId)&&!habit.deletedAt);
  for(const {habitId,dayKey} of quantities.days.values()) {
    const habit=habits.get(habitId);
    if(!habit||dayKey<habit.startDayKey) continue;
    record(registered,habitId,dayKey);
  }
  const view={habits:active.filter(h=>includeNotStarted||h.startDayKey<=day&&dueOnHabitDay(schedules.get(h.habitId),day))
    .sort((a,b)=>a.sortOrder-b.sortOrder||a.habitId.localeCompare(b.habitId))
    .map(h=>({habitId:h.habitId,title:h.title,done:done.get(h.habitId+':'+day)??false,
      ...(h.habitType==='quantitative'?{quantitative:quantities.summary(h.habitId,day<h.startDayKey?h.startDayKey:day,h.unit)}:{})})),totalXp};
  return {view,schedules,history:active.map(({habitId,startDayKey,habitType})=>{
    const versions=schedules.get(habitId);
    return {habitId,startDayKey,days:recorded.get(habitId)??new Set<string>(),
      ...(habitType==='quantitative'||versions?{registeredDays:registered.get(habitId)??new Set<string>()}:{}),
      ...(versions?{isDue:(dayKey:string)=>dueOnHabitDay(versions,dayKey)}:{})};
  })};
}
