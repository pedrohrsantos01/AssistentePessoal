// Task XP rules (REQ-TAR-004, REQ-GAM-002/002a/003a/005/006, Q95/Q96/Q196/Q197).
// Pure: the caller supplies the logical day key and the day's consumed budget.
export type TaskPriority='none'|'low'|'medium'|'high';
export const TASK_XP_CAP=150;
export const DOUBLE_COST_WINDOW_MS=10_000;
export const REVERT_WINDOW_MS=24*60*60*1000;

export type TaskXpGrant={
  decision:'granted'|'limit_reached';
  amount:number;
  dayKey:string;
  budgetCost:number;
  /** completed_at (client) of the completion that produced the decision; anchors the 24 h window. */
  anchor:number;
  active:boolean;
};
export type CompletionTransition='grant'|'limit_reached'|'restore'|'none'|'ineligible';
export type CompletionInput={priority:TaskPriority;subtask:boolean;createdAt:number;completedAt:number;dayKey:string;consumed:number};

const AMOUNT:Readonly<Record<TaskPriority,number>>={none:5,low:5,medium:8,high:12};

export function taskXpAmount(priority:TaskPriority,subtask:boolean):number {
  return subtask?0:AMOUNT[priority];
}

export function taskBudgetCost(amount:number,createdAt:number,completedAt:number):number {
  return completedAt-createdAt<DOUBLE_COST_WINDOW_MS?amount*2:amount;
}

export function completeTaskXp(grant:TaskXpGrant|null,input:CompletionInput):{transition:CompletionTransition;grant:TaskXpGrant|null;consumption:number} {
  if(grant) {
    // The first eligible decision is immutable: restore only a reverted grant, never create one on redo.
    if(grant.decision==='granted'&&!grant.active) return {transition:'restore',grant:{...grant,active:true},consumption:0};
    return {transition:'none',grant,consumption:0};
  }
  const amount=taskXpAmount(input.priority,input.subtask);
  if(amount===0) return {transition:'ineligible',grant:null,consumption:0};
  const budgetCost=taskBudgetCost(amount,input.createdAt,input.completedAt);
  const fits=input.consumed+budgetCost<=TASK_XP_CAP;
  const decided:TaskXpGrant={decision:fits?'granted':'limit_reached',amount,dayKey:input.dayKey,budgetCost,anchor:input.completedAt,active:fits};
  return fits?{transition:'grant',grant:decided,consumption:budgetCost}:{transition:'limit_reached',grant:decided,consumption:0};
}

/** Uncomplete, cancel and delete revert alike: only an active grant, only within 24 h of its anchor. */
export function revertTaskXp(grant:TaskXpGrant|null,at:number):{transition:'reverse'|'none';grant:TaskXpGrant|null} {
  if(!grant||!grant.active||at-grant.anchor>REVERT_WINDOW_MS) return {transition:'none',grant};
  return {transition:'reverse',grant:{...grant,active:false}};
}
