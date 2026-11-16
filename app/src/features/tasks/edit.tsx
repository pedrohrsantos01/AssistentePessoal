import {useEffect,useState,type ReactNode} from 'react';
import {BackHandler,View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Back,Banner,Button,Input,Sheet,Touch,Type} from '../../ui/primitives.tsx';
import {getDayKey} from '../gamification/domain/day-key.ts';
import type {Journey,JourneyState,TaskDeletion,TaskDraft} from '../journey/journey.ts';
import type {TaskPriority} from '../../core/sync/protocol.ts';
import {civilPlus,draftOf,formatCivilDate,parseDeadline,type DeadlineDraft} from './domain/deadline.ts';
import {taskTitleCounter} from './domain/title.ts';
import type {ProjectedTask} from './domain/project.ts';
import {TaskShell} from './list.tsx';
import {SubtaskSection,openSubtasks} from './subtasks.tsx';
import {TagPicker} from './tags.tsx';
import {ExpressionResult} from './expression.tsx';
// Dedicated edit screen (REQ-TAR-002): title (500), notes (5,000), status, priority, deadline (date + optional time),
// tags and subtasks. No reminder toggle here (slice 8): `reminderEnabled` is never touched. Leaving with changes
// asks first; deleting asks ("e N subtarefas", Q178) and offers a 5 s local undo (Q98).
const STATUSES=['todo','doing','done','canceled'] as const;
const PRIORITIES=['none','low','medium','high'] as const;
type EditableStatus=typeof STATUSES[number];
type Form={title:string;notes:string;status:EditableStatus;priority:TaskPriority;deadline:DeadlineDraft;tagIds:string[]};

function formOf(task:ProjectedTask,timezone:string):Form {
 const status:EditableStatus=task.status==='skipped'?'todo':task.status;
 return {title:task.title,notes:task.notes??'',status,priority:task.priority,deadline:draftOf({dueDate:task.dueDate,dueAt:task.dueAt},timezone),tagIds:[...task.tagIds].sort()};
}
function same(a:Form,b:Form) {
 return a.title===b.title&&a.notes===b.notes&&a.status===b.status&&a.priority===b.priority&&a.deadline.date.trim()===b.deadline.date.trim()
  &&a.deadline.time.trim()===b.deadline.time.trim()&&[...a.tagIds].sort().join()===[...b.tagIds].sort().join();
}

function Choice({label,display,selected,disabled,onPress}:{label:string;display:string;selected:boolean;disabled:boolean;onPress:()=>void}) {
 const t=useTheme();
 return <Touch accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{checked:selected,disabled}} disabled={disabled} onPress={onPress}
  style={{flexGrow:1,minHeight:t.metrics.touch,paddingHorizontal:t.space.medium,paddingVertical:t.space.small,borderRadius:t.radius.inner,borderWidth:t.metrics.controlBorder,
   borderColor:selected?t.accent.text:t.border.interactive,backgroundColor:selected?t.bg.welcomeAccentSoft:t.bg.transparent,alignItems:'center',justifyContent:'center'}}>
  <Type size="label">{display}</Type>
 </Touch>;
}
function Section({title,children}:{title:string;children:ReactNode}) {
 const t=useTheme();return <View style={{gap:t.space.small}}><Type size="label" semibold header>{title}</Type>{children}</View>;
}

/** Q98: the deleted task is only hidden; "Desfazer" restores it (and its subtasks) without any sync. */
export function DeletionUndo({deletion,undo}:{deletion:TaskDeletion|null|undefined;undo:()=>void}) {
 const t=useTheme();
 if(!deletion) return null;
 return <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{flexDirection:'row',alignItems:'center',gap:t.space.medium,padding:t.space.inputInset,
  borderWidth:t.metrics.border,borderColor:t.border.interactive,borderRadius:t.radius.inner,backgroundColor:t.bg.elevated}}>
  <Type style={{flex:1}}>{pt.taskDeleted(deletion.title)}</Type>
  <Button compact label={pt.undoDeletionLabel(deletion.title)} displayLabel={pt.undo} onPress={undo}/>
 </View>;
}

export function TaskEditScreen({journey,state,taskId,status,footer,notice,close}:{journey:Journey;state:JourneyState;taskId:string|null;status:(taskId:string)=>string;
 footer:ReactNode;notice?:ReactNode;close:()=>void}) {
 const timezone=state.local?.profile.timeContext.timezone??'UTC';
 const [initial]=useState(()=>state.local?.taskDetails.tasks.find(task=>task.taskId===taskId)??null);
 if(!initial) return <Unavailable footer={footer} notice={notice} close={close}/>;
 return <TaskForm journey={journey} state={state} initial={initial} baseline={formOf(initial,timezone)} timezone={timezone} status={status} footer={footer} notice={notice} close={close}/>;
}

/** The edit screen owns the hardware back of its surface, so leaving with changes can ask first. */
function useBack(handler:()=>void) {
 useEffect(()=>{const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{handler();return true;});return ()=>subscription.remove();});
}
function Unavailable({footer,notice,close}:{footer:ReactNode;notice?:ReactNode;close:()=>void}) {
 useBack(close);
 return <TaskShell title={pt.editTask} footer={footer} notice={notice} back={<Back onPress={close}/>}><Banner message={pt.taskUnavailable} error/></TaskShell>;
}

function TaskForm({journey,state,initial,baseline,timezone,status,footer,notice,close}:{journey:Journey;state:JourneyState;initial:ProjectedTask;baseline:Form;timezone:string;
 status:(taskId:string)=>string;footer:ReactNode;notice?:ReactNode;close:()=>void}) {
 const t=useTheme(),[form,setForm]=useState(baseline),[leaving,setLeaving]=useState(false),[removing,setRemoving]=useState(false),[asking,setAsking]=useState<TaskDraft|null>(null),[fieldError,setFieldError]=useState<string|null>(null);
 const task=state.local?.taskDetails.tasks.find(item=>item.taskId===initial.taskId)??null,available=task!==null,writable=state.writable&&available;
 const dirty=!same(form,baseline),subtask=initial.parentId!==null,counter=taskTitleCounter(form.title),notesLength=Array.from(form.notes).length;
 const tasks=state.local?.taskDetails.tasks??[],subtaskCount=tasks.filter(item=>item.parentId===initial.taskId).length;
 const set=<K extends keyof Form>(key:K,value:Form[K])=>setForm(current=>({...current,[key]:value}));
 const back=()=>{if(dirty&&available) {journey.clearError();setLeaving(true);} else {journey.clearError();close();}};
 useBack(back);
 const today=getDayKey(new Date(state.instant),timezone,0);
 const commit=(draft:TaskDraft,withSubtasks:boolean)=>{if(journey.saveTask(initial.taskId,draft,withSubtasks)) close();};
 const save=()=>{
  const deadline=subtask?{ok:true as const,value:{dueDate:null,dueAt:null}}:parseDeadline(form.deadline,timezone);
  if(!deadline.ok) {setFieldError(deadline.error==='date'?pt.invalidDate:pt.invalidTime);return;}
  setFieldError(null);
  const draft:TaskDraft={title:form.title,notes:form.notes,status:form.status,priority:form.priority,...deadline.value,tagIds:form.tagIds};
  // Q203: completing a parent with open subtasks by edition asks the same question as the list.
  if(form.status==='done'&&baseline.status!=='done'&&openSubtasks(tasks,initial.taskId)>0) {setAsking(draft);return;}
  commit(draft,false);
 };
 return <><TaskShell title={pt.editTask} footer={footer} notice={notice} back={<Back onPress={back}/>}>
  <Input label={pt.taskTitle} caption={pt.taskCount(counter.length)} value={form.title} onChangeText={value=>set('title',value)} editable={writable}/>
  {counter.length>0&&!counter.valid&&<Type size="status" tone="error">{pt.invalidTask}</Type>}
  <ExpressionResult title={form.title}/>
  <Input label={pt.taskNotes} caption={pt.notesCount(notesLength)} value={form.notes} onChangeText={value=>set('notes',value)} editable={writable} multiline/>
  {notesLength>5000&&<Type size="status" tone="error">{pt.invalidNotes}</Type>}
  <Section title={pt.taskStatusLabel}><View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small}}>
   {STATUSES.map(value=><Choice key={value} label={pt.taskStatuses[value]} display={pt.taskStatuses[value]} selected={form.status===value} disabled={!writable} onPress={()=>set('status',value)}/>)}
  </View></Section>
  <Section title={pt.taskPriorityLabel}><View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small}}>
   {PRIORITIES.map(value=><Choice key={value} label={pt.taskPriorities[value]} display={pt.taskPriorities[value]} selected={form.priority===value} disabled={!writable} onPress={()=>set('priority',value)}/>)}
  </View></Section>
  {!subtask&&<Section title={pt.taskDeadline}>
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small}}>
    <Choice label={pt.deadlineToday} display={pt.deadlineToday} selected={form.deadline.date===formatCivilDate(today)} disabled={!writable} onPress={()=>set('deadline',{...form.deadline,date:formatCivilDate(today)})}/>
    <Choice label={pt.deadlineTomorrow} display={pt.deadlineTomorrow} selected={form.deadline.date===formatCivilDate(civilPlus(today,1))} disabled={!writable} onPress={()=>set('deadline',{...form.deadline,date:formatCivilDate(civilPlus(today,1))})}/>
    <Choice label={pt.deadlineNone} display={pt.deadlineNone} selected={!form.deadline.date.trim()} disabled={!writable} onPress={()=>set('deadline',{date:'',time:''})}/>
   </View>
   <Input label={pt.deadlineDate} placeholder={pt.deadlinePlaceholder} value={form.deadline.date} onChangeText={date=>set('deadline',{...form.deadline,date})} editable={writable} keyboardType="numbers-and-punctuation"/>
   <Input label={pt.deadlineTime} placeholder={pt.timePlaceholder} value={form.deadline.time} onChangeText={time=>set('deadline',{...form.deadline,time})} editable={writable} keyboardType="numbers-and-punctuation"/>
  </Section>}
  <TagPicker tags={state.local?.taskDetails.tags??[]} selected={form.tagIds} writable={writable}
   toggle={tagId=>set('tagIds',form.tagIds.includes(tagId)?form.tagIds.filter(id=>id!==tagId):[...form.tagIds,tagId])}/>
  {!subtask&&task&&<SubtaskSection journey={journey} state={state} parent={task} status={status}/>}
  {!available&&<Banner message={pt.taskUnavailable} error/>}
  {fieldError&&<Banner message={fieldError} error/>}
  {state.error&&<Banner message={state.error} error/>}
  <Button label={pt.saveTaskChanges} disabled={!writable||!counter.valid||notesLength>5000||!dirty} onPress={save}/>
  <Button secondary label={pt.deleteTask} disabled={!writable} onPress={()=>{journey.clearError();setRemoving(true);}}/>
 </TaskShell>
 {leaving&&<Sheet onClose={()=>setLeaving(false)} label={pt.discardTitle}><Type tone="secondary">{pt.discardBody}</Type>
  <Button label={pt.discard} onPress={()=>{setLeaving(false);close();}}/><Button secondary label={pt.keepEditing} onPress={()=>setLeaving(false)}/></Sheet>}
 {removing&&<Sheet onClose={()=>setRemoving(false)} label={pt.deleteTaskTitle}><Type semibold>{initial.title}</Type><Type tone="secondary">{pt.deleteTaskBody(subtaskCount)}</Type>
  <Button label={pt.deleteTask} disabled={!writable} onPress={()=>{setRemoving(false);if(journey.deleteTask(initial.taskId)) close();}}/><Button secondary label={pt.cancel} onPress={()=>setRemoving(false)}/></Sheet>}
 {asking&&<Sheet onClose={()=>setAsking(null)} label={pt.parentTitle}><Type tone="secondary">{pt.parentBody(openSubtasks(tasks,initial.taskId))}</Type>
  <Button label={pt.completeAll} disabled={!writable} onPress={()=>{const draft=asking;setAsking(null);commit(draft,true);}}/>
  <Button secondary label={pt.completeOnly} disabled={!writable} onPress={()=>{const draft=asking;setAsking(null);commit(draft,false);}}/>
  <Button secondary label={pt.cancel} onPress={()=>setAsking(null)}/></Sheet>}
 </>;
}
