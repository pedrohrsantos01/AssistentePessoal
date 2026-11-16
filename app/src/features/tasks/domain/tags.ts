import type {Entity,Operation,Tag} from '../../../core/sync/protocol.ts';
import {titleKey} from '../../habits/domain/title.ts';
import {normalizeTaskTitle} from './title.ts';
import type {TaskPresentation} from './present.ts';
// Tags (REQ-TAR-008, Q108, Q201): own entity, 1–40 code points, unique among active tags by the habits title_key,
// colour by colorToken. Deleting a tag removes it from every set and never deletes tasks (spec/06 §8.3).
export const TAG_NAME_MAX=40;
export const TASK_TAG_LIMIT=20;
export const SUBTASK_LIMIT=50;

export type ProjectedTag=Tag&{local:boolean};

export function tagNameCounter(input:string):{name:string;length:number;valid:boolean} {
  const name=normalizeTaskTitle(input),length=Array.from(name).length;
  return {name,length,valid:length>=1&&length<=TAG_NAME_MAX};
}

/** True when another active tag already uses the name (Q201). */
export function tagNameTaken(tags:readonly ProjectedTag[],name:string,except:string|null):boolean {
  const key=titleKey(name);
  return tags.some(tag=>tag.tagId!==except&&titleKey(tag.name)===key);
}

/** Active tags: canonical tags without tombstone plus pending tag intents, ordered by name. */
export function projectTags(base:readonly Entity[],pending:readonly Operation[]):ProjectedTag[] {
  const deleted=new Set(base.flatMap(e=>e.kind==='tombstone'&&e.value.entityKind==='tag'?[e.value.entityId]:[]));
  const tags=new Map<string,ProjectedTag>();
  for(const e of base) if(e.kind==='tag'&&!e.value.deletedAt&&!deleted.has(e.value.tagId)) tags.set(e.value.tagId,{...e.value,local:false});
  for(const {command,occurredAt} of pending) {
    if(command.type==='tag.create'&&!tags.has(command.tagId)&&!deleted.has(command.tagId))
      tags.set(command.tagId,{tagId:command.tagId,name:tagNameCounter(command.name).name,colorToken:command.colorToken,createdAt:occurredAt,updatedAt:occurredAt,deletedAt:null,revision:'0',local:true});
    if(command.type==='tag.patch') {
      const tag=tags.get(command.tagId);
      if(tag) tags.set(command.tagId,{...tag,name:command.patch.name===undefined?tag.name:tagNameCounter(command.patch.name).name,
        colorToken:command.patch.colorToken===undefined?tag.colorToken:command.patch.colorToken,updatedAt:occurredAt,local:true});
    }
    if(command.type==='tag.delete') {tags.delete(command.tagId);deleted.add(command.tagId);}
  }
  return [...tags.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')||a.tagId.localeCompare(b.tagId));
}

/** Filter by one tag (REQ-TAR-008); groups left empty disappear and the list state is kept for the screen. */
export function filterByTag(view:TaskPresentation,tagId:string|null):TaskPresentation {
  if(!tagId) return view;
  const groups=view.groups.map(group=>({...group,tasks:group.tasks.filter(task=>task.tagIds.includes(tagId))})).filter(group=>group.tasks.length>0);
  return {...view,groups,done:view.done.filter(task=>task.tagIds.includes(tagId))};
}
