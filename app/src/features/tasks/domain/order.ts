import type {TaskPriority} from './xp.ts';
// Order within a group (REQ-TAR-003): priority high→none, due time, sort_order, then id (stable).
// Placement of date-only tasks relative to timed ones is not defined by spec/03: callers pass it
// explicitly until the decision is recorded (BLOQUEIO in issue 02).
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
