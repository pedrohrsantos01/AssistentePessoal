import type {TaskPriority,TaskStatus,TimeContext} from '../sync/protocol.ts';
import type {HabitScheduleVersion} from '../../features/habits/domain/schedule.ts';
import type {BriefingHeadline,HeadlineEvent} from '../../features/briefing/domain/headline.ts';
// Data of the local notification planner (fatia 8, spec §6.1): the account's local projection in, notifications out.
// Pure types: no expo-notifications, no core/db. Content is data; the adapter turns it into pt-BR text.

/** Daily habit with its reminder times (`HH:MM` in the profile timezone, Q250/Q260). */
export type PlanHabit={habitId:string;title:string;sortOrder:number;startDayKey:string;reminderTimes:readonly string[];quantitative?:true;negative?:true;
  scheduleVersions?:readonly HabitScheduleVersion[]};
/** Any task of the projection, subtasks included: the planner needs them for the quick action (Q258). */
export type PlanTask={
  taskId:string;title:string;status:TaskStatus;priority:TaskPriority;parentId:string|null;reminderEnabled:boolean;
  dueDate:string|null;dueAt:string|null;deletedAt:string|null;withdrawnAt?:string|null;
};
/** A habit fulfilled on a logical day (`day_key`). */
export type HabitCompletion={habitId:string;dayKey:string};
/** An active habit for the morning briefing, with or without reminder times. */
export type BriefingHabit={habitId:string;startDayKey:string;scheduleVersions?:readonly HabitScheduleVersion[]};
/** The events of one civil date of the Agenda's zone (the device's, Q144), from the local copy. */
export type BriefingAgendaDay={dayKey:string;events:readonly HeadlineEvent[]};
/**
 * REQ-BRF-006 (Q148, Q363): the morning briefing at `time` (`HH:MM` of the profile zone). `habits`/`completions` cover every
 * active habit; `agenda` is present only when the local copy has the Agenda.
 */
export type BriefingPlan={time:string;habits:readonly BriefingHabit[];completions:readonly HabitCompletion[];
  agenda?:{timezone:string;days:readonly BriefingAgendaDay[]}};
export type PlanInput={
  profile:TimeContext;now:Date;habits:readonly PlanHabit[];tasks:readonly PlanTask[];completions:readonly HabitCompletion[];
  /** Q249: optional until the gamification slice; a habit with an active streak comes first within its day. */
  activeStreakHabitIds?:ReadonlySet<string>;
  streakReminder?:{time:string;atRisk:boolean};
  /** Absent when the morning briefing is turned off. */
  briefing?:BriefingPlan;
};

export type NotificationChannel='habits'|'tasks'|'gamification'|'briefing';
/** `at` is the UTC instant (ISO). `key` is stable per item and is the identity used by the reconciliation. */
export type DesiredNotification=
  | {kind:'habit';key:string;at:string;channel:'habits';habitId:string;dayKey:string;title:string;quickAction:boolean;quantitative?:true;negative?:true}
  /** Q251/Q275: the excess habit reminders of one logical day; no quick action, a tap opens the Briefing (Q111). */
  | {kind:'habitGroup';key:string;at:string;channel:'habits';dayKey:string;count:number;quickAction:false}
  | {kind:'streak';key:string;at:string;channel:'gamification';dayKey:string;quickAction:false}
  /** REQ-BRF-006: `date` is the civil date of the occurrence in the profile zone; a tap opens the Briefing. */
  | {kind:'briefing';key:string;at:string;channel:'briefing';date:string;headline:BriefingHeadline;quickAction:false}
  | {kind:'task';key:string;at:string;channel:'tasks';taskId:string;title:string;dueDate:string|null;dueAt:string|null;quickAction:boolean};

/** One entry of the local schedule map (spec/00 §13.7): the system id, the owner account and what was scheduled. */
export type ScheduledNotification={notificationId:string;accountId:string;notification:DesiredNotification};
export type ReconcileOperations={cancel:string[];schedule:DesiredNotification[]};
