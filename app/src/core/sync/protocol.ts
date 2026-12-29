export type TimeContext = { timezone: string; dayStartHour: number };
type HabitConfiguration={habitType:'binary'}|{habitType:'negative'}|{habitType:'quantitative';unit:string};
export type HabitSchedule={scheduleKind:'daily'}|{scheduleKind:'weekdays';weekdays:number[]}|{scheduleKind:'interval';intervalDays:number}|{scheduleKind:'times_per_week';timesPerWeek:number};
/** The type with the fields that depend on it, as sent by a creation or by a type correction (Q323). */
export type HabitTypeFields=({habitType:'binary'}&HabitSchedule)|{habitType:'negative';scheduleKind:'daily'}|
  {habitType:'quantitative';unit:string;targetAmount:string;scheduleKind:'daily'};
export type CreateHabit = {
  type: 'habit.create'; habitId: string; title: string;
  startDayKey: string; timeContext: TimeContext; iconKey: string | null; colorToken: string | null; sortOrder: number; reminderTimes?: string[];
} & HabitTypeFields;
/** Q133: the explicit record of a negative habit on a day; exclusive, the last action prevails. */
export type NegativeStatus='resisted'|'relapse';
type ContributionContext={habitId:string;contributionId:string;dayKey:string;timeContext:TimeContext};
export type TaskPriority='none'|'low'|'medium'|'high';
export type TaskStatus='todo'|'doing'|'done'|'canceled'|'skipped';
/** Q94: the deadline is a single field; at most one of dueDate (civil date) and dueAt (instant). */
type Deadline={dueDate:string;dueAt:null}|{dueDate:null;dueAt:string}|{dueDate:null;dueAt:null};
/** Issue 07: the first occurrence of a new series carries its rule and anchor (Q101, Q105). */
export type NewTaskSeries={seriesId:string;rrule:string;anchorDate:string};
export type CreateTask={
  type:'task.create';taskId:string;title:string;notes:string|null;priority:TaskPriority;parentId:string|null;
  tagIds:string[];reminderEnabled:boolean;sortOrder:number;createdAt:string;series?:NewTaskSeries|null;
} & Deadline;
/** Q194: client ids of the successor and of the copies of the template subtasks, in template order. */
export type Successor={successorTaskId:string|null;successorSubtaskIds:string[]};
export type TaskPatch={title?:string;notes?:string|null;status?:'todo'|'doing'|'canceled';priority?:TaskPriority;
  tagIds?:string[];reminderEnabled?:boolean;sortOrder?:number} & (Deadline|{dueDate?:never;dueAt?:never});
export type TaskCommand=CreateTask
  /** Q237: canceling the open occurrence of a series carries the context and successor ids, like "pular esta". */
  | {type:'task.patch';taskId:string;patch:TaskPatch;timeContext?:TimeContext} & Partial<Successor>
  | {type:'task.complete';taskId:string;completedAt:string;dayKey:string;timeContext:TimeContext} & Partial<Successor>
  | {type:'task.skipOccurrence';taskId:string;timeContext:TimeContext} & Successor
  | {type:'series.split';taskId:string;seriesId:string;rrule:string;anchorDate:string}
  | {type:'series.end';seriesId:string}
  | {type:'task.uncomplete';taskId:string}
  | {type:'task.delete';taskId:string}
  | {type:'tag.create';tagId:string;name:string;colorToken:string|null}
  | {type:'tag.patch';tagId:string;patch:{name?:string;colorToken?:string|null}}
  | {type:'tag.delete';tagId:string};
/** Q259, spec/00 §13.2: where a mark came from; absent means `manual`. The assistant tells typed and spoken requests apart (PRD §4). */
export type MarkSource='manual'|'notification'|'assistant_text'|'assistant_voice';
export type Command = CreateHabit | TaskCommand
  | {type:'habit.delete';habitId:string}
  | {type:'habit.mark';habitId:string;dayKey:string;timeContext:TimeContext;observedUndoIds:string[];source?:MarkSource}
  | {type:'habit.unmark';habitId:string;dayKey:string;timeContext:TimeContext}
  | {type:'habit.recordNegative';habitId:string;dayKey:string;timeContext:TimeContext;status:NegativeStatus}
  | ({type:'habit.addContribution';amount:string}&ContributionContext)
  | ({type:'habit.revertContribution'}&ContributionContext)
  | ({type:'habit.proposeRule';habitId:string}&({targetAmount:string;schedule?:never}|{schedule:HabitSchedule;targetAmount?:never}))
  /** REQ-HAB-007 / Q130 / Q323: replaces the type, unit and rule of a habit without any record. */
  | ({type:'habit.correctType';habitId:string;timeContext:TimeContext}&HabitTypeFields)
  | {type:'habit.patchMetadata';habitId:string;patch:{title?:string;iconKey?:string|null;colorToken?:string|null;sortOrder?:number;reminderTimes?:string[];archivedAt?:string|null}}
  | {type:'profile.setOnboarding';timeContext:TimeContext;completed:boolean;analyticsConsent:boolean}
  /** REQ-AGD-006 (Q143): select or unselect a calendar; LWW by acceptance order. */
  | {type:'calendar.select';calendarId:string;selected:boolean}
  /** Issue 04 of the assistant (Q194): an event for the primary Google calendar; the server creates it there after the push. */
  | {type:'event.create';calendarEventId:string;title:string;startsAt:string;endsAt:string;timeZone:string;location:string|null}
  /** REQ-AGD-014a: sends again an event Google did not take. */
  | {type:'event.retry';calendarEventId:string}
  /** REQ-AGD-014b: gives up an event Google did not take. */
  | {type:'event.discard';calendarEventId:string}
  | {type:'profile.patch';patch:ProfilePatch}
  /** REQ-IA-004a (G275): the outcome of one assistant proposal on this device; never pulled back (Q155). */
  | AssistantActionReport;
/** REQ-IA-004a (spec/13 §24): `error` is a short code, never text written by the person; `tapToSavedMs` only on `executed`. */
export type AssistantActionReport={type:'assistantAction.report';proposalId:string;outcome:AssistantOutcome;
  entityType:'task'|'habit'|'habitContribution'|'calendarEvent'|null;entityId:string|null;error:string|null;tapToSavedMs:number|null};
export type AssistantOutcome='confirmed'|'executed'|'rejected'|'reverted'|'failed';
/** REQ-BRF-004 (Q146, Q361): one card of the Briefing order; ids are `modulo.nome` and stay open to modules that arrive later. */
export type BriefingLayoutItem={card:string;hidden:boolean};
/** 1–32 items; the first entry of a repeated card wins. Null in the profile = automatic order. */
export type BriefingLayout=readonly BriefingLayoutItem[];
/** The preferences of the profile that `profile.patch` changes, each one LWW as a whole field. */
export type ProfilePreferences={streaksEnabled:boolean;streakReminderTime:string|null;
  /** REQ-BRF-004 (Q361): null = automatic order. */
  briefingLayout:BriefingLayout|null;
  /** REQ-BRF-006 (Q148): `HH:MM` in the profile zone; null = turned off. */
  briefingTime:string|null};
/** At least one preference. */
export type ProfilePatch={[K in keyof ProfilePreferences]:Pick<ProfilePreferences,K>&Partial<ProfilePreferences>}[keyof ProfilePreferences];

export type Operation = {
  operationId:string;deviceId:string;clientSequence:number;occurredAt:string;dependsOn:string[];
  command:Command;supersedesOperationId?:string|null;
};
export type Habit = Omit<CreateHabit,'type'|'timeContext'|'habitType'> & HabitConfiguration & {
  creationTimeContext:TimeContext;createdAt:string;updatedAt:string;deletedAt:string|null;revision:string;
  // Q134/Q301: present while archived, and after a reactivation started a new series.
  archivedAt?:string;seriesStartDayKey?:string;
  /** Where the series before the last reactivation stopped; absent on those made before V23 (Q309). */
  previousArchivedAt?:string;
  /** Q323: after a type correction, the logical day it was accepted on and its revision. Earlier rules are void. */
  typeStartDayKey?:string;typeRevision?:string;
};
export type HabitRule={habitRuleId:string;habitId:string;targetAmount:string|null;effectiveDayKey:string;
  proposedAt:string;acceptedAt:string;revision:string}&HabitSchedule;
export type HabitContribution={contributionId:string;habitId:string;dayKey:string;amount:string;occurredAt:string;
  revertedAt:string|null;revision:string};
export type Task={
  taskId:string;title:string;notes:string|null;status:TaskStatus;priority:TaskPriority;parentId:string|null;
  seriesId:string|null;seriesPosition:number|null;generatedUntouched:boolean;reminderEnabled:boolean;tagIds:string[];
  completedAt:string|null;sortOrder:number;createdAt:string;updatedAt:string;deletedAt:string|null;revision:string;
  completionDayKey?:string|null;
  /** Q195 (issue 08): set while the successor is withdrawn by undoing the previous completion; redo clears it. */
  withdrawnAt?:string|null;
} & Deadline;
/** Pull kind `taskSeries` (spec/06 §8.2): rule, anchor, end and the template of the successors (Q193). */
export type TaskSeries={
  seriesId:string;rrule:string;anchorDate:string;untilDate:string|null;count:number|null;endedAt:string|null;
  /** Q243 (issue 11): `split` ("esta e as próximas") or `ended` (series.end); null while active or ended before V9. */
  endReason?:'split'|'ended'|null;
  templateTitle:string;templateNotes:string|null;templatePriority:TaskPriority;templateTagIds:string[];templateDueTime:string|null;
  templateSubtasks:string[];createdAt:string;updatedAt:string;deletedAt:string|null;revision:string;
};
export type Tag={tagId:string;name:string;colorToken:string|null;createdAt:string;updatedAt:string;deletedAt:string|null;revision:string};
type HabitSource={sourceType?:'habit_log';sourceId?:string;habitDayId:string};
type TaskSource={sourceType:'task_completion';sourceId:string;habitDayId?:never};
export type XpGrant=
  | HabitSource & {grantId:string;amount:10;dayKey:string;module:'habits';budgetCost:10;active:boolean;revision:string}
  | TaskSource & {grantId:string;amount:5|8|12;dayKey:string;module:'tasks';budgetCost:number;active:boolean;revision:string;
    /** Q196 (issue 11): completedAt of the completion that produced the grant; anchors the 24 h window. */
    anchorAt?:string}
  | {sourceType:'achievement'|'streak_milestone';sourceId:string;habitDayId?:never;grantId:string;amount:number;dayKey:string;
    module:'achievements';budgetCost:0;active:true;revision:string};
export type XpDecision=(HabitSource|TaskSource) & {outcome:'granted'|'limit_reached';grantId:string|null;revision:string};
/** Spec/12 (Q181): the Google connection without secrets; a disconnection arrives with deletedAt. */
/** REQ-AGD-006 (Q138, Q337): a calendar of the connection; `color` is Google's and is not shown. */
export type Calendar={calendarId:string;calendarAccountId:string;name:string;color:string|null;isPrimary:boolean;isSelected:boolean;deletedAt:string|null;revision:string};
/**
 * REQ-AGD-009/010/011/017a (Q143, Q144): an event of the window −30/+90 days, a read-only cache. Timed events carry
 * instants (`endsAt` null: no end, estimated as one hour); all-day events carry civil dates, the end exclusive.
 */
export type CalendarEvent={calendarEventId:string;calendarId:string;title:string|null;description:string|null;location:string|null;allDay:boolean;
  startsAt:string|null;endsAt:string|null;startDate:string|null;endDate:string|null;timeZone:string|null;status:'confirmed'|'tentative'|'cancelled';
  cancelledAt:string|null;origin:'google'|'local';syncStatus:'pending'|'failed'|null;deletedAt:string|null;revision:string};
export type CalendarAccount={calendarAccountId:string;provider:'google';status:'active'|'disconnected'|'error';email:string;scopes:string[];deletedAt:string|null;revision:string};
export type Entity =
  | {kind:'habit';value:Habit}
  | {kind:'habitDay';value:{habitDayId:string;habitId:string;dayKey:string;done:boolean;knownUndoIds:string[];revision:string;status?:NegativeStatus}}
  | {kind:'habitRule';value:HabitRule}
  | {kind:'habitContribution';value:HabitContribution}
  | {kind:'streakProtection';value:{protectionId:string;dayKey:string;releasedAt:string|null;revision:string}}
  | {kind:'achievement';value:{achievementId:string;code:string;dayKey:string;unlockedAt:string;revision:string}}
  | {kind:'habitStreak';value:{habitId:string;longestStreak:number;revision:string}}
  | {kind:'calendarAccount';value:CalendarAccount}
  | {kind:'calendar';value:Calendar}
  | {kind:'calendarEvent';value:CalendarEvent}
  | {kind:'xpGrant';value:XpGrant}
  | {kind:'xpDecision';value:XpDecision}
  | {kind:'task';value:Task}
  | {kind:'taskSeries';value:TaskSeries}
  | {kind:'tag';value:Tag}
  | {kind:'xpBudget';value:{dayKey:string;module:'habits'|'tasks';consumed:number;dueHabitCount:number;limit:number;revision:string}}
  | {kind:'xpTransition';value:{operationId:string;grantId:string;kind:'grant'|'reverse'|'restore';acceptedAt:string;revision:string}}
  | {kind:'profile';value:{accountId:string;displayName:string;timeContext:TimeContext;plan:'free';onboardedAt:string|null;analyticsConsentAt:string|null;revision:string}&Partial<ProfilePreferences>&Partial<AiConsent>}
  // Q271 (21/11/2026): a deleted series occurrence keeps its place (optional, additive).
  | {kind:'tombstone';value:{entityKind:'habit'|'task'|'tag';entityId:string;deletedAt:string;revision:string;seriesId?:string;seriesPosition?:number}};
export type IdentityConflict={kind:'operation'|'sequence';originalOperationId:string;originalOperationHash:string};
export type Receipt = {operationId:string;operationHash?:string;status:'accepted'|'reconciled';acceptedRevision:string}
  | {operationId:string;operationHash?:string;status:'rejected';error:{code:string;fields:{path:string;code:string}[];dependencyIds:string[];identityConflict?:IdentityConflict}};
export type PushResult = {receipt:Receipt;replayed:boolean;projections?:Entity[]}
  | {operationId:string;status:'deferred';missingDependencyIds:string[]};
export type Change = {revision:string;operationResults:Receipt[];entities:Entity[]};
export type Pull = {changes:Change[];nextCursor:string;hasMore:boolean;highWaterRevision:string;serverTime:string;streakProtectionsThrough?:string};
export function entityKey(entity:Entity):string {
  const {kind,value} = entity;
  switch(kind) {
    case 'profile': return value.accountId;
    case 'habit': return value.habitId;
    case 'habitDay': return value.habitDayId;
    case 'habitRule': return value.habitRuleId;
    case 'habitContribution': return value.contributionId;
    case 'streakProtection': return value.protectionId;
    case 'achievement': return value.achievementId;
    // One record per habit (Q135); prefixed so it never collides with the habit itself.
    case 'habitStreak': return 'record:'+value.habitId;
    case 'calendarAccount': return value.calendarAccountId;
    case 'calendar': return value.calendarId;
    case 'calendarEvent': return value.calendarEventId;
    // Habit decisions keep their M1 key; task decisions are keyed by their source.
    case 'xpDecision': return value.habitDayId??value.sourceId;
    case 'xpGrant': return value.grantId;
    case 'xpBudget': return value.dayKey+':'+value.module;
    case 'task': return value.taskId;
    case 'taskSeries': return value.seriesId;
    case 'tag': return value.tagId;
    case 'xpTransition': return value.operationId + ':' + value.grantId;
    case 'tombstone': return value.entityId;
  }
}

// ---- Assistant (spec/05, spec/13 §24): online endpoints, outside the sync queue. ----
/** REQ-IA-013 (Q184): both null or both set; absent in an older profile means no consent. */
export type AiConsent={aiConsentAt:string|null;aiConsentProvider:string|null};
/** The effective provider: an open id (a new preset needs no new contract), a label and the ISO country of processing. */
export type AiProvider={id:string;label:string;country:string};
/** `fallback` may receive a request when the main provider is out (REQ-IA-023); the consent shows and names both. */
export type AiStatus=AiConsent&{provider:AiProvider;fallback:AiProvider|null;quota:{dayKey:string;limit:number;used:number}|null;available:boolean};
/** REQ-IA-019/020: the person's own key. It only goes up, in the two requests; the state answers with its last 4 characters. */
export type AiCredentialState={available:boolean;providers:AiProvider[];credential:{provider:AiProvider;model:string;keyLast4:string;updatedAt:string}|null};
export type AiModel={id:string;label:string};
/** Without `key`, the server uses the one already saved for the same provider. */
export type AiModelsRequest={provider:string;key?:string};
export type AiCredentialRequest=AiModelsRequest&{model:string};
export type AiConsentChange={granted:true;provider:string;fallback:string|null}|{granted:false};
export type AiScreen='briefing'|'habits'|'tasks'|'agenda'|'settings'|'other';
export type AiContextHabit={habitId:string;title:string;habitType:'binary'|'quantitative'|'negative';unit:string|null};
export type AiContextTask={taskId:string;title:string;dueDate:string|null;dueAt:string|null};
/** REQ-IA-012: nothing else fits; notes, tags, history, name and e-mail never travel. */
export type AiContext={screen:AiScreen;now:string;timeContext:TimeContext;habits:AiContextHabit[];tasks:AiContextTask[]};
export type AiInterpretRequest={text:string;inputMode:'text'|'voice';context:AiContext};
export type AiCreateTaskArgs={title:string;notes?:string;priority?:TaskPriority;dueDate?:string;dueTime?:string};
export type AiTaskPatch={title?:string;notes?:string|null;status?:'todo'|'doing'|'canceled';priority?:TaskPriority;dueDate?:string|null;dueTime?:string|null};
export type AiLogHabitArgs={habitId:string;dayKey?:string}&({habitType:'binary'}|{habitType:'quantitative';amount:string}|{habitType:'negative';status:NegativeStatus});
export type AiCreateHabitArgs={title:string;reminderTimes?:string[]}&(({habitType:'binary'}&HabitSchedule)|{habitType:'quantitative';scheduleKind:'daily';unit:string;targetAmount:string}|{habitType:'negative';scheduleKind:'daily'});
/** Date and times in the device's zone (Q144); an end at or before the start is on the next day; without one, one hour. */
export type AiCreateEventArgs={title:string;date:string;startTime:string;endTime?:string;location?:string};
export type AiQueryIntent='habits_status'|'tasks_due'|'xp_summary'|'agenda_day';
export type AiQueryDataArgs={intent:AiQueryIntent;range:'today'|'yesterday'|'week'}|{intent:AiQueryIntent;range:'date';date:string};
type ProposalOf<T extends string,A>={proposalId:string;index:number;tool:T;args:A;requiresConfirmation:boolean};
export type AiProposal=ProposalOf<'create_task',AiCreateTaskArgs>|ProposalOf<'complete_task',{taskId:string}>
  |ProposalOf<'update_task',{taskId:string;patch:AiTaskPatch}>|ProposalOf<'log_habit',AiLogHabitArgs>
  |ProposalOf<'create_habit',AiCreateHabitArgs>|ProposalOf<'query_data',AiQueryDataArgs>
  |ProposalOf<'delete_entity',{entityType:'task'|'habit';entityId:string}>|ProposalOf<'create_event',AiCreateEventArgs>;
export type AiClarifyReason='ambiguous'|'out_of_scope'|'unsupported';
export type AiClarify={reason:AiClarifyReason;message:string;candidates:{label:string;proposal?:AiProposal}[]};
