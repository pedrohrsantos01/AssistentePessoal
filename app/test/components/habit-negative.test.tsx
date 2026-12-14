import {act,fireEvent,render,screen} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {shiftDayKey} from '../../src/features/gamification/domain/streak.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {fixture} from './fixture.ts';

// REQ-HAB-012 (Q310, Q312, Q315): the negative habit on screen.
const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const at=Date.parse('2026-10-09T13:00:00Z');
const open=()=>fixture({now:()=>at,schedule:(delay,run)=>{const timer=setTimeout(run,delay);return ()=>clearTimeout(timer);}});
const mount=(f:ReturnType<typeof fixture>)=>render(<SafeAreaProvider initialMetrics={frame}>
 <ThemeProvider value={tokens('dark')}><JourneyView journey={f.journey}/></ThemeProvider>
</SafeAreaProvider>);
const button=(name:string)=>screen.getByRole('button',{name});
beforeEach(()=>{
 jest.useFakeTimers();
 useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing',editingTaskId:null,taskFrom:'tasks'});
});
afterEach(()=>jest.useRealTimers());

test('the form hides the schedules of a negative habit and the Briefing records each answer, reopening the options',async()=>{
 const f=open();
 try {
  await f.session.login('a@example.test','password');f.journey.skip();await mount(f);
  await fireEvent.press(button(pt.firstHabitCreate));
  await fireEvent.changeText(screen.getByLabelText(pt.habitName),'Fumar');
  expect(screen.getByText(pt.habitSchedule)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('radio',{name:pt.negativeHabit}));
  expect(screen.queryByText(pt.habitSchedule)).toBeNull();
  expect(screen.queryByLabelText(pt.habitTarget)).toBeNull();
  await fireEvent.press(button(pt.createHabit));
  const store=f.session.account(),last=()=>store.operations().at(-1)?.command;
  expect(last()).toMatchObject({type:'habit.create',habitType:'negative',scheduleKind:'daily'});

  expect(screen.getByText(pt.ratio(0,1))).toBeOnTheScreen();
  await fireEvent.press(button(pt.resistedLabel('Fumar')));
  expect(last()).toMatchObject({type:'habit.recordNegative',status:'resisted'});
  expect(screen.getByText(pt.resistedDone)).toBeOnTheScreen();
  expect(screen.getByText(pt.ratio(1,1))).toBeOnTheScreen();
  expect(screen.queryByRole('button',{name:pt.relapseLabel('Fumar')})).toBeNull();

  // Q315: a tap brings the two options back; the relapse asks nothing and offers Desfazer for 5 seconds.
  await fireEvent.press(button(pt.negativeReopen('Fumar',pt.resistedDone)));
  await fireEvent.press(button(pt.relapseLabel('Fumar')));
  expect(screen.getByText(pt.relapseRecorded)).toBeOnTheScreen();
  expect(screen.getByText(pt.habitStreak(0))).toBeOnTheScreen();
  expect(screen.getByText(pt.relapseNotice('Fumar'))).toBeOnTheScreen();
  await fireEvent.press(button(pt.undoRelapseLabel('Fumar')));
  expect(screen.getByText(pt.resistedDone)).toBeOnTheScreen();
  expect(screen.queryByText(pt.relapseNotice('Fumar'))).toBeNull();

  await fireEvent.press(button(pt.negativeReopen('Fumar',pt.resistedDone)));
  await fireEvent.press(button(pt.relapseLabel('Fumar')));
  await act(()=>jest.advanceTimersByTime(5000));
  expect(screen.queryByText(pt.relapseNotice('Fumar'))).toBeNull();
  expect(last()).toMatchObject({type:'habit.recordNegative',status:'relapse'});
  expect(f.journey.state().local?.totalXp).toBe(10);
  expect(button(pt.negativeReopen('Fumar',pt.relapseRecorded))).toBeOnTheScreen();
 } finally {f.close();}
});

test('the history tells the days apart and records the two answers on one of the last 7 days',async()=>{
 const f=open();
 try {
  await f.session.login('a@example.test','password');f.journey.skip();
  const store=f.session.account(),start=shiftDayKey(f.journey.state().day!,-3);
  await act(()=>{store.enqueue({type:'habit.create',habitId:'01996300-0000-7000-8000-000000000777',title:'Fumar',habitType:'negative',scheduleKind:'daily',
   startDayKey:start,timeContext:store.profile().timeContext,iconKey:null,colorToken:null,sortOrder:0,reminderTimes:[]},
   '01996300-0000-7000-8000-000000000778',start+'T12:00:00Z');});
  await mount(f);
  await fireEvent.press(screen.getByRole('tab',{name:pt.habits}));
  expect(screen.getByText(pt.negativeManagementCaption)).toBeOnTheScreen();
  await fireEvent.press(button(pt.historyLabel('Fumar')));
  const days=(state:string)=>screen.queryAllByRole('button',{name:new RegExp(', '+state+'$')});
  expect(days(pt.dayStates.clean)).toHaveLength(3);
  expect(days(pt.dayStates.open)).toHaveLength(1);
  expect(screen.getByText('100%')).toBeOnTheScreen();
  await fireEvent.press(days(pt.dayStates.clean)[0]!);
  expect(screen.queryByRole('button',{name:pt.resistedLabel('Fumar')})).toBeNull();
  await fireEvent.press(button(pt.resistedDayLabel('Fumar')));
  expect(store.operations().at(-1)?.command).toMatchObject({type:'habit.recordNegative',dayKey:start,status:'resisted'});
  expect(days(pt.dayStates.resisted)).toHaveLength(1);
  await fireEvent.press(days(pt.dayStates.clean)[1]!);
  await fireEvent.press(button(pt.relapseLabel('Fumar')));
  expect(days(pt.dayStates.relapse)).toHaveLength(1);
  expect(screen.getByText(pt.relapseNotice('Fumar'))).toBeOnTheScreen();
  await act(()=>jest.advanceTimersByTime(5000));
  expect(store.operations().at(-1)?.command).toMatchObject({type:'habit.recordNegative',dayKey:shiftDayKey(start,2),status:'relapse'});
 } finally {f.close();}
});

test('Q130/Q324: a record fixes the type when editing, and the edition offers no schedule for a negative habit',async()=>{
 const f=open();
 try {
  await f.session.login('a@example.test','password');f.journey.skip();
  await act(()=>{f.journey.create('Fumar','target','blue',false,[],undefined,undefined,true);});
  await act(()=>{f.journey.recordNegative(f.journey.state().local!.habits[0]!.habitId,'resisted');});
  await mount(f);
  await fireEvent.press(screen.getByRole('tab',{name:pt.habits}));
  await fireEvent.press(button(pt.editLabel('Fumar')));
  expect(screen.getByText(pt.negativeHabit)).toBeOnTheScreen();
  expect(screen.queryByRole('radio',{name:pt.binaryHabit})).toBeNull();
  expect(screen.getByText(pt.habitTypeFixed)).toBeOnTheScreen();
  expect(screen.queryByText(pt.habitSchedule)).toBeNull();
  await fireEvent.changeText(screen.getByLabelText(pt.habitName),'Fumar à noite');
  await fireEvent.press(button(pt.saveHabit));
  expect(f.session.account().operations().at(-1)?.command).toMatchObject({type:'habit.patchMetadata',patch:{title:'Fumar à noite'}});
 } finally {f.close();}
});
