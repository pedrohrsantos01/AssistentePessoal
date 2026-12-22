import type {AssistantTransport} from '../../core/assistant/http-assistant.ts';
import type {AiClarify,AiInterpretRequest,AiProposal,AiScreen,AiStatus,AssistantOutcome} from '../../core/sync/protocol.ts';
import {OwnKey} from './own-key.ts';
import type {SyncClock} from '../../core/sync/scheduler.ts';
import {failureKind} from '../../core/sync/retry.ts';
import {pt} from '../../i18n/pt-BR.ts';
import {getDayKey} from '../gamification/domain/day-key.ts';
import {shiftDayKey} from '../gamification/domain/streak.ts';
import {normalizeTaskTitle,taskTitleCounter} from '../tasks/domain/title.ts';
import type {Journey,JourneyState,TaskDraft} from '../journey/journey.ts';
import {intentOf,inverseOf,previousValues,reportedEntity,type Executed,type Intent,type TaskChanges} from './domain/actions.ts';
import {needsConfirmation} from './domain/confirmation.ts';
import {assistantContext} from './domain/context.ts';
import {proposalIdOf,readInterpretation,MAX_PROPOSAL_INDEX} from './domain/interpretation.ts';
import {offlineTaskTitle} from './domain/offline.ts';
import {answerAgenda,answerHabits,answerTasks,queryDays,type QueryAnswer} from './domain/query.ts';

/** REQ-IA-004 (Q155): every executed action can be undone for 10 seconds; G279: the same window holds what has no inverse. */
export const ASSISTANT_UNDO_WINDOW_MS=10000;
/** A pending revocation is sent again at most this often while the server keeps failing. */
const REVOCATION_RETRY_MS=30000;
/** Issue 04: while the person answers Google, the event waits here at most this long, then it goes as it is. */
export const ACCESS_WINDOW_MS=600000;

export type ItemStatus='proposed'|'executed'|'held'|'answered'|'failed'|'undone'|'rejected';
export type AssistantItem={proposal:AiProposal;status:ItemStatus;error:string|null;undoUntil:number|null;answer:QueryAnswer|null;
  /** Issue 04: an event without a Google account may become a task. */
  taskInstead:boolean};
export type AssistantStage='checking'|'consent'|'manual'|'offline'|'input'|'sending'|'list'|'error';
export type AssistantView={
  open:boolean;stage:AssistantStage;screen:AiScreen;text:string;busy:boolean;
  /** The effective provider and the one that answers when it is out, both shown in the consent (REQ-IA-013, REQ-IA-023). */
  provider:AiStatus['provider']|null;fallback:AiStatus['fallback'];
  notice:string|null;error:string|null;
  items:AssistantItem[];discarded:number;clarify:AiClarify|null;
  /** One explicit confirmation for every proposal still waiting (REQ-IA-002a). */
  awaitingConfirmation:boolean;
  /** A task created by hand or offline, undoable for 10 s. */
  created:{taskId:string;title:string;undoUntil:number}|null;
  now:number;
};
type Item=AssistantItem&{executed:Executed|null};
type Failure={code:string;message:string};

/**
 * Spec/05: the text assistant. The model only proposes; every write goes through the journey, the same local commands as the
 * screens (REQ-IA-002), and the outcome of each proposal is reported through the sync queue (REQ-IA-004a, G275).
 */
export class Assistant {
  private listeners=new Set<()=>void>();
  private view:AssistantView;
  private items:Item[]=[];
  private requestId:string|null=null;
  private tapAt=0;
  /** Whether the text of the field came from the voice, even if edited later (issue 06). */
  private spoken=false;
  /** How the request of the current items was made: it is the origin of the marks (spec/00 §13.2, PRD §4). */
  private inputMode:AiInterpretRequest['inputMode']='text';
  private status:AiStatus|null=null;
  /** The answer of PUT /me/consents, valid until the profile brings a newer revision. */
  private override:{key:string|null;revision:string;value:{at:string;provider:string}|null}|null=null;
  private key:string|null=null;
  private revoking=false;
  private revocationAt=0;
  private timers=new Set<()=>void>();
  private detach:()=>void;
  /** REQ-IA-019: the person's own key, in Ajustes → Assistente. */
  readonly ownKey:OwnKey;
  constructor(private journey:Journey,private transport:(()=>AssistantTransport)|undefined,private nextId:()=>string,private clock:SyncClock) {
    this.view=this.blank(false,'other');
    this.ownKey=new OwnKey(()=>this.api()?.ownKey??null,()=>{const state=this.journeyState();return {key:state.key,online:state.online};},()=>this.refreshStatus());
    this.detach=journey.subscribe(()=>this.observe());
  }
  /** Without the online endpoints (tests of other screens, the reader) there is no assistant at all. */
  get available() {return this.transport!==undefined;}
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  state=()=>this.view;
  private blank(open:boolean,screen:AiScreen):AssistantView {
    return {open,stage:'input',screen,text:'',busy:false,provider:null,fallback:null,notice:null,error:null,items:[],discarded:0,clarify:null,
      awaitingConfirmation:false,created:null,now:this.clock.now()};
  }
  private publish(patch:Partial<AssistantView>={}) {
    const items=this.items.map(({proposal,status,error,undoUntil,answer,taskInstead}):AssistantItem=>({proposal,status,error,undoUntil,answer,taskInstead}));
    this.view={...this.view,...patch,items,awaitingConfirmation:items.some(item=>item.status==='proposed'),now:this.clock.now()};
    for(const listener of this.listeners) listener();
  }
  private journeyState():JourneyState {return this.journey.state();}
  /** REQ-IA-013: the consent of the profile, a revocation made here, or the last answer of the server. */
  consent():{at:string;provider:string}|null {
    const state=this.journeyState(),local=state.local;
    if(!local||state.aiConsentRevocationPending) return null;
    const override=this.override;
    if(override&&override.key===state.key&&override.revision===local.profile.revision) return override.value;
    return state.aiConsent??null;
  }
  /** Who may process the requests, for the settings: the providers of the last status, or null while it is unknown. */
  providers():AiStatus['provider'][]|null {
    const status=this.status;
    return status?[status.provider,...(status.fallback?[status.fallback]:[])]:null;
  }
  /** REQ-IA-015: the requests of the day with the Ritmo's provider; null with the own key, or while unknown. */
  usage():{limit:number;used:number}|null {return this.status?.quota??null;}
  private observe() {
    const state=this.journeyState();
    if(state.key!==this.key) {
      // Everything of the assistant belongs to the account it was opened in.
      this.key=state.key;this.override=null;this.status=null;this.ownKey.reset();this.cancelTimers();this.items=[];this.requestId=null;
      if(this.view.open) {this.view=this.blank(false,this.view.screen);this.publish();}
    }
    if(state.aiConsentRevocationPending&&state.online) void this.flushRevocation();
  }
  private schedule(at:number) {
    const cancel=this.clock.schedule(Math.max(0,at-this.clock.now()),()=>{this.timers.delete(cancel);if(this.view.open) this.publish();});
    this.timers.add(cancel);
  }
  private cancelTimers() {for(const cancel of this.timers) cancel();this.timers.clear();}
  private api():AssistantTransport|null {
    try {return this.transport?.()??null;} catch {return null;}
  }

  /** The tap on the FAB starts the clock of REQ-IA-004a (G275): from here to the record saved on the device. */
  open(screen:AiScreen) {
    if(!this.available) return;
    this.tapAt=this.clock.now();this.cancelTimers();this.items=[];this.requestId=null;this.spoken=false;
    this.view=this.blank(true,screen);
    const state=this.journeyState();
    if(!state.online) {this.publish({stage:'offline'});return;}
    if(this.consent()) {this.publish({stage:'input'});return;}
    void this.loadConsent(null);
  }
  close() {
    if(!this.view.open) return;
    this.rejectWaiting();
    this.cancelTimers();this.items=[];this.requestId=null;
    this.view=this.blank(false,this.view.screen);this.publish();
  }
  /** Typing into an empty field starts a written request; editing what was spoken does not change its origin. */
  setText(text:string) {if(!this.view.text.trim()) this.spoken=false;this.publish({text});}
  /** REQ-IA-008: the speech arrives as text of the field, to be read and edited before "Enviar". */
  setSpokenText(text:string) {this.spoken=true;this.publish({text});}
  /** Whether the text field is on the screen and may receive the speech; without consent (`manual`) there is no voice. */
  acceptsVoice() {return this.view.open&&(this.view.stage==='input'||this.view.stage==='error'||this.view.stage==='offline')&&this.journeyState().writable;}
  /** "Novo pedido": the clock starts again from this tap. */
  newCommand() {
    this.rejectWaiting();this.cancelTimers();this.items=[];this.requestId=null;this.tapAt=this.clock.now();
    const stage=this.journeyState().online?this.consent()?'input':'manual':'offline';
    this.publish({stage,text:'',error:null,notice:null,clarify:null,discarded:0,created:null});
  }
  editText() {
    this.rejectWaiting();this.items=[];
    this.publish({stage:this.journeyState().online?'input':'offline',error:null,clarify:null,discarded:0});
  }

  // ---- Consent (REQ-IA-013, Q184/Q185) ----
  private async loadConsent(notice:string|null) {
    const api=this.api(),key=this.key;
    if(!api) {this.publish({stage:'manual',notice:pt.assistantStatusFailed});return;}
    this.publish({stage:'checking',notice,error:null});
    let status:AiStatus;
    try {status=await api.status();}
    catch(error) {if(this.view.open&&this.key===key) this.publish({stage:'manual',notice:this.problem(error)??pt.assistantStatusFailed});return;}
    if(!this.view.open||this.key!==key) return;
    this.status=status;
    const state=this.journeyState();
    // A consent already given (on another device) counts, unless it was revoked here. The server answers it only while it covers
    // every effective provider; after a swap of the two, the recorded one may be the fallback.
    if(!state.aiConsentRevocationPending&&status.aiConsentAt&&status.aiConsentProvider&&state.local) {
      this.override={key:state.key,revision:state.local.profile.revision,value:{at:status.aiConsentAt,provider:status.aiConsentProvider}};
      this.publish({stage:'input',provider:status.provider,fallback:status.fallback,notice:null});return;
    }
    this.publish({stage:'consent',provider:status.provider,fallback:status.fallback});
  }
  /** "Aceitar" registers the providers shown; another effective pair answers 409 and is shown again (REQ-IA-013). */
  async accept() {
    const api=this.api(),{provider,fallback}=this.view,key=this.key;
    if(!api||!provider||this.view.busy) return;
    this.publish({busy:true,notice:null});
    try {
      const result=await api.consent({granted:true,provider:provider.id,fallback:fallback?.id??null});
      if(this.key!==key) return;
      this.journey.forgetAiConsentRevocation();
      const state=this.journeyState();
      if(state.local) this.override={key:state.key,revision:state.local.profile.revision,
        value:result.aiConsentAt&&result.aiConsentProvider?{at:result.aiConsentAt,provider:result.aiConsentProvider}:null};
      this.publish({busy:false,stage:this.consent()?'input':'consent'});
    } catch(error) {
      if(this.key!==key) return;
      this.publish({busy:false});
      if(error instanceof Error&&'code' in error&&error.code==='ai_provider_changed') {await this.loadConsent(pt.assistantProviderChanged);return;}
      this.publish({notice:this.problem(error)??pt.assistantConsentFailed});
    }
  }
  /** "Agora não": nothing goes to the AI; the sheet offers only the manual task (navigation mode). */
  decline() {this.publish({stage:'manual',notice:null});}
  reconsent() {void this.loadConsent(null);}
  /** Q185: valid here at once, even offline; the server is told when the network returns (spec/06 §8). */
  revoke() {
    if(!this.journey.revokeAiConsentLocally()) return false;
    this.override=null;
    if(this.view.open&&this.view.stage!=='offline') this.publish({stage:'manual',items:[]});else this.publish();
    this.revocationAt=0;void this.flushRevocation();
    return true;
  }
  private async flushRevocation() {
    const state=this.journeyState(),api=this.api(),now=this.clock.now();
    if(!api||this.revoking||!state.online||!state.aiConsentRevocationPending||now-this.revocationAt<REVOCATION_RETRY_MS&&this.revocationAt!==0) return;
    this.revoking=true;this.revocationAt=now;const key=state.key;
    try {
      const result=await api.consent({granted:false});
      const current=this.journeyState();
      if(current.key===key&&current.local) {
        this.journey.forgetAiConsentRevocation();
        const after=this.journeyState();
        if(after.local) this.override={key,revision:after.local.profile.revision,value:result.aiConsentAt&&result.aiConsentProvider?{at:result.aiConsentAt,provider:result.aiConsentProvider}:null};
        this.publish();
      }
    } catch {/* Kept for the next time the network is back; the consent stays off here meanwhile. */}
    finally {this.revoking=false;}
  }
  /**
   * Settings show who processes and the use of the day: read each time they open, and after the own key changes. The server is
   * the one that knows whether the consent still covers the providers (REQ-IA-013, REQ-IA-019).
   */
  async refreshStatus() {
    if(!this.journeyState().online) return;
    const api=this.api(),key=this.key,before=this.override;if(!api) return;
    try {
      const status=await api.status(),state=this.journeyState();
      if(this.key!==key) return;
      this.status=status;
      // An answer that crossed a consent or a revocation made here says nothing about it.
      if(state.local&&!state.aiConsentRevocationPending&&this.override===before) this.override={key,revision:state.local.profile.revision,
        value:status.aiConsentAt&&status.aiConsentProvider?{at:status.aiConsentAt,provider:status.aiConsentProvider}:null};
      this.publish();
    } catch {/* What is already shown stays. */}
  }

  // ---- Interpretation (REQ-IA-001, REQ-IA-012) ----
  async send() {
    const text=this.view.text.trim();
    if(!text||this.view.stage==='sending') return;
    const state=this.journeyState(),local=state.local,api=this.api(),key=this.key;
    if(!state.online) {this.publish({stage:'offline'});return;}
    if(!this.consent()) {void this.loadConsent(null);return;}
    if(!local||!api) {this.publish({stage:'error',error:pt.assistantErrors.failed});return;}
    const requestId=this.nextId(),inputMode=this.spoken?'voice':'text';this.requestId=requestId;this.inputMode=inputMode;this.items=[];
    this.publish({stage:'sending',error:null,notice:null,clarify:null,discarded:0,created:null});
    const context=assistantContext({screen:this.view.screen,now:this.clock.now(),timeContext:local.profile.timeContext,
      habits:local.managementHabits.map(habit=>({habitId:habit.habitId,title:habit.title,archived:Boolean(habit.archived),
        quantitative:habit.quantitative?{unit:habit.quantitative.unit}:null,negative:habit.negative})),tasks:local.taskDetails.tasks});
    let body:unknown;
    try {body=await api.interpret(requestId,{text:Array.from(text).slice(0,2000).join(''),inputMode,context});}
    catch(error) {if(this.requestId===requestId&&this.key===key&&this.view.open) await this.failed(error);return;}
    if(this.requestId!==requestId||this.key!==key||!this.view.open) return;
    let interpretation;
    try {interpretation=readInterpretation(requestId,body);}
    catch {this.publish({stage:'error',error:pt.assistantErrors.ai_invalid_output});return;}
    // A discarded proposal is reported as failed when its id is the one the server derived for its position.
    for(const {position,proposalId} of interpretation.discarded)
      if(position<=MAX_PROPOSAL_INDEX&&proposalId===proposalIdOf(requestId,position)) this.report(proposalId,'failed',null,'invalid_proposal');
    this.items=interpretation.proposals.map(proposal=>({proposal,status:'proposed',error:null,undoUntil:null,answer:null,taskInstead:false,executed:null}));
    this.publish({stage:'list',clarify:interpretation.clarify,discarded:interpretation.discarded.length});
    if(this.items.length&&!this.confirmationNeeded(this.items.map(item=>item.proposal))) this.executeWaiting(false);
  }
  private confirmationNeeded(proposals:readonly AiProposal[]) {
    const local=this.journeyState().local;
    if(!local) return true;
    const {timezone,dayStartHour}=local.profile.timeContext,now=new Date(this.clock.now());
    return needsConfirmation(proposals,{civil:getDayKey(now,timezone,0),logical:getDayKey(now,timezone,dayStartHour)});
  }
  /** Spec/05 §6 and spec/13 §24: each failure says what happened, and manual entry stays available. Never a simulated success. */
  private async failed(error:unknown) {
    const code=error instanceof Error&&'code' in error&&typeof error.code==='string'?error.code:null;
    if(code==='ai_consent_required') {
      const state=this.journeyState();
      if(state.local) this.override={key:state.key,revision:state.local.profile.revision,value:null};
      await this.loadConsent(pt.assistantErrors.ai_consent_required);return;
    }
    if(code==='ai_quota_exceeded') {this.publish({stage:'error',error:pt.assistantQuota(this.status?.quota?.limit??null)});return;}
    const own=code?pt.ownKey.requestErrors[code]:undefined;
    if(own) {this.publish({stage:'error',error:own});return;}
    if(code==='ai_unavailable'||code==='ai_timeout'||code==='ai_invalid_output'||code==='rate_limited') {this.publish({stage:'error',error:pt.assistantErrors[code]});return;}
    const named=error instanceof Error&&(error.name==='TimeoutError'||error.name==='AbortError');
    this.publish({stage:'error',error:named?pt.assistantErrors.ai_timeout:this.problem(error)??pt.assistantErrors.failed});
  }
  /** What a failed online call means for the person, or null when it is a generic failure. */
  private problem(error:unknown):string|null {
    const kind=failureKind(error);
    if(kind==='update_required') return pt.assistantErrors.update;
    if(kind==='authentication_required') return pt.assistantErrors.reauth;
    const status=error instanceof Error&&'status' in error&&typeof error.status==='number'?error.status:null;
    if(kind==='retry'&&status===null&&!(error instanceof Error&&error.message==='invalid_response')) return pt.assistantErrors.offline;
    return null;
  }

  // ---- Execution (REQ-IA-002, REQ-IA-002a/b, REQ-IA-003) ----
  /** The one confirmation of the list: every proposal still waiting is confirmed and executed, in order. */
  confirm() {this.executeWaiting(true);}
  /** Cancelling the list rejects every proposal still waiting; nothing is written. */
  cancel() {this.rejectWaiting();this.publish({stage:this.items.some(item=>item.status!=='rejected')||this.view.clarify?'list':'input'});}
  private rejectWaiting() {
    for(const item of this.items) if(item.status==='proposed') {item.status='rejected';this.report(item.proposal.proposalId,'rejected',null,null);}
    for(const candidate of this.view.clarify?.candidates??[]) if(candidate.proposal) this.report(candidate.proposal.proposalId,'rejected',null,null);
    if(this.view.clarify) this.view={...this.view,clarify:null};
  }
  private executeWaiting(confirmed:boolean) {
    for(const item of this.items) if(item.status==='proposed') {
      if(confirmed) this.report(item.proposal.proposalId,'confirmed',null,null);
      this.execute(item);
    }
    this.publish();void this.askEventAccess();
  }
  /** REQ-IA-002b: only the failed one runs again. */
  retry(index:number) {
    const item=this.items[index];
    if(!item||item.status!=='failed') return;
    this.execute(item);this.publish();void this.askEventAccess();
  }
  private execute(item:Item) {
    const state=this.journeyState();
    let result:Executed|Failure;
    if(!state.local) result={code:'local_failure',message:pt.localFailure};
    else if(item.proposal.tool==='query_data') {
      const answer=this.answer(item.proposal.args,state);
      item.answer=answer;result=answer?{kind:'answered'}:this.fail('local_failure');
    } else result=this.run(item.proposal);
    if('code' in result) {
      item.status='failed';item.error=result.message;item.taskInstead=result.code==='google_not_connected';item.executed=null;item.undoUntil=null;
      this.report(item.proposal.proposalId,'failed',null,result.code);return;
    }
    const savedAt=this.clock.now();
    item.executed=result;item.error=null;item.taskInstead=false;
    item.status=result.kind==='answered'?'answered':result.kind.startsWith('held')?'held':'executed';
    item.undoUntil=inverseOf(result)?savedAt+ASSISTANT_UNDO_WINDOW_MS:null;
    if(item.undoUntil!==null) this.schedule(item.undoUntil);
    const entity=reportedEntity(result);
    this.report(item.proposal.proposalId,'executed',entity,null,result.kind==='answered'?null:Math.max(0,savedAt-this.tapAt));
  }
  private fail(code:string):Failure {return {code,message:pt.assistantFailures[code]??pt.localFailure};}
  private failure():Failure {return this.journey.takeFailure();}
  private run(proposal:AiProposal):Executed|Failure {
    const state=this.journeyState(),local=state.local!,timezone=local.profile.timeContext.timezone;
    const converted=intentOf(proposal,timezone,state.agenda?.timezone);
    if(!converted.ok) return this.fail(converted.error);
    return this.apply(converted.intent,state);
  }
  private today(state:JourneyState) {return state.day??getDayKey(new Date(this.clock.now()),state.local!.profile.timeContext.timezone,state.local!.profile.timeContext.dayStartHour);}
  private task(state:JourneyState,taskId:string) {return state.local?.taskDetails.tasks.find(task=>task.taskId===taskId)??null;}
  private habit(state:JourneyState,habitId:string) {return state.local?.managementHabits.find(habit=>habit.habitId===habitId&&!habit.archived)??null;}
  /** Q293: a record only today or on the last 7 logical days. */
  private recordDay(state:JourneyState,dayKey:string|null):string|null {
    const today=this.today(state),day=dayKey??today;
    return day>today||day<shiftDayKey(today,-6)?null:day;
  }
  private dayState(habitId:string,dayKey:string) {return this.journey.habitDetail(habitId)?.lastDays.find(day=>day.dayKey===dayKey)?.state??null;}
  private draftOf(task:NonNullable<ReturnType<Assistant['task']>>,changes:TaskChanges):TaskDraft {
    return {title:changes.title??task.title,notes:changes.notes!==undefined?changes.notes??'':task.notes??'',
      status:changes.status??(task.status==='done'||task.status==='skipped'?'todo':task.status),priority:changes.priority??task.priority,
      dueDate:changes.deadline?changes.deadline.dueDate:task.dueDate,dueAt:changes.deadline?changes.deadline.dueAt:task.dueAt,tagIds:[...task.tagIds]};
  }
  private apply(intent:Intent,state:JourneyState):Executed|Failure {
    const open=(status:string)=>status==='todo'||status==='doing';
    switch(intent.kind) {
      case 'createTask': {
        const taskId=this.journey.createTaskWith({title:intent.title,notes:intent.notes,priority:intent.priority,...intent.deadline});
        return taskId?{kind:'createTask',taskId}:this.failure();
      }
      case 'completeTask': {
        const task=this.task(state,intent.taskId);
        if(!task) return this.fail('task_missing');
        // G278: in a series only the open occurrence is acted on.
        if(!open(task.status)) return this.fail('task_not_open');
        return this.journey.completeTask(intent.taskId,false)?{kind:'completeTask',taskId:intent.taskId}:this.failure();
      }
      case 'updateTask': {
        const task=this.task(state,intent.taskId);
        if(!task) return this.fail('task_missing');
        if(!open(task.status)) return this.fail('task_not_open');
        const before=previousValues(intent.changes,task);
        return this.journey.saveTask(intent.taskId,this.draftOf(task,intent.changes),false,'this')?{kind:'updateTask',taskId:intent.taskId,before}:this.failure();
      }
      case 'markHabit': case 'addAmount': case 'recordNegative': {
        const habit=this.habit(state,intent.habitId);
        if(!habit) return this.fail('habit_missing');
        const kind=habit.quantitative?'addAmount':habit.negative?'recordNegative':'markHabit';
        if(kind!==intent.kind) return this.fail('habit_type_changed');
        const dayKey=this.recordDay(state,intent.dayKey);
        if(!dayKey) return this.fail('out_of_range');
        const day=dayKey===this.today(state)?undefined:dayKey;
        if(intent.kind==='addAmount') {
          const contributionId=this.journey.addHabitAmount(intent.habitId,intent.amount,day);
          return contributionId?{kind:'addAmount',habitId:intent.habitId,dayKey,contributionId}:this.failure();
        }
        const current=this.dayState(intent.habitId,dayKey);
        if(intent.kind==='recordNegative') {
          if(current===intent.status) return this.fail('already_done');
          return this.journey.recordNegative(intent.habitId,intent.status,day,ASSISTANT_UNDO_WINDOW_MS)?{kind:'heldNegative',habitId:intent.habitId,dayKey}:this.failure();
        }
        if(current==='done'||current==='restDone') return this.fail('already_done');
        return this.journey.toggleDay(intent.habitId,dayKey,false,this.inputMode==='voice'?'assistant_voice':'assistant_text')?{kind:'markHabit',habitId:intent.habitId,dayKey}:this.failure();
      }
      case 'createHabit': {
        const habitId=this.journey.createHabitWith(intent.title,intent.type,intent.reminderTimes.length?intent.reminderTimes:undefined);
        return habitId?{kind:'createHabit',habitId}:this.failure();
      }
      case 'deleteTask': {
        if(!this.task(state,intent.taskId)) return this.fail('task_missing');
        return this.journey.deleteTask(intent.taskId,ASSISTANT_UNDO_WINDOW_MS)?{kind:'heldTaskDeletion',taskId:intent.taskId}:this.failure();
      }
      case 'deleteHabit': {
        if(!state.local?.managementHabits.some(habit=>habit.habitId===intent.habitId)) return this.fail('habit_missing');
        return this.journey.holdHabitDeletion(intent.habitId,ASSISTANT_UNDO_WINDOW_MS)?{kind:'heldHabitDeletion',habitId:intent.habitId}:this.failure();
      }
      case 'createEvent': {
        // Never written without a Google account to go to; the person may keep it as a task instead.
        if(!state.agenda?.connection) return this.fail('google_not_connected');
        const {title,startsAt,endsAt,timeZone,location}=intent;
        const calendarEventId=this.journey.holdNewEvent({title,startsAt,endsAt,timeZone,location},ASSISTANT_UNDO_WINDOW_MS);
        return calendarEventId?{kind:'heldEvent',calendarEventId}:this.failure();
      }
      // Answered in `execute`, before any write path.
      case 'query': return {kind:'answered'};
    }
  }
  /**
   * REQ-AGD-002a: the first event asks Google for the permission to write, once for the whole list. The events wait here
   * meanwhile and the 10 seconds start again when the person returns. Refused, they go anyway: the server keeps them marked
   * and the Agenda offers "Dar acesso".
   */
  private async askEventAccess() {
    const state=this.journeyState(),waiting=this.items.filter(item=>item.status==='held'&&item.executed?.kind==='heldEvent');
    if(!waiting.length||!state.agenda||state.agenda.writable||state.agenda.busy||!state.online) return;
    const ids=waiting.flatMap(item=>item.executed?.kind==='heldEvent'?[item.executed.calendarEventId]:[]);
    const hold=(until:number)=>{
      for(const id of ids) this.journey.extendHeldEvent(id,until);
      for(const item of waiting) if(item.status==='held') {item.undoUntil=until;this.schedule(until);}
    };
    hold(this.clock.now()+ACCESS_WINDOW_MS);this.publish();
    const key=this.key,given=await this.journey.giveEventAccess();
    if(this.key!==key) return;
    hold(this.clock.now()+ASSISTANT_UNDO_WINDOW_MS);
    if(!given) for(const item of waiting) if(item.status==='held') item.error=pt.assistantEventNoAccess;
    if(this.view.open) this.publish();
  }
  /** REQ-IA-002c: habits, tasks and XP by the logical day of the profile; the agenda by the device's zone (Q144). */
  private answer(args:Extract<Intent,{kind:'query'}>['args'],state:JourneyState):QueryAnswer|null {
    const local=state.local!,{timezone}=local.profile.timeContext;
    if(args.intent==='agenda_day') {
      const agenda=state.agenda;
      const zone=agenda?.timezone??timezone,today=agenda?.today??getDayKey(new Date(this.clock.now()),zone,0);
      const events=(agenda?.days??[]).flatMap(day=>[...day.bands,...day.timed].map(entry=>({title:entry.title,start:entry.start,allDay:entry.allDay,cancelled:entry.cancelled,dayKey:day.dayKey})));
      return answerAgenda(args,queryDays(args,today),events,zone);
    }
    if(args.intent==='tasks_due') {
      const today=getDayKey(new Date(this.clock.now()),timezone,0);
      return answerTasks(args,queryDays(args,today),local.taskDetails.tasks,today,timezone);
    }
    const days=this.journey.habitDays(queryDays(args,this.today(state)));
    return days?answerHabits({...args,intent:args.intent},days):null;
  }
  /** REQ-IA-004: the inverse command through the same path as the screens, then the report `reverted`. */
  undo(index:number) {
    const item=this.items[index],executed=item?.executed;
    if(!item||!executed||item.undoUntil===null||this.clock.now()>item.undoUntil||(item.status!=='executed'&&item.status!=='held')) return;
    const inverse=inverseOf(executed);
    if(!inverse) return;
    const state=this.journeyState(),today=this.today(state),day=(dayKey:string)=>dayKey===today?undefined:dayKey;
    let done:boolean;
    switch(inverse.kind) {
      case 'deleteTask': done=this.journey.removeTask(inverse.taskId);break;
      case 'uncompleteTask': done=this.journey.toggleTask(inverse.taskId,true);break;
      case 'restoreTask': {
        const task=this.task(state,inverse.taskId);
        done=task?this.journey.saveTask(inverse.taskId,this.draftOf(task,inverse.before),false,'this'):false;
        break;
      }
      case 'unmarkHabit': done=this.journey.toggleDay(inverse.habitId,inverse.dayKey,true);break;
      case 'revertAmount': done=this.journey.revertHabitContribution(inverse.habitId,inverse.contributionId,day(inverse.dayKey));break;
      case 'deleteHabit': done=this.journey.delete(inverse.habitId);break;
      case 'cancelTaskDeletion': done=this.journey.undoTaskDeletion(inverse.taskId);break;
      case 'cancelHabitDeletion': done=this.journey.undoHabitDeletion(inverse.habitId);break;
      case 'cancelEvent': done=this.journey.undoHeldEvent(inverse.calendarEventId);break;
      case 'cancelNegative': done=this.journey.undoHeldNegative(inverse.habitId,inverse.dayKey);break;
    }
    if(!done) {item.error=this.failure().message;this.publish();return;}
    item.status='undone';item.undoUntil=null;item.error=null;
    this.report(item.proposal.proposalId,'reverted',reportedEntity(executed),null);
    this.publish();
  }

  // ---- clarify (G277, REQ-IA-005/006) ----
  /** A candidate runs its proposal here, without a new call to the AI; the others are rejected. Without one it only closes. */
  choose(position:number) {
    const clarify=this.view.clarify,candidate=clarify?.candidates[position];
    if(!clarify||!candidate) return;
    for(const other of clarify.candidates) if(other!==candidate&&other.proposal) this.report(other.proposal.proposalId,'rejected',null,null);
    this.view={...this.view,clarify:null};
    if(candidate.proposal) {
      const item:Item={proposal:candidate.proposal,status:'proposed',error:null,undoUntil:null,answer:null,taskInstead:false,executed:null};
      this.items.push(item);
      // A choice by button still follows REQ-IA-003: a deletion or a habit is confirmed on the app's own description.
      if(this.confirmationNeeded([candidate.proposal])) {this.publish({stage:'list'});return;}
      this.execute(item);
    }
    this.publish({stage:this.items.length?'list':'input'});void this.askEventAccess();
  }
  /** "Nenhuma dessas": closes the question; every candidate is rejected. */
  dismissClarify() {
    for(const candidate of this.view.clarify?.candidates??[]) if(candidate.proposal) this.report(candidate.proposal.proposalId,'rejected',null,null);
    this.view={...this.view,clarify:null};
    this.publish({stage:this.items.length?'list':'input'});
  }

  // ---- Manual entry, offline (spec/05 §6, REQ-IA-006) ----
  /**
   * The entry that is always available. Offline, after a failure or for something out of scope, the text becomes a simple task
   * titled by the local heuristic; without consent (`manual`) the person writes the title itself.
   */
  createTask() {
    const typed=this.view.text;
    const title=this.view.stage==='manual'?normalizeTaskTitle(typed):offlineTaskTitle(typed);
    if(!title||!taskTitleCounter(title).valid) {this.publish({error:pt.invalidTask});return;}
    this.rejectWaiting();
    const taskId=this.journey.createTaskWith({title,notes:null,priority:'none',dueDate:null,dueAt:null});
    if(!taskId) {this.publish({error:this.failure().message});return;}
    const undoUntil=this.clock.now()+ASSISTANT_UNDO_WINDOW_MS;this.schedule(undoUntil);
    this.publish({text:'',error:null,notice:pt.assistantTaskCreated(title),created:{taskId,title,undoUntil}});
  }
  /** Issue 04: without a Google account, the event becomes a task due at its start, undoable like any task created here. */
  createTaskInstead(index:number) {
    const item=this.items[index];
    if(!item?.taskInstead||item.proposal.tool!=='create_event') return;
    const {title,location}=item.proposal.args,state=this.journeyState();
    const converted=intentOf(item.proposal,state.agenda?.timezone??state.local!.profile.timeContext.timezone);
    if(!converted.ok||converted.intent.kind!=='createEvent') return;
    const taskId=this.journey.createTaskWith({title,notes:location??null,priority:'none',dueDate:null,dueAt:converted.intent.startsAt});
    if(!taskId) {this.publish({error:this.failure().message});return;}
    item.taskInstead=false;
    const undoUntil=this.clock.now()+ASSISTANT_UNDO_WINDOW_MS;this.schedule(undoUntil);
    this.publish({error:null,notice:pt.assistantTaskCreated(title),created:{taskId,title,undoUntil}});
  }
  undoCreated() {
    const created=this.view.created;
    if(!created||this.clock.now()>created.undoUntil) return;
    if(!this.journey.removeTask(created.taskId)) {this.publish({error:this.failure().message});return;}
    this.publish({created:null,notice:null,text:created.title});
  }

  private report(proposalId:string,outcome:AssistantOutcome,entity:ReturnType<typeof reportedEntity>|null,error:string|null,tapToSavedMs:number|null=null) {
    const target=entity??{entityType:null,entityId:null};
    const saved=this.journey.reportAssistantAction({proposalId,outcome,entityType:target.entityType,entityId:target.entityId,error,
      tapToSavedMs:outcome==='executed'?tapToSavedMs===null?null:Math.min(tapToSavedMs,3600000):null});
    // The outcome of the action is what the person sees; a failed report is only lost telemetry.
    if(!saved) this.journey.takeFailure();
  }
  dispose() {this.cancelTimers();this.detach();this.listeners.clear();}
}
