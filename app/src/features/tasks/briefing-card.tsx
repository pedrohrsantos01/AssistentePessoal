import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Card,Link,Type} from '../../ui/primitives.tsx';
import type {TaskPresentation} from './domain/present.ts';
import {QuickCreate,TaskRow,TaskSkeleton} from './rows.tsx';
// Card "Tarefas de hoje" (spec/08, REQ-BRF-005/005a, Q205): always present with quick creation, up to five
// overdue/today items completable in the card. High priority when something is due, low otherwise.
export const TASKS_CARD_PRIORITY={due:100,idle:10} as const;
export function tasksCardPriority(tasks:TaskPresentation):number {return tasks.dueCount?TASKS_CARD_PRIORITY.due:TASKS_CARD_PRIORITY.idle;}

export function TasksCard({tasks,writable,status,create,toggle,open}:{tasks:TaskPresentation|null;writable:boolean;status:(taskId:string)=>string;
 create:(title:string)=>boolean;toggle:(taskId:string,done:boolean)=>void;open:()=>void}) {
 const t=useTheme();
 return <Card style={{gap:t.space.compact,paddingBottom:t.space.compact}}>
  <View style={{flexDirection:'row',gap:t.space.controlGap,alignItems:'center'}}><Type>{pt.symbols.tasks}</Type><Type semibold header style={{flex:1}}>{pt.todayTasks}</Type>{tasks&&<Type size="status" mono tone="secondary">{String(tasks.dueCount)}</Type>}</View>
  {!tasks?<TaskSkeleton/>:<>
   {tasks.state==='allDoneToday'&&<View style={{gap:t.space.tiny}}><Type size="tile" semibold header>{pt.symbols.allDone+' '+pt.tasksAllDoneTitle}</Type><Type size="context" tone="secondary">{pt.tasksAllDoneBody(tasks.doneToday)}</Type></View>}
   {tasks.state!=='allDoneToday'&&!tasks.briefing.length&&<Type size="context" tone="secondary">{tasks.state==='empty'?pt.symbols.firstTask+' '+pt.tasksEmptyTitle:pt.tasksNothingDue}</Type>}
   {tasks.briefing.length>0&&<View>{tasks.briefing.map((task,index)=><TaskRow key={task.taskId} index={index} task={task} writable={writable} status={status(task.taskId)} toggle={toggle}/>)}</View>}
   <QuickCreate writable={writable} create={create}/>
   <Link label={pt.allTasks} onPress={open}/>
  </>}
 </Card>;
}
