import {Component,useState,type ReactNode} from 'react';
import {ScrollView,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Banner,Button,Card,Link,Type} from '../../ui/primitives.tsx';
import type {TaskPresentation} from './domain/present.ts';
import {QuickCreate,TaskRow,TaskSkeleton} from './rows.tsx';
import {TagFilter} from './tags.tsx';
import {filterByTag,type ProjectedTag} from './domain/tags.ts';
// Task list (REQ-TAR-003, spec/03 §2): civil groups in their fixed order, "Atrasadas" first with the attention
// token rather than an alarm colour; completed tasks leave the list for the "Concluídas" tab.
export type TaskScreenProps={tasks:TaskPresentation|null;writable:boolean;status:(taskId:string)=>string;error:string|null;
 create:(title:string)=>boolean;toggle:(taskId:string,done:boolean)=>void;footer:ReactNode;notice?:ReactNode;
 /** Issue 04: open the edit screen, filter by one tag and manage tags. */
 edit?:(taskId:string)=>void;tags?:readonly ProjectedTag[];manageTags?:()=>void};

/** A render failure stays inside the task surface with a retry instead of a blank screen. */
export class TaskBoundary extends Component<{children:ReactNode},{failed:boolean}> {
 state={failed:false};static getDerivedStateFromError() {return {failed:true};}
 render() {return this.state.failed?<View><Banner message={pt.genericError} error/><Button secondary label={pt.retry} onPress={()=>this.setState({failed:false})}/></View>:this.props.children;}
}

export function TaskShell({title,children,footer,notice,back}:{title:string;children:ReactNode;footer:ReactNode;notice?:ReactNode;back?:ReactNode}) {
 const t=useTheme();
 return <SafeAreaView style={{flex:1,backgroundColor:t.bg.base}}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{flexGrow:1}}><View style={{flexGrow:1,width:t.metrics.full,maxWidth:t.metrics.contentMaxWidth,alignSelf:'center',paddingHorizontal:t.space.briefing,paddingTop:t.space.controlGap,paddingBottom:t.space.form,gap:t.space.inputInset}}>
  {back}{notice}<Type size="title" semibold header style={{paddingTop:t.space.micro,paddingHorizontal:t.space.tiny}}>{title}</Type>
  <TaskBoundary>{children}</TaskBoundary>
 </View></ScrollView>{footer}</SafeAreaView>;
}

export function TasksScreen({tasks:all,writable,status,error,create,toggle,footer,notice,showDone,edit,tags=[],manageTags}:TaskScreenProps&{showDone:()=>void}) {
 const t=useTheme(),[tagId,setTagId]=useState<string|null>(null),filter=tags.some(tag=>tag.tagId===tagId)?tagId:null,tasks=all&&filterByTag(all,filter);
 return <TaskShell title={pt.tasks} footer={footer} notice={notice}>
  <QuickCreate writable={writable} create={create}/>
  {error&&<Banner message={error} error/>}
  <TagFilter tags={tags} selected={filter} select={setTagId}/>
  {!tasks?<TaskSkeleton/>:<>
   {filter&&!tasks.groups.length&&<Type size="context" tone="secondary">{pt.filteredEmpty}</Type>}
   {!filter&&tasks.state==='empty'&&<View style={{paddingVertical:t.space.form,paddingHorizontal:t.space.micro,gap:t.space.controlGap}}><Type size="title">{pt.symbols.firstTask}</Type><Type size="tile" semibold header>{pt.tasksEmptyTitle}</Type><Type size="context" tone="secondary">{pt.tasksEmptyBody}</Type><Type size="context" tone="secondary">{pt.firstTaskCreate}</Type></View>}
   {!filter&&tasks.state==='allDoneToday'&&<Card decorated={false}><Type size="tile" semibold header>{pt.symbols.allDone+' '+pt.tasksAllDoneTitle}</Type><Type size="context" tone="secondary">{pt.tasksAllDoneBody(tasks.doneToday)}</Type></Card>}
   {tasks.groups.map(group=><View key={group.key} style={{gap:t.space.small}}>
    <Type size="caption" mono medium header tone={group.key==='overdue'?'warning':'secondary'} accessibilityLabel={pt.groupCount(pt.taskGroups[group.key],group.tasks.length)} style={{letterSpacing:t.metrics.sectionLetter,marginHorizontal:t.space.micro}}>{pt.taskGroups[group.key].toLocaleUpperCase('pt-BR')}</Type>
    <Card decorated={false} style={{paddingVertical:t.space.tiny,paddingHorizontal:t.space.inputInset,gap:t.space.none,borderColor:group.key==='overdue'?t.status.warning:t.border.decorative}}>
     {group.tasks.map((task,index)=><TaskRow key={task.taskId} index={index} task={task} writable={writable} status={status(task.taskId)} toggle={toggle} edit={edit}/>)}
    </Card>
   </View>)}
   <Link label={pt.showDoneTasks} onPress={showDone}/>
   {manageTags&&<Link label={pt.manageTags} onPress={manageTags}/>}
  </>}
 </TaskShell>;
}
