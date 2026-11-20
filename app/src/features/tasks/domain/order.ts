import type {TaskPriority} from './xp.ts';
// Order within a group (REQ-TAR-003): priority high→none, due time, sort_order, then id (stable).
// Q224 (16/11/2026): in the same priority, timed tasks come first by instant and date-only tasks after them by
// sort_order (`timedFirst`, see TASK_LIST_POLICY in present.ts).
export type OrderedTask={id:string;priority:TaskPriority;dueAt:number|null;sortOrder:number};
export type UntimedPlacement='timedFirst'|'untimedFirst';

const RANK:Readonly<Record<TaskPriority,number>>={high:0,medium:1,low:2,none:3};

export function compareTasks(left:OrderedTask,right:OrderedTask,untimed:UntimedPlacement):number {
  const byPriority=RANK[left.priority]-RANK[right.priority];
  if(byPriority!==0) return byPriority;
  if(left.dueAt!==right.dueAt) {
    if(left.dueAt===null) return untimed==='untimedFirst'?-1:1;
    if(right.dueAt===null) return untimed==='untimedFirst'?1:-1;
    return left.dueAt-right.dueAt;
  }
  if(left.sortOrder!==right.sortOrder) return left.sortOrder-right.sortOrder;
  return left.id<right.id?-1:left.id>right.id?1:0;
}
