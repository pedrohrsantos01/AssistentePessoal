import type {TaskPriority} from './xp.ts';
// Manual order (REQ-TAR-003, Q207): `sort_order` only decides between tasks that the group order already ties,
// i.e. same group, same priority and same due time (the `dueAt` instant compared by order.ts, or both without
// time). A move outside that slot is refused. The placement of date-only against timed tasks (Q144, pending) only
// changes where the slots are, never which tasks share one, so it does not affect this rule.
export type ReorderableTask={taskId:string;priority:TaskPriority;dueAt:string|null;sortOrder:number};
export type ReorderResult={kind:'moved';patches:{taskId:string;sortOrder:number}[]}|{kind:'unchanged'}|{kind:'refused'};

export function sameOrderSlot(left:ReorderableTask,right:ReorderableTask):boolean {
  return left.priority===right.priority&&(left.dueAt===null?right.dueAt===null:right.dueAt!==null&&Date.parse(left.dueAt)===Date.parse(right.dueAt));
}

/**
 * `group` is one group in display order; `target` the index the task is dropped at, in the same list.
 * The slot is renumbered 0…n-1 in its new order and only tasks whose `sortOrder` changes are patched, the
 * same integer-position convention as the habit order.
 */
export function reorderWithinGroup(group:readonly ReorderableTask[],taskId:string,target:number):ReorderResult {
  const from=group.findIndex(task=>task.taskId===taskId);
  if(from<0||!Number.isInteger(target)) return {kind:'refused'};
  if(target===from) return {kind:'unchanged'};
  const moving=group[from]!,landing=group[target];
  if(!landing||!sameOrderSlot(moving,landing)) return {kind:'refused'};
  const slot=group.filter(task=>sameOrderSlot(task,moving));
  const order=slot.filter(task=>task.taskId!==taskId);
  order.splice(slot.indexOf(landing),0,moving);
  const patches=order.flatMap((task,sortOrder)=>task.sortOrder===sortOrder?[]:[{taskId:task.taskId,sortOrder}]);
  return patches.length?{kind:'moved',patches}:{kind:'unchanged'};
}
