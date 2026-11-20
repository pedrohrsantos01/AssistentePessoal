import type {Task} from '../../../core/sync/protocol.ts';
// REQ-TAR-005b / Q102 / Q195 (issue 08): undoing the completion of a recurring occurrence. Pure: the projection and
// the local pre-check of the journey decide the same way the server does, which still has the final word.

type Occurrence=Pick<Task,'taskId'|'parentId'|'seriesId'|'seriesPosition'|'status'|'generatedUntouched'|'withdrawnAt'>;

/** The successor generated after `task`: the first later position of its series that is not withdrawn. */
export function laterOccurrence<T extends Occurrence>(tasks:Iterable<T>,task:Occurrence):T|null {
  if(task.seriesId===null||task.seriesPosition===null||task.parentId!==null) return null;
  let found:T|null=null;
  for(const item of tasks) {
    if(item.parentId!==null||item.withdrawnAt||item.seriesId!==task.seriesId||item.seriesPosition===null||item.seriesPosition<=task.seriesPosition) continue;
    if(!found||item.seriesPosition<(found.seriesPosition??Infinity)) found=item;
  }
  return found;
}

/** The successor withdrawn by an accepted undo of `task`, which a redo restores (same id and position). */
export function withdrawnSuccessor<T extends Occurrence>(tasks:Iterable<T>,task:Occurrence):T|null {
  if(task.seriesId===null||task.seriesPosition===null||task.parentId!==null) return null;
  let found:T|null=null;
  for(const item of tasks) {
    if(item.parentId!==null||!item.withdrawnAt||item.seriesId!==task.seriesId||item.seriesPosition===null||item.seriesPosition<=task.seriesPosition) continue;
    if(!found||item.seriesPosition<(found.seriesPosition??Infinity)) found=item;
  }
  return found;
}

/**
 * Undo outcome of a done occurrence: `plain` (no successor, a normal uncompletion), `withdraw` (the successor is still
 * untouched and leaves with the undo) or `blocked` (the successor was used: edited, completed, skipped, deleted or one
 * of its subtasks changed). `usedPositions` are the later positions of the series consumed by a local deletion.
 * `successorGone` (issue 11) says that a successor was generated but is no longer in the series: moved by
 * series.split (Q242) or deleted where only a tombstone reached this device; the undo is then refused.
 */
export function undoOutcome(tasks:Iterable<Occurrence>,task:Occurrence,usedPositions:readonly number[]=[],successorGone=false):
  {kind:'plain'}|{kind:'withdraw';successorId:string}|{kind:'blocked'} {
  const position=task.seriesPosition;
  if(position!==null&&usedPositions.some(item=>item>position)) return {kind:'blocked'};
  const successor=laterOccurrence(tasks,task);
  if(!successor) return successorGone?{kind:'blocked'}:{kind:'plain'};
  return successor.generatedUntouched&&successor.status==='todo'?{kind:'withdraw',successorId:successor.taskId}:{kind:'blocked'};
}
