import {useState} from 'react';
import {View} from 'react-native';
import {create} from 'zustand';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Button,Input,Sheet,Touch,Type} from '../../ui/primitives.tsx';
import type {Journey,JourneyState} from '../journey/journey.ts';
import {taskTitleCounter} from './domain/title.ts';
import {SUBTASK_LIMIT} from './domain/tags.ts';
import {subtaskProgress} from './domain/present.ts';
import type {ProjectedTask} from './domain/project.ts';
import {TaskRow} from './rows.tsx';
import {useSubmitOnce} from './submit-once.ts';
// Subtasks (REQ-TAR-007, Q108, Q201, Q203): one level, no deadline, no XP, progress "2/5" on the parent, and the
// question "Concluir todas" / "Só a tarefa" / "Cancelar" when a parent with open subtasks is completed.

/** UI-only state of the parent completion question; the domain intents go through Journey. */
export const useParentCompletion=create<{parentId:string|null;ask:(parentId:string)=>void;close:()=>void}>(set=>({
 parentId:null,ask:parentId=>set({parentId}),close:()=>set({parentId:null}),
}));

export function openSubtasks(tasks:readonly ProjectedTask[],parentId:string):number {
 return tasks.filter(task=>task.parentId===parentId&&(task.status==='todo'||task.status==='doing')).length;
}

/** The quick switch of every task row: completing a parent with open subtasks asks first (Q203). */
export function taskToggle(journey:Journey,state:JourneyState):(taskId:string,done:boolean)=>void {
 return (taskId,done)=>{
  const tasks=state.local?.taskDetails.tasks??[];
  if(!done&&openSubtasks(tasks,taskId)>0) {journey.clearError();useParentCompletion.getState().ask(taskId);return;}
  journey.toggleTask(taskId,done);
 };
}

export function ParentCompletionDialog({journey,state}:{journey:Journey;state:JourneyState}) {
 const {parentId,close}=useParentCompletion(),tasks=state.local?.taskDetails.tasks??[];
 const parent=parentId?tasks.find(task=>task.taskId===parentId):undefined;
 if(!parentId) return null;
 const open=openSubtasks(tasks,parentId);
 const finish=(withSubtasks:boolean)=>{close();journey.completeTask(parentId,withSubtasks);};
 return <Sheet onClose={close} label={pt.parentTitle}>
  {parent&&<Type semibold>{parent.title}</Type>}
  <Type tone="secondary">{pt.parentBody(open)}</Type>
  <Button label={pt.completeAll} disabled={!state.writable||!parent} onPress={()=>finish(true)}/>
  <Button secondary label={pt.completeOnly} disabled={!state.writable||!parent} onPress={()=>finish(false)}/>
  <Button secondary label={pt.cancel} onPress={close}/>
 </Sheet>;
}

/** Subtasks of the edit screen: they are their own tasks, so adding, switching and deleting apply immediately. */
export function SubtaskSection({journey,state,parent,status}:{journey:Journey;state:JourneyState;parent:ProjectedTask;status:(taskId:string)=>string}) {
 const t=useTheme(),[title,setTitle]=useState(''),counter=taskTitleCounter(title);
 const subtasks=(state.local?.taskDetails.tasks??[]).filter(task=>task.parentId===parent.taskId).sort((a,b)=>a.sortOrder-b.sortOrder||a.createdAt.localeCompare(b.createdAt));
 const full=subtasks.length>=SUBTASK_LIMIT,writable=state.writable;
 const once=useSubmitOnce(title,setTitle,value=>counter.valid&&!full&&journey.addSubtask(parent.taskId,value)),add=once.submit;
 // Q269 (21/11/2026): the same progress as the list row; canceled subtasks leave the total.
 const progress=subtaskProgress(subtasks).get(parent.taskId)??{done:0,total:0};
 return <View style={{gap:t.space.small}}>
  <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
   <Type size="label" semibold header>{pt.subtasks}</Type>
   {subtasks.length>0&&<Type size="caption" mono tone="secondary" accessibilityLabel={pt.subtaskProgressLabel(progress.done,progress.total)}>{pt.subtaskProgress(progress.done,progress.total)}</Type>}
  </View>
  {subtasks.length?<View>{subtasks.map((task,index)=><View key={task.taskId} style={{flexDirection:'row',alignItems:'center'}}>
   <View style={{flex:1}}><TaskRow index={index} task={task} writable={writable} status={status(task.taskId)} toggle={(id,isDone)=>{journey.toggleTask(id,isDone);}}/></View>
   <Touch accessibilityRole="button" accessibilityLabel={pt.deleteSubtaskLabel(task.title)} disabled={!writable} accessibilityState={{disabled:!writable}} onPress={()=>{journey.deleteTask(task.taskId);}}
    style={{minWidth:t.metrics.touch,minHeight:t.metrics.touch,alignItems:'center',justifyContent:'center'}}><Type size="label" tone="secondary">{pt.remove}</Type></Touch>
  </View>)}</View>:<Type size="context" tone="secondary">{pt.noSubtasks}</Type>}
  <Input label={pt.subtaskTitle} caption={pt.taskCount(counter.length)} placeholder={pt.subtaskTitle} value={title} onChangeText={once.change} onSubmitEditing={add} editable={writable&&!full} returnKeyType="done"
   accessory={<Button compact label={pt.addSubtask} displayLabel={pt.addSubtaskShort} disabled={!writable||full||!counter.valid} onPress={add} style={{minHeight:t.metrics.input}}/>}/>
  {full&&<Type size="status" tone="secondary">{pt.subtaskLimit}</Type>}
  <Type size="status" tone="secondary">{pt.subtaskNoDeadline}</Type>
 </View>;
}
