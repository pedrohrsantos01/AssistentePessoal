import {act,fireEvent,render,screen} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {useParentCompletion} from '../../src/features/tasks/subtasks.tsx';
import {pt} from '../../src/i18n/pt-BR.ts';
import {fixture} from './fixture.ts';
import type {Journey} from '../../src/features/journey/journey.ts';
// Audit of 18/12/2026: two submissions in the same frame see the same title before it is cleared, so they created
// two identical tasks or subtasks. Only the first one may create it.
const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const mount=(f:{journey:Journey})=>render(<GestureHandlerRootView style={{flex:1}}><SafeAreaProvider initialMetrics={frame}><ThemeProvider value={tokens('dark')}><JourneyView journey={f.journey}/></ThemeProvider></SafeAreaProvider></GestureHandlerRootView>);
beforeEach(()=>{jest.useFakeTimers();useParentCompletion.setState({parentId:null});
 useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing',editingTaskId:null,taskFrom:'tasks'});});
afterEach(()=>{jest.useRealTimers();});
const created=(f:ReturnType<typeof fixture>)=>f.session.account().operations().filter(op=>op.command.type==='task.create').map(op=>op.command.type==='task.create'?op.command.title:'');
/** Both submissions run before React renders the cleared field, as two taps landing in the same frame. */
const submitTwice=(label:string)=>act(()=>{
 const field=screen.getByLabelText(label),submit=field.props.onSubmitEditing as ()=>void;
 submit();submit();
});

test('two submissions of the quick creation in the same frame create one task',async()=>{
 const f=fixture();try {
  await f.session.login('a@example.test','password');f.journey.skip();
  await mount(f);await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
  await fireEvent.changeText(screen.getByLabelText(pt.taskTitle),'Pagar conta');
  await submitTwice(pt.taskTitle);
  expect(created(f)).toEqual(['Pagar conta']);
  expect(screen.getByLabelText(pt.taskTitle)).toHaveDisplayValue('');
  // The same title typed again is a new, deliberate task.
  await fireEvent.changeText(screen.getByLabelText(pt.taskTitle),'Pagar conta');
  await fireEvent.press(screen.getByRole('button',{name:pt.saveTask}));
  expect(created(f)).toEqual(['Pagar conta','Pagar conta']);
 } finally {f.close();}
});

test('two submissions of a subtask in the same frame create one subtask',async()=>{
 const f=fixture();try {
  await f.session.login('a@example.test','password');f.journey.skip();f.journey.createTask('Mudança');
  await mount(f);await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
  await fireEvent.press(screen.getByRole('button',{name:pt.editTaskLabel('Mudança')}));
  await fireEvent.changeText(screen.getByLabelText(pt.subtaskTitle),'Caixas');
  await submitTwice(pt.subtaskTitle);
  expect(created(f)).toEqual(['Mudança','Caixas']);
  expect(screen.getByLabelText(pt.subtaskTitle)).toHaveDisplayValue('');
  await fireEvent.changeText(screen.getByLabelText(pt.subtaskTitle),'Caixas');
  await fireEvent.press(screen.getByRole('button',{name:pt.addSubtask}));
  expect(created(f)).toEqual(['Mudança','Caixas','Caixas']);
 } finally {f.close();}
});
