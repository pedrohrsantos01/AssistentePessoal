import {Component,useMemo,useState,type ReactNode} from 'react';
import {ScrollView,SectionList,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Banner,Button,Card,Link,Type} from '../../ui/primitives.tsx';
import type {TaskGroupKey,TaskPresentation,TaskRow as TaskRowView} from './domain/present.ts';
import {reportError} from '../../core/telemetry/error-reports.ts';
import type {SearchHit} from './domain/search-index.ts';
import {OverdueBatch} from './batch.tsx';
import {ReorderableRow} from './reorder.tsx';
import {TaskSearchField,TaskSearchHit,TaskSearchSummary} from './search.tsx';
import {QuickCreate,TaskRow,TaskSkeleton,taskDetail} from './rows.tsx';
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
 componentDidCatch(error:unknown) {reportError(error,'tasks');}
 render() {return this.state.failed?<View><Banner message={pt.genericError} error/><Button secondary label={pt.retry} onPress={()=>this.setState({failed:false})}/></View>:this.props.children;}
}

export function TaskShell({title,children,footer,notice,back}:{title:string;children:ReactNode;footer:ReactNode;notice?:ReactNode;back?:ReactNode}) {
 const t=useTheme();
 return <SafeAreaView style={{flex:1,backgroundColor:t.bg.base}}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{flexGrow:1}}><View style={{flexGrow:1,width:t.metrics.full,maxWidth:t.metrics.contentMaxWidth,alignSelf:'center',paddingHorizontal:t.space.briefing,paddingTop:t.space.controlGap,paddingBottom:t.space.form,gap:t.space.inputInset}}>
  {back}{notice}<Type size="title" semibold header style={{paddingTop:t.space.micro,paddingHorizontal:t.space.tiny}}>{title}</Type>
  <TaskBoundary>{children}</TaskBoundary>
 </View></ScrollView>{footer}</SafeAreaView>;
}

type ListItem={kind:'task';task:TaskRowView;count:number}|{kind:'hit';hit:SearchHit;count:number};

/**
 * REQ-TAR-003 / edge case 6: one virtualized SectionList (hundreds of overdue tasks stay smooth). The header keeps
 * quick creation and the search field mounted while results replace the groups (REQ-TAR-009).
 * Issue 04's tag filter narrows the groups. While searching, results cover every task and the filter is hidden;
 * while a filter is active, dragging is off because positions are counted in the whole group (Q207).
 */
export function TasksScreen({tasks:all,writable,status,error,create,toggle,footer,notice,showDone,edit,tags=[],manageTags,search,move,reschedule,focusCreate=false}:TaskScreenProps&{showDone:()=>void;
 /** Spec/08 §7 item 1: opened from "Adicionar tarefa" of the first use. */
 focusCreate?:boolean;
 search?:(query:string)=>SearchHit[]|null;move?:(taskId:string,target:number)=>boolean;reschedule?:(taskIds?:readonly string[])=>void}) {
 const t=useTheme(),[query,setQuery]=useState(''),[tagId,setTagId]=useState<string|null>(null);
 const filter=tags.some(tag=>tag.tagId===tagId)?tagId:null,tasks=all&&filterByTag(all,filter);
 const searching=Boolean(search&&query.trim());
 const hits=useMemo(()=>searching&&search?search(query):null,[searching,search,query,all]);
 const tagNames=useMemo(()=>new Map(tags.map(tag=>[tag.tagId,tag.name])),[tags]);
 const available=useMemo(()=>new Set(all?[...all.groups.flatMap(group=>group.tasks),...all.done].map(task=>task.taskId):[]),[all]);
 // Q235: the batch acts on the overdue tasks the list shows (all of them without a filter).
 const overdue=tasks?.groups.find(group=>group.key==='overdue')?.tasks??[];
 const reorder=filter?undefined:move;
 const sections:{key:string;group:TaskGroupKey|null;data:ListItem[]}[]=!tasks?[]:searching
  ?[{key:'search',group:null,data:(hits??[]).map(hit=>({kind:'hit' as const,hit,count:hits!.length}))}]
  :tasks.groups.map(group=>({key:group.key,group:group.key,data:group.tasks.map(task=>({kind:'task' as const,task,count:group.tasks.length}))}));
 const header=<View style={{gap:t.space.inputInset,paddingBottom:t.space.inputInset}}>
  {notice}<Type size="title" semibold header style={{paddingTop:t.space.micro,paddingHorizontal:t.space.tiny}}>{pt.tasks}</Type>
  <QuickCreate writable={writable} create={create} autoFocus={focusCreate}/>
  {search&&<TaskSearchField query={query} setQuery={setQuery}/>}
  {error&&<Banner message={error} error/>}
  {!searching&&<TagFilter tags={tags} selected={filter} select={setTagId}/>}
  {!tasks?<TaskSkeleton/>:searching?<TaskSearchSummary hits={hits}/>:<>
   {reschedule&&<OverdueBatch count={overdue.length} filtered={filter!==null} writable={writable} reschedule={()=>reschedule(filter?overdue.map(task=>task.taskId):undefined)}/>}
   {filter&&!tasks.groups.length&&<Type size="context" tone="secondary">{pt.filteredEmpty}</Type>}
   {!filter&&tasks.state==='empty'&&<View style={{paddingVertical:t.space.form,paddingHorizontal:t.space.micro,gap:t.space.controlGap}}><Type size="title">{pt.symbols.firstTask}</Type><Type size="tile" semibold header>{pt.tasksEmptyTitle}</Type><Type size="context" tone="secondary">{pt.tasksEmptyBody}</Type><Type size="context" tone="secondary">{pt.firstTaskCreate}</Type></View>}
   {!filter&&tasks.state==='allDoneToday'&&<Card decorated={false}><Type size="tile" semibold header>{pt.symbols.allDone+' '+pt.tasksAllDoneTitle}</Type><Type size="context" tone="secondary">{pt.tasksAllDoneBody(tasks.doneToday)}</Type></Card>}
  </>}
 </View>;
 const renderItem=({item,index}:{item:ListItem;index:number})=>{
  const warning=item.kind==='task'&&item.task.group==='overdue';
  const segment={backgroundColor:t.bg.elevated,borderColor:warning?t.status.warning:t.border.decorative,borderLeftWidth:t.metrics.border,borderRightWidth:t.metrics.border,
   borderTopWidth:index===0?t.metrics.border:t.space.none,borderBottomWidth:index===item.count-1?t.metrics.border:t.space.none,
   borderTopLeftRadius:index===0?t.radius.card:t.space.none,borderTopRightRadius:index===0?t.radius.card:t.space.none,
   borderBottomLeftRadius:index===item.count-1?t.radius.card:t.space.none,borderBottomRightRadius:index===item.count-1?t.radius.card:t.space.none,
   paddingHorizontal:t.space.inputInset,paddingTop:index===0?t.space.tiny:t.space.none,paddingBottom:index===item.count-1?t.space.tiny:t.space.none};
  if(item.kind==='hit') return <View style={segment}><TaskSearchHit hit={item.hit} index={index} writable={writable} available={available.has(item.hit.taskId)}
   status={status(item.hit.taskId)} toggle={toggle}/></View>;
  const row=<TaskRow index={index} task={item.task} detail={taskDetail(item.task,tagNames)} writable={writable} status={status(item.task.taskId)} toggle={toggle} edit={edit}/>;
  return <View style={segment}>{reorder?<ReorderableRow taskId={item.task.taskId} title={item.task.title} index={index} writable={writable} move={reorder}>{row}</ReorderableRow>:row}</View>;
 };
 return <SafeAreaView style={{flex:1,backgroundColor:t.bg.base}}>
  <TaskBoundary>
   <SectionList<ListItem,{key:string;group:TaskGroupKey|null;data:readonly ListItem[]}> sections={sections} keyExtractor={item=>item.kind==='task'?item.task.taskId:item.hit.taskId}
    keyboardShouldPersistTaps="handled" stickySectionHeadersEnabled={false} initialNumToRender={20} windowSize={7}
    style={{flex:1}} contentContainerStyle={{flexGrow:1,width:t.metrics.full,maxWidth:t.metrics.contentMaxWidth,alignSelf:'center',paddingHorizontal:t.space.briefing,paddingTop:t.space.controlGap,paddingBottom:t.space.form}}
    ListHeaderComponent={header}
    renderSectionHeader={({section})=>section.group?<Type size="caption" mono medium header tone={section.group==='overdue'?'warning':'secondary'}
     accessibilityLabel={pt.groupCount(pt.taskGroups[section.group],section.data.length)}
     style={{letterSpacing:t.metrics.sectionLetter,marginHorizontal:t.space.micro,marginBottom:t.space.small}}>{pt.taskGroups[section.group].toLocaleUpperCase('pt-BR')}</Type>:null}
    renderSectionFooter={()=><View style={{height:t.space.inputInset}}/>}
    renderItem={renderItem}
    ListFooterComponent={tasks&&!searching?<View style={{gap:t.space.inputInset}}><Link label={pt.showDoneTasks} onPress={showDone}/>{manageTags&&<Link label={pt.manageTags} onPress={manageTags}/>}</View>:undefined}/>
  </TaskBoundary>
  {footer}
 </SafeAreaView>;
}
