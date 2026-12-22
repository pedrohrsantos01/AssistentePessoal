import {performanceSpan} from '../diagnostics/toggle-profile.ts';
import {performanceMark} from '../diagnostics/performance.ts';
import { sql } from 'drizzle-orm';
import {operationHash} from '../sync/operation-hash.ts';
import {retryDelay,retryAfterDelay} from '../sync/retry.ts';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { project,projectHabitReminders,projectHabitState } from '../../features/habits/domain/project.ts';
import {recordedHabits} from '../../features/habits/domain/correction.ts';
import {dueOnHabitDay,scheduleOn,weeklyQuotaOn,type HabitScheduleVersion} from '../../features/habits/domain/schedule.ts';
import { projectStreaks,shiftDayKey } from '../../features/gamification/domain/streak.ts';
import {complianceRate,habitDayState,heatmapCells,monthTotals} from '../../features/habits/domain/history.ts';
import {shouldWelcomeBack} from '../../features/briefing/welcome-back.ts';
import {getDayKey} from '../../features/gamification/domain/day-key.ts';
import {ACHIEVEMENTS,evaluateRewards,isAchievementCode,type AchievementProgress} from '../../features/gamification/achievements.ts';
import type {BriefingPlan,PlanInput} from '../notifications/types.ts';
import {briefingTimeOf} from '../../features/briefing/domain/preferences.ts';
import {SqliteNotificationSchedule} from '../notifications/storage.ts';
import {projectTasks} from '../../features/tasks/domain/project.ts';
import {presentTasks,TASK_LIST_POLICY,type TaskPresentation} from '../../features/tasks/domain/present.ts';
import {searchQuery,searchRow,searchSource,searchText,type SearchHit} from '../../features/tasks/domain/search-index.ts';
import {projectTags,type ProjectedTag} from '../../features/tasks/domain/tags.ts';
import type {ProjectedSeries,ProjectedTask} from '../../features/tasks/domain/project.ts';
import { entityKey } from '../sync/protocol.ts';
import {calendarChoices,type CalendarChoice} from '../../features/agenda/domain/calendars.ts';
import {withLocalEvents} from '../../features/agenda/domain/local-events.ts';
import type { CalendarAccount, CalendarEvent, Command, Entity, Operation, PushResult, Receipt, Pull } from '../sync/protocol.ts';

const TITLE_ORDER=new Intl.Collator('pt-BR');
export type LocalDatabase = BaseSQLiteDatabase<'sync', unknown>;
type Payload = {payload:string};
type Pending = {envelope:string;status:string};
export type Correction={operationId:string;replacementId:string;command?:Command;occurredAt?:string};
export type RecoveryResolution={kind:'discarded'}|{kind:'corrected';replacementOperationId:string};
export type IdentityEvidence={reason:'missing_proof'|'content_mismatch'|'operation'|'sequence';localOperationHash:string;
  originalOperationId?:string;originalOperationHash?:string;originalReceipt?:Receipt;conflictReceipt?:Receipt};
type RecoveryError={identity?:IdentityEvidence;code:string;fields:{path:string;code:string}[];dependencyIds:string[];resolution?:RecoveryResolution};
export type RecoveryItem={operation:Operation;source:'server'|'local';error:Omit<RecoveryError,'resolution'>;resolution:RecoveryResolution|null};
export type DecoratedHabit = ReturnType<typeof project>['habits'][number] & {
  iconKey?: string | null;
  colorToken?: string | null;
  sortOrder?: number;
  reminderTimes?: readonly string[];
  targetProposal?:{targetAmount:string;replaceable:boolean};
  schedule?:import('../sync/protocol.ts').HabitSchedule;
  nextSchedule?:HabitScheduleVersion;
  scheduleProposal?:{schedule:import('../sync/protocol.ts').HabitSchedule;replaceable:boolean};
  limitReached: boolean;
  /** Q130/Q324: the habit already has a record, so its type and unit are fixed. */
  typeLocked: boolean;
};
export type AccountPresentation = Omit<ReturnType<typeof project>, 'habits'> & {
  pendingCount: number;
  rejectedCount: number;
  profile: Extract<Entity,{kind:'profile'}>['value'];
  step: 'time_context' | 'first_habit' | 'complete';
  todayXp: number;
  streaks: ReturnType<typeof projectStreaks>;
  showWelcomeBack: boolean;
  achievements: AchievementProgress[];
  milestones: {id:string;amount:number}[];
  habits: DecoratedHabit[];
  managementHabits: DecoratedHabit[];
  blockedCount: number;
  tasks: TaskPresentation;
  /** Every visible task (subtasks included) and the active tags, for the edit and tag screens (issue 04). */
  taskDetails: {tasks:ProjectedTask[];tags:ProjectedTag[];series:ProjectedSeries[];
    /** Issue 08: successors withdrawn by an undo (Q195), for the redo, and done occurrences whose undo is refused (REQ-TAR-005b). */
    withdrawn:ProjectedTask[];undoBlocked:ReadonlySet<string>};
};
const NO_HIDDEN_TASKS:ReadonlySet<string>=new Set();
/** G267/Q347: an operation confirmed longer ago than this becomes a minimal record (id + hash). */
export const CONFIRMED_RETENTION_MS=90*24*60*60*1000;
/** The scope Google gives to create events in the person's own calendars (REQ-AGD-002a). */
const EVENT_SCOPE='https://www.googleapis.com/auth/calendar.events.owned';
/** Compaction never touches more than this many operations in one transaction. */
export const COMPACTION_BATCH=500;
type OperationStatus='pending'|'in_flight'|'retry_wait'|'deferred'|'acknowledged'|'rejected'|'blocked_local';
export type OperationState={operation:Operation;status:OperationStatus;resolution:RecoveryResolution|null};
function isQuantitativeContribution(command:Command) {
  return command.type==='habit.addContribution'||command.type==='habit.revertContribution';
}
function updatesRewards(command:Command) {
  return command.type==='habit.mark'||command.type==='habit.recordNegative'||command.type==='task.complete'||isQuantitativeContribution(command);
}
function confirmedProtections(base:readonly Entity[]) {
  return new Set(base.flatMap(entity=>entity.kind==='streakProtection'&&entity.value.releasedAt===null?[entity.value.dayKey]:[]));
}
/** Entities an intent refers to (issue 04): a subtask needs its parent, a tagged task its tags. */
function references(command:Command):string[] {
  const refs:string[]=[];
  if('habitId' in command) refs.push('habit:'+command.habitId);
  if(command.type==='habit.revertContribution') refs.push('contribution:'+command.contributionId);
  if('taskId' in command) refs.push('task:'+command.taskId);
  if('tagId' in command) refs.push('tag:'+command.tagId);
  if(command.type==='task.create'&&command.parentId!==null) refs.push('task:'+command.parentId);
  if(command.type==='series.end') refs.push('series:'+command.seriesId);
  const tagIds=command.type==='task.create'?command.tagIds:command.type==='task.patch'?command.patch.tagIds??[]:[];
  for(const tag of tagIds) refs.push('tag:'+tag);
  return refs;
}
/** Entities an intent creates or changes; issue 07 adds the series and the successor ids generated on the client (Q194). */
function owners(command:Command):string[] {
  if(command.type==='habit.proposeRule') return [];
  const own='habitId' in command?['habit:'+command.habitId]:'taskId' in command?['task:'+command.taskId]:'tagId' in command?['tag:'+command.tagId]:[];
  if(command.type==='habit.addContribution') own.push('contribution:'+command.contributionId);
  if(command.type==='task.create'&&command.series) own.push('series:'+command.series.seriesId);
  if(command.type==='series.split'||command.type==='series.end') own.push('series:'+command.seriesId);
  if((command.type==='task.complete'||command.type==='task.skipOccurrence'||command.type==='task.patch')&&command.successorTaskId)
    own.push('task:'+command.successorTaskId,...(command.successorSubtaskIds??[]).map(id=>'task:'+id));
  return own;
}
function zoneOf(base:readonly Entity[]):string {
  const profile=base.find(entity=>entity.kind==='profile');
  return profile?.kind==='profile'?profile.value.timeContext.timezone:'UTC';
}
function changesStreakActivity(command:Command) {
  return command.type==='habit.mark'||command.type==='habit.unmark'||command.type==='habit.recordNegative'||command.type==='habit.delete'||
    isQuantitativeContribution(command)||
    command.type==='task.complete'||command.type==='task.uncomplete'||command.type==='task.delete'||
    command.type==='task.patch'&&command.patch.status!==undefined;
}
export class AccountStore {
  readonly notificationSchedule:SqliteNotificationSchedule;
  constructor(private db:LocalDatabase,readonly accountId:string,readonly deviceId:string,private shutdown:()=>void,private guard:(write?:boolean)=>void=()=>{}) {
    this.guard();
    this.notificationSchedule=new SqliteNotificationSchedule(db,accountId,()=>this.guard());
    db.transaction(tx=>{
      const owner=tx.get<{account_id:string}>(sql`select account_id from account_storage`);
      if(owner&&owner.account_id!==accountId) throw new Error('account_store_mismatch');
      tx.run(sql`insert into account_storage(account_id) values(${accountId}) on conflict do nothing`);
      tx.run(sql`insert into sync_state(account_id,next_sequence,onboarding_step) values(${accountId},1,'time_context') on conflict do nothing`);
      tx.run(sql`update sync_mutations set status=case when attempts>=10 then 'blocked_local' else 'retry_wait' end,
        error=case when attempts>=10 then ${JSON.stringify({code:'retry_exhausted'})} else error end
        where account_id=${accountId} and status='in_flight'`);
      this.compacts=Boolean(tx.get(sql`select name from sqlite_master where type='table' and name='sync_compacted_operations'`));
      // A receipt already proven against its intent (migration 0012) is not hashed again. Only results written by a previous
      // client, and the receipts that blocked identities still refer to, are recognized again (spec/13 §22, recorte 1).
      const history=tx.all<Payload>(this.compacts?sql`select result as payload from sync_mutations where account_id=${accountId}
        and status in ('acknowledged','rejected') and result is not null and json_extract(error,'$.resolution') is null
        and (operation_hash is null or operation_id in (select json_extract(error,'$.identity.originalOperationId') from sync_mutations
        where account_id=${accountId} and status='blocked_local' and json_extract(error,'$.identity.originalOperationId') is not null))`
        :sql`select result as payload from sync_mutations where account_id=${accountId}
        and status in ('acknowledged','rejected') and result is not null and json_extract(error,'$.resolution') is null`);
      for(const row of history) this.recognize(tx,JSON.parse(row.payload) as Receipt);
      if(this.compacts) this.compactBatch(tx,Date.now());
      // The search index exists from local migration 0002 on; an older schema (migration tests) has no index to keep.
      this.searchIndexed=Boolean(tx.get(sql`select name from sqlite_master where type='table' and name='task_search_documents'`));
      this.tracksAchievements=Boolean(tx.get(sql`select name from sqlite_master where type='table' and name='local_pending_achievements'`));
      this.rebuild(tx);
    });
  }
  private listeners=new Set<()=>void>();
  private searchIndexed=false;
  private tracksAchievements=false;
  /** Migration 0012: proven hashes, confirmation instants and compacted operations; an older schema (migration tests) has none. */
  private compacts=false;
  private activeTransaction:LocalDatabase|null=null;
  private mutationRevision=0;
  private cachedPresentation:{day:string;civil:string;hidden:ReadonlySet<string>;revision:number;value:AccountPresentation}|null=null;
  private cachedReminders:{revision:number;value:ReturnType<typeof projectHabitReminders>}|null=null;
  private cachedProfile:{revision:number;value:Extract<Entity,{kind:'profile'}>['value']}|null=null;
  private cachedStates:{revision:number;value:OperationState[]}|null=null;
  private cachedRecovery:{revision:number;value:RecoveryItem[]}|null=null;
  /** Parsed envelopes by operation id; an envelope is parsed again only when its text changes. */
  private parsedOperations=new Map<string,{envelope:string;operation:Operation}>();
  subscribe(listener:()=>void) {this.guard();this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};}
  private transaction<T>(work:(tx:LocalDatabase)=>T,publishes:(result:T)=>boolean=()=>true):T {
    // Internal commands join the outer transaction. Expo must never start a second BEGIN.
    if(this.activeTransaction) return work(this.activeTransaction);
    let committed=false;
    try {const result=performanceSpan('store.transaction',()=>this.db.transaction(tx=>{this.activeTransaction=tx;return work(tx);}));committed=publishes(result);if(committed) performanceMark('store.committed');return result;}
    finally {this.activeTransaction=null;if(committed) {this.mutationRevision++;this.cachedPresentation=null;for(const listener of this.listeners) {
      // Presentation failures cannot turn a committed intent into an apparent storage failure.
      try {listener();} catch { /* The failing presentation owns its error boundary. */ }
    }}}
  }
  private batching=false;
  enqueueBatch(intents:{command:Command;operationId:string;occurredAt:string}[]):Operation[] {
    this.guard(true);
    // One local transaction; the projection is rebuilt once at the end instead of after each intent (edge case 6).
    return this.transaction(tx=>{
      const outer=this.batching;this.batching=true;
      try {
        const operations=intents.map(intent=>this.enqueue(intent.command,intent.operationId,intent.occurredAt));
        if(!outer) this.rebuild(tx,intents.filter(intent=>updatesRewards(intent.command)).at(-1)?.occurredAt);
        return operations;
      }
      finally {this.batching=outer;}
    });
  }
  seedProfile(profile:Extract<Entity,{kind:'profile'}>['value']) {
    this.guard();if(profile.accountId!==this.accountId) throw new Error('account_store_mismatch');
    this.transaction(tx=>this.incorporate(tx,{kind:'profile',value:profile}));
  }
  /** Spec/12 (Q181, Q335): the live Google connection of the account, without secrets; null when there is none. */
  calendarConnection():{email:string;status:CalendarAccount['status']}|null {
    this.guard();
    const account=this.liveCalendarAccount();
    return account?{email:account.email,status:account.status}:null;
  }
  /** REQ-AGD-002a: whether the live connection can create events; without it an event waits for the person's permission. */
  calendarWritable():boolean {
    this.guard();
    const account=this.liveCalendarAccount();
    return account!==null&&account.status!=='disconnected'&&account.scopes.includes(EVENT_SCOPE);
  }
  private liveCalendarAccount():CalendarAccount|null {
    for(const row of this.db.all<Payload>(sql`select payload from canonical_entities where account_id=${this.accountId} and kind='calendarAccount'`)) {
      const entity=JSON.parse(row.payload) as Entity;
      if(entity.kind==='calendarAccount'&&entity.value.deletedAt===null) return entity.value;
    }
    return null;
  }
  /** REQ-AGD-017a (Q143): the event cache, without removals, and the events created here that wait for the server (Q194). */
  calendarEvents():CalendarEvent[] {
    this.guard();
    const intents=this.db.all<{envelope:string;status:OperationStatus;error:string|null}>(sql`select envelope,status,error from sync_mutations where account_id=${this.accountId}
      and status!='acknowledged' and json_extract(envelope,'$.command.type') in ('event.create','event.retry','event.discard') and json_extract(error,'$.resolution') is null order by client_sequence`)
      .map(row=>({operation:JSON.parse(row.envelope) as Operation,
        refused:row.status==='rejected'||row.status==='blocked_local'&&(JSON.parse(row.error??'{}') as Partial<RecoveryError>).code!=='retry_exhausted'}));
    return withLocalEvents(this.db.all<Payload>(intents.length?sql`select payload from canonical_entities where account_id=${this.accountId} and kind='calendarEvent'`
      :sql`select payload from canonical_entities where account_id=${this.accountId} and kind='calendarEvent' and json_extract(payload,'$.value.deletedAt') is null`)
      .flatMap(row=>{const entity=JSON.parse(row.payload) as Entity;return entity.kind==='calendarEvent'?[entity.value]:[];}),intents);
  }
  /**
   * G279 (issue 04): an event has no inverse on the server, so its creation waits in the queue until `until`. The row is
   * durable: the event is not lost if the app closes, and it is shown at once.
   */
  enqueueHeld(command:Extract<Command,{type:'event.create'}>,operationId:string,occurredAt:string,until:number):Operation {
    this.guard(true);
    return this.transaction(tx=>{
      const operation=this.enqueue(command,operationId,occurredAt);
      tx.run(sql`update sync_mutations set next_attempt_at=${new Date(until).toISOString()} where account_id=${this.accountId} and operation_id=${operationId}`);
      return operation;
    });
  }
  private heldEvent(db:LocalDatabase,calendarEventId:string) {
    return db.get<{operation_id:string}>(sql`select operation_id from sync_mutations where account_id=${this.accountId} and status='pending' and attempts=0
      and next_attempt_at is not null and json_extract(envelope,'$.command.type')='event.create' and json_extract(envelope,'$.command.calendarEventId')=${calendarEventId}`)?.operation_id??null;
  }
  /** Keeps a creation still on this device until another instant; false when it already left. */
  holdEvent(calendarEventId:string,until:number):boolean {
    this.guard(true);
    return this.transaction(tx=>{
      const id=this.heldEvent(tx,calendarEventId);
      if(id) tx.run(sql`update sync_mutations set next_attempt_at=${new Date(until).toISOString()} where account_id=${this.accountId} and operation_id=${id}`);
      return id!==null;
    },held=>held);
  }
  /** "Desfazer": the creation leaves the queue as if it had never been made; false when it was already sent. */
  cancelHeldEvent(calendarEventId:string):boolean {
    this.guard(true);
    return this.transaction(tx=>{
      const id=this.heldEvent(tx,calendarEventId);
      if(!id) return false;
      tx.run(sql`delete from sync_mutations where account_id=${this.accountId} and operation_id=${id}`);
      this.rebuild(tx);return true;
    },cancelled=>cancelled);
  }
  /** When the next held creation may go, for the app to ask for a synchronization then; null without one waiting. */
  nextHeldEvent(now:number):number|null {
    this.guard();
    const next=this.db.get<{at:string|null}>(sql`select min(next_attempt_at) as at from sync_mutations where account_id=${this.accountId} and status='pending' and attempts=0
      and next_attempt_at>${new Date(now).toISOString()} and json_extract(envelope,'$.command.type')='event.create'`)?.at;
    return next?Date.parse(next):null;
  }
  /** REQ-AGD-006 (Q143, Q337): the calendars of the live connection with this device's pending selections. */
  calendarChoices():CalendarChoice[] {
    this.guard();
    const calendars=this.db.all<Payload>(sql`select payload from canonical_entities where account_id=${this.accountId} and kind='calendar'`)
      .flatMap(row=>{const entity=JSON.parse(row.payload) as Entity;return entity.kind==='calendar'?[entity.value]:[];});
    const pending=this.db.all<Payload>(sql`select envelope as payload from sync_mutations where account_id=${this.accountId}
      and json_extract(envelope,'$.command.type')='calendar.select' and status in ('pending','in_flight','retry_wait','deferred') order by client_sequence`)
      .map(row=>(JSON.parse(row.payload) as Operation).command);
    return calendarChoices(calendars,this.liveCalendarAccount()?.calendarAccountId??null,pending);
  }
  /** REQ-IA-013 / Q185: the instant of a revocation of the AI consent not yet confirmed by the server; null when there is none. */
  aiConsentRevocation():string|null {
    this.guard();
    return this.db.get<{revoked_at:string}>(sql`select revoked_at from assistant_consent_revocation where account_id=${this.accountId}`)?.revoked_at??null;
  }
  /** Revoking offline is valid on this device at once (spec/06 §8); `null` forgets it once the server answered. */
  setAiConsentRevocation(revokedAt:string|null) {
    this.guard(true);
    this.transaction(tx=>{
      if(revokedAt===null) tx.run(sql`delete from assistant_consent_revocation where account_id=${this.accountId}`);
      else tx.run(sql`insert into assistant_consent_revocation(account_id,revoked_at) values(${this.accountId},${revokedAt})
        on conflict(account_id) do update set revoked_at=${revokedAt}`);
    });
  }
  /** REQ-IA-009 / Q187: whether this account already read, here, that the voice goes to Google without a model on the device. */
  voiceOnlineNotice():boolean {
    this.guard();
    return this.db.get(sql`select 1 from voice_online_notice where account_id=${this.accountId}`)!==undefined;
  }
  rememberVoiceOnlineNotice(at:string) {
    this.guard(true);
    this.transaction(tx=>{tx.run(sql`insert into voice_online_notice(account_id,accepted_at) values(${this.accountId},${at}) on conflict do nothing`);});
  }
  profile() {
    this.guard();
    // Inside a write the cache may predate the intents already written by the same transaction.
    const cached=this.activeTransaction?null:this.cachedProfile;
    if(cached?.revision===this.mutationRevision) return cached.value;
    const value=this.profileFrom(this.pending());
    if(!this.activeTransaction) this.cachedProfile={revision:this.mutationRevision,value};
    return value;
  }
  private profileFrom(pending:readonly Operation[]) {
    const row=this.db.get<Payload>(sql`select payload from canonical_entities where account_id=${this.accountId} and kind='profile'`);
    const canonical=row?JSON.parse(row.payload) as Entity:undefined;
    if(canonical?.kind!=='profile') throw new Error('profile_not_available');
    let profile=canonical.value;
    for(const operation of pending) {
      const command=operation.command;
      if(command.type==='profile.setOnboarding') profile={...profile,timeContext:command.timeContext,onboardedAt:command.completed?(profile.onboardedAt??operation.occurredAt):profile.onboardedAt};
      if(command.type==='profile.patch') profile={...profile,...command.patch};
    }
    return profile;
  }
  onboardingStep():'time_context'|'first_habit'|'complete' {
    this.guard();
    if(this.profile().onboardedAt) return 'complete';
    return this.db.get<{onboarding_step:'time_context'|'first_habit'|'complete'}>(sql`select onboarding_step from sync_state where account_id=${this.accountId}`)!.onboarding_step;
  }
  saveTimeContext(timeContext:import('../sync/protocol.ts').TimeContext,id:string,at:string) {
    this.guard(true);
    this.transaction(tx=>{
      const completed=Boolean(this.profile().onboardedAt);
      this.enqueue({type:'profile.setOnboarding',timeContext,completed,analyticsConsent:false},id,at);
      if(!completed) tx.run(sql`update sync_state set onboarding_step='first_habit' where account_id=${this.accountId}`);
    });
  }
  finishOnboarding(habit:import('../sync/protocol.ts').CreateHabit|null,habitOperationId:string,profileOperationId:string,at:string) {
    this.guard(true);
    this.transaction(tx=>{
      if(habit) this.enqueue(habit,habitOperationId,at);
      this.enqueue({type:'profile.setOnboarding',timeContext:this.profile().timeContext,completed:true,analyticsConsent:false},profileOperationId,at);
      tx.run(sql`update sync_state set onboarding_step='complete' where account_id=${this.accountId}`);
    });
  }
  observedUndoIds(habitId:string,dayKey:string) {
    this.guard();
    const canonical=this.base().find(entity=>entity.kind==='habitDay'&&entity.value.habitId===habitId&&entity.value.dayKey===dayKey);
    const ids=canonical?.kind==='habitDay'?canonical.value.knownUndoIds:[];
    return [...new Set([...ids,...this.pending().filter(op=>op.command.type==='habit.unmark'&&op.command.habitId===habitId&&op.command.dayKey===dayKey).map(op=>op.operationId)])];
  }
  private draft:Operation|null=null;
  /**
   * Q312/Q98: a relapse inside its 5 s local undo window. Every reading of the account shows it, but nothing is stored or
   * queued until the window closes or the person leaves the app (Q320).
   */
  setDraft(command:Extract<Command,{type:'habit.recordNegative'}>|null,occurredAt='') {
    this.draft=command?{operationId:'draft',deviceId:this.deviceId,clientSequence:0,occurredAt,dependsOn:[],command}:null;
    this.mutationRevision++;this.cachedPresentation=null;
  }
  private projected(pending=this.pending()):Operation[] {return this.draft?[...pending,this.draft]:pending;}
  /** `day` is the logical day of habits and XP; `civil` the civil date of task groups (REQ-BRF-005a). */
  presentation(day:string,civil:string=day,hidden:ReadonlySet<string>=NO_HIDDEN_TASKS): AccountPresentation {
    this.guard();
    if(this.cachedPresentation&&this.cachedPresentation.day===day&&this.cachedPresentation.civil===civil&&this.cachedPresentation.revision===this.mutationRevision
      &&this.cachedPresentation.hidden===hidden) {
      return this.cachedPresentation.value;
    }
    const base=this.base(),pending=this.pending(),tasks=projectTasks(base,pending,zoneOf(base));
    const projected=this.projected(pending),habits=projectHabitState(base,projected,day,true);
    const started=new Set(habits.history.filter(habit=>habit.startDayKey<=day).map(habit=>habit.habitId));
    // Q134: an archived habit leaves the Briefing; it stays in management under Arquivados.
    const view=this.composeView({...habits.view,habits:habits.view.habits.filter(habit=>started.has(habit.habitId)&&!habit.archived&&
      dueOnHabitDay(habits.schedules.get(habit.habitId),day))},pending,tasks.xpDelta);
    // Q98: a deletion inside its 5 s local undo window is hidden from every surface without being queued.
    const visibleTasks=hidden.size?tasks.tasks.filter(task=>!hidden.has(task.taskId)&&!(task.parentId!==null&&hidden.has(task.parentId))):tasks.tasks;
    const metadata=new Map(base.flatMap(entity=>entity.kind==='habit'?[[entity.value.habitId,{iconKey:entity.value.iconKey,colorToken:entity.value.colorToken,sortOrder:entity.value.sortOrder,reminderTimes:entity.value.reminderTimes??[]}] as const]:[]));
    for(const {command} of pending) {
      if(command.type==='habit.create') metadata.set(command.habitId,{iconKey:command.iconKey,colorToken:command.colorToken,sortOrder:command.sortOrder,reminderTimes:command.reminderTimes??[]});
      if(command.type==='habit.patchMetadata') {
        const previous=metadata.get(command.habitId),patch=command.patch;
        metadata.set(command.habitId,{iconKey:patch.iconKey===undefined?previous?.iconKey??null:patch.iconKey,
          colorToken:patch.colorToken===undefined?previous?.colorToken??null:patch.colorToken,sortOrder:patch.sortOrder??previous?.sortOrder??0,
          reminderTimes:patch.reminderTimes??previous?.reminderTimes??[]});
      }
    }
    const proposals=habits.view.habits.length?this.ruleProposals():undefined,recorded=recordedHabits(base,projected);
    // Habits whose record of `day` reached the daily XP limit, found once instead of once per habit.
    const limitedDays=new Set(base.flatMap(entity=>entity.kind==='xpDecision'&&entity.value.outcome==='limit_reached'?[entity.value.habitDayId]:[]));
    const limited=new Set(limitedDays.size?base.flatMap(entity=>entity.kind==='habitDay'&&entity.value.dayKey===day&&limitedDays.has(entity.value.habitDayId)?[entity.value.habitId]:[]):[]);
    const decorate=(rows:ReturnType<typeof project>['habits'])=>rows.map(habit=>{
      const proposal=proposals?.get(habit.habitId);
      const versions=habits.schedules.get(habit.habitId),nextSchedule=versions?.filter(rule=>rule.effectiveDayKey>day).at(-1);
      return {...habit,...metadata.get(habit.habitId),typeLocked:recorded.has(habit.habitId),
        ...(proposal?.command.targetAmount?{targetProposal:{targetAmount:proposal.command.targetAmount,replaceable:proposal.replaceable}}:{}),
        ...(proposal?.command.schedule?{scheduleProposal:{schedule:proposal.command.schedule,replaceable:proposal.replaceable}}:{}),
        ...(versions?{schedule:scheduleOn(versions,day)}:{}),...(nextSchedule?{nextSchedule}:{}),
        limitReached:limited.has(habit.habitId)};
    });
    const profile=this.profile();
    const protections=confirmedProtections(base);
    const achievements=new Map<string,AchievementProgress>();
    if(this.tracksAchievements) for(const {code,day_key:pendingDay} of this.db.all<{code:string;day_key:string}>(
      sql`select code,day_key from local_pending_achievements where account_id=${this.accountId}`)) {
      if(isAchievementCode(code)) achievements.set(code,{code,day:pendingDay,pending:true});
    }
    for(const entity of base) if(entity.kind==='achievement'&&isAchievementCode(entity.value.code)) {
      const {code,dayKey}=entity.value;
      achievements.set(code,{code,day:dayKey,pending:false});
    }
    const pendingActivity=projected.filter(({command})=>changesStreakActivity(command));
    const confirmedThrough=pendingActivity.length?undefined:
      this.db.get<{streak_protections_through:string|null}>(sql`select streak_protections_through from sync_state where account_id=${this.accountId}`)?.streak_protections_through??undefined;
    const confirmedHabitHistory=pendingActivity.some(({command})=>'habitId' in command)?projectHabitState(base,[],day,true).history:habits.history;
    const confirmedTaskDays=pendingActivity.some(({command})=>'taskId' in command)?projectTasks(base,[],zoneOf(base)).recordedDays:tasks.recordedDays;
    const value={...view,profile,step:this.onboardingStep(),// The whole week is projected: a weekly quota decides today's slot from the other days (Q280/Q284).
      todayXp:(habits.xpByDay.get(day)??0)+(tasks.xpDeltaByDay.get(day)??0),
      streaks:projectStreaks(day,habits.history,tasks.recordedDays,protections,confirmedThrough),
      showWelcomeBack:shouldWelcomeBack(day,confirmedHabitHistory,confirmedTaskDays),
      achievements:[...achievements.values()].sort((a,b)=>b.day.localeCompare(a.day)||a.code.localeCompare(b.code)),
      milestones:base.flatMap(entity=>entity.kind==='xpGrant'&&entity.value.sourceType==='streak_milestone'?
        [{id:entity.value.grantId,amount:entity.value.amount}]:[]),
      habits:decorate(view.habits),managementHabits:decorate(habits.view.habits),
      blockedCount:this.recovery().filter(item=>!item.resolution).length,
      tasks:presentTasks(visibleTasks,civil,profile.timeContext.timezone,TASK_LIST_POLICY),
      taskDetails:{tasks:visibleTasks,tags:projectTags(base,pending),series:tasks.series,withdrawn:tasks.withdrawn,undoBlocked:tasks.undoBlocked}};
    this.cachedPresentation={day,civil,hidden,revision:this.mutationRevision,value};
    return value;
  }
  /** REQ-HAB-009 (Q135/Q291–Q295): heatmap, rate and the server record of one habit; null when it is not active. */
  habitDetail(habitId:string,today:string) {
    this.guard();
    const base=this.base(),state=projectHabitState(base,this.projected(),today,true);
    const history=state.history.find(habit=>habit.habitId===habitId);
    if(!history) return null;
    // Q301: the archived period and the gap before a new series are not due, as for the streak.
    const input={today,startDayKey:history.startDayKey,fulfilled:history.fulfilled,registered:history.registeredDays,versions:state.schedules.get(habitId),
      archivedFrom:history.frozenAt,seriesStartDayKey:history.seriesStartDayKey,previousArchivedFrom:history.previousArchivedFrom,typeStartDayKey:history.typeStartDayKey,negative:history.negative};
    // Q325: a record in days says nothing about the weeks of a correction the server has not evaluated yet.
    const toWeeks=state.corrected.has(habitId)&&weeklyQuotaOn(input.versions,today)>0;
    let record=0;
    for(const entity of base) if(entity.kind==='habitStreak'&&entity.value.habitId===habitId&&!toWeeks) record=entity.value.longestStreak;
    // Q299/Q302: an archived habit is read-only; after a reactivation the retroactive window starts at its new series.
    const row=state.view.habits.find(habit=>habit.habitId===habitId),archived=row?.archived??false;
    const retroFrom=row?.seriesStartDayKey&&row.seriesStartDayKey>history.startDayKey?row.seriesStartDayKey:history.startDayKey;
    return {record,archived,retroFrom,rate:complianceRate(input),cells:heatmapCells(input),months:monthTotals(input),
      lastDays:Array.from({length:7},(_,index)=>{const dayKey=shiftDayKey(today,index-6);return {dayKey,state:habitDayState(input,dayKey)};})};
  }
  /** Q293: the quantity summary of one habit on a past day, without replacing the cached presentation of today. */
  habitQuantityOn(habitId:string,dayKey:string) {
    this.guard();
    return projectHabitState(this.base(),this.pending(),dayKey,true).view.habits.find(habit=>habit.habitId===habitId)?.quantitative??null;
  }
  /** `agenda`: the Agenda's days from the local copy, in its zone, when the app has the Agenda (REQ-BRF-006). */
  notificationPlan(now:Date,view:AccountPresentation,agenda?:BriefingPlan['agenda']):PlanInput {
    this.guard();
    if(this.cachedReminders?.revision!==this.mutationRevision)
      this.cachedReminders={revision:this.mutationRevision,value:projectHabitReminders(this.base(),this.projected())};
    const {habits,completions,briefing:active}=this.cachedReminders.value;
    const time=view.profile.streakReminderTime;
    const streakReminder=time&&view.profile.streaksEnabled!==false?{
      time,atRisk:view.streaks.global>0&&!view.streaks.registeredToday&&view.streaks.monthlyRemaining===0,
    }:undefined;
    const briefingTime=briefingTimeOf(view.profile);
    return {habits,completions,profile:view.profile.timeContext,now,tasks:view.taskDetails.tasks,
      ...(streakReminder?{streakReminder}:{}),...(briefingTime?{briefing:{time:briefingTime,...active,...(agenda?{agenda}:{})}}:{})};
  }
  private base(db=this.db):Entity[] {
    return db.all<Payload>(sql`select payload from canonical_entities where account_id=${this.accountId}`).map(r=>JSON.parse(r.payload) as Entity);
  }
  private pending(db=this.db):Operation[] {
    return db.all<Pending>(sql`select envelope,status from sync_mutations where account_id=${this.accountId} and (status in ('pending','in_flight','retry_wait','deferred') or (status='blocked_local' and json_extract(error,'$.code')='retry_exhausted')) order by client_sequence`)
      .map(r=>JSON.parse(r.envelope) as Operation);
  }
  private unconfirmed(db=this.db):Operation[] {
    return db.all<Payload>(sql`select envelope as payload from sync_mutations where account_id=${this.accountId}
      and (status in ('pending','in_flight','retry_wait','deferred') or (status='blocked_local' and
      (json_extract(error,'$.identity') is not null or json_extract(error,'$.code') in ('retry_exhausted','identity_dependency_unresolved'))))
      order by client_sequence`).map(row=>JSON.parse(row.payload) as Operation);
  }
  receiptOperationIds():string[] {
    this.guard();
    const ids=new Set(this.unconfirmed().map(op=>op.operationId));
    for(const item of this.recovery()) if(!item.resolution&&item.error.identity?.originalOperationId) ids.add(item.error.identity.originalOperationId);
    return [...ids];
  }
  private ruleProposals(db=this.db) {
    const proposals=new Map<string,{operation:Operation;command:Extract<Command,{type:'habit.proposeRule'}>;replaceable:boolean}>();
    const rows=db.all<Pending&{rule_dispatched:number}>(sql`select envelope,status,rule_dispatched from sync_mutations
      where account_id=${this.accountId} and json_extract(envelope,'$.command.type') in ('habit.proposeRule','habit.correctType')
      and (status in ('pending','in_flight','retry_wait','deferred') or (status='blocked_local' and
      (json_extract(error,'$.identity') is not null or json_extract(error,'$.code') in ('retry_exhausted','identity_dependency_unresolved'))))
      order by client_sequence`);
    for(const row of rows) {
      const operation=JSON.parse(row.envelope) as Operation,command=operation.command;
      // Q323: the correction voids the rules proposed before it.
      if(command.type==='habit.correctType') proposals.delete(command.habitId);
      if(command.type==='habit.proposeRule') proposals.set(command.habitId,{
        operation,command,replaceable:row.status==='pending'&&row.rule_dispatched===0,
      });
    }
    return proposals;
  }
  enqueue(command:Command,operationId:string,occurredAt:string):Operation {
    this.guard(true);
    return this.transaction(tx=>{
      if(command.type==='habit.proposeRule') {
        const previous=this.ruleProposals(tx).get(command.habitId);
        if(previous) {
          if(!previous.replaceable) throw new Error('habit_rule_waiting');
          const operation={...previous.operation,occurredAt,command};
          tx.run(sql`update sync_mutations set envelope=${JSON.stringify(operation)}
            where account_id=${this.accountId} and operation_id=${operation.operationId}`);
          return operation;
        }
      }
      if(command.type==='habit.correctType') {
        // Only the last configuration matters while none was sent; nothing can depend on a correction without records.
        const waiting=tx.get<Payload>(sql`select envelope as payload from sync_mutations where account_id=${this.accountId} and status='pending'
          and rule_dispatched=0 and json_extract(envelope,'$.command.type')='habit.correctType' and json_extract(envelope,'$.command.habitId')=${command.habitId}
          order by client_sequence desc limit 1`);
        const previous=waiting?JSON.parse(waiting.payload) as Operation:null;
        if(previous&&!this.ruleProposals(tx).has(command.habitId)) {
          const operation={...previous,occurredAt,command};
          tx.run(sql`update sync_mutations set envelope=${JSON.stringify(operation)}
            where account_id=${this.accountId} and operation_id=${operation.operationId}`);
          if(!this.batching) this.rebuild(tx);
          return operation;
        }
      }
      const state=tx.get<{next_sequence:number}>(sql`select next_sequence from sync_state where account_id=${this.accountId}`);
      if(!state||state.next_sequence>=Number.MAX_SAFE_INTEGER) throw new Error('sequence_exhausted');
      const previous=this.unconfirmed(tx);
      const refs=new Set(references(command));
      const dependsOn=previous.filter(({command:parent})=>command.type==='habit.proposeRule'?
        (parent.type==='habit.create'||parent.type==='habit.correctType')&&parent.habitId===command.habitId:owners(parent).some(own=>refs.has(own)))
        .map(op=>op.operationId);
      const operation:Operation={operationId,deviceId:this.deviceId,clientSequence:state.next_sequence,occurredAt,dependsOn,command};
      tx.run(sql`insert into sync_mutations(account_id,operation_id,device_id,client_sequence,envelope,dependencies,status)
        values(${this.accountId},${operationId},${this.deviceId},${state.next_sequence},${JSON.stringify(operation)},${JSON.stringify(dependsOn)},'pending')`);
      tx.run(sql`update sync_state set next_sequence=next_sequence+1 where account_id=${this.accountId}`);
      // The durable intent and the rebuilt projection commit together.
      if(!this.batching) this.rebuild(tx,updatesRewards(command)?occurredAt:undefined);
      return operation;
    });
  }
  /** A notification may be stale or repeated. Evaluate its precondition inside the write transaction. */
  enqueueNotification(command:()=>Command|null,nextId:()=>string,occurredAt:string):Operation|null {
    this.guard(true);
    return this.transaction(()=>{
      const current=command();
      return current?this.enqueue(current,nextId(),occurredAt):null;
    },result=>result!==null);
  }
  private blockDependents(db:LocalDatabase) {
    // An acknowledged intent never blocks nor is blocked; every envelope and error is parsed once.
    const rows=db.all<{envelope:string;status:string;error:string|null;attempts:number}>(sql`select envelope,status,error,attempts from sync_mutations
      where account_id=${this.accountId} and status!='acknowledged' order by client_sequence`)
      .map(row=>({status:row.status,attempts:row.attempts,operation:JSON.parse(row.envelope) as Operation,error:JSON.parse(row.error??'{}') as Partial<RecoveryError>}));
    // Recompute only provisional dependency blocks. Definitive rejections keep their history.
    for(const row of rows) {
      const error=row.error;
      if(row.status!=='blocked_local'||error.resolution||!['identity_dependency_unresolved','dependency_rejected'].includes(error.code??'')) continue;
      row.status=row.attempts>=10?'blocked_local':'pending';
      row.error=row.attempts>=10?{code:'retry_exhausted'}:{};
      db.run(sql`update sync_mutations set status=${row.status},error=${row.attempts>=10?JSON.stringify(row.error):null}
        where account_id=${this.accountId} and operation_id=${row.operation.operationId}`);
    }
    for(const row of rows) {
      const operation=row.operation;
      const paths=[...(operation.dependsOn.length>4096?['dependsOn']:[]),
        ...(operation.command.type==='habit.mark'&&operation.command.observedUndoIds.length>4096?['command.observedUndoIds']:[])];
      if(row.status!=='pending'||!paths.length) continue;
      row.status='blocked_local';row.error={code:'context_limit_reached',fields:paths.map(path=>({path,code:'context_limit_reached'})),dependencyIds:[]};
      db.run(sql`update sync_mutations set status='blocked_local',next_attempt_at=null,error=${JSON.stringify(row.error)}
        where account_id=${this.accountId} and operation_id=${operation.operationId}`);
    }
    const blocked=new Set(rows.filter(row=>row.status==='rejected'||row.status==='blocked_local'&&row.error.code!=='retry_exhausted')
      .map(row=>row.operation.operationId));
    const byId=new Map(rows.map(row=>[row.operation.operationId,row] as const));
    let changed=true;
    while(changed) {
      changed=false;
      for(const row of rows) {
        const operation=row.operation;
        if(blocked.has(operation.operationId)) continue;
        const dependencyIds=operation.dependsOn.filter(id=>blocked.has(id));
        if(!dependencyIds.length) continue;
        const uncertain=dependencyIds.some(id=>{const parent=byId.get(id)?.error;return parent&&(parent.identity||parent.code==='identity_dependency_unresolved');});
        const error:RecoveryError={code:uncertain?'identity_dependency_unresolved':'dependency_rejected',fields:[],dependencyIds};
        db.run(sql`update sync_mutations set status='blocked_local',error=${JSON.stringify(error)}
          where account_id=${this.accountId} and operation_id=${operation.operationId}`);
        row.status='blocked_local';row.error=error;
        blocked.add(operation.operationId);changed=true;
      }
    }
  }
  recovery():RecoveryItem[] {
    this.guard();
    const cached=this.activeTransaction?null:this.cachedRecovery;
    if(cached?.revision===this.mutationRevision) return cached.value;
    const value=this.loadRecovery();
    if(!this.activeTransaction) this.cachedRecovery={revision:this.mutationRevision,value};
    return value;
  }
  private loadRecovery():RecoveryItem[] {
    return this.db.all<{envelope:string;status:string;error:string}>(sql`select envelope,status,error from sync_mutations
      where account_id=${this.accountId} and (status='rejected' or (status='blocked_local' and json_extract(error,'$.code')!='retry_exhausted')) order by client_sequence`)
      .map(row=>{const error=JSON.parse(row.error) as RecoveryError;return {operation:JSON.parse(row.envelope) as Operation,
        source:row.status==='rejected'?'server':'local',error:{code:error.code,fields:error.fields??[],dependencyIds:error.dependencyIds??[],...(error.identity?{identity:error.identity}:{})},resolution:error.resolution??null};});
  }
  discard(operationIds:string[]) {
    this.guard(true);
    this.transaction(tx=>{
      const items=new Map(this.recovery().map(item=>[item.operation.operationId,item]));
      for(const id of operationIds) {
        const item=items.get(id);
        if(!item||item.resolution?.kind==='corrected'||item.error.identity||item.error.code==='identity_dependency_unresolved') throw new Error('operation_not_recoverable');
        tx.run(sql`update sync_mutations set error=json_set(error,'$.resolution',json(${JSON.stringify({kind:'discarded'})}))
          where account_id=${this.accountId} and operation_id=${id}`);
      }
      this.rebuild(tx);
    });
  }
  correct(corrections:Correction[]):Operation[] {
    this.guard(true);
    return this.transaction(tx=>{
      const history=this.recovery(),byId=new Map(history.map(item=>[item.operation.operationId,item]));
      const selected=new Map(corrections.map(item=>[item.operationId,item]));
      if(selected.size!==corrections.length||new Set(corrections.map(item=>item.replacementId)).size!==corrections.length) throw new Error('duplicate_correction');
      const mapping=new Map(history.flatMap(item=>item.resolution?.kind==='corrected'?[[item.operation.operationId,item.resolution.replacementOperationId] as const]:[]));
      for(const correction of corrections) {
        const original=byId.get(correction.operationId);
        if(!original||original.resolution?.kind==='corrected'||original.error.identity||original.error.code==='identity_dependency_unresolved') throw new Error('operation_not_recoverable');
        if(tx.get(sql`select operation_id from sync_mutations where account_id=${this.accountId} and operation_id=${correction.replacementId}`)
          ||this.compacts&&tx.get(sql`select operation_id from sync_compacted_operations where account_id=${this.accountId} and operation_id=${correction.replacementId}`)) throw new Error('replacement_id_in_use');
        mapping.set(correction.operationId,correction.replacementId);
      }
      const remap=(id:string):string=>{const seen=new Set<string>();while(mapping.has(id)) {
        if(seen.has(id)) throw new Error('dependency_cycle');seen.add(id);id=mapping.get(id)!;
      }return id;};
      const habits=new Map<string,string>();
      for(const item of history) {
        if(item.operation.command.type!=='habit.create'||!mapping.has(item.operation.operationId)) continue;
        const target=remap(item.operation.operationId),request=corrections.find(correction=>correction.replacementId===target);
        const row=tx.get<Payload>(sql`select envelope as payload from sync_mutations where account_id=${this.accountId} and operation_id=${target}`);
        const command=request?(request.command??byId.get(request.operationId)!.operation.command):row?(JSON.parse(row.payload) as Operation).command:null;
        if(command?.type==='habit.create'&&command.habitId!==item.operation.command.habitId) habits.set(item.operation.command.habitId,command.habitId);
      }
      const ordered=corrections.slice().sort((a,b)=>byId.get(a.operationId)!.operation.clientSequence-byId.get(b.operationId)!.operation.clientSequence);
      const replacements:Operation[]=[];
      let sequence=tx.get<{next_sequence:number}>(sql`select next_sequence from sync_state where account_id=${this.accountId}`)!.next_sequence;
      for(const correction of ordered) {
        const original=byId.get(correction.operationId)!.operation;
        if(sequence>=Number.MAX_SAFE_INTEGER) throw new Error('sequence_exhausted');
        let command=correction.command??original.command;
        if(command.type!==original.command.type) throw new Error('correction_type_mismatch');
        if(command.type!=='habit.create'&&'habitId' in command) {
          let habitId=command.habitId;const seen=new Set<string>();
          while(habits.has(habitId)) {if(seen.has(habitId)) throw new Error('dependency_cycle');seen.add(habitId);habitId=habits.get(habitId)!;}
          command={...command,habitId};
        }
        if(command.type==='habit.mark') {
          const observedUndoIds=command.observedUndoIds.map(remap),retained=new Set(observedUndoIds);
          if(original.command.type==='habit.mark'&&original.command.observedUndoIds.some(id=>!retained.has(remap(id)))) throw new Error('context_truncation_forbidden');
          command={...command,observedUndoIds};
        }
        if(command.type==='habit.proposeRule'&&this.ruleProposals(tx).has(command.habitId)) throw new Error('habit_rule_waiting');
        const dependsOn=new Set(original.dependsOn.map(remap));
        if(command.type==='habit.mark') for(const id of command.observedUndoIds) {
          if(corrections.some(item=>item.replacementId===id)||tx.get(sql`select operation_id from sync_mutations where account_id=${this.accountId} and operation_id=${id} and status!='acknowledged'`)) dependsOn.add(id);
        }
        const operation:Operation={...original,operationId:correction.replacementId,deviceId:this.deviceId,clientSequence:sequence++,
          occurredAt:correction.occurredAt??original.occurredAt,dependsOn:[...dependsOn],command,supersedesOperationId:original.operationId};
        tx.run(sql`insert into sync_mutations(account_id,operation_id,device_id,client_sequence,envelope,dependencies,status)
          values(${this.accountId},${operation.operationId},${operation.deviceId},${operation.clientSequence},${JSON.stringify(operation)},${JSON.stringify(operation.dependsOn)},'pending')`);
        const resolution:RecoveryResolution={kind:'corrected',replacementOperationId:operation.operationId};
        tx.run(sql`update sync_mutations set error=json_set(error,'$.resolution',json(${JSON.stringify(resolution)}))
          where account_id=${this.accountId} and operation_id=${original.operationId}`);
        replacements.push(operation);
      }
      const graph=new Map(tx.all<Payload>(sql`select envelope as payload from sync_mutations where account_id=${this.accountId} and status!='acknowledged'`)
        .map(row=>{const operation=JSON.parse(row.payload) as Operation;return [operation.operationId,operation.dependsOn] as const;}));
      for(const operation of replacements) {
        const visiting=[...operation.dependsOn],seen=new Set<string>();
        while(visiting.length) {
          const id=visiting.pop()!;if(id===operation.operationId) throw new Error('dependency_cycle');
          if(seen.has(id)) continue;seen.add(id);visiting.push(...(graph.get(id)??[]));
        }
      }
      tx.run(sql`update sync_state set next_sequence=${sequence} where account_id=${this.accountId}`);
      this.rebuild(tx,replacements.filter(operation=>updatesRewards(operation.command)).at(-1)?.occurredAt);
      return replacements;
    });
  }
  private rebuild(db=this.db,rewardAt?:string) {
    performanceSpan('store.dependencies',()=>this.blockDependents(db));
    const base=performanceSpan('store.base',()=>this.base(db)),pending=performanceSpan('store.pending',()=>this.pending(db));
    const habitState=performanceSpan('store.project',()=>projectHabitState(base,pending,'9999-12-31'));
    const projection=habitState.view;
    const tasks=performanceSpan('store.projectTasks',()=>projectTasks(base,pending,zoneOf(base))),taskXp=tasks.xpDelta;
    performanceSpan('store.projectionWrite',()=>{
    db.run(sql`delete from projected_views where account_id=${this.accountId}`);
    db.run(sql`insert into projected_views(account_id,kind,entity_key,payload) values(${this.accountId},'xp','total',${JSON.stringify({totalXp:projection.totalXp+taskXp})})`);
    for(const habit of projection.habits) db.run(sql`insert into projected_views(account_id,kind,entity_key,payload) values(${this.accountId},'habit',${habit.habitId},${JSON.stringify(habit)})`);
    });
    if(this.searchIndexed) performanceSpan('store.taskSearchIndex',()=>this.indexTasks(db,base,pending,tasks.tasks));
    if(this.tracksAchievements&&rewardAt!==undefined) {
      const account=base.find(entity=>entity.kind==='profile');
      if(account) {
        const {timezone,dayStartHour}=account.value.timeContext;
        const today=getDayKey(new Date(rewardAt),timezone,dayStartHour);
        const known=new Set(base.flatMap(entity=>entity.kind==='achievement'?[entity.value.code]:[]));
        if(Object.keys(ACHIEVEMENTS).every(code=>known.has(code))) return;
        const {protectedDays}=projectStreaks(today,habitState.history,tasks.recordedDays,confirmedProtections(base));
        const [newlyEligible]=evaluateRewards(today,habitState.history,tasks.recordedDays,tasks.principalCompletionDays,protectedDays);
        db.run(sql`delete from local_pending_achievements where account_id=${this.accountId}`);
        for(const [code,day] of newlyEligible) if(!known.has(code)) {
          db.run(sql`insert into local_pending_achievements(account_id,code,day_key) values(${this.accountId},${code},${day})`);
        }
      }
    }
  }
  /** REQ-TAR-009 / Q204: keeps the local search index in step with the projection; only changed tasks are normalized. */
  private indexTasks(db:LocalDatabase,base:Entity[],pending:Operation[],tasks:readonly ProjectedTask[]) {
    const tags=new Map(projectTags(base,pending).map(tag=>[tag.tagId,tag.name] as const));
    const stale=new Map(db.all<{task_id:string;source:string}>(sql`select task_id,source from task_search_documents where account_id=${this.accountId}`)
      .map(row=>[row.task_id,row.source] as const));
    for(const task of tasks) {
      const source=searchSource(task,tags),previous=stale.get(task.taskId),owner=task.parentId??task.taskId;
      stale.delete(task.taskId);
      if(previous===source) continue;
      if(previous===undefined) db.run(sql`insert into task_search_documents(account_id,task_id,owner_id,source,text)
        values(${this.accountId},${task.taskId},${owner},${source},${searchText(source)})`);
      else db.run(sql`update task_search_documents set owner_id=${owner},source=${source},text=${searchText(source)}
        where account_id=${this.accountId} and task_id=${task.taskId}`);
    }
    for(const taskId of stale.keys()) db.run(sql`delete from task_search_documents where account_id=${this.accountId} and task_id=${taskId}`);
  }
  /**
   * REQ-TAR-009: title, notes and tag names of every non-deleted task. A matching subtask is shown with its parent.
   * Open tasks come first, then by title (presentation order only).
   */
  searchTasks(query:string,hidden:ReadonlySet<string>=NO_HIDDEN_TASKS):SearchHit[] {
    this.guard();
    const q=searchQuery(query);
    if(!q||!this.searchIndexed) return [];
    type Row={task_id:string;owner_id:string;source:string};
    const matches=q.kind==='match'
      ?this.db.all<Row>(sql`select d.task_id,d.owner_id,d.source from task_search s join task_search_documents d on d.doc_id=s.rowid
        where task_search match ${q.value} and d.account_id=${this.accountId}`)
      :this.db.all<Row>(sql`select task_id,owner_id,source from task_search_documents where account_id=${this.accountId} and text like ${q.value} escape '\\'`);
    const hits=new Map<string,SearchHit>(),subtasks:Row[]=[];
    // Q98: a deletion inside its local undo window is hidden from search as from every other surface.
    for(const row of matches) {
      if(hidden.has(row.task_id)||hidden.has(row.owner_id)) continue;
      if(row.owner_id===row.task_id) hits.set(row.task_id,{...searchRow(row.source),subtasks:[]});
      else subtasks.push(row);
    }
    const owners=[...new Set(subtasks.map(row=>row.owner_id).filter(owner=>!hits.has(owner)))];
    for(let index=0;index<owners.length;index+=500) {
      const chunk=owners.slice(index,index+500);
      for(const row of this.db.all<{task_id:string;source:string}>(sql`select task_id,source from task_search_documents
        where account_id=${this.accountId} and task_id in (${sql.join(chunk.map(owner=>sql`${owner}`),sql`,`)})`)) hits.set(row.task_id,{...searchRow(row.source),subtasks:[]});
    }
    for(const row of subtasks) {
      const sub=searchRow(row.source),owner=hits.get(row.owner_id);
      if(owner) owner.subtasks.push({taskId:sub.taskId,title:sub.title});
      else hits.set(row.task_id,{...sub,subtasks:[]});
    }
    const open=(hit:SearchHit)=>hit.status==='todo'||hit.status==='doing'?0:1;
    return [...hits.values()].sort((a,b)=>open(a)-open(b)||TITLE_ORDER.compare(a.title,b.title)||a.taskId.localeCompare(b.taskId));
  }
  view(day:string) {
    this.guard();
    const base=this.base(),pending=this.pending();
    return this.composeView(project(base,pending,day),pending,projectTasks(base,pending,zoneOf(base)).xpDelta);
  }
  private composeView(habits:ReturnType<typeof project>,pending:Operation[],taskXp:number) {
    const rejected=this.db.get<{count:number}>(sql`select count(*) as count from sync_mutations where account_id=${this.accountId} and status='rejected' and json_extract(error,'$.resolution') is null`)?.count??0;
    return {...habits,totalXp:habits.totalXp+taskXp,pendingCount:pending.length,rejectedCount:rejected};
  }
  /** Every intent still kept whole, in queue order; computed once per committed change (audit item 9). */
  operationStates():readonly OperationState[] {
    this.guard();
    const cached=this.activeTransaction?null:this.cachedStates;
    if(cached?.revision===this.mutationRevision) return cached.value;
    const parsed=new Map<string,{envelope:string;operation:Operation}>();
    const value=this.db.all<{operation_id:string;envelope:string;status:OperationStatus;error:string|null}>(sql`select operation_id,envelope,status,error
      from sync_mutations where account_id=${this.accountId} order by client_sequence`)
      .map(row=>{
        const known=this.parsedOperations.get(row.operation_id);
        const operation=known?.envelope===row.envelope?known.operation:JSON.parse(row.envelope) as Operation;
        parsed.set(row.operation_id,{envelope:row.envelope,operation});
        return {operation,status:row.status,resolution:row.error===null?null:(JSON.parse(row.error) as RecoveryError).resolution??null};
      });
    this.parsedOperations=parsed;
    if(!this.activeTransaction) this.cachedStates={revision:this.mutationRevision,value};
    return value;
  }
  initialCopyRequired() {
    this.guard();return this.cursor()===null&&(this.snapshotProgress()!==null||this.profileOnboarded()&&!this.hasOperations());
  }
  private profileOnboarded() {
    const row=this.db.get<Payload>(sql`select payload from canonical_entities where account_id=${this.accountId} and kind='profile'`);
    const entity=row?JSON.parse(row.payload) as Entity:null;
    return entity?.kind==='profile'&&entity.value.onboardedAt!==null;
  }
  /** A compacted operation still counts as local history (G267). */
  private hasOperations() {
    return Boolean(this.db.get(sql`select 1 from sync_mutations where account_id=${this.accountId} limit 1`)
      ||this.compacts&&this.db.get(sql`select 1 from sync_compacted_operations where account_id=${this.accountId} limit 1`));
  }
  /**
   * G267/Q347: operations confirmed more than 90 days ago keep only their id and proven hash, enough to recognize a repeated
   * receipt and to refuse reusing the id. Rejected, blocked and pending intents, and confirmations a blocked identity still
   * refers to, stay whole. At most one bounded batch per call; returns how many were compacted.
   */
  compactConfirmed(now:number=Date.now(),limit:number=COMPACTION_BATCH):number {
    this.guard(true);
    if(!this.compacts) return 0;
    return this.transaction(tx=>this.compactBatch(tx,now,limit),count=>count>0);
  }
  private compactBatch(db:LocalDatabase,now:number,limit:number=COMPACTION_BATCH):number {
    const cutoff=new Date(now-CONFIRMED_RETENTION_MS).toISOString();
    const rows=db.all<{operation_id:string;operation_hash:string}>(sql`select operation_id,operation_hash from sync_mutations
      where account_id=${this.accountId} and status='acknowledged' and acknowledged_at<=${cutoff} and operation_hash is not null
      and operation_id not in (select json_extract(error,'$.identity.originalOperationId') from sync_mutations
      where account_id=${this.accountId} and status='blocked_local' and json_extract(error,'$.identity.originalOperationId') is not null)
      order by acknowledged_at,client_sequence limit ${limit}`);
    for(const row of rows) {
      db.run(sql`insert into sync_compacted_operations(account_id,operation_id,operation_hash)
        values(${this.accountId},${row.operation_id},${row.operation_hash}) on conflict do nothing`);
      db.run(sql`delete from sync_mutations where account_id=${this.accountId} and operation_id=${row.operation_id}`);
    }
    return rows.length;
  }
  snapshotProgress():{staged:number}|null {
    this.guard();const state=this.db.get<{snapshot_id:string|null}>(sql`select snapshot_id from sync_state where account_id=${this.accountId}`);
    if(!state?.snapshot_id) return null;
    return {staged:this.db.get<{count:number}>(sql`select count(*) as count from snapshot_staging where account_id=${this.accountId} and snapshot_id=${state.snapshot_id}`)?.count??0};
  }
  operations():Operation[] {this.guard();return this.pending();}
  readyOperations(now:number):Operation[] {
    this.guard();
    const rows=this.db.all<{envelope:string;status:string;next_attempt_at:string|null}>(sql`select envelope,status,next_attempt_at
      from sync_mutations where account_id=${this.accountId} and status not in ('acknowledged','rejected') order by client_sequence`);
    const operations=rows.map(row=>({...row,operation:JSON.parse(row.envelope) as Operation}));
    const waiting=new Set(operations.map(row=>row.operation.operationId)),ready:Operation[]=[];
    for(const row of operations) {
      if(!['pending','retry_wait','deferred'].includes(row.status)||row.next_attempt_at&&Date.parse(row.next_attempt_at)>now) continue;
      if(row.operation.dependsOn.some(id=>waiting.has(id))) continue;
      ready.push(row.operation);waiting.delete(row.operation.operationId);
    }
    return ready;
  }
  beginAttempt(batch:Operation[],now:number) {
    this.guard(true);
    this.transaction(tx=>{for(const op of batch) {
      const attempts=(tx.get<{attempts:number}>(sql`select attempts from sync_mutations where account_id=${this.accountId} and operation_id=${op.operationId}`)?.attempts??0)+1;
      const next=new Date(now+retryDelay(attempts,null,now)).toISOString();
      tx.run(sql`update sync_mutations set status='in_flight',attempts=${attempts},next_attempt_at=${next}
        where account_id=${this.accountId} and operation_id=${op.operationId}`);
      if(op.command.type==='habit.proposeRule'||op.command.type==='habit.correctType') tx.run(sql`update sync_mutations set rule_dispatched=1
        where account_id=${this.accountId} and operation_id=${op.operationId}`);
    }});
  }
  cancelAttempt(batch:Operation[]) {
    this.guard();
    this.transaction(tx=>{for(const op of batch) tx.run(sql`update sync_mutations set status='pending',attempts=max(0,attempts-1),next_attempt_at=null
      where account_id=${this.accountId} and operation_id=${op.operationId} and status='in_flight'`);});
  }
  retryLater(batch:Operation[],error:unknown,now:number) {
    this.guard();
    this.transaction(tx=>{for(const op of batch) {
      const attempts=tx.get<{attempts:number}>(sql`select attempts from sync_mutations where account_id=${this.accountId} and operation_id=${op.operationId}`)?.attempts??1;
      const delay=attempts>=10?retryAfterDelay(error,now):retryDelay(attempts,error,now);
      const next=delay>0?new Date(now+delay).toISOString():null;
      const status=attempts>=10?'blocked_local':'retry_wait',reason=attempts>=10?JSON.stringify({code:'retry_exhausted'}):null;
      tx.run(sql`update sync_mutations set status=${status},next_attempt_at=${next},error=${reason}
        where account_id=${this.accountId} and operation_id=${op.operationId} and status='in_flight'`);
    }});
  }
  retryState() {
    this.guard();
    const rows=this.db.all<{attempts:number;next_attempt_at:string|null;status:string}>(sql`select attempts,next_attempt_at,status from sync_mutations
      where account_id=${this.accountId} and (status in ('retry_wait','deferred') or (status='blocked_local' and json_extract(error,'$.code')='retry_exhausted'))`);
    const dates=rows.flatMap(row=>row.next_attempt_at?[Date.parse(row.next_attempt_at)]:[]);
    return {failures:Math.max(0,...rows.map(row=>row.attempts)),nextAttemptAt:dates.length?Math.min(...dates):null,failedCount:rows.filter(row=>row.status==='blocked_local').length};
  }
  retryFailed(now=Date.now()) {
    this.guard(true);this.mutationRevision++;this.cachedPresentation=null;
    this.db.run(sql`update sync_mutations set status='pending',attempts=0,next_attempt_at=null,error=null where account_id=${this.accountId}
      and status='blocked_local' and json_extract(error,'$.code')='retry_exhausted'
      and (next_attempt_at is null or next_attempt_at<=${new Date(now).toISOString()})`);
  }
  cursor():string|null {
    this.guard();
    return this.db.get<{cursor:string|null}>(sql`select cursor from sync_state where account_id=${this.accountId}`)?.cursor??null;
  }
  private recognize(db:LocalDatabase,receipt:Receipt) {
    // A sequence collision can refer to an original operation with a different id.
    if(receipt.operationHash&&!(receipt.status==='rejected'&&receipt.error.identityConflict)) {
      db.run(sql`update sync_mutations set error=json_set(error,'$.identity.originalReceipt',json(${JSON.stringify(receipt)}))
        where account_id=${this.accountId} and status='blocked_local'
        and json_extract(error,'$.identity.originalOperationId')=${receipt.operationId}
        and json_extract(error,'$.identity.originalOperationHash')=${receipt.operationHash}`);
    }
    const local=db.get<{envelope:string;error:string|null;result:string|null;status:string;operation_hash:string|null}>(this.compacts
      ?sql`select envelope,error,result,status,operation_hash from sync_mutations where account_id=${this.accountId} and operation_id=${receipt.operationId}`
      :sql`select envelope,error,result,status,null as operation_hash from sync_mutations where account_id=${this.accountId} and operation_id=${receipt.operationId}`);
    // A compacted operation (G267) was proven and confirmed: like a kept confirmation, a repeated receipt changes nothing.
    if(!local) return;
    // The envelope of a proven confirmation never changes, so its stored hash stands for it.
    const hash=local.operation_hash??operationHash(JSON.parse(local.envelope) as Operation);
    const previous=JSON.parse(local.error??'{}') as RecoveryError;
    const proven=local.result?JSON.parse(local.result) as Receipt:null;
    if(proven?.operationHash===hash && !(proven.status==='rejected'&&proven.error.identityConflict)) {
      if(this.compacts&&local.operation_hash===null) db.run(sql`update sync_mutations set operation_hash=${hash}
        where account_id=${this.accountId} and operation_id=${receipt.operationId}`);
      return;
    }
    const conflict=receipt.status==='rejected'?receipt.error.identityConflict:undefined;
    if(!receipt.operationHash||receipt.operationHash!==hash||conflict) {
      const identity:IdentityEvidence={...previous.identity,localOperationHash:hash,
        reason:conflict?.kind??(previous.identity?.reason&&previous.identity.reason!=='missing_proof'?previous.identity.reason:receipt.operationHash?'content_mismatch':'missing_proof')};
      if(conflict) {
        identity.originalOperationId=conflict.originalOperationId;identity.originalOperationHash=conflict.originalOperationHash;
        identity.conflictReceipt=receipt;
      } else if(receipt.operationHash) {
        identity.originalOperationId=receipt.operationId;identity.originalOperationHash=receipt.operationHash;identity.originalReceipt=receipt;
      }
      const error:RecoveryError={code:'id_content_conflict',fields:[],dependencyIds:[],identity};
      db.run(sql`update sync_mutations set status='blocked_local',error=${JSON.stringify(error)}
        where account_id=${this.accountId} and operation_id=${receipt.operationId}`);
      return;
    }
    const status=receipt.status==='rejected'?'rejected':'acknowledged';
    const error=receipt.status==='rejected'?JSON.stringify({...receipt.error,...(previous.resolution?{resolution:previous.resolution}:{})}):null;
    const proof=this.compacts?sql`,operation_hash=${hash},acknowledged_at=${status==='acknowledged'?new Date().toISOString():null}`:sql``;
    db.run(sql`update sync_mutations set status=${status},result=${JSON.stringify(receipt)},error=${error},next_attempt_at=null${proof}
      where account_id=${this.accountId} and operation_id=${receipt.operationId}`);
  }
  private incorporate(db:LocalDatabase,entity:Entity) {
    const key=entityKey(entity);
    if(!key) throw new Error('unsupported_entity');
    const revision=BigInt(entity.value.revision);
    if(revision<0n||revision>9223372036854775807n) throw new Error('invalid_revision');
    const previous=db.get<{revision:string}>(sql`select revision from canonical_entities where account_id=${this.accountId} and kind=${entity.kind} and entity_key=${key}`);
    if(previous&&BigInt(previous.revision)>revision) return;
    db.run(sql`insert into canonical_entities(account_id,kind,entity_key,revision,payload)
      values(${this.accountId},${entity.kind},${key},${entity.value.revision},${JSON.stringify(entity)})
      on conflict(account_id,kind,entity_key) do update set revision=excluded.revision,payload=excluded.payload`);
  }
  applyAck(results:PushResult[],now:number=Date.now()) {
    this.guard(true);
    this.transaction(tx=>{
      let activityChanged=false,quantityChanged=false;
      for(const result of results) {
        if('receipt' in result) {
          const intent=tx.get<{envelope:string}>(sql`select envelope from sync_mutations where account_id=${this.accountId}
            and operation_id=${result.receipt.operationId} and status!='acknowledged'`);
          if(intent) {
            const command=(JSON.parse(intent.envelope) as Operation).command;
            activityChanged||=result.receipt.status!=='rejected'&&changesStreakActivity(command);
            quantityChanged||=isQuantitativeContribution(command);
          }
          this.recognize(tx,result.receipt);
          for(const entity of result.projections??[]) this.incorporate(tx,entity);
        } else {
          const attempts=tx.get<{attempts:number}>(sql`select attempts from sync_mutations where account_id=${this.accountId} and operation_id=${result.operationId}`)?.attempts??0;
          const status=attempts>=10?'blocked_local':'deferred',error=attempts>=10?JSON.stringify({code:'retry_exhausted'}):null;
          const next=attempts>=10?null:new Date(now+retryDelay(attempts,null,now)).toISOString();
          tx.run(sql`update sync_mutations set status=${status},next_attempt_at=${next},error=${error}
            where account_id=${this.accountId} and operation_id=${result.operationId}`);
        }
      }
      // The ACK commits activity; the following pull confirms its effect on protections.
      if(activityChanged) tx.run(sql`update sync_state set streak_protections_through=null where account_id=${this.accountId}`);
      this.rebuild(tx,quantityChanged?new Date(now).toISOString():undefined);
    });
  }
  applyPull(page:Pull) {
    this.guard(true);
    this.transaction(tx=>{
      for(const change of page.changes) {
        for(const receipt of change.operationResults) this.recognize(tx,receipt);
        for(const entity of change.entities) this.incorporate(tx,entity);
      }
      const receivedQuantity=!page.hasMore&&page.changes.some(change=>change.entities.some(entity=>entity.kind==='habitContribution'));
      this.rebuild(tx,receivedQuantity?page.serverTime:undefined);
      tx.run(sql`update sync_state set cursor=${page.nextCursor} where account_id=${this.accountId}`);
      if(!page.hasMore&&page.streakProtectionsThrough!==undefined) {
        tx.run(sql`update sync_state set streak_protections_through=${page.streakProtectionsThrough} where account_id=${this.accountId}`);
      }
      // A complete pull is a calm moment for one bounded compaction batch (G267).
      if(!page.hasMore&&this.compacts) this.compactBatch(tx,Date.now());
    });
  }
  beginSnapshot(snapshotId:string,revision:string,cursor:string,expiresAt:string) {
    this.guard(true);
    this.transaction(tx=>{
      tx.run(sql`delete from snapshot_staging where account_id=${this.accountId}`);
      tx.run(sql`update sync_state set snapshot_id=${snapshotId},snapshot_revision=${revision},snapshot_cursor=${cursor},snapshot_expires_at=${expiresAt} where account_id=${this.accountId}`);
    });
  }
  stageSnapshotPage(snapshotId:string,cursor:string,entities:Entity[],nextCursor:string|null) {
    this.guard(true);
    this.transaction(tx=>{
      const state=tx.get<{snapshot_id:string|null;snapshot_cursor:string|null}>(sql`select snapshot_id,snapshot_cursor from sync_state where account_id=${this.accountId}`);
      if(state?.snapshot_id!==snapshotId||state.snapshot_cursor!==cursor) throw new Error('snapshot_mismatch');
      for(const entity of entities) tx.run(sql`insert into snapshot_staging(account_id,snapshot_id,kind,entity_key,revision,payload)
        values(${this.accountId},${snapshotId},${entity.kind},${entityKey(entity)},${entity.value.revision},${JSON.stringify(entity)})`);
      tx.run(sql`update sync_state set snapshot_cursor=${nextCursor} where account_id=${this.accountId}`);
    });
  }
  installSnapshot(snapshotId:string,entityCount:number,receipts:Receipt[],cursor:string) {
    this.guard(true);
    this.transaction(tx=>{
      const state=tx.get<{snapshot_id:string|null;snapshot_cursor:string|null}>(sql`select snapshot_id,snapshot_cursor from sync_state where account_id=${this.accountId}`);
      const rows=tx.all<Payload>(sql`select payload from snapshot_staging where account_id=${this.accountId} and snapshot_id=${snapshotId}`);
      if(state?.snapshot_id!==snapshotId||state.snapshot_cursor!==null||rows.length!==entityCount) throw new Error('incomplete_snapshot');
      tx.run(sql`delete from canonical_entities where account_id=${this.accountId}`);
      for(const row of rows) this.incorporate(tx,JSON.parse(row.payload) as Entity);
      for(const receipt of receipts) this.recognize(tx,receipt);
      this.rebuild(tx);
      tx.run(sql`update sync_state set cursor=${cursor},snapshot_id=null,snapshot_revision=null,snapshot_cursor=null,snapshot_expires_at=null,streak_protections_through=null where account_id=${this.accountId}`);
      tx.run(sql`delete from snapshot_staging where account_id=${this.accountId}`);
    });
  }
  private closed=false;
  close() { if(!this.closed) {this.closed=true;this.shutdown();} }
}
