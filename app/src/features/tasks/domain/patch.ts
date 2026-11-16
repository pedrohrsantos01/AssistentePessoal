import type {Task,TaskPatch} from '../../../core/sync/protocol.ts';
// Local application of `task.patch` (spec/06 §8, REQ-TAR-005b, Q102): only the fields present change, the deadline
// is replaced as a whole (Q94) and any user mutation clears `generated_untouched` for good.
export function applyTaskPatch<T extends Task>(task:T,patch:TaskPatch,occurredAt:string):T {
  const next:T={...task,generatedUntouched:false,updatedAt:occurredAt};
  if(patch.title!==undefined) next.title=patch.title;
  if(patch.notes!==undefined) next.notes=patch.notes;
  if(patch.status!==undefined) next.status=patch.status;
  if(patch.priority!==undefined) next.priority=patch.priority;
  if(patch.tagIds!==undefined) next.tagIds=[...patch.tagIds];
  if(patch.reminderEnabled!==undefined) next.reminderEnabled=patch.reminderEnabled;
  if(patch.sortOrder!==undefined) next.sortOrder=patch.sortOrder;
  if(patch.dueDate!==undefined||patch.dueAt!==undefined) Object.assign(next,{dueDate:patch.dueDate??null,dueAt:patch.dueAt??null});
  return next;
}
