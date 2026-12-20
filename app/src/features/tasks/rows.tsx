import {memo,useState} from 'react';
import {Image,View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Button,Input,Touch,Type} from '../../ui/primitives.tsx';
import {taskTitleCounter} from './domain/title.ts';
import {formatCivilDate} from './domain/deadline.ts';
import type {TaskRow as TaskRowView} from './domain/present.ts';
import {TaskTitle,expressionLabel} from './expression.tsx';
import {useSubmitOnce} from './submit-once.ts';
import checkIcon from '../../../assets/icons/check.png';
// Shared task controls (REQ-TAR-001/002/003, Q97): quick creation and the todo↔done row, composed only from
// Ritmo-App primitives and tokens (Q99).

/** REQ-TAR-001: the first tap focuses the field, the second saves; only the title is required. */
export function QuickCreate({writable,create,autoFocus=false}:{writable:boolean;create:(title:string)=>boolean;autoFocus?:boolean}) {
 const t=useTheme(),[title,setTitle]=useState(''),counter=taskTitleCounter(title);
 const once=useSubmitOnce(title,setTitle,value=>counter.valid&&create(value)),save=once.submit;
 return <View style={{gap:t.space.compact}}>
  <Input label={pt.taskTitle} displayLabel={pt.taskTitle} placeholder={pt.taskPlaceholder} caption={pt.taskCount(counter.length)} value={title} onChangeText={once.change}
   onSubmitEditing={save} editable={writable} returnKeyType="done" autoFocus={autoFocus&&writable}
   accessory={<Button compact label={pt.saveTask} displayLabel={pt.saveTaskShort} disabled={!writable||!counter.valid} onPress={save} style={{minHeight:t.metrics.input}}/>}/>
  {counter.length>0&&!counter.valid&&<Type size="status" tone="error">{pt.invalidTask}</Type>}
 </View>;
}

/**
 * Q339 (17/12/2026): the quiet line under the status with deadline, priority and tags. Hoje/Amanhã show only the time,
 * other groups the date; "Nenhuma" priority and a task without tags take no space. Empty when there is nothing to say.
 */
export function taskDetail(task:Pick<TaskRowView,'when'|'priority'|'tagIds'>,tagNames:ReadonlyMap<string,string>):string {
 const parts:string[]=[],when=task.when;
 if(when) {
  const date=when.show==='none'?null:when.show==='full'?formatCivilDate(when.date):formatCivilDate(when.date).slice(0,5);
  const text=[date,when.time].filter(Boolean).join(' ');
  if(text) parts.push(text);
 }
 if(task.priority!=='none') parts.push(pt.taskPriorityDetail[task.priority]);
 const names=task.tagIds.flatMap(tagId=>{const name=tagNames.get(tagId);return name?[name]:[];});
 if(names.length) parts.push(names.join(', '));
 return parts.join(pt.symbols.separator);
}

export type TaskRowData={taskId:string;title:string;status:'todo'|'doing'|'done'|'canceled'|'skipped';limitReached:boolean;doing?:boolean;
 /** Issue 04: subtask progress "2/5" of a parent (REQ-TAR-007). */
 progress?:{done:number;total:number}|null};

/** `detail`: Q339's deadline, priority and tags, from `taskDetail`; omitted where the row has no such data (search). */
export const TaskRow=memo(function TaskRow({task,detail='',writable,status,index,toggle,edit}:{task:TaskRowData;detail?:string;writable:boolean;status:string;index:number;toggle:(taskId:string,done:boolean)=>void;edit?:((taskId:string)=>void)|undefined}) {
 const t=useTheme();
 const row=<TaskCheck task={task} detail={detail} writable={writable} status={status} index={index} toggle={toggle} grow={Boolean(edit)}/>;
 if(!edit) return row;
 // Issue 04: the row keeps the quick todo↔done switch (Q97); editing has its own 44 pt control.
 return <View style={{flexDirection:'row',alignItems:'center',borderTopWidth:index?t.metrics.border:t.space.none,borderTopColor:t.border.decorative}}>
  {row}
  <Touch accessibilityRole="button" accessibilityLabel={pt.editTaskLabel(task.title)} disabled={!writable} accessibilityState={{disabled:!writable}} onPress={()=>edit(task.taskId)}
   style={{minWidth:t.metrics.touch,minHeight:t.metrics.touch,alignItems:'center',justifyContent:'center'}}><Type tone="secondary">{pt.symbols.chevron}</Type></Touch>
 </View>;
});

function TaskCheck({task,detail,writable,status,index,toggle,grow}:{task:TaskRowData;detail:string;writable:boolean;status:string;index:number;toggle:(taskId:string,done:boolean)=>void;grow:boolean}) {
 const t=useTheme(),done=task.status==='done',canceled=task.status==='canceled',enabled=writable&&!canceled;
 const caption=canceled?pt.taskCanceled:status!==pt.operationStates.acknowledged?status:done?(task.limitReached?pt.taskXpLimit:pt.taskDone):task.status==='doing'?pt.taskDoing:pt.taskOpen;
 const progress=task.progress?pt.symbols.separator+pt.subtaskProgress(task.progress.done,task.progress.total):'';
 const border=grow?t.space.none:index?t.metrics.border:t.space.none;
 return <Touch accessibilityRole="checkbox" accessibilityLabel={expressionLabel(pt.taskLabel(task.title,done),task.title)+(task.progress?pt.symbols.separator+pt.subtaskProgressLabel(task.progress.done,task.progress.total):'')+(detail?pt.symbols.separator+detail:'')} accessibilityHint={canceled?undefined:pt.taskToggleHint(done)}
  accessibilityState={{checked:done,disabled:!enabled}} disabled={!enabled} dimWhenDisabled={false} onPress={()=>toggle(task.taskId,done)}
  style={{minHeight:t.metrics.habitRow,paddingVertical:t.space.compact,gap:t.space.controlGap,flexDirection:'row',alignItems:'center',flex:grow?1:undefined,borderTopWidth:border,borderTopColor:t.border.decorative}}>
  <View accessible={false} importantForAccessibility="no-hide-descendants" style={{opacity:enabled?1:t.metrics.disabledOpacity,width:t.metrics.touch,minHeight:t.metrics.touch,marginLeft:-t.space.small,alignItems:'center',justifyContent:'center'}}>
   <View style={{width:t.metrics.check,height:t.metrics.check,borderRadius:t.radius.check,borderWidth:t.metrics.controlBorder,borderColor:done?t.accent.fill:t.border.interactive,backgroundColor:done?t.accent.fill:t.bg.transparent,alignItems:'center',justifyContent:'center'}}>
    <Image source={checkIcon} tintColor={done?t.text.onAccent:t.bg.transparent} style={{width:t.space.large,height:t.space.large}}/>
   </View>
  </View>
  <View style={{flex:1,gap:t.space.tiny}}>
   <TaskTitle title={task.title} struck={done||canceled}/>
   <Type size="caption" mono tone={task.status==='doing'?'accent':'secondary'}>{caption+progress}</Type>
   {detail?<Type size="caption" tone="secondary">{detail}</Type>:null}
  </View>
 </Touch>;
}

/** spec/03 §2 loading state: a skeleton of three rows, announced as progress. */
export function TaskSkeleton() {
 const t=useTheme();
 return <View accessible accessibilityRole="progressbar" accessibilityLabel={pt.tasksLoading} style={{gap:t.space.compact}}>
  {[0,1,2].map(index=><View key={index} style={{height:t.metrics.touch,borderRadius:t.radius.inner,backgroundColor:t.bg.track}}/>)}
 </View>;
}
