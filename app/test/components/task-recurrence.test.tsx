import {act,fireEvent,render,screen} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {StyleSheet} from 'react-native';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {useParentCompletion} from '../../src/features/tasks/subtasks.tsx';
import type {Journey,TaskDraft} from '../../src/features/journey/journey.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {fixture} from './fixture.ts';
// Issue 07 of slice 6: recurrence editor (Q208), scope dialog (Q103), skip or delete the series (Q106) and the
// coexistence of a habit and a recurring task with the same subject, without warning (edge case 16, Q100).
const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const mount=(f:{journey:Journey})=>render(<GestureHandlerRootView style={{flex:1}}><SafeAreaProvider initialMetrics={frame}><ThemeProvider value={tokens('dark')}><JourneyView journey={f.journey}/></ThemeProvider></SafeAreaProvider></GestureHandlerRootView>);
const touch=tokens('dark').metrics.touch;
beforeEach(()=>{jest.useFakeTimers();useParentCompletion.setState({parentId:null});
 useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing',editingTaskId:null,taskFrom:'tasks'});});
afterEach(()=>{jest.useRealTimers();});
const commands=(f:ReturnType<typeof fixture>)=>f.session.account().operationStates().map(item=>item.operation.command);
const draftOf=(f:ReturnType<typeof fixture>,taskId:string):TaskDraft=>{
 const task=f.journey.state().local!.taskDetails.tasks.find(item=>item.taskId===taskId)!;
 return {title:task.title,notes:task.notes??'',status:task.status==='skipped'?'todo':task.status,priority:task.priority,dueDate:task.dueDate,dueAt:task.dueAt,tagIds:task.tagIds};
};
/** A daily series created through the journey; the edit screen of its open occurrence is shown. */
async function openOccurrence(f:ReturnType<typeof fixture>,title:string,rule='FREQ=DAILY') {
 await f.session.login('a@example.test','password');f.journey.skip();
 f.journey.createTask(title);
 const task=f.journey.state().local!.taskDetails.tasks[0]!.taskId;
 f.journey.saveTask(task,{...draftOf(f,task),recurrence:rule});
 await mount(f);await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
 await fireEvent.press(screen.getByRole('button',{name:pt.editTaskLabel(title)}));
 return task;
}

test('the recurrence editor offers Diária, Semanal (dias), Mensal (dia), interval and end, all labeled and ≥ 44 pt (Q208)',async()=>{
 const f=fixture();try {
  await f.session.login('a@example.test','password');f.journey.skip();f.journey.createTask('Regar plantas');
  await mount(f);await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
  await fireEvent.press(screen.getByRole('button',{name:pt.editTaskLabel('Regar plantas')}));
  expect(screen.getByRole('radio',{name:pt.recurrenceKinds.none}).props.accessibilityState.checked).toBe(true);
  await fireEvent.press(screen.getByRole('radio',{name:pt.recurrenceKinds.weekly}));
  expect(screen.getByText(pt.recurrenceAnchorToday)).toBeOnTheScreen();
  for(const day of ['MO','TU','WE','TH','FR','SA','SU'] as const) {
   const option=screen.getByRole('checkbox',{name:pt.weekdayNames[day]});
   expect(StyleSheet.flatten(option.props.style).minHeight).toBeGreaterThanOrEqual(touch);
  }
  await fireEvent.press(screen.getByRole('radio',{name:pt.recurrenceKinds.monthly}));
  expect(screen.getByLabelText(pt.recurrenceMonthDay)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('radio',{name:pt.recurrenceEnds.count}));
  await fireEvent.changeText(screen.getByLabelText(pt.recurrenceCount),'0');
  await fireEvent.press(screen.getByRole('button',{name:pt.saveTaskChanges}));
  expect(screen.getByText(pt.invalidRecurrence)).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText(pt.recurrenceCount),'6');
  await fireEvent.changeText(screen.getByLabelText(pt.recurrenceInterval('monthly')),'2');
  await fireEvent.press(screen.getByRole('button',{name:pt.saveTaskChanges}));
  const sent=commands(f).slice(-2);
  expect(sent.map(command=>command.type)).toEqual(['task.patch','series.split']);
  expect(sent[1]).toEqual(expect.objectContaining({type:'series.split',rrule:'FREQ=MONTHLY;INTERVAL=2;COUNT=6'}));
 } finally {f.close();}
});

test('an anchor outside the rule saves the series and moves the occurrence to the first matching date (Q222)',async()=>{
 const f=fixture();try {
  await f.session.login('a@example.test','password');f.journey.skip();f.journey.createTask('Regar plantas');
  await mount(f);await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
  await fireEvent.press(screen.getByRole('button',{name:pt.editTaskLabel('Regar plantas')}));
  const before=commands(f).length;
  // The fixture day is a Friday; Monday only does not include the anchor.
  await fireEvent.press(screen.getByRole('radio',{name:pt.recurrenceKinds.weekly}));
  await fireEvent.press(screen.getByRole('checkbox',{name:pt.weekdayNames.MO}));
  await fireEvent.press(screen.getByRole('button',{name:pt.saveTaskChanges}));
  expect(screen.queryByText(pt.invalidRecurrence)).toBeNull();
  expect(commands(f).slice(before).map(command=>command.type)).toEqual(['task.patch','series.split']);
  const task=f.journey.state().local!.taskDetails.tasks[0]!;
  expect(task.seriesPosition).toBe(1);
  expect(new Date(task.dueDate+'T12:00:00Z').getUTCDay()).toBe(1);
 } finally {f.close();}
});

test('editing an occurrence asks "Só esta" or "Esta e as próximas" (Q103)',async()=>{
 const f=fixture();try {
  await openOccurrence(f,'Regar plantas');
  await fireEvent.changeText(screen.getByLabelText(pt.taskTitle),'Regar e adubar');
  await fireEvent.press(screen.getByRole('button',{name:pt.saveTaskChanges}));
  expect(screen.getByRole('header',{name:pt.scopeTitle})).toBeOnTheScreen();
  const before=commands(f).length;
  await fireEvent.press(screen.getByRole('button',{name:pt.scopeFollowing}));
  expect(commands(f).slice(before).map(command=>command.type)).toEqual(['task.patch','series.split']);
  const live=f.journey.state().local!.taskDetails.series.find(item=>item.endedAt===null);
  expect(live?.templateTitle).toBe('Regar e adubar');
 } finally {f.close();}
});

test('deleting an occurrence offers "Pular esta" and "Excluir a série", which tells how many completed are kept (Q106)',async()=>{
 const f=fixture();try {
  const task=await openOccurrence(f,'Regar plantas');
  await fireEvent.press(screen.getByRole('button',{name:pt.back}));
  // One completed occurrence before deleting the series.
  await act(()=>{f.journey.completeTask(task,false);});
  const next=f.journey.state().local!.taskDetails.tasks.find(item=>item.seriesPosition===2)!;
  await fireEvent.press(screen.getByRole('button',{name:pt.editTaskLabel(next.title)}));
  await fireEvent.press(screen.getByRole('button',{name:pt.deleteTask}));
  expect(screen.getByRole('header',{name:pt.deleteOccurrenceTitle})).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.skipOccurrence})).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.deleteSeries}));
  expect(screen.getByText(pt.deleteSeriesBody(1))).toBeOnTheScreen();
  const before=commands(f).length;
  await fireEvent.press(screen.getByRole('button',{name:pt.deleteSeries}));
  // Inside the 5 s undo nothing is queued (Q98); the queued pair after the window is covered by the journey test.
  expect(commands(f).length).toBe(before);
  expect(f.journey.state().taskDeletion?.taskId).toBe(next.taskId);
  expect(f.journey.state().local!.tasks.done.map(item=>item.taskId)).toEqual([task]);
 } finally {f.close();}
});

test('a habit and a recurring task with the same subject coexist without any warning (edge case 16, Q100)',async()=>{
 const f=fixture();try {
  await f.session.login('a@example.test','password');f.journey.skip();
  f.journey.create('Academia','strength','blue',false);
  f.journey.createTask('Academia');
  const task=f.journey.state().local!.taskDetails.tasks[0]!.taskId;
  expect(f.journey.saveTask(task,{...draftOf(f,task),recurrence:'FREQ=DAILY'})).toBe(true);
  await mount(f);await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
  expect(screen.getByRole('checkbox',{name:pt.taskLabel('Academia',false)})).toBeOnTheScreen();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(f.journey.state().error).toBeNull();
  expect(f.journey.state().local!.habits.map(habit=>habit.title)).toEqual(['Academia']);
 } finally {f.close();}
});
