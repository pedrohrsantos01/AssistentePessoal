import {fireEvent,render,screen} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {StyleSheet} from 'react-native';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {TaskBoundary,TasksScreen} from '../../src/features/tasks/list.tsx';
import {TasksDoneScreen} from '../../src/features/tasks/done.tsx';
import {pt} from '../../src/i18n/pt-BR.ts';
import {fixture} from './fixture.ts';
import type {Journey} from '../../src/features/journey/journey.ts';
import type {Entity} from '../../src/core/sync/protocol.ts';
const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const mount=(f:{journey:Journey})=>render(<GestureHandlerRootView style={{flex:1}}><SafeAreaProvider initialMetrics={frame}><ThemeProvider value={tokens('dark')}><JourneyView journey={f.journey}/></ThemeProvider></SafeAreaProvider></GestureHandlerRootView>);
const themed=(node:React.ReactNode)=>render(<GestureHandlerRootView style={{flex:1}}><SafeAreaProvider initialMetrics={frame}><ThemeProvider value={tokens('dark')}>{node}</ThemeProvider></SafeAreaProvider></GestureHandlerRootView>);
const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const touch=tokens('dark').metrics.touch;
beforeEach(()=>{jest.useFakeTimers();useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing'});});
afterEach(()=>{jest.useRealTimers();});
const task=(n:number,patch:Partial<Extract<Entity,{kind:'task'}>['value']>):Entity=>({kind:'task',value:{taskId:id(n),title:'Tarefa '+n,notes:null,status:'todo',priority:'none',dueDate:null,dueAt:null,
 parentId:null,seriesId:null,seriesPosition:null,generatedUntouched:false,reminderEnabled:true,tagIds:[],completedAt:null,sortOrder:0,createdAt:'2026-10-01T12:00:00.000Z',
 updatedAt:'2026-10-01T12:00:00.000Z',deletedAt:null,revision:'1',...patch}});

test('the Briefing card is always present and creates a task offline in two taps (REQ-TAR-001, Q205)',async()=>{
 const f=fixture();try {
  await f.session.login('a@example.test','password');f.journey.skip();
  await mount(f);
  expect(screen.getByRole('header',{name:pt.todayTasks})).toBeOnTheScreen();
  expect(screen.getByText(pt.symbols.firstTask+' '+pt.tasksEmptyTitle)).toBeOnTheScreen();
  const field=screen.getByLabelText(pt.taskTitle),save=screen.getByRole('button',{name:pt.saveTask});
  expect(save).toBeDisabled();
  await fireEvent(field,'focus');await fireEvent.changeText(field,'Pagar conta');
  expect(screen.getByText(pt.taskCount(11))).toBeOnTheScreen();
  await fireEvent.press(save);
  expect(field).toHaveDisplayValue('');
  const operations=f.session.account().operations();
  expect(operations.map(op=>op.command.type)).toEqual(['profile.setOnboarding','task.create']);
  // Without a deadline the task is not due today: the card keeps the low-priority guidance, the list shows "Sem data".
  expect(screen.getByText(pt.tasksNothingDue)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
  expect(screen.getByRole('header',{name:pt.groupCount(pt.taskGroups.noDate,1)})).toBeOnTheScreen();
  expect(screen.getByRole('checkbox',{name:pt.taskLabel('Pagar conta',false)})).toBeOnTheScreen();
 } finally {f.close();}
});

test('the title counter refuses 501 code points and keeps the draft (edge case 7)',async()=>{
 const f=fixture();try {
  await f.session.login('a@example.test','password');f.journey.skip();await mount(f);
  const field=screen.getByLabelText(pt.taskTitle);
  await fireEvent.changeText(field,'😀'.repeat(501));
  expect(screen.getByText(pt.taskCount(501))).toBeOnTheScreen();expect(screen.getByText(pt.invalidTask)).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.saveTask})).toBeDisabled();
  expect(field).toHaveDisplayValue('😀'.repeat(501));
 } finally {f.close();}
});

test('due tasks are completable in the card; completing the last one shows the day as done (REQ-BRF-005, Q209)',async()=>{
 const f=fixture();try {
  await f.session.login('a@example.test','password');f.journey.skip();
  f.session.account().applyPull({changes:[{revision:'1',operationResults:[],entities:[task(1,{dueDate:'2026-10-08',title:'Atrasada'}),task(2,{dueDate:'2026-10-09',title:'Hoje'})]}],
   nextCursor:'cursor',hasMore:false,highWaterRevision:'1',serverTime:'2026-10-09T13:00:00Z'});
  await mount(f);
  const overdue=screen.getByRole('checkbox',{name:pt.taskLabel('Atrasada',false)});
  expect(StyleSheet.flatten(overdue.props.style).minHeight).toBeGreaterThanOrEqual(touch);
  await fireEvent.press(overdue);await fireEvent.press(screen.getByRole('checkbox',{name:pt.taskLabel('Hoje',false)}));
  expect(screen.getByText(pt.symbols.allDone+' '+pt.tasksAllDoneTitle)).toBeOnTheScreen();
  expect(f.journey.state().local!.totalXp).toBe(10);
  const types=f.session.account().operations().map(op=>op.command.type);
  expect(types.filter(type=>type==='task.complete')).toHaveLength(2);
  // Completed tasks leave the list and appear in the "Concluídas" tab, where the quick switch reopens them (Q97).
  await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
  expect(screen.queryByRole('checkbox',{name:pt.taskLabel('Hoje',true)})).toBeNull();
  await fireEvent.press(screen.getByRole('button',{name:pt.showDoneTasks}));
  await fireEvent.press(screen.getByRole('checkbox',{name:pt.taskLabel('Hoje',true)}));
  expect(f.session.account().operations().at(-1)?.command.type).toBe('task.uncomplete');
  expect(f.journey.state().local!.totalXp).toBe(5);
  await fireEvent.press(screen.getByRole('button',{name:pt.back}));
  expect(screen.getByRole('header',{name:pt.groupCount(pt.taskGroups.today,1)})).toBeOnTheScreen();
 } finally {f.close();}
});

test('overdue comes first with the attention token, never the error colour (REQ-TAR-003)',async()=>{
 const f=fixture();try {
  await f.session.login('a@example.test','password');f.journey.skip();
  f.session.account().applyPull({changes:[{revision:'1',operationResults:[],entities:[task(1,{dueDate:'2026-10-10'}),task(2,{dueDate:'2026-10-01'}),task(3,{})]}],
   nextCursor:'cursor',hasMore:false,highWaterRevision:'1',serverTime:'2026-10-09T13:00:00Z'});
  await mount(f);await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
  const headers=screen.getAllByRole('header').map(node=>node.props.accessibilityLabel as string|undefined).filter(Boolean);
  expect(headers).toEqual([pt.groupCount(pt.taskGroups.overdue,1),pt.groupCount(pt.taskGroups.tomorrow,1),pt.groupCount(pt.taskGroups.noDate,1)]);
  const overdue=screen.getByRole('header',{name:pt.groupCount(pt.taskGroups.overdue,1)});
  const theme=tokens('dark');
  expect(StyleSheet.flatten(overdue.props.style).color).toBe(theme.status.warning);
  expect(StyleSheet.flatten(overdue.props.style).color).not.toBe(theme.status.error);
 } finally {f.close();}
});

test('loading shows a skeleton of three rows (spec/03 §2)',async()=>{
 await themed(<TasksScreen tasks={null} writable status={()=>''} error={null} create={()=>true} toggle={()=>{}} footer={null} showDone={()=>{}}/>);
 expect(screen.getByRole('progressbar',{name:pt.tasksLoading}).children).toHaveLength(3);
});
test('an empty done tab explains itself and offers the way back',async()=>{
 await themed(<TasksDoneScreen tasks={{groups:[],done:[],briefing:[],dueCount:0,doneToday:0,state:'empty'}} writable status={()=>''} error={null} toggle={()=>{}} footer={null} back={()=>{}}/>);
 expect(screen.getByText(pt.tasksDoneEmpty)).toBeOnTheScreen();expect(screen.getByRole('button',{name:pt.back})).toBeOnTheScreen();
});
test('a render failure stays inside the task surface with a retry',async()=>{
 const expected=jest.spyOn(console,'error').mockImplementation(()=>{});
 try {
  const Broken=()=>{throw new Error('fixture_task_render_failure');};
  await themed(<TaskBoundary><Broken/></TaskBoundary>);
  expect(screen.getByText(pt.genericError)).toBeOnTheScreen();expect(screen.getByRole('button',{name:pt.retry})).toBeOnTheScreen();
 } finally {expected.mockRestore();}
});

test('the empty list invites the first task; every control has a label and a 44 pt target',async()=>{
 const f=fixture();try {
  await f.session.login('a@example.test','password');f.journey.skip();await mount(f);
  await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
  expect(screen.getByRole('header',{name:pt.tasksEmptyTitle})).toBeOnTheScreen();
  for(const role of ['button','tab','checkbox'] as const) for(const node of screen.queryAllByRole(role)) {
   expect(node.props.accessibilityLabel).toBeTruthy();
   expect(StyleSheet.flatten(node.props.style).minHeight??StyleSheet.flatten(node.props.style).height).toBeGreaterThanOrEqual(touch);
  }
 } finally {f.close();}
});
