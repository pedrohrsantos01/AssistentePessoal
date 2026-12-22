import {performanceSpan,profileToggle} from '../../core/diagnostics/toggle-profile.ts';
import {performanceMark} from '../../core/diagnostics/performance.ts';
import {PasswordRecovery} from './password-recovery.ts';
import type {PasswordResetTransport} from '../../core/identity/types.ts';
import type {Session} from '../../core/identity/session.ts';
import type {AccountStore,RecoveryItem} from '../../core/db/account-store.ts';
import type {DatabaseRecovery} from '../../core/db/local-migrations.ts';
import type {SyncScheduler,SyncClock,SyncState} from '../../core/sync/scheduler.ts';
import type {NotificationRuntime,NotificationPermission,NotificationTarget} from '../../core/notifications/runtime.ts';
import {applyHabitAction} from '../../core/notifications/response.ts';
import {systemClock} from '../../core/sync/scheduler.ts';
import {IdentityHttpError} from '../../core/identity/http-identity.ts';
import {failureKind} from '../../core/sync/retry.ts';
import type {ConnectionAccess,ConnectionOutcome} from '../../core/agenda/consent.ts';
import {exportAccount,exportFileName,type ExportFiles} from '../../core/account/export.ts';
import {accountProblem,type AccountProblem} from '../../core/account/failure.ts';
import {DELETION_CONFIRMATION} from '../../core/account/http-account.ts';
import type {CalendarChoice} from '../agenda/domain/calendars.ts';
import {agendaDays,agendaEntries,failedEntries,type AgendaDay,type AgendaEntry} from '../agenda/domain/events.ts';
import {agendaCard,agendaCardChange,type AgendaCard} from '../agenda/domain/briefing.ts';
import {getDayKey,nextLogicalDayAt} from '../gamification/domain/day-key.ts';
import {shiftDayKey} from '../gamification/domain/streak.ts';
import {levelProgress} from '../gamification/domain/level.ts';
import {DAILY_MILESTONES} from '../gamification/achievements.ts';
import {nextGroupBoundaryAt} from '../tasks/domain/groups.ts';
import {TASK_NOTES_MAX,normalizeTaskTitle,taskTitleCounter} from '../tasks/domain/title.ts';
import {reorderWithinGroup} from '../tasks/domain/reorder.ts';
import {rescheduleToToday} from '../tasks/domain/reschedule.ts';
import type {SearchHit} from '../tasks/domain/search-index.ts';
import {validLayout} from '../briefing/domain/layout.ts';
import {briefingLayoutOf,briefingTimeOf} from '../briefing/domain/preferences.ts';
import {closingOpensAt} from '../briefing/domain/day.ts';
import type {BriefingAgendaDay} from '../../core/notifications/types.ts';
import type {AiConsent,AssistantActionReport,BriefingLayout,CalendarEvent,TimeContext,CreateHabit,HabitSchedule,HabitTypeFields,MarkSource,NegativeStatus,Command,Successor,TaskPatch,TaskPriority,TaskSeries} from '../../core/sync/protocol.ts';
import type {AssistantTransport} from '../../core/assistant/http-assistant.ts';
import {Assistant} from '../assistant/assistant.ts';
import {VoiceInput} from '../assistant/voice.ts';
import type {SpeechRecognizer} from '../../core/voice/recognizer.ts';
import {activeSeries,checkRule,occurrenceRule,plannedSuccessor} from '../tasks/domain/series.ts';
import {anchorFor} from '../tasks/domain/rrule.ts';
import {withdrawnSuccessor} from '../tasks/domain/undo.ts';
import {SUBTASK_LIMIT,TASK_TAG_LIMIT,tagNameCounter,tagNameTaken} from '../tasks/domain/tags.ts';
import {pt} from '../../i18n/pt-BR.ts';
import {titleKey,validHabitTitle} from '../habits/domain/title.ts';
import {validReminderTimes} from '../habits/domain/reminder-times.ts';
import {DAILY_HABIT,scheduleFields,validHabitSchedule} from '../habits/domain/schedule.ts';
import {parseHabitAmount} from '../habits/domain/quantitative.ts';
import {asksTimezoneChange,keepsTimezoneMark} from '../habits/domain/timezone-change.ts';
import type {DeviceTimezone} from '../../core/preferences/timezone.ts';
import {habitIcons} from '../habits/catalog.ts';
import {habitPickerColors,motion} from '../../theme/tokens.ts';
export type HabitDraft={title:string;iconKey:string|null;colorToken:string|null;reminderTimes?:string[]};
/** REQ-HAB-007 / Q323: the type chosen while editing a habit without records, with the fields that depend on it. */
export type HabitTypeChange={habitType:'binary';schedule:HabitSchedule}|{habitType:'negative'}|{habitType:'quantitative';targetAmount:string;unit:string};
type Notifications=Pick<NotificationRuntime,'state'|'subscribe'|'refreshPermission'|'offerPermission'|'resolvePrompt'|'dismissDeniedNotice'|'openSettings'|'update'|'subscribeTap'>;
/** Spec/12 (REQ-AGD-001a, 005a): the online Google connection, outside the local write path (tokens never reach the app). */
export type GoogleAgenda={connect(access?:ConnectionAccess):Promise<ConnectionOutcome>;disconnect():Promise<void>};
export type AgendaNotice='connected'|'denied'|'cancelled'|'failed'|'offline'|'unavailable'|'disconnected'|'access'|'accessRefused';
/** REQ-CTA-011/012: the online account actions, outside the local write path (the server answers; nothing is queued). */
export type AccountActions={download():Promise<unknown>;delete(password:string):Promise<void>;readonly files:ExportFiles};
export type ExportNotice={kind:'shared'}|AccountProblem;
export type Runtime={readonly session:Session;readonly sync:SyncScheduler;readonly identity?:PasswordResetTransport;readonly notifications?:Notifications;readonly timezone?:DeviceTimezone;readonly agenda?:GoogleAgenda;readonly account?:AccountActions;
 /** REQ-IA-001: the online endpoints of the assistant; absent, the app shows no assistant. */
 readonly assistant?:()=>AssistantTransport;
 /** REQ-IA-009: the speech recognition of the device; absent, the assistant is by text only. */
 readonly voice?:SpeechRecognizer|undefined;recovery:()=>DatabaseRecovery|null;retryDatabase:()=>Promise<void>;close:()=>void};
export type JourneyState={gate:'entry'|'database'|'logout'|'initial'|'account';key:string|null;busy:boolean;error:string|null;
  local:ReturnType<AccountStore['presentation']>|null;day:string|null;instant:number;online:boolean;remote:string;writable:boolean;vaultUnavailable:boolean;authenticationRequired:boolean;recovery:DatabaseRecovery|null;operations:ReturnType<AccountStore['operationStates']>;recoveries:RecoveryItem[];sync:SyncState;snapshot:{staged:number}|null;canRetry:boolean;
  /** Q98 / Q238: a task deletion or a "pular esta" inside its 5 s local undo window; nothing is queued yet. */
  taskDeletion?:TaskDeletion|null;celebration?:Celebration|null;
  /** Q300: a habit archived inside its 5 s local undo window; nothing is queued yet. */
  habitArchival?:{habitId:string;title:string}|null;
  /** Q312: a relapse inside its 5 s local undo window; it is already shown, but nothing is queued yet. */
  relapse?:{habitId:string;title:string;dayKey:string}|null;
  /** REQ-HAB-011 (Q137): the device is in another zone than the profile, and the zone was not kept with "Manter". */
  timezoneChange?:{device:string;profile:string}|null;
  /** Q330: the zone of the profile was just updated from the banner. */
  timezoneUpdated?:boolean;
  /** Spec/12 (Q334, Q335): the Google connection shown in Ajustes, and the answer of the last connect/disconnect. */
  /** Spec/12: `days` and `today` are in the device's time zone (`timezone`), not the profile's (Q144). */
  agenda?:{connection:{email:string;status:'active'|'disconnected'|'error'}|null;calendars:CalendarChoice[];busy:boolean;notice:AgendaNotice|null;
   today:string;days:AgendaDay[];timezone:string;
   /** REQ-AGD-008: the Briefing card, null when there is nothing today; `changesAt` is when it must be redrawn. */
   card:AgendaCard|null;changesAt:number;
   /** REQ-AGD-002a/014a: whether the Ritmo may create events at Google, and the ones it did not take. */
   writable:boolean;failed:AgendaEntry[]};
  notificationPermission:NotificationPermission;notificationPrompt:boolean;notificationOfferPending:boolean;notificationDeniedNotice:boolean;
  /** REQ-CTA-012: the export of the account in use; REQ-CTA-011: its deletion, with what stopped it. */
  accountData?:{exporting:boolean;exportNotice:ExportNotice|null;deleting:boolean;deletionProblem:AccountProblem|{kind:'confirmation'}|null};
  /** Q351/G271: this device erased the account it was using because it was deleted; shown at the entry until dismissed. */
  accountDeleted?:boolean;
  /** REQ-IA-013 / Q185: the AI consent of the profile, already null while a revocation made here waits for the network. */
  aiConsent?:{at:string;provider:string}|null;
  /** A revocation of the AI consent made on this device and not yet confirmed by the server. */
  aiConsentRevocationPending?:boolean};
type Celebration={id:string;message:string;dismissLabel:string;level?:number;milestone?:true};
export type TaskDeletion={taskId:string;title:string;subtasks:number;kind:'delete'|'skip'};
/** `recurrence`: the canonical rule of the editor (null = não repete); absent when the form does not edit it. */
export type TaskDraft={title:string;notes:string;status:'todo'|'doing'|'done'|'canceled';priority:TaskPriority;dueDate:string|null;dueAt:string|null;tagIds:string[];
  recurrence?:string|null;reminderEnabled?:boolean};
/** Q103: an edit of an occurrence applies to it only ("só esta") or to it and the following ones (split). */
export type SeriesScope='this'|'following';
type SeriesPlan=Pick<TaskSeries,'rrule'|'anchorDate'|'endedAt'|'templateSubtasks'>;
export const TASK_UNDO_WINDOW_MS=5000;
/** Issue 04: the server creates an event right after the push; one more synchronization then clears its mark. */
export const EVENT_FOLLOW_UP_MS=5000;
export class Journey {
 readonly passwordRecovery:PasswordRecovery;
 /** Spec/05: the text assistant, writing through this journey (REQ-IA-002). */
 readonly assistant:Assistant;
 /** Spec/05 §3: the voice entry of the assistant's text field. */
 readonly voice:VoiceInput;
 private listeners=new Set<()=>void>();
 private store:AccountStore|null=null;
 private detachStore:(()=>void)|null=null;
 private detach: (()=>void)[]=[];
 private detachNotifications:(()=>void)|undefined;
 private cancelClock:(()=>void)|null=null;
 private stopped=false;
 private busy=false;
 private attempt=0;
 private localWhileBusy=false;
 private error:string|null=null;
 private snapshot!:JourneyState;
 private writingLocally=false;
 private celebrations:Celebration[]=[];
 private cancelCelebration:(()=>void)|null=null;
 private notificationView:JourneyState['local']|undefined;
 private notificationKey:string|null|undefined;
 private notificationReconciliation:Promise<void>|undefined;
 private deletion:(TaskDeletion&{hidden:ReadonlySet<string>;at:string;cancel:()=>void;seriesId:string|null})|null=null;
 private archival:{habitId:string;title:string;at:string;cancel:()=>void}|null=null;
 private relapse:{habitId:string;title:string;dayKey:string;at:string;store:AccountStore;cancel:()=>void;status:NegativeStatus}|null=null;
 /** G279: a habit deletion asked by the assistant, inside its 10 s local window; nothing is queued yet. */
 private habitRemoval:{habitId:string;title:string;cancel:()=>void}|null=null;
 /** The code and message of the last local write that failed, for the assistant to show and report (REQ-IA-002b). */
 private failure:{code:string;message:string}|null=null;
 private deviceZone:string|null=null;
 private keptZone:string|null=null;
 private timezoneUpdated=false;
 private agendaBusy=false;
 /** Issue 04: when the next held event may go, and the ones a synchronization was already asked for. */
 private heldUntil:number|null=null;
 private followed=new Set<string>();
 private followUps=new Set<()=>void>();
 private agendaNotice:AgendaNotice|null=null;
 private exporting=false;
 private exportNotice:ExportNotice|null=null;
 private deleting=false;
 private deletionProblem:NonNullable<JourneyState['accountData']>['deletionProblem']=null;
 /** REQ-AGD-011 (Q144): the device's time zone; the profile's only when the device cannot tell. */
 private agendaZone(profile:string) {
  if(this.deviceZone) return this.deviceZone;
  try {return this.runtime.timezone?.device()??profile;} catch {return profile;}
 }
 constructor(private runtime:Runtime,private nextId:()=>string,private clock:SyncClock=systemClock) {
  this.passwordRecovery=new PasswordRecovery(()=>runtime.identity,()=>this.snapshot?.online??false,clock);
  this.assistant=new Assistant(this,runtime.assistant,nextId,clock);
  this.voice=new VoiceInput(runtime.voice,{accepting:()=>this.assistant.acceptsVoice(),online:()=>this.snapshot.online,
   text:()=>this.assistant.state().text,insert:text=>this.assistant.setSpokenText(text),subscribe:this.assistant.subscribe,
   onlineNoticeSeen:()=>this.runtime.session.account().voiceOnlineNotice(),
   rememberOnlineNotice:()=>this.local(store=>store.rememberVoiceOnlineNotice(new Date(this.clock.now()).toISOString()))},clock);
  if(!runtime.recovery()||runtime.recovery()?.scope==='account') {
   this.detach.push(runtime.session.subscribe(()=>this.refresh()),runtime.sync.subscribe(()=>this.refresh()));
  }
  this.detachNotifications=runtime.notifications?.subscribe(this.refresh);
  this.readDeviceTimezone();
  this.refresh();
  this.refreshNotificationPermission();
 }
 subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
 state=()=>this.snapshot;
 refresh=()=>{
  if(this.stopped) return;
  performanceMark('refresh.started');
  const permission=this.runtime.notifications?.state();
  const state:JourneyState={gate:'entry',key:null,busy:this.busy,error:this.error,local:null,day:null,instant:this.clock.now(),online:false,remote:pt.saved,writable:false,vaultUnavailable:false,authenticationRequired:false,recovery:this.runtime.recovery(),operations:[],recoveries:[],sync:{phase:'idle',failures:0,nextAttemptAt:null},snapshot:null,canRetry:false,
   notificationPermission:permission?.permission??'unavailable',notificationPrompt:permission?.prompt??false,
   notificationOfferPending:permission?.offerPending??false,notificationDeniedNotice:permission?.deniedNotice??false};
  if(state.recovery) state.gate='database';
  else {
   const session=this.runtime.session,network=session.networkState(),scheduler=this.runtime.sync;
   state.key=network.key;state.vaultUnavailable=network.vaultUnavailable;state.online=scheduler.connectivity().online;state.writable=session.access().mode==='read_write';
   state.accountDeleted=session.accountDeleted();
   // The export files of an erased account leave the cache too.
   if(state.accountDeleted&&!this.snapshot?.accountDeleted) void this.runtime.account?.files.clear().catch(()=>{});
   if(session.localState()==='logging_out') state.gate='logout';
   else if(network.key) {
    const store=session.account();
    if(store!==this.store) {this.detachStore?.();this.store=store;this.detachStore=store.subscribe(this.refresh);}
    const profile=performanceSpan('refresh.profile',()=>store.profile()),day=performanceSpan('refresh.day',()=>getDayKey(new Date(state.instant),profile.timeContext.timezone,profile.timeContext.dayStartHour));
    const civil=getDayKey(new Date(state.instant),profile.timeContext.timezone,0);
    state.local=performanceSpan('refresh.presentation',()=>store.presentation(day,civil,this.deletion?.hidden));state.day=day;
    state.taskDeletion=this.deletion?{taskId:this.deletion.taskId,title:this.deletion.title,subtasks:this.deletion.subtasks,kind:this.deletion.kind}:null;
    const archival=this.archival;
    if(archival&&state.local) state.local={...state.local,habits:state.local.habits.filter(habit=>habit.habitId!==archival.habitId),
     managementHabits:state.local.managementHabits.map(habit=>habit.habitId===archival.habitId?{...habit,archived:true}:habit)};
    state.habitArchival=archival?{habitId:archival.habitId,title:archival.title}:null;
    const removal=this.habitRemoval;
    if(removal&&state.local) state.local={...state.local,habits:state.local.habits.filter(habit=>habit.habitId!==removal.habitId),
     managementHabits:state.local.managementHabits.filter(habit=>habit.habitId!==removal.habitId)};
    // Q312: the Briefing offers undoing a relapse; an answer held by the assistant (G279) is undone from the assistant.
    state.relapse=this.relapse?.status==='relapse'?{habitId:this.relapse.habitId,title:this.relapse.title,dayKey:this.relapse.dayKey}:null;
    const revocation=store.aiConsentRevocation(),consent:Partial<AiConsent>=profile;
    state.aiConsentRevocationPending=revocation!==null;
    state.aiConsent=revocation===null&&consent.aiConsentAt&&consent.aiConsentProvider?{at:consent.aiConsentAt,provider:consent.aiConsentProvider}:null;
    state.gate=store.initialCopyRequired()?'initial':'account';
    if(this.runtime.agenda) {
     const calendars=store.calendarChoices(),timezone=this.agendaZone(profile.timeContext.timezone),connection=store.calendarConnection();
     // REQ-AGD-005: with the access revoked at Google the cache stops following it, so the card leaves the Briefing.
     const revoked=connection?.status==='disconnected';
     const agenda=performanceSpan('refresh.agenda',()=>{
      const events=store.calendarEvents(),entries=agendaEntries(events,calendars,state.instant,timezone);
      if(state.online) this.followEvents(events);
      return {...agendaDays(entries,state.instant,timezone),card:revoked||!connection?null:agendaCard(entries,state.instant,timezone),
       changesAt:revoked||!connection?Infinity:agendaCardChange(entries,state.instant,timezone),failed:failedEntries(entries,state.instant)};
     });
     state.agenda={connection,calendars,busy:this.agendaBusy,notice:this.agendaNotice,timezone,writable:store.calendarWritable(),...agenda};
    }
    if(this.runtime.account) state.accountData={exporting:this.exporting,exportNotice:this.exportNotice,deleting:this.deleting,deletionProblem:this.deletionProblem};
    performanceSpan('refresh.status',()=>{state.operations=store.operationStates();state.recoveries=store.recovery();state.snapshot=store.snapshotProgress();state.sync=scheduler.status().sync;});
    state.canRetry=state.online&&!state.busy&&['idle','failed','blocked'].includes(state.sync.phase)&&(state.sync.nextAttemptAt===null||state.sync.nextAttemptAt<=state.instant);
    const phase=state.sync.phase;state.authenticationRequired=phase==='authentication_required';
    state.remote=!state.writable?pt.update:network.vaultUnavailable?pt.vault:
     phase==='authentication_required'?pt.remoteLogin:state.local.blockedCount?pt.attention:
     !state.online?pt.offline:phase==='running'?pt.syncing:['retry_wait','failed','paused','blocked'].includes(phase)?pt.serviceUnavailable:state.local.pendingCount?pt.saved:pt.synced;
   }
  }
  if(state.gate==='account'&&state.local?.step==='complete'&&this.deviceZone) {
   const device=this.deviceZone,profile=state.local.profile.timeContext.timezone;
   if(this.keptZone!==null&&!keepsTimezoneMark(device,profile)) this.forgetKeptTimezone();
   state.timezoneChange=state.writable&&asksTimezoneChange(device,profile,this.keptZone)?{device,profile}:null;
   state.timezoneUpdated=this.timezoneUpdated;
  }
  if(state.gate!=='account'&&state.gate!=='initial') {this.detachStore?.();this.detachStore=null;this.store=null;}
  this.cancelClock?.();this.cancelClock=null;
  if(state.local) {
   const {timezone,dayStartHour}=state.local.profile.timeContext;
   const dayBoundary=performanceSpan('refresh.nextDay',()=>nextLogicalDayAt(new Date(state.instant),timezone,dayStartHour));
   // Task groups turn at civil midnight, independently of the logical day of habits (REQ-BRF-005a, R4-Q18).
   const civilBoundary=nextGroupBoundaryAt(state.instant,timezone);
   // REQ-AGD-011 (Q144): the Agenda's today turns at the device's midnight.
   // REQ-AGD-008: and the Briefing card changes when an event nears, starts or ends, or the countdown loses a minute.
   const agendaBoundary=state.agenda?Math.min(nextGroupBoundaryAt(state.instant,state.agenda.timezone),state.agenda.changesAt):Infinity;
   const heldBoundary=this.store?.nextHeldEvent(state.instant)??Infinity;
   const retryBoundary=state.sync.nextAttemptAt!==null&&state.sync.nextAttemptAt>state.instant?state.sync.nextAttemptAt:Infinity;
   // REQ-BRF-005b: the closing card can appear at 21:00 civil of the profile.
   const closing=closingOpensAt(state.instant,state.local.profile.timeContext),closingBoundary=closing>state.instant?closing:Infinity;
   this.cancelClock=this.clock.schedule(Math.min(dayBoundary,civilBoundary,agendaBoundary,heldBoundary,retryBoundary,closingBoundary)-state.instant,()=>{
    const previous=this.snapshot.day;
    this.refresh();
    if(previous&&this.snapshot.day!==previous&&this.snapshot.gate==='account') this.runtime.sync.requestSync();
   });
  }
  if(this.snapshot&&state.key!==this.snapshot.key) {this.error=null;state.error=null;this.passwordRecovery.close();this.dropDeletion();state.taskDeletion=null;
   // An action in its undo window belongs to the account it was made in; it never reaches the next one.
   this.archival?.cancel();this.archival=null;state.habitArchival=null;this.relapse?.cancel();this.relapse=null;state.relapse=null;
   this.habitRemoval?.cancel();this.habitRemoval=null;
   this.timezoneUpdated=false;state.timezoneUpdated=false;
   this.exportNotice=null;this.deletionProblem=null;
   if(state.accountData) state.accountData={...state.accountData,exportNotice:null,deletionProblem:null};
   if(state.agenda) {this.agendaNotice=null;state.agenda={...state.agenda,notice:null};}}
  this.updateCelebration(state);
  this.snapshot=state;performanceMark('refresh.published');for(const listener of this.listeners) listener();performanceMark('refresh.finished');
  this.reconcileNotifications();
  this.releaseHeldEvents(state.instant);
 };
 /** Issue 04: the undo window of an event closed, here or before the app was closed; the queue goes now. */
 private releaseHeldEvents(now:number) {
  const ended=this.heldUntil!==null&&this.heldUntil<=now;
  this.heldUntil=this.snapshot.local?this.store?.nextHeldEvent(now)??null:null;
  if(ended&&this.snapshot.local) this.runtime.sync.requestSync();
 }
 private followEvents(events:readonly CalendarEvent[]) {
  for(const event of events) {
   const key=event.calendarEventId+':'+event.revision;
   // Revision 0 is still in this device's queue; its own push comes first.
   if(event.syncStatus!=='pending'||event.revision==='0'||this.followed.has(key)) continue;
   this.followed.add(key);
   const cancel=this.clock.schedule(EVENT_FOLLOW_UP_MS,()=>{this.followUps.delete(cancel);if(this.snapshot.gate==='account') this.runtime.sync.requestSync();});
   this.followUps.add(cancel);
  }
 }
 private updateCelebration(state:JourneyState) {
  const before=this.snapshot;
  if(!before?.local||!state.local||before.key!==state.key||before.gate!=='account'||state.gate!=='account') {
   this.celebrations=[];
  } else {
   const current=state.local;
   const showStreaks=current.profile.streaksEnabled!==false;
   const knownCodes=new Set(before.local.achievements.map(item=>item.code));
   const knownMilestones=new Set(before.local.milestones.map(item=>item.id));
   const newAchievements=current.achievements.filter(item=>!knownCodes.has(item.code));
   const newMilestones=current.milestones.filter(item=>!knownMilestones.has(item.id));
   const level=levelProgress(current.totalXp).level;
   this.celebrations=this.celebrations.filter(item=>(item.level===undefined||item.level<=level)&&(!item.milestone||showStreaks));
   const newlyConfirmed=current.achievements.some(item=>!item.pending&&!before.local?.achievements.some(old=>old.code===item.code&&!old.pending));
   if(current.totalXp>before.local.totalXp&&(this.writingLocally||newMilestones.length>0||newlyConfirmed)) {
    const previous=levelProgress(before.local.totalXp).level;
    for(let reached=previous+1;reached<=level;reached++) this.celebrations.push({id:'level-'+reached,level:reached,
     message:pt.levelReached(reached),dismissLabel:pt.dismissLevelCelebration});
   }
   for(const {code} of newAchievements) this.celebrations.push({id:code,
    message:pt.achievementReached(pt.achievementTitles[code]),dismissLabel:pt.dismissReward});
   if(showStreaks) for(const {id,amount} of newMilestones) {
    const milestone=Object.entries(DAILY_MILESTONES).find(([,xp])=>xp===amount);
    if(milestone) this.celebrations.push({id,message:pt.milestoneReached(Number(milestone[0])),dismissLabel:pt.dismissReward,milestone:true});
   }
  }
  const current=this.celebrations[0]??null;
  if(current!==(before?.celebration??null)) {
   this.cancelCelebration?.();
   this.cancelCelebration=current===null?null:this.clock.schedule(motion.levelCelebration,this.dismissCelebration);
  }
  state.celebration=current;
 }
 dismissCelebration=()=>{
  this.celebrations.shift();
  this.refresh();
 };
 private reconcileNotifications(force=false) {
  const notifications=this.runtime.notifications;
  if(!notifications||this.stopped) return;
  const {gate,key,local}=this.snapshot;
  const view=gate==='account'&&local?.step==='complete'?local:null;
  if(!force&&view===this.notificationView&&key===this.notificationKey) return;
  this.notificationView=view;this.notificationKey=key;
  const store=this.store;
  try {
   const snapshot=view&&store?{accountId:store.accountId,plan:store.notificationPlan(new Date(this.clock.now()),view,this.briefingAgenda()),schedule:store.notificationSchedule}:null;
   this.notificationReconciliation=notifications.update(snapshot).catch(()=>{});
  } catch {
   // The next foreground can retry auxiliary scheduling without changing the local save outcome.
   this.notificationView=undefined;
  }
 }
 /** REQ-BRF-006: the events of the local copy of the Agenda for the morning briefing, by civil date of its zone. */
 private briefingAgenda() {
  const agenda=this.snapshot.agenda;
  if(!agenda) return undefined;
  const days:BriefingAgendaDay[]=agenda.days.map(day=>({dayKey:day.dayKey,events:[
   ...day.bands.map(entry=>({title:entry.title,start:entry.start,allDay:true,cancelled:entry.cancelled})),
   ...day.timed.map(entry=>({title:entry.title,start:entry.start,allDay:false,cancelled:entry.cancelled}))]}));
  return {timezone:agenda.timezone,days};
 }
 /** REQ-HAB-011: the zone of the device is read when the app opens and when it returns to the foreground, not continuously. */
 sampleDeviceTimezone() {this.readDeviceTimezone();this.timezoneUpdated=false;this.refresh();}
 private readDeviceTimezone() {
  const zone=this.runtime.timezone;if(!zone) return;
  try {this.deviceZone=zone.device();this.keptZone=zone.kept();} catch {this.deviceZone=null;}
 }
 private forgetKeptTimezone() {
  try {this.runtime.timezone?.keep(null);this.keptZone=null;} catch {/* The mark stays; the banner keeps following it. */}
 }
 /** Q137/Q179: "Manter" keeps the zone of the profile and stores, on this installation only, the zone refused. */
 keepTimezone() {
  const zone=this.runtime.timezone,device=this.snapshot.timezoneChange?.device;
  if(!zone||!device) return false;
  try {zone.keep(device);} catch(error) {this.error=this.message(error,true);this.refresh();return false;}
  this.keptZone=device;this.refresh();return true;
 }
 /** "Atualizar" changes only the zone; the start of the day stays (Q330). Records already made keep their day (REQ-HAB-011). */
 updateTimezone() {
  const change=this.snapshot.timezoneChange,current=this.snapshot.local?.profile.timeContext;
  if(!change||!current) return false;
  if(!this.confirmTime({timezone:change.device,dayStartHour:current.dayStartHour})) return false;
  this.timezoneUpdated=true;this.refresh();return true;
 }
 dismissTimezoneNotice() {this.timezoneUpdated=false;this.refresh();}
 /** REQ-AGD-001a: consent in the browser, completed by this session; the connection then arrives by pull. */
 connectGoogle() {return this.agendaAction(agenda=>agenda.connect());}
 /** REQ-AGD-005a (Q334): revoke at Google and forget the connection; the removal arrives by pull. */
 disconnectGoogle() {return this.agendaAction(async agenda=>{await agenda.disconnect();return 'disconnected';});}
 /**
  * REQ-AGD-002a: the permission to create events, asked to Google on the first one or by "Dar acesso". The connection for
  * reading stays as it is when the person refuses. With the permission, the events that failed go again.
  */
 async giveEventAccess() {
  const given=await this.agendaAction(async agenda=>await agenda.connect('write')==='connected'?'access':'accessRefused','accessRefused');
  if(given) for(const entry of this.snapshot.agenda?.failed??[]) this.retryEvent(entry.eventId);
  return given;
 }
 dismissAgendaNotice() {this.agendaNotice=null;this.refresh();}
 private async agendaAction(action:(agenda:GoogleAgenda)=>Promise<AgendaNotice>,refused:AgendaNotice='failed') {
  const agenda=this.runtime.agenda,key=this.snapshot.key;
  if(!agenda||this.agendaBusy||this.snapshot.gate!=='account') return false;
  if(!this.snapshot.online) {this.agendaNotice='offline';this.refresh();return false;}
  this.agendaBusy=true;this.agendaNotice=null;this.refresh();
  let notice:AgendaNotice;
  try {notice=await action(agenda);}
  catch(error) {
   const status=error instanceof Error&&'status' in error&&typeof error.status==='number'?error.status:null;
   const unreadable=error instanceof Error&&error.message==='invalid_response';
   notice=failureKind(error)!=='retry'?refused:status===null&&!unreadable?'offline':'unavailable';
  }
  const changed=notice==='connected'||notice==='disconnected'||notice==='access';
  this.agendaBusy=false;
  // The answer belongs to the account that asked; another account never sees it.
  if(this.snapshot.key===key) {this.agendaNotice=notice;if(changed) this.runtime.sync.requestSync();}
  this.refresh();
  return changed&&this.snapshot.key===key;
 }
 refreshNotificationPermission() {
  const notifications=this.runtime.notifications;
  if(notifications) void notifications.refreshPermission().then(()=>this.reconcileNotifications(true)).catch(()=>{});
 }
 private offerNotificationPermission() {
  if(this.snapshot.gate==='account'&&this.snapshot.local?.step==='complete')
   void this.runtime.notifications?.offerPermission().catch(()=>{});
 }
 async resolveNotificationPrompt(request:boolean) {await this.runtime.notifications?.resolvePrompt(request);}
 async openNotificationSettings() {await this.runtime.notifications?.openSettings();}
 dismissNotificationDeniedNotice() {this.runtime.notifications?.dismissDeniedNotice();}
 subscribeNotificationTap(listener:(target:Extract<NotificationTarget,{kind:'briefing'|'task'|'habit.quantity'}>)=>void) {
  return this.runtime.notifications?.subscribeTap(target=>{
   const view=this.snapshot.local;
   if(this.snapshot.gate!=='account'||view?.profile.accountId!==target.accountId) return;
   if(target.kind==='task'&&!view.taskDetails.tasks.some(task=>task.taskId===target.taskId)) return;
   if(target.kind==='habit.quantity'&&!view.habits.some(habit=>habit.habitId===target.habitId&&habit.quantitative)) return;
   if(target.kind==='briefing'||target.kind==='task'||target.kind==='habit.quantity') listener(target);
   else this.applyNotificationAction(target);
  })??(()=>{});
 }
 applyNotificationAction(target:Extract<NotificationTarget,{kind:'habit.mark'|'task.complete'}>):boolean {
  const store=this.store,view=this.snapshot.local;
  if(this.stopped||!store||this.snapshot.gate!=='account'||!this.snapshot.writable||view?.profile.accountId!==target.accountId) return false;
  const now=new Date(this.clock.now()),at=now.toISOString();
  try {
   const applied=target.kind==='habit.mark'?applyHabitAction(store,target,now,this.nextId)==='recorded':
    store.enqueueNotification(()=>{
     const tasks=this.details(store).tasks,task=tasks.find(item=>item.taskId===target.taskId);
     const open=(item:{status:string})=>item.status==='doing'||item.status==='todo';
     if(!task||task.parentId!==null||!open(task)||!task.reminderEnabled||!(task.dueDate||task.dueAt)||
       tasks.some(item=>item.parentId===task.taskId&&open(item))) return null;
     return this.completion(store,task.taskId,at);
    },this.nextId,at)!==null;
   if(applied) this.runtime.sync.requestSync();
   return applied;
  } catch(error) {this.error=this.message(error,true);this.refresh();return false;}
 }
 private message(error:unknown,local=false) {
  if(error instanceof IdentityHttpError) {
   if(error.status===426) return pt.update;
   if(error.status===429) return pt.rateLimit;
   if(error.status>=500) return pt.serviceUnavailable;
   if(error.code==='invalid_credentials'||error.status===401) return pt.credentialsError;
   if(error.code==='email_already_exists'||error.status===409) return pt.emailConflict;
  }
  if(error instanceof Error&&error.message==='update_required') return pt.update;
  if(error instanceof Error&&error.message==='invalid_response') return pt.serviceUnavailable;
  if(error instanceof Error&&error.message==='logout_required') return pt.sameAccountRequired;
  if(error instanceof Error&&error.message==='duplicate_habit') return pt.duplicateHabit;
  if(error instanceof Error&&error.message==='habit_unavailable') return pt.habitUnavailable;
  if(error instanceof Error&&error.message==='habit_rule_waiting') return pt.habitRuleLocked;
  if(error instanceof Error&&error.message==='habit_type_locked') return pt.habitTypeLocked;
  if(error instanceof Error&&error.message==='task_unavailable') return pt.taskUnavailable;
  if(error instanceof Error&&error.message==='successor_in_use') return pt.undoSuccessorInUse;
  if(error instanceof Error&&error.message==='invalid_recurrence') return pt.invalidRecurrence;
  if(error instanceof Error&&error.message==='subtask_limit') return pt.subtaskLimit;
  if(error instanceof Error&&error.message==='duplicate_tag') return pt.tagNameTaken;
  if(error instanceof Error&&error.message==='tag_unavailable') return pt.tagUnavailable;
  if(error instanceof Error&&error.message==='google_not_connected') return pt.assistantFailures.google_not_connected!;
  if(error instanceof Error&&error.message==='event_sent') return pt.eventAlreadySent;
  if(error instanceof Error&&error.message==='event_unavailable') return pt.eventUnavailable;
  if(error instanceof Error&&error.message==='vault_unavailable') return this.snapshot.gate==='logout'?pt.logoutVault:this.snapshot.local?pt.vault:pt.vaultLocked;
  return local?pt.localFailure:pt.genericError;
 }
 private async perform(work:()=>Promise<void>,allowLocal=false) {
  if(this.busy||this.stopped) return;
  const key=this.snapshot.key,attempt=++this.attempt;
  this.busy=true;this.localWhileBusy=allowLocal;this.error=null;this.refresh();
  try {await work();} catch(error) {if(!this.stopped&&attempt===this.attempt&&this.snapshot.key===key) this.error=this.message(error);}
  finally {if(attempt===this.attempt) {this.busy=false;this.localWhileBusy=false;this.refresh();}}
 }
 authenticate(kind:'login'|'register',email:string,password:string,name:string) {
  const normalizedName=name.normalize('NFC').trim(),passwordCharacters=Array.from(password);
  const invalid=(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())||email.trim().length>254)?pt.invalidEmail:
   passwordCharacters.length<8||passwordCharacters.length>128||passwordCharacters.some(character=>/^[\uD800-\uDFFF]$/.test(character))?pt.invalidPassword:kind==='register'&&(!normalizedName||Array.from(normalizedName).length>80||Array.from(normalizedName).some(character=>/^[\uD800-\uDFFF]$/.test(character)))?pt.invalidName:null;
  if(invalid) {this.error=invalid;this.refresh();return Promise.resolve();}
  if(!this.snapshot.online) {this.error=pt.offlineAuth;this.refresh();return Promise.resolve();}
  return this.perform(()=>kind==='login'?this.runtime.session.login(email.trim(),password):this.runtime.session.register(email.trim(),password,normalizedName));
 }
 private local(work:(store:AccountStore)=>void) {
  this.failure=null;
  if((this.busy&&!this.localWhileBusy)||this.stopped) return false;
  this.error=null;
  const previous=this.snapshot;
  try {
   this.writingLocally=true;
   try {
    work(this.runtime.session.account());performanceMark('local.persisted');
    // A committed store notification already publishes the fresh presentation.
    // Commands without a notification still clear errors and update the clock.
    if(this.snapshot===previous)this.refresh();
   } finally {this.writingLocally=false;}
   this.runtime.sync.requestSync();performanceMark('local.returned');return true;
  }
  catch(error) {
   this.error=this.message(error,true);
   this.failure={code:error instanceof Error&&/^[a-z][a-z0-9_]{0,63}$/.test(error.message)?error.message:'local_failure',message:this.error};
   this.refresh();return false;
  }
 }
 /** An undo window that closes while another action blocks local writes opens again, so what the screen shows is never lost. */
 private deferred(action:{cancel:()=>void},commit:()=>void) {
  if(!this.busy||this.localWhileBusy||this.stopped) return false;
  action.cancel();action.cancel=this.clock.schedule(TASK_UNDO_WINDOW_MS,commit);
  return true;
 }
 confirmTime(context:TimeContext) {
  try {getDayKey(new Date(this.clock.now()),context.timezone,context.dayStartHour);} catch {this.error=pt.invalidTimezone;this.refresh();return false;}
  return this.local(store=>store.saveTimeContext(context,this.nextId(),new Date(this.clock.now()).toISOString()));
 }
 /** REQ-AGD-006 (Q143): the selection is a local intent like any other; it works offline and syncs later. */
 selectCalendar(calendarId:string,selected:boolean) {
  return this.local(store=>{
   const current=store.calendarChoices().find(calendar=>calendar.calendarId===calendarId);
   if(!current||current.isSelected===selected) return;
   store.enqueue({type:'calendar.select',calendarId,selected},this.nextId(),new Date(this.clock.now()).toISOString());
  });
 }
 setStreaksEnabled(streaksEnabled:boolean) {
  return this.local(store=>{
   if((store.profile().streaksEnabled??true)===streaksEnabled) return;
   store.enqueue({type:'profile.patch',patch:{streaksEnabled}},this.nextId(),new Date(this.clock.now()).toISOString());
  });
 }
 setStreakReminderTime(time:string|null) {
  if(time!==null&&!validReminderTimes([time])) {this.error=pt.streakReminderInvalid;this.refresh();return false;}
  const saved=this.local(store=>{
   if((store.profile().streakReminderTime??null)===time) return;
   store.enqueue({type:'profile.patch',patch:{streakReminderTime:time}},this.nextId(),new Date(this.clock.now()).toISOString());
  });
  if(saved&&time!==null) this.offerNotificationPermission();
  return saved;
 }
 /** REQ-BRF-004 (Q146, Q361): the order and hiding of the cards travel as one LWW field; null is the automatic order. */
 setBriefingLayout(layout:BriefingLayout|null) {
  if(layout!==null&&!validLayout(layout)) {this.error=pt.localFailure;this.refresh();return false;}
  return this.local(store=>{
   if(JSON.stringify(briefingLayoutOf(store.profile()))===JSON.stringify(layout)) return;
   store.enqueue({type:'profile.patch',patch:{briefingLayout:layout&&layout.map(({card,hidden})=>({card,hidden}))}},this.nextId(),new Date(this.clock.now()).toISOString());
  });
 }
 /** REQ-BRF-006/007 (Q148): the time of the morning briefing; null turns it off. */
 setBriefingTime(time:string|null) {
  if(time!==null&&!validReminderTimes([time])) {this.error=pt.briefingTimeInvalid;this.refresh();return false;}
  const saved=this.local(store=>{
   if(briefingTimeOf(store.profile())===time) return;
   store.enqueue({type:'profile.patch',patch:{briefingTime:time}},this.nextId(),new Date(this.clock.now()).toISOString());
  });
  if(saved&&time!==null) this.offerNotificationPermission();
  return saved;
 }
 create(title:string,iconKey:string,colorToken:string,onboarding:boolean,reminderTimes?:string[],quantity?:{targetAmount:string;unit:string},schedule:HabitSchedule=DAILY_HABIT,negative=false) {
  return this.createHabit(title,iconKey,colorToken,onboarding,reminderTimes,quantity,schedule,negative)!==null;
 }
 /** The same creation as the form, returning the id of the new habit (null when nothing was saved). */
 private createHabit(title:string,iconKey:string|null,colorToken:string|null,onboarding:boolean,reminderTimes?:string[],quantity?:{targetAmount:string;unit:string},schedule:HabitSchedule=DAILY_HABIT,negative=false):string|null {
  const invalid=(message:string)=>{this.error=message;this.failure={code:'invalid_habit',message};this.refresh();return null;};
  title=title.normalize('NFC').trim();
  if(!validHabitTitle(title)) return invalid(pt.invalidHabit);
  if(reminderTimes&&!validReminderTimes(reminderTimes)) return invalid(pt.invalidReminderTimes);
  if(!validHabitSchedule(schedule)) return invalid(pt.invalidHabitSchedule(schedule.scheduleKind));
  const goal=quantity?this.goal(quantity):null;
  if(quantity&&!goal) {this.failure={code:'invalid_habit',message:this.error??pt.invalidHabitAmount};return null;}
  let habitId:string|null=null;
  const saved=this.local(store=>{
   const context=store.profile().timeContext,day=getDayKey(new Date(this.clock.now()),context.timezone,context.dayStartHour),view=store.presentation(day);
   // Q134: titles are unique only among active, non-archived habits.
   if(view.managementHabits.some(habit=>!habit.archived&&titleKey(habit.title)===titleKey(title))) throw new Error('duplicate_habit');
   const metadata={type:'habit.create' as const,habitId:habitId=this.nextId(),title,startDayKey:day,timeContext:context,iconKey,colorToken,sortOrder:view.managementHabits.length,
    ...(!onboarding&&reminderTimes?.length?{reminderTimes:[...reminderTimes]}:{})};
   const command:CreateHabit=!onboarding&&goal
    ?{...metadata,habitType:'quantitative',scheduleKind:'daily',...goal}
    // Q310: a negative habit is always daily.
    :!onboarding&&negative?{...metadata,habitType:'negative',scheduleKind:'daily'}
    :{...metadata,habitType:'binary',...(onboarding?DAILY_HABIT:schedule)};
   const at=new Date(this.clock.now()).toISOString();
   if(onboarding) store.finishOnboarding(command,this.nextId(),this.nextId(),at);else store.enqueue(command,this.nextId(),at);
  });
  if(saved&&!onboarding&&reminderTimes?.length) this.offerNotificationPermission();
  return saved?habitId:null;
 }
 /** The canonical target and unit of a quantitative habit; null after reporting what is invalid. */
 private goal(quantity:{targetAmount:string;unit:string}) {
  const targetAmount=parseHabitAmount(quantity.targetAmount),unit=quantity.unit.normalize('NFC').trim();
  if(!targetAmount) {this.error=pt.invalidHabitAmount;this.refresh();return null;}
  if(!unit||Array.from(unit).length>20||Array.from(unit).some(character=>/^[\uD800-\uDFFF]$/.test(character))) {this.error=pt.invalidHabitUnit;this.refresh();return null;}
  return {targetAmount,unit};
 }
 private typeFields(change:HabitTypeChange):HabitTypeFields|null {
  if(change.habitType==='negative') return {habitType:'negative',scheduleKind:'daily'};
  if(change.habitType==='quantitative') {const goal=this.goal(change);return goal&&{habitType:'quantitative',scheduleKind:'daily',...goal};}
  if(!validHabitSchedule(change.schedule)) {this.error=pt.invalidHabitSchedule(change.schedule.scheduleKind);this.refresh();return null;}
  return {habitType:'binary',...change.schedule};
 }
 skip() {return this.local(store=>store.finishOnboarding(null,this.nextId(),this.nextId(),new Date(this.clock.now()).toISOString()));}
 toggle(habitId:string,expectedDone:boolean) {
  return profileToggle(()=>this.local(store=>{
   const context=performanceSpan('toggle.profile',()=>store.profile().timeContext),dayKey=performanceSpan('toggle.day',()=>getDayKey(new Date(this.clock.now()),context.timezone,context.dayStartHour));
   const habit=performanceSpan('toggle.view',()=>store.view(dayKey).habits.find(item=>item.habitId===habitId));
   if(!habit||habit.quantitative||habit.negative||habit.done!==expectedDone) return;
   const command=performanceSpan('toggle.command',()=>habit.done?{type:'habit.unmark' as const,habitId,dayKey,timeContext:context}:
    {type:'habit.mark' as const,habitId,dayKey,timeContext:context,observedUndoIds:store.observedUndoIds(habitId,dayKey)});
   const id=performanceSpan('toggle.identity',()=>this.nextId()),at=new Date(this.clock.now()).toISOString();
   store.enqueue(command,id,at);
  }));
 }
  /** REQ-HAB-009: detail of one habit for today; null without an open account or when the habit is not active. */
 habitDetail(habitId:string) {
  if(this.snapshot.gate!=='account'||!this.snapshot.key||!this.snapshot.day) return null;
  try {return this.detailOf(this.runtime.session.account(),habitId,this.snapshot.day);}
  catch {return null;}
 }
 /** Q299: a habit inside the undo window of its archiving is already read-only. */
 private detailOf(store:AccountStore,habitId:string,today:string) {
  const detail=store.habitDetail(habitId,today);
  return detail&&this.archival?.habitId===habitId?{...detail,archived:true}:detail;
 }
 /** Q293: quantity of a quantitative habit on one of the last 7 days. */
 habitQuantityOn(habitId:string,dayKey:string) {
  if(this.snapshot.gate!=='account'||!this.snapshot.key) return null;
  try {return this.runtime.session.account().habitQuantityOn(habitId,dayKey);}
  catch {return null;}
 }
 /**
  * Q300: archiving stays only in memory for 5 s, leaving the Briefing and moving to Arquivados; undoing sends nothing and
  * closing the app inside the window queues nothing. A second archiving first commits the previous one.
  */
 archiveHabit(habitId:string) {
  if(this.archival) this.commitArchival();
  if(this.relapse?.habitId===habitId) this.commitRelapse();
  return this.local(store=>{
   const habit=store.presentation(this.snapshot.day!).managementHabits.find(item=>item.habitId===habitId);
   if(!habit||habit.archived) throw new Error('habit_unavailable');
   const at=new Date(this.clock.now()).toISOString(),cancel=this.clock.schedule(TASK_UNDO_WINDOW_MS,()=>this.commitArchival());
   this.archival={habitId,title:habit.title,at,cancel};
   this.refresh();
  });
 }
 undoArchive() {
  if(!this.archival) return;
  this.archival.cancel();this.archival=null;this.refresh();
 }
 private commitArchival() {
  const archival=this.archival;
  if(!archival||this.deferred(archival,()=>this.commitArchival())) return;
  archival.cancel();this.archival=null;
  if(!this.local(store=>store.enqueue({type:'habit.patchMetadata',habitId:archival.habitId,patch:{archivedAt:archival.at}},this.nextId(),archival.at))) this.refresh();
 }
 /**
  * Q298/Q301: reactivating needs a free title among active habits; a new title travels in the same patch. Inside the undo
  * window nothing was archived yet, so it is the same as undoing (Q300).
  */
 reactivateHabit(habitId:string,title?:string) {
  if(this.archival?.habitId===habitId) {this.undoArchive();return true;}
  const wanted=title===undefined?undefined:title.normalize('NFC').trim();
  if(wanted!==undefined&&!validHabitTitle(wanted)) {this.error=pt.invalidHabit;this.refresh();return false;}
  return this.local(store=>{
   const habits=store.presentation(this.snapshot.day!).managementHabits,habit=habits.find(item=>item.habitId===habitId);
   if(!habit||!habit.archived) throw new Error('habit_unavailable');
   const final=wanted??habit.title;
   if(habits.some(item=>item.habitId!==habitId&&!item.archived&&titleKey(item.title)===titleKey(final))) throw new Error('duplicate_habit');
   store.enqueue({type:'habit.patchMetadata',habitId,patch:{archivedAt:null,...(final!==habit.title?{title:final}:{})}},this.nextId(),new Date(this.clock.now()).toISOString());
  });
 }
 /** Q298: whether the title of an archived habit is taken by an active one, so reactivating must ask for another. */
 reactivationTitleTaken(habitId:string) {
  const habits=this.snapshot.local?.managementHabits??[],habit=habits.find(item=>item.habitId===habitId);
  return Boolean(habit&&habits.some(item=>item.habitId!==habitId&&!item.archived&&titleKey(item.title)===titleKey(habit.title)));
 }
 /** REQ-HAB-006 / Q136: marks or undoes a binary habit on one of the last 7 logical days, folgas included (Q278). */
 toggleDay(habitId:string,dayKey:string,expectedDone:boolean,source?:MarkSource) {
  return this.local(store=>{
   const context=store.profile().timeContext,today=getDayKey(new Date(this.clock.now()),context.timezone,context.dayStartHour);
   if(dayKey>today||dayKey<shiftDayKey(today,-6)) throw new Error('habit_unavailable');
   const habit=store.presentation(today).managementHabits.find(item=>item.habitId===habitId);
   const detail=this.detailOf(store,habitId,today),state=detail?.lastDays.find(item=>item.dayKey===dayKey)?.state;
   // Q299/Q302: no record on an archived habit, nor before the series of a reactivated one.
   if(!habit||habit.quantitative||habit.negative||!detail||detail.archived||dayKey<detail.retroFrom||state===undefined||state==='outside') throw new Error('habit_unavailable');
   const done=state==='done'||state==='restDone';
   if(done!==expectedDone) return;
   const command=done?{type:'habit.unmark' as const,habitId,dayKey,timeContext:context}:
    {type:'habit.mark' as const,habitId,dayKey,timeContext:context,observedUndoIds:store.observedUndoIds(habitId,dayKey),...(source?{source}:{})};
   store.enqueue(command,this.nextId(),new Date(this.clock.now()).toISOString());
  });
 }
 /**
  * REQ-HAB-012 / Q133 / Q312: records how the day went, today or on one of the last 7 logical days. "Resisti" is queued at
  * once; a relapse asks no confirmation and stays only in memory for 5 s (Q98), already shown, so undoing queues nothing.
  * Leaving the app inside the window queues it (Q320). The last action of the day prevails; a second relapse first commits the previous one.
  */
 recordNegative(habitId:string,status:NegativeStatus,day?:string,hold?:number) {
  const context=this.snapshot.local?.profile.timeContext,open=this.relapse;
  const target=day??(context?getDayKey(new Date(this.clock.now()),context.timezone,context.dayStartHour):null);
  const same=open!==null&&open.habitId===habitId&&open.dayKey===target;
  if(status==='relapse'&&same&&hold===undefined) return true;
  // G279: an answer of the assistant has no inverse command, so either answer stays local for `hold` ms, like a relapse.
  if((status==='relapse'||hold!==undefined)&&open&&!same) this.commitRelapse();
  return this.local(store=>{
   const now=new Date(this.clock.now()),timeContext=store.profile().timeContext,today=getDayKey(now,timeContext.timezone,timeContext.dayStartHour),dayKey=day??today;
   if(dayKey>today||dayKey<shiftDayKey(today,-6)) throw new Error('habit_unavailable');
   const habit=store.presentation(today).managementHabits.find(item=>item.habitId===habitId);
   // Q299/Q302: no record on an archived habit, nor before the series of a reactivated one.
   const writable=()=>{const detail=this.detailOf(store,habitId,today);return detail&&!detail.archived&&dayKey>=detail.retroFrom?detail:null;};
   if(!habit?.negative||!writable()) throw new Error('habit_unavailable');
   if(same) this.dropRelapse();
   if(writable()?.lastDays.find(item=>item.dayKey===dayKey)?.state===status) {this.refresh();return;}
   const command={type:'habit.recordNegative' as const,habitId,dayKey,timeContext,status},at=now.toISOString();
   if(status==='resisted'&&hold===undefined) {store.enqueue(command,this.nextId(),at);return;}
   const cancel=this.clock.schedule(hold??TASK_UNDO_WINDOW_MS,()=>this.commitRelapse());
   store.setDraft(command,at);
   this.relapse={habitId,title:habit.title,dayKey,at,store,cancel,status};
   this.refresh();
  });
 }
 undoRelapse() {
  if(!this.relapse) return;
  this.dropRelapse();this.refresh();
 }
 private dropRelapse() {
  const relapse=this.relapse;
  if(!relapse) return;
  relapse.cancel();this.relapse=null;relapse.store.setDraft(null);
 }
 private commitRelapse() {
  const relapse=this.relapse;
  if(!relapse||this.deferred(relapse,()=>this.commitRelapse())) return;
  this.dropRelapse();
  if(!this.local(store=>this.enqueueRelapse(store,relapse))) this.refresh();
 }
 private enqueueRelapse(store:AccountStore,{habitId,dayKey,at,status}:{habitId:string;dayKey:string;at:string;status:NegativeStatus}) {
  store.enqueue({type:'habit.recordNegative',habitId,dayKey,timeContext:store.profile().timeContext,status},this.nextId(),at);
 }
 /**
  * Q320: the app is going to the background or closing, and may never run again. The relapse already shown is queued now,
  * even during another action, in the account it was made in; otherwise its day would turn into one without a relapse.
  */
 leave() {
  this.voice.leave();
  const relapse=this.relapse;
  if(!relapse||this.stopped) return;
  this.dropRelapse();
  try {this.enqueueRelapse(relapse.store,relapse);} catch(error) {this.error=this.message(error,true);}
  this.refresh();
 }
 addHabitContribution(habitId:string,input:string,day?:string) {
  const amount=parseHabitAmount(input);
  if(!amount) {this.error=pt.invalidHabitAmount;this.refresh();return false;}
  return this.changeHabitContribution(habitId,{amount},day);
 }
 /** REQ-IA-002: the same record as the quantity sheet, returning the id of the contribution for its undo (REQ-IA-004). */
 addHabitAmount(habitId:string,input:string,day?:string):string|null {
  const amount=parseHabitAmount(input);
  if(!amount) {this.error=pt.invalidHabitAmount;this.failure={code:'invalid_amount',message:pt.invalidHabitAmount};this.refresh();return null;}
  const contributionId=this.nextId();
  return this.changeHabitContribution(habitId,{amount,contributionId:null,id:contributionId},day)?contributionId:null;
 }
 revertHabitContribution(habitId:string,contributionId:string,day?:string) {
  return this.changeHabitContribution(habitId,{contributionId},day);
 }
 private changeHabitContribution(habitId:string,change:{amount:string;contributionId?:null;id?:string}|{contributionId:string},day?:string) {
  return this.local(store=>{
   const at=new Date(this.clock.now()),timeContext=store.profile().timeContext;
   const today=getDayKey(at,timeContext.timezone,timeContext.dayStartHour),dayKey=day??today;
   // REQ-HAB-006 / Q293: a past day only within the last 7 logical days, never in the future.
   if(dayKey>today||dayKey<shiftDayKey(today,-6)) throw new Error('habit_unavailable');
   if(day!==undefined) {const detail=this.detailOf(store,habitId,today);if(!detail||detail.archived||dayKey<detail.retroFrom) throw new Error('habit_unavailable');}
   const habit=day===undefined?store.view(dayKey).habits.find(item=>item.habitId===habitId)?.quantitative:store.habitQuantityOn(habitId,dayKey);
   if(!habit) throw new Error('habit_unavailable');
   const context={habitId,dayKey,timeContext};
   if(typeof change.contributionId==='string') {
    const contributionId=change.contributionId;
    if(!habit.contributions.some(entry=>entry.contributionId===contributionId)) throw new Error('habit_unavailable');
    store.enqueue({type:'habit.revertContribution',...context,contributionId},this.nextId(),at.toISOString());
   } else if('amount' in change) {
    store.enqueue({type:'habit.addContribution',...context,contributionId:change.id??this.nextId(),amount:change.amount},this.nextId(),at.toISOString());
   }
  });
 }
 /** `type` replaces the configuration of a habit without records at once (Q323); a target or schedule alone is a dated proposal. */
 edit(habitId:string,baseline:HabitDraft,draft:HabitDraft,proposedTarget?:string,proposedSchedule?:HabitSchedule,type?:HabitTypeChange) {
  const title=draft.title===baseline.title?baseline.title:draft.title.normalize('NFC').trim();
  if(!validHabitTitle(title)) {this.error=pt.invalidHabit;this.refresh();return false;}
  if(draft.reminderTimes&&!validReminderTimes(draft.reminderTimes)) {this.error=pt.invalidReminderTimes;this.refresh();return false;}
  const targetAmount=proposedTarget===undefined?undefined:parseHabitAmount(proposedTarget);
  if(proposedSchedule&&!validHabitSchedule(proposedSchedule)) {this.error=pt.invalidHabitSchedule(proposedSchedule.scheduleKind);this.refresh();return false;}
  if(targetAmount===null) {this.error=pt.invalidHabitAmount;this.refresh();return false;}
  const fields=type&&this.typeFields(type);
  if(fields===null) return false;
  const saved=this.local(store=>{
   const habits=store.presentation(this.snapshot.day!).managementHabits;
   const habit=habits.find(habit=>habit.habitId===habitId);
   if(!habit||targetAmount!==undefined&&!habit.quantitative||proposedSchedule&&(habit.quantitative||habit.negative)) throw new Error('habit_unavailable');
   // Q130: a record made or received while the form was open fixes the type.
   if(fields&&habit.typeLocked) throw new Error('habit_type_locked');
   if(habits.some(habit=>habit.habitId!==habitId&&!habit.archived&&titleKey(habit.title)===titleKey(title))) throw new Error('duplicate_habit');
   const patch:Extract<import('../../core/sync/protocol.ts').Command,{type:'habit.patchMetadata'}>['patch']={};
   if(title!==baseline.title) patch.title=title;
   // Preserve unknown existing keys. Only a newly selected key needs catalogue validation.
   if(draft.iconKey!==baseline.iconKey) {
    if(draft.iconKey!==null&&!Object.hasOwn(habitIcons,draft.iconKey)) throw new Error('invalid_metadata');
    patch.iconKey=draft.iconKey;
   }
   if(draft.colorToken!==baseline.colorToken) {
    const colors:readonly string[]=[...Object.keys(habitPickerColors),'green'];
    if(draft.colorToken!==null&&!colors.includes(draft.colorToken)) throw new Error('invalid_metadata');
    patch.colorToken=draft.colorToken;
   }
   if(draft.reminderTimes!==undefined&&draft.reminderTimes.join(',')!==(baseline.reminderTimes??[]).join(','))
    patch.reminderTimes=[...draft.reminderTimes];
   const intents:Command[]=[];
   if(Object.keys(patch).length) intents.push({type:'habit.patchMetadata',habitId,patch});
   if(targetAmount!==undefined) intents.push({type:'habit.proposeRule',habitId,targetAmount});
   if(proposedSchedule) intents.push({type:'habit.proposeRule',habitId,schedule:proposedSchedule});
   if(fields) intents.push({type:'habit.correctType',habitId,timeContext:store.profile().timeContext,...fields});
   if(intents.length) {
    const occurredAt=new Date(this.clock.now()).toISOString();
    store.enqueueBatch(intents.map(command=>({command,operationId:this.nextId(),occurredAt})));
   }
  });
  if(saved&&draft.reminderTimes?.length&&draft.reminderTimes.join(',')!==(baseline.reminderTimes??[]).join(',')) this.offerNotificationPermission();
  return saved;
 }
 move(habitId:string,direction:-1|1) {
  return this.local(store=>{
   const habits=[...store.presentation(this.snapshot.day!).managementHabits],index=habits.findIndex(habit=>habit.habitId===habitId),target=index+direction;
   if(index<0) throw new Error('habit_unavailable');
   if(target<0||target>=habits.length) return;
   [habits[index],habits[target]]=[habits[target]!,habits[index]!];
   // Integer positions resolve ties deterministically; each intent changes only order.
   const occurredAt=new Date(this.clock.now()).toISOString();
   store.enqueueBatch(habits.flatMap((habit,sortOrder)=>habit.sortOrder===sortOrder?[]:[{command:{type:'habit.patchMetadata' as const,habitId:habit.habitId,patch:{sortOrder}},operationId:this.nextId(),occurredAt}]));
  });
 }
 delete(habitId:string) {
  return this.local(store=>{
   if(!store.presentation(this.snapshot.day!).managementHabits.some(habit=>habit.habitId===habitId)) throw new Error('habit_unavailable');
   if(this.relapse?.habitId===habitId) this.dropRelapse();
   store.enqueue({type:'habit.delete',habitId},this.nextId(),new Date(this.clock.now()).toISOString());
  });
 }
 /** REQ-TAR-001: only the title is required; without a deadline the task goes to "Sem data". */
 createTask(title:string) {
  if(!taskTitleCounter(title).valid) {this.error=pt.invalidTask;this.refresh();return false;}
  return this.local(store=>{
   const at=new Date(this.clock.now()).toISOString();
   store.enqueue({type:'task.create',taskId:this.nextId(),title:normalizeTaskTitle(title),notes:null,priority:'none',dueDate:null,dueAt:null,
    parentId:null,tagIds:[],reminderEnabled:true,sortOrder:0,createdAt:at},this.nextId(),at);
  });
 }
 /** Q97: the quick switch only alternates todo and done; `expectedDone` guards against a stale row. */
 toggleTask(taskId:string,expectedDone:boolean) {
  return this.local(store=>{
   const context=store.profile().timeContext,now=this.clock.now(),at=new Date(now).toISOString();
   const civil=getDayKey(new Date(now),context.timezone,0),day=getDayKey(new Date(now),context.timezone,context.dayStartHour);
   // Subtasks are toggled from the edit screen too (issue 04), so the lookup covers every visible task.
   const task=store.presentation(day,civil,this.deletion?.hidden).taskDetails.tasks.find(item=>item.taskId===taskId);
   if(!task) throw new Error('task_unavailable');
   if((task.status==='done')!==expectedDone||task.status==='canceled'||task.status==='skipped') return;
   // REQ-TAR-005b: the successor was already used on this device; nothing is queued and the reason is shown.
   if(expectedDone&&store.presentation(day,civil,this.deletion?.hidden).taskDetails.undoBlocked.has(taskId)) throw new Error('successor_in_use');
   store.enqueue(expectedDone?{type:'task.uncomplete',taskId}:this.completion(store,taskId,at),this.nextId(),at);
  });
 }
 // --- Issue 05 (slice 6): search, manual order and batch reschedule of tasks ---
 /** REQ-TAR-009: reads the local index only; empty while no account is open, null when the local read fails. */
 searchTasks(query:string):SearchHit[]|null {
  if(this.snapshot.gate!=='account'||!this.snapshot.key) return [];
  try {return this.runtime.session.account().searchTasks(query,this.deletion?.hidden);}
  catch {return null;}
 }
 /**
  * REQ-TAR-003 / Q207: moves a task to `target` inside its group; the changed positions go in one local transaction.
  * Returns false when the move leaves the slot of same priority and time (refused) or could not be persisted.
  */
 moveTask(taskId:string,target:number):boolean {
  let moved=false;
  const persisted=this.local(store=>{
   const context=store.profile().timeContext,now=this.clock.now();
   const civil=getDayKey(new Date(now),context.timezone,0),day=getDayKey(new Date(now),context.timezone,context.dayStartHour);
   const group=store.presentation(day,civil,this.deletion?.hidden).tasks.groups.find(item=>item.tasks.some(task=>task.taskId===taskId));
   if(!group) throw new Error('task_unavailable');
   const result=reorderWithinGroup(group.tasks,taskId,target);
   if(result.kind!=='moved') {moved=result.kind==='unchanged';return;}
   const occurredAt=new Date(now).toISOString();
   store.enqueueBatch(result.patches.map(patch=>({command:{type:'task.patch' as const,taskId:patch.taskId,patch:{sortOrder:patch.sortOrder}},operationId:this.nextId(),occurredAt})));
   moved=true;
  });
  return persisted&&moved;
 }
 /**
  * spec/03 §2, Q199: "reagendar todas para hoje" for the overdue group, as one local transaction of `task.patch`.
  * Q235: `taskIds` limits it to the overdue tasks shown under a tag filter. Q236: a task inside its 5 s undo window
  * is hidden from the presentation, so it is never part of the batch.
  */
 rescheduleOverdue(taskIds?:readonly string[]):boolean {
  return this.local(store=>{
   const context=store.profile().timeContext,now=this.clock.now();
   const civil=getDayKey(new Date(now),context.timezone,0),day=getDayKey(new Date(now),context.timezone,context.dayStartHour);
   const only=taskIds?new Set(taskIds):null;
   const overdue=(store.presentation(day,civil,this.deletion?.hidden).tasks.groups.find(group=>group.key==='overdue')?.tasks??[]).filter(task=>!only||only.has(task.taskId));
   const occurredAt=new Date(now).toISOString();
   const patches=rescheduleToToday(overdue,civil,context.timezone);
   if(patches.length) store.enqueueBatch(patches.map(item=>({command:{type:'task.patch' as const,taskId:item.taskId,patch:item.patch},operationId:this.nextId(),occurredAt})));
  });
 }
 // --- end of issue 05 block ---
 // ---- Issue 04: edition, deletion with local undo, subtasks and tags (REQ-TAR-002/004/007/008). ----
 private details(store:AccountStore) {
  const context=store.profile().timeContext,now=this.clock.now();
  return store.presentation(getDayKey(new Date(now),context.timezone,context.dayStartHour),getDayKey(new Date(now),context.timezone,0),this.deletion?.hidden).taskDetails;
 }
 /**
  * Issue 07 / Q194: completing or skipping an occurrence carries the client ids of the successor the engine projects
  * (null when the series ends there). `planned` replaces the stored series when the same save splits it first.
  */
 private successor(store:AccountStore,taskId:string,at:string,planned?:{series:SeriesPlan;position:number}):Successor|null {
  const context=store.profile().timeContext,details=this.details(store),task=details.tasks.find(item=>item.taskId===taskId);
  if(!task) return null;
  const series=planned?.series??activeSeries(task,details.series),position=planned?.position??task.seriesPosition;
  if(!series||position===null) return null;
  // Q195 (issue 08): redoing after an accepted undo restores the withdrawn successor with its own ids.
  const restored=planned?null:withdrawnSuccessor(details.withdrawn,task);
  if(restored) return {successorTaskId:restored.taskId,successorSubtaskIds:details.withdrawn.filter(child=>child.parentId===restored.taskId)
   .sort((a,b)=>a.sortOrder-b.sortOrder||a.createdAt.localeCompare(b.createdAt)).map(child=>child.taskId)};
  const next=plannedSuccessor(series,position,getDayKey(new Date(Date.parse(at)),context.timezone,0));
  return next?{successorTaskId:this.nextId(),successorSubtaskIds:series.templateSubtasks.map(()=>this.nextId())}:{successorTaskId:null,successorSubtaskIds:[]};
 }
 private completion(store:AccountStore,taskId:string,at:string,planned?:{series:SeriesPlan;position:number}):Command {
  const context=store.profile().timeContext,successor=this.successor(store,taskId,at,planned);
  return {type:'task.complete',taskId,completedAt:at,dayKey:getDayKey(new Date(Date.parse(at)),context.timezone,context.dayStartHour),timeContext:context,...successor};
 }
 /**
  * Q106 / Q177: "Pular esta" consumes the position without XP and generates the next occurrence. Q238 (16/11/2026):
  * like a deletion (Q98), it stays only in memory for 5 s, hiding the occurrence; undoing sends nothing, and the
  * `task.skipOccurrence` is queued at the end of the window with the instant of the tap.
  */
 skipOccurrence(taskId:string) {
  if(this.deletion) this.commitDeletion();
  return this.local(store=>{
   const details=this.details(store),task=details.tasks.find(item=>item.taskId===taskId);
   if(!task||!activeSeries(task,details.series)) throw new Error('task_unavailable');
   const at=new Date(this.clock.now()).toISOString(),cancel=this.clock.schedule(TASK_UNDO_WINDOW_MS,()=>this.commitDeletion());
   this.deletion={kind:'skip',taskId,title:task.title,subtasks:0,hidden:new Set([taskId]),at,cancel,seriesId:null};
   this.refresh();
  });
 }
 private commitSkip(taskId:string,at:string) {
  return this.local(store=>{
   const successor=this.successor(store,taskId,at)??{successorTaskId:null,successorSubtaskIds:[]};
   store.enqueue({type:'task.skipOccurrence',taskId,timeContext:store.profile().timeContext,...successor},this.nextId(),at);
  });
 }
 /**
  * REQ-TAR-002: only changed fields become a `task.patch` (LWW per field). `done` is reached only by `task.complete` and
  * reopened to `todo` by `task.uncomplete`; `doing`/`canceled` are patches. `withSubtasks` completes the open subtasks
  * first when the parent is completed by edition (Q203).
  */
 saveTask(taskId:string,draft:TaskDraft,withSubtasks=false,scope:SeriesScope='this') {
  const counter=taskTitleCounter(draft.title),notes=draft.notes.normalize('NFC').trim();
  if(!counter.valid) {this.error=pt.invalidTask;this.refresh();return false;}
  if(Array.from(notes).length>TASK_NOTES_MAX) {this.error=pt.invalidNotes;this.refresh();return false;}
  if(draft.tagIds.length>TASK_TAG_LIMIT) {this.error=pt.tagLimit;this.refresh();return false;}
  let offerReminder=false;
  const saved=this.local(store=>{
   const details=this.details(store),all=details.tasks,task=all.find(item=>item.taskId===taskId);
   if(!task) throw new Error('task_unavailable');
   const subtask=task.parentId!==null,patch:TaskPatch={},title=normalizeTaskTitle(draft.title);
   const context=store.profile().timeContext,now=this.clock.now(),today=getDayKey(new Date(now),context.timezone,0);
   // Issue 07: the rule of the form against the rule seen from this occurrence (remaining COUNT, Q103).
   const active=subtask?null:activeSeries(task,details.series),baseline=occurrenceRule(active,task.seriesPosition);
   const recurrence=subtask||draft.recurrence===undefined?baseline:draft.recurrence;
   const split=recurrence!==null&&(active===null||scope==='following'||recurrence!==baseline);
   let deadline={dueDate:draft.dueDate,dueAt:draft.dueAt};
   // Q105: a recurrence set on a task without deadline anchors on today, which becomes its date.
   if(split&&deadline.dueDate===null&&deadline.dueAt===null) deadline={dueDate:today,dueAt:null};
   if(title!==task.title) patch.title=title;
   if((notes||null)!==task.notes) patch.notes=notes||null;
   if(draft.priority!==task.priority) patch.priority=draft.priority;
   if(!subtask&&(deadline.dueDate!==task.dueDate||deadline.dueAt!==task.dueAt)) Object.assign(patch,deadline);
   if(!subtask&&(deadline.dueDate||deadline.dueAt)&&draft.reminderEnabled!==undefined&&draft.reminderEnabled!==task.reminderEnabled)
    patch.reminderEnabled=draft.reminderEnabled;
   if([...draft.tagIds].sort().join()!==[...task.tagIds].sort().join()) patch.tagIds=[...draft.tagIds];
   const at=new Date(now).toISOString(),intents:{command:Command;operationId:string;occurredAt:string}[]=[];
   const status=draft.status,previous=task.status,closed=previous==='done'||previous==='canceled';
   offerReminder=!subtask&&Boolean(deadline.dueDate||deadline.dueAt)&&(patch.reminderEnabled??task.reminderEnabled)&&(status==='todo'||status==='doing');
   // REQ-TAR-005b: reopening a closed occurrence whose successor was already used is refused before anything is queued.
   if(closed&&(status==='todo'||status==='doing')&&details.undoBlocked.has(taskId)) throw new Error('successor_in_use');
   // Q237: canceling the open occurrence of a series generates the next one; it goes after the rule change, if any.
   const cancel=status==='canceled'&&!closed&&task.seriesId!==null;
   if(status!==previous&&status!=='done'&&!(previous==='done'&&status==='todo')&&!cancel) patch.status=status;
   if(Object.keys(patch).length) intents.push({command:{type:'task.patch',taskId,patch},operationId:this.nextId(),occurredAt:at});
   let planned:{series:SeriesPlan;position:number}|undefined;
   if(split) {
    // Q103 / Q193: "esta e as próximas" (or a new rule) starts a series on this occurrence, as edited, and ends the old one.
    const anchorDate=anchorFor(deadline,context.timezone,today),seriesId=this.nextId();
    const verdict=checkRule(recurrence,anchorDate);
    if(!verdict.ok) throw new Error('invalid_recurrence');
    intents.push({command:{type:'series.split',taskId,seriesId,rrule:recurrence,anchorDate},operationId:this.nextId(),occurredAt:at});
    planned={series:{rrule:recurrence,anchorDate,endedAt:null,templateSubtasks:all.filter(child=>child.parentId===taskId)
      .sort((a,b)=>a.sortOrder-b.sortOrder||a.createdAt.localeCompare(b.createdAt)).map(child=>child.title)},position:1};
   } else if(recurrence===null&&active!==null) intents.push({command:{type:'series.end',seriesId:active.seriesId},operationId:this.nextId(),occurredAt:at});
   if(status!==previous&&status==='done') {
    if(withSubtasks) for(const child of all) if(child.parentId===taskId&&(child.status==='todo'||child.status==='doing'))
     intents.push({command:this.completion(store,child.taskId,at),operationId:this.nextId(),occurredAt:at});
    intents.push({command:this.completion(store,taskId,at,planned),operationId:this.nextId(),occurredAt:at});
   }
   if(cancel) {
    const successor=recurrence===null?null:this.successor(store,taskId,at,planned);
    intents.push({command:{type:'task.patch',taskId,patch:{status:'canceled'},...(successor?{timeContext:context,...successor}:{})},operationId:this.nextId(),occurredAt:at});
   }
   if(previous==='done'&&status==='todo') intents.push({command:{type:'task.uncomplete',taskId},operationId:this.nextId(),occurredAt:at});
   if(intents.length) store.enqueueBatch(intents);
  });
  if(saved&&offerReminder) this.offerNotificationPermission();
  return saved;
 }
 /** Q203: "Concluir todas" completes the open subtasks with the parent; reopening the parent never reopens them. */
 completeTask(taskId:string,withSubtasks:boolean) {
  return this.local(store=>{
   const all=this.details(store).tasks,task=all.find(item=>item.taskId===taskId);
   if(!task) throw new Error('task_unavailable');
   if(task.status==='done'||task.status==='canceled'||task.status==='skipped') return;
   const at=new Date(this.clock.now()).toISOString(),targets=[...(withSubtasks?all.filter(child=>child.parentId===taskId&&(child.status==='todo'||child.status==='doing')):[]),task];
   store.enqueueBatch(targets.map(target=>({command:this.completion(store,target.taskId,at),operationId:this.nextId(),occurredAt:at})));
  });
 }
 /** REQ-TAR-007: one level, no deadline, at most 50 per parent. */
 addSubtask(parentId:string,title:string) {
  if(!taskTitleCounter(title).valid) {this.error=pt.invalidTask;this.refresh();return false;}
  return this.local(store=>{
   const all=this.details(store).tasks,parent=all.find(item=>item.taskId===parentId);
   if(!parent||parent.parentId!==null) throw new Error('task_unavailable');
   const count=all.filter(item=>item.parentId===parentId).length;
   if(count>=SUBTASK_LIMIT) throw new Error('subtask_limit');
   const at=new Date(this.clock.now()).toISOString();
   store.enqueue({type:'task.create',taskId:this.nextId(),title:normalizeTaskTitle(title),notes:null,priority:'none',dueDate:null,dueAt:null,
    parentId,tagIds:[],reminderEnabled:true,sortOrder:count,createdAt:at},this.nextId(),at);
  });
 }
 /**
  * Q98/Q178: the deletion stays only in memory for 5 s, hiding the task and its subtasks; undoing sends nothing and
  * closing the app inside the window queues nothing. A second deletion first commits the previous one.
  */
 deleteTask(taskId:string,window=TASK_UNDO_WINDOW_MS) {return this.startDeletion(taskId,false,window);}
 /**
  * Q106: "Excluir a série" ends the series and deletes this open occurrence; completed occurrences stay in the history.
  * It uses the same 5 s local undo (Q98): `series.end` and `task.delete` are queued together at the end of the window.
  */
 deleteSeries(taskId:string) {return this.startDeletion(taskId,true);}
 private startDeletion(taskId:string,series:boolean,window=TASK_UNDO_WINDOW_MS) {
  if(this.deletion) this.commitDeletion();
  return this.local(store=>{
   const details=this.details(store),all=details.tasks,task=all.find(item=>item.taskId===taskId);
   if(!task) throw new Error('task_unavailable');
   const owner=series?activeSeries(task,details.series):null;
   if(series&&!owner) throw new Error('task_unavailable');
   const subtasks=all.filter(item=>item.parentId===taskId).length,at=new Date(this.clock.now()).toISOString();
   const cancel=this.clock.schedule(window,()=>this.commitDeletion());
   this.deletion={kind:'delete',taskId,title:task.title,subtasks,hidden:new Set([taskId]),at,cancel,seriesId:owner?.seriesId??null};
   this.refresh();
  });
 }
 undoDeletion() {
  if(!this.deletion) return;
  this.dropDeletion();this.refresh();
 }
 private dropDeletion() {this.deletion?.cancel();this.deletion=null;}
 private commitDeletion() {
  const deletion=this.deletion;
  if(!deletion||this.deferred(deletion,()=>this.commitDeletion())) return;
  this.dropDeletion();
  if(deletion.kind==='skip') {if(!this.commitSkip(deletion.taskId,deletion.at)) this.refresh();return;}
  const intents:{command:Command;operationId:string;occurredAt:string}[]=[];
  if(deletion.seriesId!==null) intents.push({command:{type:'series.end',seriesId:deletion.seriesId},operationId:this.nextId(),occurredAt:deletion.at});
  intents.push({command:{type:'task.delete',taskId:deletion.taskId},operationId:this.nextId(),occurredAt:deletion.at});
  if(!this.local(store=>store.enqueueBatch(intents))) this.refresh();
 }
 createTag(name:string,colorToken:string|null) {
  const counter=tagNameCounter(name);
  if(!counter.valid) {this.error=pt.invalidTagName;this.refresh();return false;}
  return this.local(store=>{
   if(tagNameTaken(this.details(store).tags,counter.name,null)) throw new Error('duplicate_tag');
   store.enqueue({type:'tag.create',tagId:this.nextId(),name:counter.name,colorToken},this.nextId(),new Date(this.clock.now()).toISOString());
  });
 }
 patchTag(tagId:string,changes:{name?:string;colorToken?:string|null}) {
  const counter=changes.name===undefined?null:tagNameCounter(changes.name);
  if(counter&&!counter.valid) {this.error=pt.invalidTagName;this.refresh();return false;}
  return this.local(store=>{
   const tags=this.details(store).tags,tag=tags.find(item=>item.tagId===tagId);
   if(!tag) throw new Error('tag_unavailable');
   const patch:{name?:string;colorToken?:string|null}={};
   if(counter&&counter.name!==tag.name) {if(tagNameTaken(tags,counter.name,tagId)) throw new Error('duplicate_tag');patch.name=counter.name;}
   if(changes.colorToken!==undefined&&changes.colorToken!==tag.colorToken) patch.colorToken=changes.colorToken;
   if(Object.keys(patch).length) store.enqueue({type:'tag.patch',tagId,patch},this.nextId(),new Date(this.clock.now()).toISOString());
  });
 }
 /** REQ-TAR-008: removes the tag from every task; tasks stay. */
 deleteTag(tagId:string) {
  return this.local(store=>{
   if(!this.details(store).tags.some(tag=>tag.tagId===tagId)) throw new Error('tag_unavailable');
   store.enqueue({type:'tag.delete',tagId},this.nextId(),new Date(this.clock.now()).toISOString());
  });
 }
 // ---- Spec/05: what the assistant executes, through the same local commands as the screens (REQ-IA-002). ----
 /** REQ-IA-002b: why the last local write failed (a short code for the report and the message of the screens), once. */
 takeFailure():{code:string;message:string} {
  const failure=this.failure??{code:this.busy?'busy':'local_failure',message:this.error??pt.localFailure};
  this.failure=null;this.error=null;this.refresh();
  return failure;
 }
 /** `task.create` with the deadline already converted by the form's function (Q94); returns the id of the new task. */
 createTaskWith(fields:{title:string;notes:string|null;priority:TaskPriority;dueDate:string|null;dueAt:string|null}):string|null {
  const notes=fields.notes?.normalize('NFC').trim()||null;
  const invalid=(code:string,message:string)=>{this.error=message;this.failure={code,message};this.refresh();return null;};
  if(!taskTitleCounter(fields.title).valid) return invalid('invalid_task',pt.invalidTask);
  if(notes!==null&&Array.from(notes).length>TASK_NOTES_MAX) return invalid('invalid_notes',pt.invalidNotes);
  if(fields.dueDate!==null&&fields.dueAt!==null) return invalid('invalid_deadline',pt.localFailure);
  let taskId:string|null=null;
  const saved=this.local(store=>{
   const at=new Date(this.clock.now()).toISOString();
   const deadline=fields.dueDate!==null?{dueDate:fields.dueDate,dueAt:null}:fields.dueAt!==null?{dueDate:null,dueAt:fields.dueAt}:{dueDate:null,dueAt:null};
   store.enqueue({type:'task.create',taskId:taskId=this.nextId(),title:normalizeTaskTitle(fields.title),notes,priority:fields.priority,...deadline,
    parentId:null,tagIds:[],reminderEnabled:true,sortOrder:0,createdAt:at},this.nextId(),at);
  });
  return saved?taskId:null;
 }
 /** The habit form's creation, without icon or color (the app falls back to the defaults); returns the id of the new habit. */
 createHabitWith(title:string,type:{habitType:'binary';schedule:HabitSchedule}|{habitType:'negative'}|{habitType:'quantitative';targetAmount:string;unit:string},reminderTimes?:string[]):string|null {
  return this.createHabit(title,null,null,false,reminderTimes,type.habitType==='quantitative'?{targetAmount:type.targetAmount,unit:type.unit}:undefined,
   type.habitType==='binary'?type.schedule:DAILY_HABIT,type.habitType==='negative');
 }
 /** REQ-IA-004: the inverse of a creation is its deletion, queued at once (the undo itself is not undone). */
 removeTask(taskId:string) {
  return this.local(store=>{
   if(!this.details(store).tasks.some(task=>task.taskId===taskId)) throw new Error('task_unavailable');
   store.enqueue({type:'task.delete',taskId},this.nextId(),new Date(this.clock.now()).toISOString());
  });
 }
 /** Undoes only the deletion of this task, so a later deletion made on the screens is never cancelled by mistake. */
 undoTaskDeletion(taskId:string) {
  if(this.deletion?.taskId!==taskId||this.deletion.kind!=='delete') return false;
  this.dropDeletion();this.refresh();return true;
 }
 /** G279: deleting a habit has no inverse on the server, so it stays only here for `window` ms; undoing sends nothing. */
 holdHabitDeletion(habitId:string,window:number) {
  if(this.habitRemoval) this.commitHabitRemoval();
  return this.local(store=>{
   const habit=store.presentation(this.snapshot.day!).managementHabits.find(item=>item.habitId===habitId);
   if(!habit) throw new Error('habit_unavailable');
   const cancel=this.clock.schedule(window,()=>this.commitHabitRemoval());
   this.habitRemoval={habitId,title:habit.title,cancel};
   this.refresh();
  });
 }
 undoHabitDeletion(habitId:string) {
  if(this.habitRemoval?.habitId!==habitId) return false;
  this.habitRemoval.cancel();this.habitRemoval=null;this.refresh();return true;
 }
 private commitHabitRemoval() {
  const removal=this.habitRemoval;
  if(!removal||this.deferred(removal,()=>this.commitHabitRemoval())) return;
  removal.cancel();this.habitRemoval=null;
  if(!this.delete(removal.habitId)) this.refresh();
 }
 /** G279: undoes an answer of a negative habit still held on this device; nothing was queued. */
 undoHeldNegative(habitId:string,dayKey:string) {
  if(this.relapse?.habitId!==habitId||this.relapse.dayKey!==dayKey) return false;
  this.dropRelapse();this.refresh();return true;
 }
 /**
  * Issue 04 (Q194, G279): an event for the primary Google calendar. Creating it has no inverse on the server, so it waits in
  * the local queue for `window` ms; it is already shown in the Agenda, marked. Returns its id (null when nothing was saved).
  */
 holdNewEvent(fields:Omit<Extract<Command,{type:'event.create'}>,'type'|'calendarEventId'>,window:number):string|null {
  const title=fields.title.normalize('NFC').trim(),location=fields.location?.normalize('NFC').trim()||null;
  let calendarEventId:string|null=null;
  const saved=this.local(store=>{
   if(!store.calendarConnection()) throw new Error('google_not_connected');
   if(!title) throw new Error('event_unavailable');
   const now=this.clock.now();
   store.enqueueHeld({type:'event.create',...fields,title,location,calendarEventId:calendarEventId=this.nextId()},this.nextId(),new Date(now).toISOString(),now+window);
   this.refresh();
  });
  return saved?calendarEventId:null;
 }
 /** Moves the end of the wait of an event still here, while the person answers Google's consent. */
 extendHeldEvent(calendarEventId:string,until:number) {return this.local(store=>{if(store.holdEvent(calendarEventId,until)) this.refresh();});}
 undoHeldEvent(calendarEventId:string) {return this.local(store=>{if(!store.cancelHeldEvent(calendarEventId)) throw new Error('event_sent');});}
 /** REQ-AGD-014a: "Tentar de novo". A creation the server refused goes again whole; one Google did not take, by its id. */
 retryEvent(calendarEventId:string) {
  return this.local(store=>{
   const at=new Date(this.clock.now()).toISOString();
   const refused=this.refusedEvent(store,calendarEventId);
   if(refused) {store.correct([{operationId:refused.operation.operationId,replacementId:this.nextId()}]);return;}
   const event=store.calendarEvents().find(item=>item.calendarEventId===calendarEventId);
   if(!event) throw new Error('event_unavailable');
   // Another device may have sent it already; asking twice from here changes nothing either.
   if(event.syncStatus==='failed') store.enqueue({type:'event.retry',calendarEventId},this.nextId(),at);
  });
 }
 /** REQ-AGD-014b: "Descartar". A creation the server refused exists only here; one Google did not take leaves every device. */
 discardEvent(calendarEventId:string) {
  return this.local(store=>{
   const refused=this.refusedEvent(store,calendarEventId);
   if(refused) {store.discard([refused.operation.operationId]);return;}
   const event=store.calendarEvents().find(item=>item.calendarEventId===calendarEventId);
   if(event?.syncStatus==='failed') store.enqueue({type:'event.discard',calendarEventId},this.nextId(),new Date(this.clock.now()).toISOString());
  });
 }
 private refusedEvent(store:AccountStore,calendarEventId:string) {
  return store.recovery().find(({operation:{command},resolution})=>!resolution&&command.type==='event.create'&&command.calendarEventId===calendarEventId);
 }
 /** REQ-IA-004a (G275): the outcome of a proposal goes through the normal sync queue, so it also works offline. */
 reportAssistantAction(report:Omit<AssistantActionReport,'type'>) {
  return this.local(store=>store.enqueue({type:'assistantAction.report',...report},this.nextId(),new Date(this.clock.now()).toISOString()));
 }
 /** REQ-IA-002c: what the local copy knows about some logical days, for `query_data`; read only, null without an account. */
 habitDays(dayKeys:readonly string[]):{dayKey:string;due:number;done:number;xp:number}[]|null {
  if(this.snapshot.gate!=='account'||!this.snapshot.key) return null;
  try {
   const store=this.runtime.session.account();
   return dayKeys.map(dayKey=>{const view=store.presentation(dayKey);return {dayKey,due:view.habits.length,done:view.habits.filter(habit=>habit.done).length,xp:view.todayXp};});
  } catch {return null;}
 }
 /** Q185 (spec/06 §8): revoking the AI consent is valid here at once, even offline; the server hears of it when the network returns. */
 revokeAiConsentLocally() {return this.local(store=>store.setAiConsentRevocation(new Date(this.clock.now()).toISOString()));}
 /** The server confirmed the revocation (or a new consent replaced it): the local mark goes. */
 forgetAiConsentRevocation() {
  if(this.snapshot.gate!=='account'||!this.snapshot.key) return;
  try {this.runtime.session.account().setAiConsentRevocation(null);} catch {/* The mark stays and is sent again. */}
 }
 logout() {
  // Logout fences immediately even if an older remote action is still waiting.
  if(this.snapshot.gate==='logout'&&this.busy) return Promise.resolve();
  this.busy=false;return this.perform(async()=>{
   try {await this.runtime.session.logout();}
   finally {await this.notificationReconciliation;}
  });
 }
 retry() {return this.perform(async()=>{
  if(this.runtime.recovery()) {
   await this.runtime.retryDatabase();
   if(!this.runtime.recovery()&&!this.detach.length) this.detach.push(this.runtime.session.subscribe(this.refresh),this.runtime.sync.subscribe(this.refresh));
  } else if(this.runtime.session.vaultRecovery().unavailable||this.runtime.session.localState()==='logging_out') await this.runtime.session.retryVault();
  else this.runtime.sync.retry();
 },this.snapshot.gate==='account'&&this.runtime.session.vaultRecovery().unavailable);}
 correct(operationId:string,command:Command,dependentIds:string[]) {
  if(command.type==='habit.proposeRule'&&command.targetAmount!==undefined) {
   const targetAmount=parseHabitAmount(command.targetAmount);
   if(!targetAmount) {this.error=pt.invalidHabitAmount;this.refresh();return false;}
   command={...command,targetAmount};
  }
  const invalidSchedule=command.type==='habit.proposeRule'?command.schedule&&!validHabitSchedule(command.schedule)?command.schedule:undefined:
   command.type==='habit.create'&&!validHabitSchedule(command)?command:undefined;
  if(invalidSchedule) {this.error=pt.invalidHabitSchedule(invalidSchedule.scheduleKind);this.refresh();return false;}
  if('title' in command&&command.type!=='event.create') {
   const title=command.title.normalize('NFC').trim();
   if(!title||Array.from(title).length>120||Array.from(title).some(c=>/^[\uD800-\uDFFF]$/.test(c))) {this.error=pt.invalidHabit;this.refresh();return false;}
   command={...command,title};
  }
  if(command.type==='habit.patchMetadata'&&command.patch.title!==undefined) {
   const title=command.patch.title.normalize('NFC').trim();
   if(!title||Array.from(title).length>120||Array.from(title).some(c=>/^[\uD800-\uDFFF]$/.test(c))) {this.error=pt.invalidHabit;this.refresh();return false;}
   command={...command,patch:{...command.patch,title}};
  }
  return this.local(store=>{
   const item=store.recovery().find(item=>item.operation.operationId===operationId&&!item.resolution);
   if(!item||item.error.identity||item.error.code==='identity_dependency_unresolved') throw new Error('operation_not_recoverable');
   if(command.type==='habit.create'&&item.error.code==='id_content_conflict'&&!item.error.identity) command={...command,habitId:this.nextId()};
   store.correct([{operationId,replacementId:this.nextId(),command},...dependentIds.map(operationId=>({operationId,replacementId:this.nextId()}))]);
  });
 }
 /**
  * REQ-HAB-007 / Q130: the server refused a type correction because the habit already had a record. Archives that habit, which
  * keeps its history, and creates another one from today with the same title and look under the intended type.
  */
 replaceHabit(operationId:string) {
  return this.local(store=>{
   const item=store.recovery().find(item=>item.operation.operationId===operationId&&!item.resolution),refused=item?.operation.command;
   if(refused?.type!=='habit.correctType'||item?.error.code!=='habit_type_locked') throw new Error('operation_not_recoverable');
   const context=store.profile().timeContext,now=new Date(this.clock.now()),occurredAt=now.toISOString(),day=getDayKey(now,context.timezone,context.dayStartHour);
   const habits=store.presentation(day).managementHabits,habit=habits.find(habit=>habit.habitId===refused.habitId);
   if(!habit) throw new Error('habit_unavailable');
   if(habits.some(other=>other.habitId!==habit.habitId&&!other.archived&&titleKey(other.title)===titleKey(habit.title))) throw new Error('duplicate_habit');
   const fields:HabitTypeFields=refused.habitType==='quantitative'?{habitType:'quantitative',scheduleKind:'daily',unit:refused.unit,targetAmount:refused.targetAmount}:
    refused.habitType==='negative'?{habitType:'negative',scheduleKind:'daily'}:{habitType:'binary',...scheduleFields(refused)};
   const intents:Command[]=habit.archived?[]:[{type:'habit.patchMetadata',habitId:habit.habitId,patch:{archivedAt:occurredAt}}];
   intents.push({type:'habit.create',habitId:this.nextId(),title:habit.title,startDayKey:day,timeContext:context,iconKey:habit.iconKey??null,colorToken:habit.colorToken??null,
    sortOrder:habit.sortOrder??habits.length,...(habit.reminderTimes?.length?{reminderTimes:[...habit.reminderTimes]}:{}),...fields});
   store.enqueueBatch(intents.map(command=>({command,operationId:this.nextId(),occurredAt})));
   store.discard([operationId]);
  });
 }
 discard(operationId:string) {return this.local(store=>store.discard([operationId]));}
 clearError() {this.error=null;this.refresh();}
 /** REQ-CTA-012: online only; the file goes to the native share sheet. Local writes go on meanwhile. */
 async exportData():Promise<boolean> {
  const account=this.runtime.account,local=this.snapshot.local,key=this.snapshot.key;
  if(!account||!local||this.exporting||this.stopped||this.snapshot.gate!=='account') return false;
  if(!this.snapshot.online) {this.exportNotice={kind:'offline'};this.refresh();return false;}
  this.exporting=true;this.exportNotice=null;this.refresh();
  let notice:ExportNotice;
  try {
   await exportAccount(()=>account.download(),account.files,exportFileName(this.clock.now(),local.profile.timeContext.timezone),
    ()=>!this.stopped&&this.snapshot.key===key);
   notice={kind:'shared'};
  } catch(error) {notice=accountProblem(error,this.clock.now());}
  this.exporting=false;
  // The answer belongs to the account that asked; another account never sees it.
  if(this.snapshot.key===key) this.exportNotice=notice;
  this.refresh();
  return notice.kind==='shared';
 }
 dismissExportNotice() {this.exportNotice=null;this.refresh();}
 /**
  * REQ-CTA-011 (Q349): the current password and the word EXCLUIR. Local writes wait while the server answers.
  * On success the session has already erased this account here; the entry says "Esta conta foi excluída".
  */
 async deleteAccount(password:string,confirmation:string):Promise<boolean> {
  const account=this.runtime.account,key=this.snapshot.key;
  if(!account||this.busy||this.stopped||this.snapshot.gate!=='account') return false;
  if(!password||confirmation.trim()!==DELETION_CONFIRMATION) {this.deletionProblem={kind:'confirmation'};this.refresh();return false;}
  if(!this.snapshot.online) {this.deletionProblem={kind:'offline'};this.refresh();return false;}
  const attempt=++this.attempt;
  this.busy=true;this.localWhileBusy=false;this.deleting=true;this.error=null;this.deletionProblem=null;this.refresh();
  let problem:AccountProblem|null=null;
  try {await account.delete(password);} catch(error) {problem=accountProblem(error,this.clock.now());}
  if(attempt===this.attempt) {this.busy=false;this.localWhileBusy=false;}
  this.deleting=false;
  if(!this.stopped&&this.snapshot.key===key) this.deletionProblem=problem;
  this.refresh();
  // Leaving the account cancels its scheduled reminders (no account, no notifications).
  if(!problem) await this.notificationReconciliation;
  return problem===null;
 }
 clearDeletionProblem() {if(!this.deletionProblem) return;this.deletionProblem=null;this.refresh();}
 dismissAccountDeleted() {this.runtime.session.dismissAccountDeleted();}
 dispose() {this.voice.dispose();this.assistant.dispose();this.leave();this.dropDeletion();this.archival?.cancel();this.habitRemoval?.cancel();this.followUps.forEach(cancel=>cancel());this.passwordRecovery.dispose();this.stopped=true;this.cancelClock?.();this.cancelCelebration?.();this.detachStore?.();this.detachNotifications?.();this.detach.forEach(unsubscribe=>unsubscribe());this.listeners.clear();this.runtime.close();}
}
