import type { Entity, Operation } from '../../../core/sync/protocol.ts';
import {typeCorrections} from './correction.ts';
import {projectQuantities} from './quantitative.ts';
import {collectBinarySchedules,dueInDailySeries,dueOnHabitDay,weekStart,weeklyQuotaOn} from './schedule.ts';
import {getDayKey} from '../../gamification/domain/day-key.ts';

type DayState=Extract<Entity,{kind:'habitDay'}>['value']&{undos:Set<string>;marks:string[][];localUndo:boolean;resisted:boolean};
function emptyDay(habitId:string,dayKey:string):DayState {
  return {habitDayId:habitId+':'+dayKey,habitId,dayKey,done:false,knownUndoIds:[],revision:'0',undos:new Set(),marks:[],localUndo:false,resisted:false};
}

function habitState(base: Entity[], pending: Operation[]) {
  const deleted=new Set(base.flatMap(e=>e.kind==='tombstone'?[e.value.entityId]:e.kind==='habit'&&e.value.deletedAt?[e.value.habitId]:[]));
  for(const op of pending) if(op.command.type==='habit.delete') deleted.add(op.command.habitId);
  const habits = new Map(base.filter(e=>e.kind==='habit').map(e=>[e.value.habitId,e.value]));
  const canonicalDays = base.filter(e=>e.kind==='habitDay').map(e=>e.value);
  const deletedDays=new Set(canonicalDays.filter(d=>deleted.has(d.habitId)).map(d=>d.habitDayId));
  const days = new Map<string,DayState>(canonicalDays.filter(d=>!deleted.has(d.habitId)).map(d=>[d.habitId+':'+d.dayKey,{...d,undos:new Set(d.knownUndoIds),marks:[] as string[][],localUndo:false,resisted:false}]));
  const restarted=new Set<string>(),touched=new Set<string>(),corrections=typeCorrections(base,pending);
  for (const op of pending) {
    const c = op.command;
    if('habitId' in c&&deleted.has(c.habitId)) continue;
    if('habitId' in c&&'dayKey' in c) touched.add(c.habitId+':'+c.dayKey);
    if(c.type==='habit.create') habits.set(c.habitId,{
      habitId:c.habitId,title:c.title.normalize('NFC').trim(),scheduleKind:c.scheduleKind,
      ...(c.habitType==='quantitative'?{habitType:'quantitative',unit:c.unit}:{habitType:c.habitType}),
      startDayKey:c.startDayKey,creationTimeContext:c.timeContext,iconKey:c.iconKey,colorToken:c.colorToken,
      sortOrder:c.sortOrder,reminderTimes:c.reminderTimes??[],createdAt:op.occurredAt,updatedAt:op.occurredAt,deletedAt:null,revision:'0',
    });
    if(c.type==='habit.patchMetadata') {
      const habit = habits.get(c.habitId);
      if(habit) {
        // Q134/Q301: an offline reactivation starts its series on the presentation day until the server dates it.
        const {archivedAt,...patch}=c.patch,next={...habit,...patch};
        if(archivedAt===null&&next.archivedAt!==undefined) {
          next.previousArchivedAt=next.archivedAt;
          delete next.archivedAt;restarted.add(c.habitId);
        }
        else if(typeof archivedAt==='string'&&next.archivedAt===undefined) {next.archivedAt=archivedAt;delete next.previousArchivedAt;restarted.delete(c.habitId);}
        habits.set(c.habitId,next);
      }
    }
    if(c.type==='habit.correctType') {
      // Q323: like a reactivation, the series of the new type starts on the presentation day until the server dates it.
      const habit=habits.get(c.habitId),correction=corrections.pending.get(c.habitId);
      if(habit&&correction) {
        const {title,iconKey,colorToken,sortOrder,reminderTimes,creationTimeContext,createdAt,updatedAt,deletedAt,revision,archivedAt,previousArchivedAt}=habit;
        habits.set(c.habitId,{habitId:c.habitId,title,iconKey,colorToken,sortOrder,creationTimeContext,createdAt,updatedAt,deletedAt,revision,
          ...(reminderTimes?{reminderTimes}:{}),...(archivedAt!==undefined?{archivedAt}:{}),...(previousArchivedAt!==undefined?{previousArchivedAt}:{}),
          scheduleKind:c.scheduleKind,...(c.habitType==='quantitative'?{habitType:'quantitative',unit:c.unit}:{habitType:c.habitType}),
          startDayKey:correction.startDayKey});
        restarted.add(c.habitId);
      }
    }
    if(c.type==='habit.recordNegative') {
      // Q133: the last action prevails. A relapse keeps the XP of an earlier `resisted`, still pending or already granted.
      const key=c.habitId+':'+c.dayKey,state=days.get(key)??emptyDay(c.habitId,c.dayKey);
      state.status=c.status;
      if(c.status==='resisted') state.resisted=true;
      days.set(key,state);
    }
    if(c.type==='habit.mark'||c.type==='habit.unmark') {
      const key=c.habitId+':'+c.dayKey;
      const state=days.get(key)??emptyDay(c.habitId,c.dayKey);
      if(c.type==='habit.unmark') {state.undos.add(op.operationId);state.localUndo=true;}
      else state.marks.push(c.observedUndoIds);
      days.set(key,state);
    }
  }
  const quantities=projectQuantities(base,pending,corrections);
  for(const [key,{habitId,dayKey}] of quantities.days) {
    if(deleted.has(habitId)||days.has(key)) continue;
    days.set(key,emptyDay(habitId,dayKey));
  }
  const done = new Map([...days].map(([key,s])=>[key,habits.get(s.habitId)?.habitType==='quantitative'
    ?quantities.done(s.habitId,s.dayKey):habits.get(s.habitId)?.habitType==='negative'?s.status==='resisted':(!s.localUndo&&s.done)||s.marks.some(m=>[...s.undos].every(id=>m.includes(id)))]));
  const profile=base.find(entity=>entity.kind==='profile'),context=profile?.kind==='profile'?profile.value.timeContext:null;
  /** Q134: the logical day an archived habit stopped; its series freezes from it. */
  const logicalDayOf=(at:string|undefined)=>at&&context?getDayKey(new Date(at),context.timezone,context.dayStartHour):undefined;
  const archivedFrom=(habitId:string)=>logicalDayOf(habits.get(habitId)?.archivedAt);
  const previousArchivedFrom=(habitId:string)=>logicalDayOf(habits.get(habitId)?.previousArchivedAt);
  return {deleted,habits,deletedDays,days,done,quantities,schedules:collectBinarySchedules(base,pending,corrections),restarted,corrected:corrections.pending,archivedFrom,previousArchivedFrom,
    /** The server already decided this day and nothing pending changes it: its XP is exactly the grant, if any. */
    settled:(key:string)=>!touched.has(key)&&days.get(key)?.revision!=='0'};
}

export function projectHabitReminders(base:Entity[],pending:Operation[]) {
  const {deleted,habits,days,done,schedules}=habitState(base,pending);
  // Q134: an archived habit has its reminders cancelled.
  const reminders=[...habits.values()].flatMap(({habitId,title,startDayKey,sortOrder,deletedAt,reminderTimes,habitType,archivedAt})=>
    !deleted.has(habitId)&&!deletedAt&&archivedAt===undefined&&reminderTimes?.length?[{habitId,title,startDayKey,sortOrder,reminderTimes,
      ...(habitType==='quantitative'?{quantitative:true as const}:habitType==='negative'?{negative:true as const}:{}),
      ...(schedules.has(habitId)?{scheduleVersions:schedules.get(habitId)!}:{})}]:[]);
  // REQ-BRF-006: the morning briefing counts every active habit, with reminder times or not.
  const active=[...habits.values()].flatMap(({habitId,startDayKey,deletedAt,archivedAt})=>!deleted.has(habitId)&&!deletedAt&&archivedAt===undefined?
    [{habitId,startDayKey,...(schedules.has(habitId)?{scheduleVersions:schedules.get(habitId)!}:{})}]:[]);
  const activeIds=new Set(active.map(habit=>habit.habitId)),withTimes=new Set(reminders.map(habit=>habit.habitId));
  // Q313: any explicit record of a negative habit, relapse included, silences its day.
  const recorded=[...days].flatMap(([key,{habitId,dayKey,status}])=>activeIds.has(habitId)&&(done.get(key)||status!==undefined)?[{habitId,dayKey}]:[]);
  return {habits:reminders,completions:recorded.filter(completion=>withTimes.has(completion.habitId)),briefing:{habits:active,completions:recorded}};
}

export function project(base: Entity[], pending: Operation[], day: string, includeNotStarted=false) {
  return projectHabitState(base,pending,day,includeNotStarted).view;
}

export function projectHabitState(base: Entity[], pending: Operation[], day: string, includeNotStarted=false) {
  const {deleted,habits,deletedDays,days,done,quantities,schedules,restarted,corrected,archivedFrom,previousArchivedFrom,settled}=habitState(base,pending);
  const seriesStart=(habitId:string)=>habits.get(habitId)?.seriesStartDayKey??(restarted.has(habitId)?day:undefined);
  const typeStart=(habitId:string)=>corrected.has(habitId)?day:habits.get(habitId)?.typeStartDayKey;
  let totalXp=0;
  const activeHabitXp=new Map<string,number>(),denied=new Set<string>(),granted=new Set<string>(),recorded=new Map<string,Set<string>>();
  const xpByDay=new Map<string,number>(),addXp=(dayKey:string,amount:number)=>{if(amount) xpByDay.set(dayKey,(xpByDay.get(dayKey)??0)+amount);};
  for(const entity of base) {
    if(entity.kind==='xpGrant'&&entity.value.active) {
      const grant=entity.value;
      if(grant.module==='habits') {
        if(deletedDays.has(grant.habitDayId)) continue;
        activeHabitXp.set(grant.habitDayId,grant.amount);
      }
      totalXp+=grant.amount;addXp(grant.dayKey,grant.amount);
    }
    if(entity.kind==='xpDecision'&&entity.value.habitDayId&&entity.value.outcome==='limit_reached') denied.add(entity.value.habitDayId);
    if(entity.kind==='xpDecision'&&entity.value.habitDayId&&entity.value.outcome==='granted') granted.add(entity.value.habitDayId);
  }
  // Q280/Q284: a weekly quota holds N slots. A granted slot stays reserved after an undo; offline, the remaining slots
  // follow the local order of the first marks until the server decides by acceptance order.
  const markOrder=new Map<string,number>();
  pending.forEach(({command},index)=>{if(command.type==='habit.mark'&&!markOrder.has(command.habitId+':'+command.dayKey)) markOrder.set(command.habitId+':'+command.dayKey,index);});
  const slotted=new Set<string>(),weeks=new Map<string,{quota:number;reserved:number;candidates:string[]}>();
  for(const [key,state] of days) {
    const quota=weeklyQuotaOn(schedules.get(state.habitId),state.dayKey);
    if(!quota) continue;
    const week=state.habitId+':'+weekStart(state.dayKey),entry=weeks.get(week)??{quota,reserved:0,candidates:[]};
    if(granted.has(state.habitDayId)) entry.reserved++;
    else if(done.get(key)&&!denied.has(state.habitDayId)) entry.candidates.push(key);
    weeks.set(week,entry);
  }
  for(const {quota,reserved,candidates} of weeks.values()) {
    const order=(key:string)=>markOrder.get(key)??-1;
    candidates.sort((a,b)=>order(a)-order(b)||a.localeCompare(b)).slice(0,Math.max(0,quota-reserved)).forEach(key=>slotted.add(key));
  }
  const registered=new Map<string,Set<string>>(),weekly=new Map<string,Set<string>>(),fulfilledDays=new Map<string,Set<string>>(),relapses=new Map<string,Set<string>>();
  const record=(into:Map<string,Set<string>>,habitId:string,dayKey:string)=>{
    const dates=into.get(habitId)??new Set<string>();
    dates.add(dayKey);
    into.set(habitId,dates);
  };
  for(const [key,state] of days) {
    const fulfilled=done.get(key),versions=schedules.get(state.habitId),due=dueOnHabitDay(versions,state.dayKey);
    const slot=!weeklyQuotaOn(versions,state.dayKey)||granted.has(state.habitDayId)||slotted.has(key);
    const earned=fulfilled||state.resisted||state.status!==undefined&&activeHabitXp.has(state.habitDayId);
    const delta=settled(key)?0:(earned&&due&&slot&&!denied.has(state.habitDayId)?10:0)-(activeHabitXp.get(state.habitDayId)??0);
    totalXp+=delta;addXp(state.dayKey,delta);
    const habit=habits.get(state.habitId);
    if(fulfilled&&habit&&state.dayKey>=habit.startDayKey) {
      if(dueInDailySeries(versions,state.dayKey)) record(recorded,state.habitId,state.dayKey);
      if(weeklyQuotaOn(versions,state.dayKey)) record(weekly,state.habitId,state.dayKey);
      record(fulfilledDays,state.habitId,state.dayKey);
      if(versions) record(registered,state.habitId,state.dayKey);
    }
    // Q319: an explicit relapse is a record of the day, though it fulfils nothing.
    if(state.status!==undefined&&habit&&state.dayKey>=habit.startDayKey) {
      record(registered,state.habitId,state.dayKey);
      if(state.status==='relapse') record(relapses,state.habitId,state.dayKey);
    }
  }
  const active=[...habits.values()].filter(habit=>!deleted.has(habit.habitId)&&!habit.deletedAt);
  for(const {habitId,dayKey} of quantities.days.values()) {
    const habit=habits.get(habitId);
    if(!habit||dayKey<habit.startDayKey) continue;
    record(registered,habitId,dayKey);
  }
  const view={habits:active.filter(h=>includeNotStarted||h.archivedAt===undefined&&h.startDayKey<=day&&dueOnHabitDay(schedules.get(h.habitId),day))
    .sort((a,b)=>a.sortOrder-b.sortOrder||a.habitId.localeCompare(b.habitId))
    .map(h=>{
      const quota=weeklyQuotaOn(schedules.get(h.habitId),day),monday=weekStart(day);
      const weekDone=quota?[...weekly.get(h.habitId)??[]].filter(dayKey=>dayKey>=monday&&dayKey<=day).length:0;
      const restart=seriesStart(h.habitId);
      return {habitId:h.habitId,title:h.title,done:done.get(h.habitId+':'+day)??false,...(h.archivedAt!==undefined?{archived:true}:{}),
        ...(restart?{seriesStartDayKey:restart}:{}),
        ...(h.habitType==='quantitative'?{quantitative:quantities.summary(h.habitId,day<h.startDayKey?h.startDayKey:day,h.unit)}:{}),
        ...(h.habitType==='negative'?{negative:{status:days.get(h.habitId+':'+day)?.status??null}}:{}),
        // earnsXp: today's fulfilment holds a slot of the week, already granted or assigned offline.
        ...(quota?{weekly:{done:weekDone,quota,earnsXp:granted.has(days.get(h.habitId+':'+day)?.habitDayId??'')||slotted.has(h.habitId+':'+day)}}:{})};
    }),totalXp};
  return {view,schedules,corrected,xpByDay,history:active.map(({habitId,startDayKey,habitType})=>{
    const versions=schedules.get(habitId),stopped=archivedFrom(habitId),restart=seriesStart(habitId),typeStartDayKey=typeStart(habitId);
    // Q134/Q301: the current series starts at a reactivation; an archived series is frozen and has no due day.
    const recordedDays=recorded.get(habitId)??new Set<string>();
    return {habitId,startDayKey,days:restart?new Set([...recordedDays].filter(dayKey=>dayKey>=restart)):recordedDays,
      fulfilled:fulfilledDays.get(habitId)??new Set<string>(),
      ...(restart?{seriesStartDayKey:restart,previousArchivedFrom:previousArchivedFrom(habitId)}:{}),...(typeStartDayKey?{typeStartDayKey}:{}),...(stopped?{frozenAt:stopped}:{}),
      ...(habitType==='negative'?{negative:{relapses:relapses.get(habitId)??new Set<string>()}}:{}),
      ...(habitType!=='binary'||versions||restart?{registeredDays:registered.get(habitId)??fulfilledDays.get(habitId)??new Set<string>()}:{}),
      ...(versions||stopped?{isDue:(dayKey:string)=>!(stopped&&dayKey>=stopped)&&dueInDailySeries(versions,dayKey)}:{}),
      ...(versions?.some(rule=>rule.schedule.scheduleKind==='times_per_week')?{weekly:{days:weekly.get(habitId)??new Set<string>(),
        quota:(dayKey:string)=>weeklyQuotaOn(versions,dayKey)}}:{})};
  })};
}
