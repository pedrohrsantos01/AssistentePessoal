import type {TaskStatus} from '../../../core/sync/protocol.ts';
import {normalizeSearchText} from './search.ts';
// Local search index documents (REQ-TAR-009, Q204, spec/00 §13.7): every task that is not deleted, of any status
// and age, including subtasks, which are shown with their parent (the document's owner). The indexed text is the
// normalized title, notes and tag names. `source` carries what the row shows and detects changes, so only changed
// tasks are normalized again.
export type SearchRow={taskId:string;title:string;status:TaskStatus;parentId:string|null};
export type SearchHit=SearchRow&{subtasks:{taskId:string;title:string}[]};
type Indexable=SearchRow&{notes:string|null;tagIds:readonly string[]};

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
