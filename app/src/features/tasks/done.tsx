import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Back,Banner,Card,Type} from '../../ui/primitives.tsx';
import {TaskShell,type TaskScreenProps} from './list.tsx';
import {TaskRow,TaskSkeleton} from './rows.tsx';
// "Concluídas" tab (REQ-TAR-003, Q202): done and canceled tasks of the last 30 civil days. A done task can be
// reopened by the quick switch (Q97); a canceled one only shows its label.
export function TasksDoneScreen({tasks,writable,status,error,toggle,footer,notice,back,edit}:Omit<TaskScreenProps,'create'>&{back:()=>void}) {
 const t=useTheme();
 return <TaskShell title={pt.tasksDone} footer={footer} notice={notice} back={<Back onPress={back}/>}>
  <Type size="context" tone="secondary">{pt.tasksDoneHelp}</Type>
  {error&&<Banner message={error} error/>}
  {!tasks?<TaskSkeleton/>:tasks.done.length?<Card decorated={false} style={{paddingVertical:t.space.tiny,paddingHorizontal:t.space.inputInset,gap:t.space.none}}>
   {tasks.done.map((task,index)=><TaskRow key={task.taskId} index={index} task={task} writable={writable} status={status(task.taskId)} toggle={toggle} edit={edit}/>)}
  </Card>:<View style={{paddingVertical:t.space.form,paddingHorizontal:t.space.micro}}><Type size="context" tone="secondary">{pt.tasksDoneEmpty}</Type></View>}
 </TaskShell>;
}
