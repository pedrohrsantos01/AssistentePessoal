import {act,fireEvent,render,screen} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {operationHash} from '../../src/core/sync/operation-hash.ts';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {fixture} from './fixture.ts';

// REQ-HAB-007 (Q130, Q323, Q324): the type corrected from the edition of a habit.
const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const mount=(f:ReturnType<typeof fixture>)=>render(<SafeAreaProvider initialMetrics={frame}>
 <ThemeProvider value={tokens('dark')}><JourneyView journey={f.journey}/></ThemeProvider>
</SafeAreaProvider>);
const button=(name:string)=>screen.getByRole('button',{name});
async function editing(f:ReturnType<typeof fixture>) {
 await f.session.login('a@example.test','password');f.journey.skip();
 await act(()=>{f.journey.create('Fumar','target','blue',false,[]);});
 await mount(f);
 await fireEvent.press(screen.getByRole('tab',{name:pt.habits}));
 await fireEvent.press(button(pt.editLabel('Fumar')));
 return {store:f.session.account(),habitId:f.journey.state().local!.habits[0]!.habitId};
}
beforeEach(()=>{
 useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing',editingTaskId:null,taskFrom:'tasks'});
});

test('a habit without records changes type, goal and unit, with the notice that it counts from today',async()=>{
 const f=fixture();
 try {
  const {store}=await editing(f),last=()=>store.operations().at(-1)?.command;
  expect(screen.getByText(pt.habitTypeEditable)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('radio',{name:pt.quantitativeHabit}));
  expect(screen.getByText(pt.habitTypeRestart)).toBeOnTheScreen();
  expect(screen.queryByText(pt.habitSchedule)).toBeNull();
  expect(button(pt.saveHabit)).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText(pt.habitTarget),'5');
  await fireEvent.changeText(screen.getByLabelText(pt.habitUnit),'km');
  expect(screen.queryByText(pt.habitTargetHelp)).toBeNull();
  await fireEvent.press(button(pt.saveHabit));
  expect(last()).toMatchObject({type:'habit.correctType',habitType:'quantitative',targetAmount:'5.000',unit:'km'});
  expect(screen.getByText(pt.quantitativeManagementCaption)).toBeOnTheScreen();

  // Only the goal is still a dated proposal; the unit alone is a correction.
  await fireEvent.press(button(pt.editLabel('Fumar')));
  await fireEvent.changeText(screen.getByLabelText(pt.habitUnit),'min');
  await fireEvent.press(button(pt.saveHabit));
  expect(last()).toMatchObject({type:'habit.correctType',targetAmount:'5.000',unit:'min'});
  await fireEvent.press(button(pt.editLabel('Fumar')));
  // A long text beside the label wraps instead of leaving the screen.
  expect(screen.getByText(pt.habitTargetHelp)).toHaveStyle({flexShrink:1});
  await fireEvent.changeText(screen.getByLabelText(pt.habitTarget),'6');
  await fireEvent.press(button(pt.saveHabit));
  expect(last()).toMatchObject({type:'habit.proposeRule',targetAmount:'6.000'});

  // Avoid: the goal and the schedules leave the form.
  await fireEvent.press(button(pt.editLabel('Fumar')));
  await fireEvent.press(screen.getByRole('radio',{name:pt.negativeHabit}));
  expect(screen.queryByLabelText(pt.habitTarget)).toBeNull();
  await fireEvent.press(button(pt.saveHabit));
  expect(last()).toMatchObject({type:'habit.correctType',habitType:'negative',scheduleKind:'daily'});
 } finally {f.close();}
});

test('a record received while the form is open puts the stored type back and says why',async()=>{
 const f=fixture();
 try {
  const {store,habitId}=await editing(f);
  await fireEvent.press(screen.getByRole('radio',{name:pt.negativeHabit}));
  await act(()=>{f.journey.toggle(habitId,false);});
  expect(screen.queryByRole('radio',{name:pt.negativeHabit})).toBeNull();
  expect(screen.getByText(pt.binaryHabit)).toBeOnTheScreen();
  expect(screen.getByText(pt.habitTypeFixed)).toBeOnTheScreen();
  await fireEvent.press(button(pt.saveHabit));
  expect(store.operations().map(operation=>operation.command.type)).not.toContain('habit.correctType');
 } finally {f.close();}
});

test('Q130: the review of a refused correction explains it and offers to archive and create another habit',async()=>{
 const f=fixture();
 try {
  const {store}=await editing(f);
  await fireEvent.press(screen.getByRole('radio',{name:pt.negativeHabit}));
  await fireEvent.press(button(pt.saveHabit));
  const correction=store.operations().at(-1)!;
  await act(()=>{store.beginAttempt([correction],Date.now());store.applyAck([{receipt:{operationId:correction.operationId,operationHash:operationHash(correction),
   status:'rejected',error:{code:'habit_type_locked',fields:[],dependencyIds:[]}},replayed:false}]);});
  await act(()=>{useNavigation.getState().go('sync');});
  await fireEvent.press(button(pt.reviewChanges));
  await fireEvent.press(screen.getByRole('button',{name:new RegExp(pt.operationNames['habit.correctType'])}));
  expect(screen.getByText(pt.rejectionReasons.habit_type_locked)).toBeOnTheScreen();
  expect(button(pt.correctOperation)).toBeDisabled();
  await fireEvent.press(button(pt.replaceHabit));
  expect(store.operations().at(-1)?.command).toMatchObject({type:'habit.create',title:'Fumar',habitType:'negative'});
  expect(store.recovery()[0]?.resolution).toEqual({kind:'discarded'});
 } finally {f.close();}
});
