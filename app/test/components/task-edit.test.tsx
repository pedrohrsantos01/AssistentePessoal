import {act,fireEvent,render,screen,within} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {StyleSheet} from 'react-native';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {useParentCompletion} from '../../src/features/tasks/subtasks.tsx';
import {pt} from '../../src/i18n/pt-BR.ts';
import {fixture} from './fixture.ts';
import type {Journey} from '../../src/features/journey/journey.ts';
// Issue 04 of slice 6: edit screen, exit and deletion confirmations, local undo, parent question, tags and filter.
const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const mount=(f:{journey:Journey})=>render(<GestureHandlerRootView style={{flex:1}}><SafeAreaProvider initialMetrics={frame}><ThemeProvider value={tokens('dark')}><JourneyView journey={f.journey}/></ThemeProvider></SafeAreaProvider></GestureHandlerRootView>);
const touch=tokens('dark').metrics.touch;
beforeEach(()=>{jest.useFakeTimers();useParentCompletion.setState({parentId:null});
 useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing',editingTaskId:null,taskFrom:'tasks'});});
afterEach(()=>{jest.useRealTimers();});
const types=(f:ReturnType<typeof fixture>)=>f.session.account().operationStates().map(item=>item.operation.command.type);
async function openList(f:ReturnType<typeof fixture>,...titles:string[]) {
 await f.session.login('a@example.test','password');f.journey.skip();
 for(const title of titles) f.journey.createTask(title);
 await mount(f);await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
}

test('the edit screen saves only changed fields and asks before leaving with changes (REQ-TAR-002)',async()=>{
 const f=fixture();try {
  await openList(f,'Pagar conta');
  await fireEvent.press(screen.getByRole('button',{name:pt.editTaskLabel('Pagar conta')}));
  expect(screen.getByRole('header',{name:pt.editTask})).toBeOnTheScreen();
  // A task without a deadline offers no reminder control.
  expect(screen.queryByText(/Lembrete/)).toBeNull();
  await fireEvent.changeText(screen.getByLabelText(pt.taskTitle),'Pagar luz');
  await fireEvent.press(screen.getByRole('button',{name:pt.back}));
  expect(screen.getByRole('header',{name:pt.discardTitle})).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.keepEditing}));
  await fireEvent.press(screen.getByRole('radio',{name:pt.taskStatuses.doing}));
  await fireEvent.press(screen.getByRole('radio',{name:pt.taskPriorities.high}));
  await fireEvent.changeText(screen.getByLabelText(pt.deadlineDate),'31/02/2026');
  await fireEvent.press(screen.getByRole('button',{name:pt.saveTaskChanges}));
  expect(screen.getByText(pt.invalidDate)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('radio',{name:pt.deadlineNone}));
  await fireEvent.press(screen.getByRole('button',{name:pt.saveTaskChanges}));
  const patch=f.session.account().operationStates().at(-1)!.operation.command;
  expect(patch).toEqual({type:'task.patch',taskId:expect.any(String),patch:{title:'Pagar luz',status:'doing',priority:'high'}});
  expect(screen.getByRole('checkbox',{name:pt.taskLabel('Pagar luz',false)+pt.symbols.separator+pt.taskPriorityDetail.high})).toBeOnTheScreen();
  expect(f.journey.state().local!.tasks.groups[0]?.tasks[0]?.doing).toBe(true);
 } finally {f.close();}
});

test('deleting a parent confirms "e N subtarefas" and Desfazer restores it without queuing anything (Q98, Q178)',async()=>{
 const f=fixture();try {
  await openList(f,'Mudança');
  await fireEvent.press(screen.getByRole('button',{name:pt.editTaskLabel('Mudança')}));
  await fireEvent.changeText(screen.getByLabelText(pt.subtaskTitle),'Caixas');
  await fireEvent.press(screen.getByRole('button',{name:pt.addSubtask}));
  expect(screen.getByRole('checkbox',{name:pt.taskLabel('Caixas',false)})).toBeOnTheScreen();
  const before=types(f);
  await fireEvent.press(screen.getByRole('button',{name:pt.deleteTask}));
  expect(screen.getByText(pt.deleteTaskBody(1))).toBeOnTheScreen();
  const sheet=screen.getByRole('header',{name:pt.deleteTaskTitle}).parent!.parent!;
  await fireEvent.press(within(sheet).getByRole('button',{name:pt.deleteTask}));
  expect(screen.queryByRole('checkbox',{name:pt.taskLabel('Mudança',false)})).toBeNull();
  expect(screen.getByText(pt.taskDeleted('Mudança'))).toBeOnTheScreen();
  expect(types(f)).toEqual(before);
  await fireEvent.press(screen.getByRole('button',{name:pt.undoDeletionLabel('Mudança')}));
  expect(screen.getByRole('checkbox',{name:pt.taskLabel('Mudança',false)+pt.symbols.separator+pt.subtaskProgressLabel(0,1)})).toBeOnTheScreen();
  expect(types(f)).toEqual(before);
 } finally {f.close();}
});

test('completing a parent with open subtasks asks "Concluir todas" / "Só a tarefa" / "Cancelar" (Q203)',async()=>{
 const f=fixture();try {
  await f.session.login('a@example.test','password');f.journey.skip();f.journey.createTask('Mudança');
  const parent=f.journey.state().local!.taskDetails.tasks[0]!.taskId;f.journey.addSubtask(parent,'Caixas');f.journey.addSubtask(parent,'Fita');
  await mount(f);await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
  const row=pt.taskLabel('Mudança',false)+pt.symbols.separator+pt.subtaskProgressLabel(0,2);
  await fireEvent.press(screen.getByRole('checkbox',{name:row}));
  expect(screen.getByText(pt.parentBody(2))).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.cancel}));
  expect(types(f).filter(type=>type==='task.complete')).toHaveLength(0);
  await fireEvent.press(screen.getByRole('checkbox',{name:row}));
  await fireEvent.press(screen.getByRole('button',{name:pt.completeAll}));
  expect(types(f).filter(type=>type==='task.complete')).toHaveLength(3);
 } finally {f.close();}
});

test('tags are created, filter the list by one tag and are deleted with confirmation (REQ-TAR-008)',async()=>{
 const f=fixture();try {
  await openList(f,'Pagar conta','Ler livro');
  await fireEvent.press(screen.getByRole('button',{name:pt.manageTags}));
  expect(screen.getByText(pt.tagsEmpty)).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText(pt.tagName),'Casa');
  await fireEvent.press(screen.getByRole('button',{name:pt.tagColorChoice('Casa',pt.colors.blue,false)}));
  await fireEvent.press(screen.getByRole('button',{name:pt.createTag}));
  expect(f.session.account().operationStates().at(-1)!.operation.command).toEqual({type:'tag.create',tagId:expect.any(String),name:'Casa',colorToken:'blue'});
  await fireEvent.changeText(screen.getByLabelText(pt.tagName),' casa ');
  await fireEvent.press(screen.getByRole('button',{name:pt.createTag}));
  expect(screen.getByText(pt.tagNameTaken)).toBeOnTheScreen();
  // Tag one task in its edit screen, then filter.
  await fireEvent.press(screen.getByRole('button',{name:pt.back}));
  await fireEvent.press(screen.getByRole('button',{name:pt.editTaskLabel('Pagar conta')}));
  await fireEvent.press(screen.getByRole('button',{name:pt.tagChoice('Casa',false)}));
  await fireEvent.press(screen.getByRole('button',{name:pt.saveTaskChanges}));
  await fireEvent.press(screen.getByRole('button',{name:pt.filterLabel('Casa',false)}));
  // Q339: the row also says its tags.
  expect(screen.getByRole('checkbox',{name:pt.taskLabel('Pagar conta',false)+pt.symbols.separator+'Casa'})).toBeOnTheScreen();
  expect(screen.queryByRole('checkbox',{name:pt.taskLabel('Ler livro',false)})).toBeNull();
  await fireEvent.press(screen.getByRole('button',{name:pt.filterLabel(pt.filterAll,false)}));
  expect(screen.getByRole('checkbox',{name:pt.taskLabel('Ler livro',false)})).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.manageTags}));
  await fireEvent.press(screen.getByRole('button',{name:pt.deleteTagLabel('Casa')}));
  expect(screen.getByText(pt.deleteTagBody)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.deleteTag}));
  expect(screen.getByText(pt.tagsEmpty)).toBeOnTheScreen();
  expect(f.journey.state().local!.taskDetails.tasks.map(task=>task.title).sort()).toEqual(['Ler livro','Pagar conta']);
 } finally {f.close();}
});

test('every control of the edit and tag screens has a label and a 44 pt target',async()=>{
 const f=fixture();try {
  await openList(f,'Pagar conta');await act(async()=>{f.journey.createTag('Casa',null);});
  await fireEvent.press(screen.getByRole('button',{name:pt.editTaskLabel('Pagar conta')}));
  for(const surface of ['taskEdit','tags'] as const) {
   if(surface==='tags') {await fireEvent.press(screen.getByRole('button',{name:pt.back}));await fireEvent.press(screen.getByRole('button',{name:pt.manageTags}));}
   for(const role of ['button','radio','checkbox'] as const) for(const node of screen.queryAllByRole(role)) {
    expect(node.props.accessibilityLabel).toBeTruthy();
    const style=StyleSheet.flatten(node.props.style);
    expect(style.minHeight??style.height).toBeGreaterThanOrEqual(touch);
   }
  }
 } finally {f.close();}
});
