import type {Entity,Operation,TaskStatus} from '../../../core/sync/protocol.ts';
import {normalizeSearchText} from './search.ts';
// Local search index documents (REQ-TAR-009, Q204, spec/00 §13.7): every task that is not deleted, of any status
// and age, including subtasks, which are shown with their parent (the document's owner). The indexed text is the
// normalized title, notes and tag names. `source` carries what the row shows and detects changes, so only changed
// tasks are normalized again.
export type SearchRow={taskId:string;title:string;status:TaskStatus;parentId:string|null};
export type SearchHit=SearchRow&{subtasks:{taskId:string;title:string}[]};
type Indexable=SearchRow&{notes:string|null;tagIds:readonly string[]};

/** Active tag names: canonical tags plus pending creations and renames, minus deletions. */
export function tagNames(base:readonly Entity[],pending:readonly Operation[]):Map<string,string> {
  const names=new Map<string,string>(),deleted=new Set<string>();
  for(const entity of base) {
    if(entity.kind==='tag'&&!entity.value.deletedAt) names.set(entity.value.tagId,entity.value.name);
    if(entity.kind==='tombstone'&&entity.value.entityKind==='tag') deleted.add(entity.value.entityId);
  }
  for(const {command} of pending) {
    if(command.type==='tag.create') names.set(command.tagId,command.name);
    if(command.type==='tag.patch'&&command.patch.name!==undefined&&names.has(command.tagId)) names.set(command.tagId,command.patch.name);
    if(command.type==='tag.delete') deleted.add(command.tagId);
  }
  for(const tagId of deleted) names.delete(tagId);
  return names;
}

export function searchSource(task:Indexable,tags:ReadonlyMap<string,string>):string {
  const row:SearchRow={taskId:task.taskId,title:task.title,status:task.status,parentId:task.parentId};
  return JSON.stringify({row,notes:task.notes,tags:task.tagIds.flatMap(tagId=>{const name=tags.get(tagId);return name===undefined?[]:[name];})});
}

export function searchText(source:string):string {
  const value=JSON.parse(source) as {row:SearchRow;notes:string|null;tags:string[]};
  return [value.row.title,value.notes??'',...value.tags].map(normalizeSearchText).filter(Boolean).join('\n');
}

export function searchRow(source:string):SearchRow {return (JSON.parse(source) as {row:SearchRow}).row;}

/**
 * Query over the trigram index. With three or more code points the needle is an FTS5 phrase (substring match through
 * the index); shorter needles cannot form a trigram and use LIKE (`\` escapes) over the same normalized text.
 * Null when nothing is searched.
 */
export function searchQuery(query:string):{kind:'match';value:string}|{kind:'like';value:string}|null {
  const needle=normalizeSearchText(query);
  if(needle==='') return null;
  if(Array.from(needle).length>=3) return {kind:'match',value:'"'+needle.replaceAll('"','""')+'"'};
  return {kind:'like',value:'%'+needle.replace(/[\\%_]/g,character=>'\\'+character)+'%'};
}
