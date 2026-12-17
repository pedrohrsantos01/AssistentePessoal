import SQLite from 'better-sqlite3';
import {act,fireEvent,render,screen} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {StyleSheet,Vibration} from 'react-native';
import {State} from 'react-native-gesture-handler';
import {fireGestureHandler,getByGestureTestId} from 'react-native-gesture-handler/jest-utils';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {TasksScreen} from '../../src/features/tasks/list.tsx';
import {presentTasks,TASK_LIST_POLICY} from '../../src/features/tasks/domain/present.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {fixture} from './fixture.ts';
import type {Journey} from '../../src/features/journey/journey.ts';
import type {Entity,Task} from '../../src/core/sync/protocol.ts';
// Issue 05 (slice 6): search, expression, manual order and batch reschedule on the task list.
const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const theme=tokens('dark'),touch=theme.metrics.touch,row=theme.metrics.habitRow;
const mount=(f:{journey:Journey})=>render(<GestureHandlerRootView style={{flex:1}}><SafeAreaProvider initialMetrics={frame}><ThemeProvider value={theme}><JourneyView journey={f.journey}/></ThemeProvider></SafeAreaProvider></GestureHandlerRootView>);
const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
beforeEach(()=>{jest.useFakeTimers();useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing'});});
afterEach(()=>{jest.useRealTimers();jest.restoreAllMocks();});
const task=(n:number,patch:Partial<Task>={}):Entity=>({kind:'task',value:{taskId:id(n),title:'Tarefa '+n,notes:null,status:'todo',priority:'none',dueDate:null,dueAt:null,
 parentId:null,seriesId:null,seriesPosition:null,generatedUntouched:false,reminderEnabled:true,tagIds:[],completedAt:null,sortOrder:0,createdAt:'2026-10-01T12:00:00.000Z',
 updatedAt:'2026-10-01T12:00:00.000Z',deletedAt:null,revision:'1',...patch} as Task});
async function open(entities:Entity[]) {
 const f=fixture();
 await f.session.login('a@example.test','password');f.journey.skip();
 f.session.account().applyPull({changes:[{revision:'1',operationResults:[],entities}],nextCursor:'cursor',hasMore:false,highWaterRevision:'1',serverTime:'2026-10-09T13:00:00Z'});
 await mount(f);await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
 return f;
}
const patches=(f:ReturnType<typeof fixture>)=>f.session.account().operations().flatMap(op=>op.command.type==='task.patch'?[[op.command.taskId,op.command.patch]]:[]);

test('search finds accents in any status; a result outside the list and the 30-day tab is read-only (REQ-TAR-009, Q204, Q232)',async()=>{
 const f=await open([task(1,{title:'Reunião de equipe'}),task(2,{title:'Comprar pão',notes:'antes da REUNIÃO'}),task(3,{title:'Reunião antiga',status:'done',completedAt:'2025-01-01T12:00:00.000Z'}),
  task(4,{title:'Projeto'}),task(5,{title:'Pauta da reunião',parentId:id(4)}),task(6,{title:'Outra coisa'})]);
 try {
  const field=screen.getByLabelText(pt.taskSearch);
  await fireEvent.changeText(field,'reuniao');
  expect(screen.getByText(pt.taskSearchCount(4))).toBeOnTheScreen();
  expect(screen.queryByRole('header',{name:pt.groupCount(pt.taskGroups.noDate,4)})).toBeNull();
  for(const title of ['Reunião de equipe','Comprar pão','Projeto']) expect(screen.getByRole('checkbox',{name:pt.taskLabel(title,false)})).toBeOnTheScreen();
  expect(screen.getByText(pt.taskSearchSubtask('Pauta da reunião'))).toBeOnTheScreen();
  // Done long ago: found, shown read-only because it left the 30-day tab.
  expect(screen.getByRole('checkbox',{name:pt.taskLabel('Reunião antiga',true)})).toBeDisabled();
  expect(screen.queryByText('Outra coisa')).toBeNull();
  await fireEvent.changeText(field,'zzz');
  expect(screen.getByText(pt.taskSearchEmpty)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.taskSearchClear}));
  expect(field).toHaveDisplayValue('');
  expect(screen.getByRole('header',{name:pt.groupCount(pt.taskGroups.noDate,4)})).toBeOnTheScreen();
 } finally {f.close();}
});

test('a failing search shows an error instead of an empty result',async()=>{
 await render(<GestureHandlerRootView style={{flex:1}}><SafeAreaProvider initialMetrics={frame}><ThemeProvider value={theme}><TasksScreen tasks={{groups:[],done:[],briefing:[],dueCount:0,doneToday:0,state:'empty'}} writable
  status={()=>''} error={null} create={()=>true} toggle={()=>{}} footer={null} showDone={()=>{}} search={()=>null}/></ThemeProvider></SafeAreaProvider></GestureHandlerRootView>);
 await fireEvent.changeText(screen.getByLabelText(pt.taskSearch),'conta');
 expect(screen.getByText(pt.taskSearchError)).toBeOnTheScreen();
 expect(screen.queryByText(pt.taskSearchEmpty)).toBeNull();
});

test('the expression result is shown beside the intact title; an invalid one shows only the text (REQ-TAR-008a)',async()=>{
 const f=await open([task(1,{title:'comprar tinta =3*89,90'}),task(2,{title:'dividir =1/0'})]);
 try {
  expect(screen.getByText('comprar tinta =3*89,90')).toBeOnTheScreen();
  expect(screen.getByText(pt.taskExpression('269,70'))).toBeOnTheScreen();
  expect(screen.getByRole('checkbox',{name:pt.taskExpressionLabel(pt.taskLabel('comprar tinta =3*89,90',false),'269,70')})).toBeOnTheScreen();
  expect(screen.getByRole('checkbox',{name:pt.taskLabel('dividir =1/0',false)})).toBeOnTheScreen();
  expect(screen.getAllByText(/^= /)).toHaveLength(1);
  // The edit screen (issue 04) shows the result of the title being typed and keeps the text intact.
  await fireEvent.press(screen.getByRole('button',{name:pt.editTaskLabel('comprar tinta =3*89,90')}));
  expect(screen.getByLabelText(pt.taskExpressionResult('269,70'))).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText(pt.taskTitle),'comprar tinta =3*');
  expect(screen.queryByText(/^= /)).toBeNull();
  expect(screen.getByLabelText(pt.taskTitle)).toHaveDisplayValue('comprar tinta =3*');
 } finally {f.close();}
});

test('dragging persists sort_order inside the slot; across priority it is refused with a light haptic (REQ-TAR-003, Q207)',async()=>{
 const vibrate=jest.spyOn(Vibration,'vibrate').mockImplementation(()=>{});
 const f=await open([task(1,{title:'Alta',priority:'high'}),task(2,{title:'Primeira'}),task(3,{title:'Segunda'}),task(4,{title:'Terceira'})]);
 try {
  const handle=screen.getByLabelText(pt.taskReorder('Terceira'));
  expect(StyleSheet.flatten(handle.props.style).minHeight).toBeGreaterThanOrEqual(touch);
  expect(handle.props.accessibilityActions.map((action:{label:string})=>action.label)).toEqual([pt.taskMoveUp,pt.taskMoveDown]);
  await act(()=>fireGestureHandler(getByGestureTestId('reorder-'+id(4)),[{state:State.BEGAN,translationY:0},{state:State.ACTIVE,translationY:-row/2},{state:State.END,translationY:-row}]));
  expect(patches(f)).toEqual([[id(4),{sortOrder:1}],[id(3),{sortOrder:2}]]);
  expect(screen.getAllByRole('checkbox').map(node=>node.props.accessibilityLabel)).toEqual(['Alta','Primeira','Terceira','Segunda'].map(title=>pt.taskLabel(title,false)+(title==='Alta'?pt.symbols.separator+pt.taskPriorityDetail.high:'')));
  // Into the high-priority task's place: refused, nothing enqueued.
  await act(()=>fireGestureHandler(getByGestureTestId('reorder-'+id(2)),[{state:State.BEGAN,translationY:0},{state:State.ACTIVE,translationY:-row},{state:State.END,translationY:-row}]));
  expect(vibrate).toHaveBeenCalledTimes(1);expect(patches(f)).toHaveLength(2);
  // Accessible alternative without the gesture.
  await fireEvent(screen.getByLabelText(pt.taskReorder('Segunda')),'accessibilityAction',{nativeEvent:{actionName:'moveUp'}});
  expect(screen.getAllByRole('checkbox').map(node=>node.props.accessibilityLabel)).toEqual(['Alta','Primeira','Segunda','Terceira'].map(title=>pt.taskLabel(title,false)+(title==='Alta'?pt.symbols.separator+pt.taskPriorityDetail.high:'')));
  expect(vibrate).toHaveBeenCalledTimes(1);
 } finally {f.close();}
});

test('500 overdue tasks render virtualized and are rescheduled to today in one batch (edge case 6, Q199)',async()=>{
 const f=await open(Array.from({length:500},(_,index)=>task(1000+index,index%2?{title:'Data '+index,dueDate:'2026-10-0'+(1+index%8)}:{title:'Hora '+index,dueAt:'2026-10-0'+(1+index%8)+'T09:30:00.000Z'})));
 try {
  expect(screen.getByText(pt.manyOverdueTitle(500))).toBeOnTheScreen();
  expect(screen.getByRole('header',{name:pt.groupCount(pt.taskGroups.overdue,500)})).toBeOnTheScreen();
  expect(screen.getAllByRole('checkbox').length).toBeLessThan(100);
  const action=screen.getByRole('button',{name:pt.rescheduleOverdue});
  expect(StyleSheet.flatten(action.props.style).minHeight).toBeGreaterThanOrEqual(touch);
  await fireEvent.press(action);
  const changed=patches(f);
  expect(changed).toHaveLength(500);
  expect(changed.find(([taskId])=>taskId===id(1001))?.[1]).toEqual({dueDate:'2026-10-09',dueAt:null});
  expect(changed.find(([taskId])=>taskId===id(1000))?.[1]).toEqual({dueDate:null,dueAt:'2026-10-09T09:30:00.000Z'});
  expect(screen.getByRole('header',{name:pt.groupCount(pt.taskGroups.today,500)})).toBeOnTheScreen();
  expect(screen.queryByText(pt.manyOverdueTitle(500))).toBeNull();
 } finally {f.close();}
});

test('a storage failure during the batch shows the error and keeps every overdue task (spec/13 §3)',async()=>{
 const f=await open(Array.from({length:21},(_,index)=>task(2000+index,{dueDate:'2026-10-01'})));
 const fault=new SQLite(f.path());
 try {
  fault.exec("CREATE TRIGGER fail_batch BEFORE INSERT ON projected_views BEGIN SELECT RAISE(ABORT,'fixture'); END");
  await fireEvent.press(screen.getByRole('button',{name:pt.rescheduleOverdue}));
  expect(screen.getByText(pt.localFailure)).toBeOnTheScreen();
  expect(patches(f)).toHaveLength(0);
  expect(screen.getByText(pt.manyOverdueTitle(21))).toBeOnTheScreen();
 } finally {fault.close();f.close();}
});

test('search field, reorder handles and the batch action carry labels and 44 pt targets',async()=>{
 const f=await open(Array.from({length:22},(_,index)=>task(3000+index,{dueDate:'2026-10-01',title:'Atrasada '+index})));
 try {
  const field=screen.getByLabelText(pt.taskSearch);
  expect(field).toBeOnTheScreen();
  for(const node of screen.getAllByLabelText(/^Reordenar /)) expect(StyleSheet.flatten(node.props.style).minHeight).toBeGreaterThanOrEqual(touch);
  for(const node of screen.queryAllByRole('button')) {
   expect(node.props.accessibilityLabel).toBeTruthy();
   expect(StyleSheet.flatten(node.props.style).minHeight??StyleSheet.flatten(node.props.style).height).toBeGreaterThanOrEqual(touch);
  }
 } finally {f.close();}
});

test('the tag filter is hidden while searching (Q233) and dragging is off while it is active (Q234)',async()=>{
 const tag:Entity={kind:'tag',value:{tagId:id(90),name:'Casa',colorToken:null,createdAt:'2026-10-01T12:00:00.000Z',updatedAt:'2026-10-01T12:00:00.000Z',deletedAt:null,revision:'1'}};
 const f=await open([tag,task(1,{title:'Lavar louça',tagIds:[id(90)]}),task(2,{title:'Pagar conta'})]);
 try {
  expect(screen.getAllByLabelText(/^Reordenar /)).toHaveLength(2);
  await fireEvent.press(screen.getByLabelText(pt.filterLabel('Casa',false)));
  expect(screen.getByRole('checkbox',{name:pt.taskLabel('Lavar louça',false)+pt.symbols.separator+'Casa'})).toBeOnTheScreen();
  expect(screen.queryByText('Pagar conta')).toBeNull();
  expect(screen.queryAllByLabelText(/^Reordenar /)).toHaveLength(0);
  // Search covers every task, tags included, and hides the filter while a query is typed.
  await fireEvent.changeText(screen.getByLabelText(pt.taskSearch),'casa');
  expect(screen.getByText(pt.taskSearchCount(1))).toBeOnTheScreen();
  expect(screen.queryByLabelText(pt.filterLabel('Casa',true))).toBeNull();
  await fireEvent.changeText(screen.getByLabelText(pt.taskSearch),'pagar');
  expect(screen.getByRole('checkbox',{name:pt.taskLabel('Pagar conta',false)})).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.taskSearchClear}));
  expect(screen.getByLabelText(pt.filterLabel('Casa',true))).toBeOnTheScreen();
 } finally {f.close();}
});

test('with a tag filter the batch reschedules only the visible overdue tasks, "reagendar estas N" (Q235)',async()=>{
 const tag:Entity={kind:'tag',value:{tagId:id(90),name:'Casa',colorToken:null,createdAt:'2026-10-01T12:00:00.000Z',updatedAt:'2026-10-01T12:00:00.000Z',deletedAt:null,revision:'1'}};
 const f=await open([tag,...Array.from({length:21},(_,index)=>task(4000+index,{dueDate:'2026-10-01',tagIds:[id(90)]})),task(4100,{dueDate:'2026-10-01'}),task(4101,{dueDate:'2026-10-02'})]);
 try {
  expect(screen.getByText(pt.manyOverdueTitle(23))).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.rescheduleOverdue})).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText(pt.filterLabel('Casa',false)));
  expect(screen.getByText(pt.manyOverdueTitle(21))).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.rescheduleFiltered(21)}));
  const changed=patches(f).map(([taskId])=>taskId);
  expect(changed).toHaveLength(21);
  expect(changed).not.toContain(id(4100));expect(changed).not.toContain(id(4101));
 } finally {f.close();}
});

test('a task inside the 5 s undo window is out of search, dragging and the batch (Q236)',async()=>{
 const f=await open(Array.from({length:22},(_,index)=>task(5000+index,{dueDate:'2026-10-01',title:'Atrasada '+index})));
 try {
  await act(()=>{f.journey.deleteTask(id(5000));});
  expect(screen.getByText(pt.manyOverdueTitle(21))).toBeOnTheScreen();
  expect(screen.queryByLabelText(pt.taskReorder('Atrasada 0'))).toBeNull();
  await fireEvent.changeText(screen.getByLabelText(pt.taskSearch),'Atrasada 0');
  expect(screen.queryByRole('checkbox',{name:pt.taskLabel('Atrasada 0',false)})).toBeNull();
  await fireEvent.press(screen.getByRole('button',{name:pt.taskSearchClear}));
  await fireEvent.press(screen.getByRole('button',{name:pt.rescheduleOverdue}));
  const changed=patches(f).map(([taskId])=>taskId);
  expect(changed).toHaveLength(21);expect(changed).not.toContain(id(5000));
 } finally {f.close();}
});

test('Q339: under the status, a quiet line with deadline, priority and tags; nothing extra for a bare task',async()=>{
 const projected=(n:number,patch:Partial<Task>)=>({...(task(n,patch).value as Task),local:false,limitReached:false});
 const tasks=presentTasks([projected(1,{title:'Dentista',dueAt:'2026-11-16T17:30:00.000Z',priority:'high',tagIds:[id(90),id(91)]}),
  projected(2,{title:'Relatório',dueDate:'2026-11-20',priority:'low'}),projected(3,{title:'Ideias'})],'2026-11-16','America/Sao_Paulo',TASK_LIST_POLICY);
 const tag=(n:number,name:string)=>({tagId:id(n),name,colorToken:null,createdAt:'2026-10-01T12:00:00.000Z',updatedAt:'2026-10-01T12:00:00.000Z',deletedAt:null,revision:'1',local:false});
 await render(<GestureHandlerRootView style={{flex:1}}><SafeAreaProvider initialMetrics={frame}><ThemeProvider value={theme}><TasksScreen tasks={tasks} writable
  status={()=>pt.operationStates.acknowledged} error={null} create={()=>true} toggle={()=>{}} footer={null} showDone={()=>{}} tags={[tag(90,'saúde'),tag(91,'casa')]}/></ThemeProvider></SafeAreaProvider></GestureHandlerRootView>);
 const sep=pt.symbols.separator;
 // Hoje: only the time, since the group already says the day.
 expect(screen.getByText(['14:30',pt.taskPriorityDetail.high,'saúde, casa'].join(sep))).toBeOnTheScreen();
 expect(screen.getByRole('checkbox',{name:pt.taskLabel('Dentista',false)+sep+['14:30',pt.taskPriorityDetail.high,'saúde, casa'].join(sep)})).toBeOnTheScreen();
 expect(screen.getByText(['20/11',pt.taskPriorityDetail.low].join(sep))).toBeOnTheScreen();
 expect(screen.getByRole('checkbox',{name:pt.taskLabel('Ideias',false)})).toBeOnTheScreen();
});
