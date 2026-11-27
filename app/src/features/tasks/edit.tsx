import {useEffect,useState,type ReactNode} from 'react';
import {BackHandler,View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Back,Banner,Button,Input,Sheet,SwitchRow,Type} from '../../ui/primitives.tsx';
import {getDayKey} from '../gamification/domain/day-key.ts';
import type {Journey,JourneyState,SeriesScope,TaskDeletion,TaskDraft} from '../journey/journey.ts';
import {NotificationDeniedNotice,useReminderSave} from '../journey/notification-controls.tsx';
import type {TaskPriority} from '../../core/sync/protocol.ts';
import {civilPlus,draftOf,formatCivilDate,parseDeadline,type DeadlineDraft} from './domain/deadline.ts';
import {TASK_NOTES_MAX,taskTitleCounter} from './domain/title.ts';
import type {ProjectedSeries,ProjectedTask} from './domain/project.ts';
import {anchorFor} from './domain/rrule.ts';
import {activeSeries,formOfSeries,occurrenceRule,ruleOf,type RecurrenceForm} from './domain/series.ts';
import {Choice,RecurrenceEditor} from './recurrence.tsx';
import {TaskShell} from './list.tsx';
import {SubtaskSection,openSubtasks} from './subtasks.tsx';
import {TagPicker} from './tags.tsx';
import {ExpressionResult} from './expression.tsx';
// Dedicated edit screen (REQ-TAR-002): title (500), notes (5,000), status, priority, deadline (date + optional time),
// tags, recurrence (issue 07), subtasks and reminders on dated parent tasks.
// Leaving with changes asks first; deleting asks ("e N subtarefas", Q178) and offers a 5 s local undo (Q98). An open
// occurrence of a series asks "só esta" / "esta e as próximas" (Q103) and deletes by "Pular esta" / "Excluir a série" (Q106).
const STATUSES=['todo','doing','done','canceled'] as const;
const PRIORITIES=['none','low','medium','high'] as const;
type EditableStatus=typeof STATUSES[number];
type Form={title:string;notes:string;status:EditableStatus;priority:TaskPriority;deadline:DeadlineDraft;tagIds:string[];reminderEnabled:boolean;recurrence:RecurrenceForm};

function formOf(task:ProjectedTask,timezone:string,series:readonly ProjectedSeries[]):Form {
 const status:EditableStatus=task.status==='skipped'?'todo':task.status;
 return {title:task.title,notes:task.notes??'',status,priority:task.priority,deadline:draftOf({dueDate:task.dueDate,dueAt:task.dueAt},timezone),tagIds:[...task.tagIds].sort(),reminderEnabled:task.reminderEnabled,
  recurrence:formOfSeries(activeSeries(task,series),task.seriesPosition)};
}
function sameFields(a:Form,b:Form) {
 return a.title===b.title&&a.notes===b.notes&&a.priority===b.priority&&a.deadline.date.trim()===b.deadline.date.trim()
  &&a.deadline.time.trim()===b.deadline.time.trim()&&(!a.deadline.date.trim()||a.reminderEnabled===b.reminderEnabled)
  &&[...a.tagIds].sort().join()===[...b.tagIds].sort().join();
}
function sameRecurrence(a:RecurrenceForm,b:RecurrenceForm) {return JSON.stringify({...a,byDay:[...a.byDay].sort()})===JSON.stringify({...b,byDay:[...b.byDay].sort()});}
function same(a:Form,b:Form) {return sameFields(a,b)&&a.status===b.status&&sameRecurrence(a.recurrence,b.recurrence);}
function Section({title,children}:{title:string;children:ReactNode}) {
 const t=useTheme();return <View style={{gap:t.space.small}}><Type size="label" semibold header>{title}</Type>{children}</View>;
}

/** Q98 / Q238: the deleted or skipped task is only hidden; "Desfazer" restores it (and its subtasks) without any sync. */
export function DeletionUndo({deletion,undo}:{deletion:TaskDeletion|null|undefined;undo:()=>void}) {
 const t=useTheme();
 if(!deletion) return null;
 return <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{flexDirection:'row',alignItems:'center',gap:t.space.medium,padding:t.space.inputInset,
  borderWidth:t.metrics.border,borderColor:t.border.interactive,borderRadius:t.radius.inner,backgroundColor:t.bg.elevated}}>
  <Type style={{flex:1}}>{deletion.kind==='skip'?pt.occurrenceSkipped(deletion.title):pt.taskDeleted(deletion.title)}</Type>
  <Button compact label={deletion.kind==='skip'?pt.undoSkipLabel(deletion.title):pt.undoDeletionLabel(deletion.title)} displayLabel={pt.undo} onPress={undo}/>
 </View>;
}

export function TaskEditScreen({journey,state,taskId,status,footer,notice,close}:{journey:Journey;state:JourneyState;taskId:string|null;status:(taskId:string)=>string;
 footer:ReactNode;notice?:ReactNode;close:()=>void}) {
 const timezone=state.local?.profile.timeContext.timezone??'UTC';
 const [initial]=useState(()=>state.local?.taskDetails.tasks.find(task=>task.taskId===taskId)??null);
 if(!initial) return <Unavailable footer={footer} notice={notice} close={close}/>;
 return <TaskForm journey={journey} state={state} initial={initial} baseline={formOf(initial,timezone,state.local?.taskDetails.series??[])} timezone={timezone} status={status} footer={footer} notice={notice} close={close}/>;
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
 const t=useTheme(),[form,setForm]=useState(baseline),[leaving,setLeaving]=useState(false),[removing,setRemoving]=useState(false),[asking,setAsking]=useState<{draft:TaskDraft;scope:SeriesScope}|null>(null),[fieldError,setFieldError]=useState<string|null>(null);
 const [scoping,setScoping]=useState<TaskDraft|null>(null),[endingSeries,setEndingSeries]=useState(false);
 const seriesList=state.local?.taskDetails.series??[],occurrence=initial.parentId===null?activeSeries(initial,seriesList):null;
 const completedInSeries=occurrence?(state.local?.taskDetails.tasks??[]).filter(item=>item.seriesId===occurrence.seriesId&&item.status==='done').length:0;
 const {saved,finish}=useReminderSave({journey,state},close);
 const task=state.local?.taskDetails.tasks.find(item=>item.taskId===initial.taskId)??null,available=task!==null,writable=state.writable&&available&&!saved;
 const dirty=!same(form,baseline),subtask=initial.parentId!==null,counter=taskTitleCounter(form.title),notesLength=Array.from(form.notes).length;
 const tasks=state.local?.taskDetails.tasks??[],subtaskCount=tasks.filter(item=>item.parentId===initial.taskId).length;
 const set=<K extends keyof Form>(key:K,value:Form[K])=>setForm(current=>({...current,[key]:value}));
 const back=()=>{
  journey.clearError();
  if(dirty&&available&&!saved) setLeaving(true);
  else {if(saved) journey.dismissNotificationDeniedNotice();close();}
 };
 useBack(back);
 const today=getDayKey(new Date(state.instant),timezone,0);
 const commit=(draft:TaskDraft,withSubtasks:boolean,scope:SeriesScope)=>{
  if(!journey.saveTask(initial.taskId,draft,withSubtasks,scope)) return;
  const committed=journey.state().local?.taskDetails.tasks.find(item=>item.taskId===initial.taskId);
  const hasReminder=Boolean(committed?.reminderEnabled&&(committed.dueDate||committed.dueAt));
  // Q105 can set the first deadline while saving a recurrence without a date.
  if(committed&&hasReminder&&!draft.dueDate&&!draft.dueAt) set('deadline',draftOf(committed,timezone));
  finish(hasReminder);
 };
 // Q203: completing a parent with open subtasks by edition asks the same question as the list.
 const proceed=(draft:TaskDraft,scope:SeriesScope)=>{
  if(form.status==='done'&&baseline.status!=='done'&&openSubtasks(tasks,initial.taskId)>0) {setAsking({draft,scope});return;}
  commit(draft,false,scope);
 };
 const save=()=>{
  const deadline=subtask?{ok:true as const,value:{dueDate:null,dueAt:null}}:parseDeadline(form.deadline,timezone);
  if(!deadline.ok) {setFieldError(deadline.error==='date'?pt.invalidDate:pt.invalidTime);return;}
  // Q105: the series anchors on the deadline date, or on today without one.
  const rule=subtask?{ok:true as const,rrule:null}:ruleOf(form.recurrence,anchorFor(deadline.value,timezone,today));
  if(!rule.ok) {setFieldError(pt.invalidRecurrence);return;}
  setFieldError(null);
  const draft:TaskDraft={title:form.title,notes:form.notes,status:form.status,priority:form.priority,...deadline.value,tagIds:form.tagIds,
   ...(subtask?{}:{recurrence:rule.rrule}),...(!subtask&&(deadline.value.dueDate||deadline.value.dueAt)?{reminderEnabled:form.reminderEnabled}:{})};
  // Q103: a change of fields of an occurrence asks for its scope; a changed rule always applies to the following ones.
  const ruleChanged=!subtask&&rule.rrule!==occurrenceRule(occurrence,initial.seriesPosition);
  if(occurrence&&!ruleChanged&&!sameFields(form,baseline)) {setScoping(draft);return;}
  proceed(draft,ruleChanged?'following':'this');
 };
 const remove=()=>{journey.clearError();if(occurrence) setEndingSeries(false);setRemoving(true);};
 const deadlineDate=subtask?null:parseDeadline(form.deadline,timezone);
 const anchor=deadlineDate?.ok?anchorFor(deadlineDate.value,timezone,today):today,anchored=Boolean(deadlineDate?.ok&&(deadlineDate.value.dueDate||deadlineDate.value.dueAt));
 return <><TaskShell title={pt.editTask} footer={footer} notice={notice} back={<Back onPress={back}/>}>
  <Input label={pt.taskTitle} caption={pt.taskCount(counter.length)} value={form.title} onChangeText={value=>set('title',value)} editable={writable}/>
  {counter.length>0&&!counter.valid&&<Type size="status" tone="error">{pt.invalidTask}</Type>}
  <ExpressionResult title={form.title}/>
  <Input label={pt.taskNotes} caption={pt.notesCount(notesLength,TASK_NOTES_MAX)} value={form.notes} onChangeText={value=>set('notes',value)} editable={writable} multiline/>
  {notesLength>TASK_NOTES_MAX&&<Type size="status" tone="error">{pt.invalidNotes}</Type>}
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
   {anchored&&<SwitchRow label={pt.taskReminder} description={pt.taskReminderHelp} checked={form.reminderEnabled} disabled={!writable} onPress={()=>set('reminderEnabled',!form.reminderEnabled)}/>}
   <NotificationDeniedNotice journey={journey} state={state}/>
  </Section>}
  <TagPicker tags={state.local?.taskDetails.tags??[]} selected={form.tagIds} writable={writable}
   toggle={tagId=>set('tagIds',form.tagIds.includes(tagId)?form.tagIds.filter(id=>id!==tagId):[...form.tagIds,tagId])}/>
  {!subtask&&<RecurrenceEditor form={form.recurrence} anchor={anchor} anchored={anchored} writable={writable} change={value=>set('recurrence',value)}/>}
  {!subtask&&task&&<SubtaskSection journey={journey} state={state} parent={task} status={status}/>}
  {!available&&<Banner message={pt.taskUnavailable} error/>}
  {fieldError&&<Banner message={fieldError} error/>}
  {state.error&&<Banner message={state.error} error/>}
  <Button dialogKey="task-save" label={pt.saveTaskChanges} disabled={!writable||!counter.valid||notesLength>TASK_NOTES_MAX||!dirty} onPress={save}/>
  <Button secondary label={pt.deleteTask} disabled={!writable} onPress={remove}/>
 </TaskShell>
 {leaving&&<Sheet onClose={()=>setLeaving(false)} label={pt.discardTitle}><Type tone="secondary">{pt.discardBody}</Type>
  <Button label={pt.discard} onPress={()=>{setLeaving(false);close();}}/><Button secondary label={pt.keepEditing} onPress={()=>setLeaving(false)}/></Sheet>}
 {removing&&!occurrence&&<Sheet onClose={()=>setRemoving(false)} label={pt.deleteTaskTitle}><Type semibold>{initial.title}</Type><Type tone="secondary">{pt.deleteTaskBody(subtaskCount)}</Type>
  <Button label={pt.deleteTask} disabled={!writable} onPress={()=>{setRemoving(false);if(journey.deleteTask(initial.taskId)) close();}}/><Button secondary label={pt.cancel} onPress={()=>setRemoving(false)}/></Sheet>}
 {removing&&occurrence&&!endingSeries&&<Sheet onClose={()=>setRemoving(false)} label={pt.deleteOccurrenceTitle}><Type semibold>{initial.title}</Type><Type tone="secondary">{pt.deleteOccurrenceBody}</Type>
  <Button label={pt.skipOccurrence} disabled={!writable} onPress={()=>{setRemoving(false);if(journey.skipOccurrence(initial.taskId)) close();}}/>
  <Button secondary label={pt.deleteSeries} disabled={!writable} onPress={()=>setEndingSeries(true)}/>
  <Button secondary label={pt.cancel} onPress={()=>setRemoving(false)}/></Sheet>}
 {removing&&occurrence&&endingSeries&&<Sheet onClose={()=>{setEndingSeries(false);setRemoving(false);}} label={pt.deleteSeriesTitle}><Type semibold>{initial.title}</Type>
  <Type tone="secondary">{pt.deleteSeriesBody(completedInSeries)}</Type>
  <Button label={pt.deleteSeries} disabled={!writable} onPress={()=>{setEndingSeries(false);setRemoving(false);if(journey.deleteSeries(initial.taskId)) close();}}/>
  <Button secondary label={pt.cancel} onPress={()=>{setEndingSeries(false);setRemoving(false);}}/></Sheet>}
 {scoping&&<Sheet onClose={()=>setScoping(null)} label={pt.scopeTitle}><Type tone="secondary">{pt.scopeBody}</Type>
  <Button label={pt.scopeThis} disabled={!writable} onPress={()=>{const draft=scoping;setScoping(null);proceed(draft,'this');}}/>
  <Button secondary label={pt.scopeFollowing} disabled={!writable} onPress={()=>{const draft=scoping;setScoping(null);proceed(draft,'following');}}/>
  <Button secondary label={pt.cancel} onPress={()=>setScoping(null)}/></Sheet>}
 {asking&&<Sheet onClose={()=>setAsking(null)} label={pt.parentTitle}><Type tone="secondary">{pt.parentBody(openSubtasks(tasks,initial.taskId))}</Type>
  <Button label={pt.completeAll} disabled={!writable} onPress={()=>{const pending=asking;setAsking(null);commit(pending.draft,true,pending.scope);}}/>
  <Button secondary label={pt.completeOnly} disabled={!writable} onPress={()=>{const pending=asking;setAsking(null);commit(pending.draft,false,pending.scope);}}/>
  <Button secondary label={pt.cancel} onPress={()=>setAsking(null)}/></Sheet>}
 </>;
}
