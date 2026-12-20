import {act,fireEvent,render,screen,waitFor} from '@testing-library/react-native';
import {StyleSheet} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {NotificationRuntime,type NotificationDevice,type NotificationTarget} from '../../src/core/notifications/runtime.ts';
import {operationHash} from '../../src/core/sync/operation-hash.ts';
import {shiftDayKey} from '../../src/features/gamification/domain/streak.ts';
import {fixture} from './fixture.ts';

const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const theme=tokens('dark');
const mount=(f:ReturnType<typeof fixture>)=>render(<GestureHandlerRootView style={{flex:1}}><SafeAreaProvider initialMetrics={frame}>
 <ThemeProvider value={theme}><JourneyView journey={f.journey}/></ThemeProvider>
</SafeAreaProvider></GestureHandlerRootView>);
beforeEach(()=>{
 jest.useFakeTimers();
 useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing',editingTaskId:null,taskFrom:'tasks'});
});
afterEach(()=>jest.useRealTimers());

test('a parent task enables reminders by default after adding a deadline and accepts opting out offline',async()=>{
 const f=fixture();try {
  await f.session.login('a@example.test','password');f.journey.skip();f.journey.createTask('Pagar conta');
  await mount(f);await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
  await fireEvent.press(screen.getByRole('button',{name:pt.editTaskLabel('Pagar conta')}));
  expect(screen.queryByRole('switch',{name:'Lembrete'})).toBeNull();
  await fireEvent.press(screen.getByRole('radio',{name:pt.deadlineTomorrow}));
  const toggle=screen.getByRole('switch',{name:'Lembrete',checked:true});
  expect(StyleSheet.flatten(toggle.props.style).minHeight).toBeGreaterThanOrEqual(theme.metrics.touch);
  await fireEvent.press(toggle);await fireEvent.press(screen.getByRole('button',{name:pt.saveTaskChanges}));
  expect(f.session.account().operations().at(-1)?.command).toMatchObject({type:'task.patch',patch:{dueDate:'2026-10-10',reminderEnabled:false}});
  await fireEvent.press(screen.getByRole('button',{name:pt.editTaskLabel('Pagar conta')}));
  expect(screen.getByRole('switch',{name:'Lembrete',checked:false})).toBeOnTheScreen();
 } finally {f.close();}
});

test('a daily habit reminder accepts up to three times and keeps the form after an invalid time',async()=>{
 const f=fixture();try {
  await f.session.login('a@example.test','password');await mount(f);
  await fireEvent.press(screen.getByRole('button',{name:pt.continue}));
  expect(screen.queryByRole('button',{name:'Adicionar horário'})).toBeNull();
  await fireEvent.press(screen.getByRole('button',{name:pt.skip}));
  await fireEvent.press(screen.getByRole('button',{name:pt.firstHabitCreate}));
  await fireEvent.changeText(screen.getByLabelText(pt.habitName),'Ler');
  for(let slot=1;slot<=3;slot++) await fireEvent.press(screen.getByRole('button',{name:'Adicionar horário'}));
  expect(screen.getByRole('button',{name:'Adicionar horário'})).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText('Horário do lembrete 1'),'07:15');
  await fireEvent.changeText(screen.getByLabelText('Horário do lembrete 2'),'24:00');
  await fireEvent.changeText(screen.getByLabelText('Horário do lembrete 3'),'20:30');
  await fireEvent.press(screen.getByRole('button',{name:pt.createHabit}));
  expect(screen.getByText('Informe até três horários válidos no formato HH:MM.')).toBeOnTheScreen();
  expect(f.session.account().operations().filter(op=>op.command.type==='habit.create')).toHaveLength(0);
  await fireEvent.press(screen.getByRole('button',{name:'Remover horário 2'}));
  await fireEvent.press(screen.getByRole('button',{name:pt.createHabit}));
  expect(f.session.account().operations().at(-1)?.command).toMatchObject({type:'habit.create',reminderTimes:['07:15','20:30']});
  await fireEvent.press(screen.getByRole('tab',{name:pt.habits}));
  await fireEvent.press(screen.getByRole('button',{name:pt.editLabel('Ler')}));
  expect(screen.getByLabelText('Horário do lembrete 1')).toHaveDisplayValue('07:15');
  await fireEvent.press(screen.getByRole('button',{name:'Remover horário 1'}));
  await fireEvent.press(screen.getByRole('button',{name:pt.saveHabit}));
  expect(f.session.account().operations().at(-1)?.command).toMatchObject({type:'habit.patchMetadata',patch:{reminderTimes:['20:30']}});
 } finally {f.close();}
});

function notificationDevice() {
 let promptHandled=false,noticeShown=false,deliver:((target:NotificationTarget)=>void)|undefined;
 const request=jest.fn<ReturnType<NotificationDevice['requestPermission']>,[]>().mockResolvedValue({status:'denied',canAskAgain:false});
 const settings=jest.fn<ReturnType<NotificationDevice['openSettings']>,[]>().mockResolvedValue(undefined);
 const device:NotificationDevice={
  supported:true,async permission(){return {status:'undetermined',canAskAgain:true};},requestPermission:request,openSettings:settings,
  async pending(){return [];},async presented(){return [];},async schedule(){return 'new';},async cancel(){},async dismiss(){},
  subscribeTap(listener){deliver=listener;return ()=>{deliver=undefined;};},
 };
 const runtime=new NotificationRuntime(device,()=>({
  state:()=>({promptHandled,deniedNoticeShown:noticeShown}),
  setPromptHandled(){promptHandled=true;},setDeniedNoticeShown(){noticeShown=true;},
 }));
 return {runtime,request,settings,tap:(target:NotificationTarget)=>{deliver?.(target);}};
}

test('the streak reminder saves a chosen time offline, offers permission and turns off in one tap',async()=>{
 const device=notificationDevice(),f=fixture(device.runtime);
 try {
  await f.session.login('a@example.test','password');f.journey.skip();
  await mount(f);await fireEvent.press(screen.getByRole('tab',{name:pt.settings}));
  const time=()=>screen.getByLabelText(pt.streakReminderTime);
  expect(time()).toHaveDisplayValue('');
  await fireEvent.changeText(time(),'24:00');
  await fireEvent.press(screen.getByRole('button',{name:pt.streakReminderSaved}));
  expect(screen.getByText(pt.streakReminderInvalid)).toBeOnTheScreen();
  await fireEvent.changeText(time(),'23:00');
  await fireEvent.press(screen.getByRole('button',{name:pt.streakReminderSaved}));
  expect(f.session.account().operations().at(-1)?.command).toEqual({type:'profile.patch',patch:{streakReminderTime:'23:00'}});
  await waitFor(()=>expect(screen.getByRole('button',{name:pt.allowNotifications})).toBeOnTheScreen());
  expect(device.request).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button',{name:pt.allowNotifications}));
  await waitFor(()=>expect(screen.getByText(pt.notificationPermissionDenied)).toBeOnTheScreen());
  await fireEvent.press(screen.getByRole('button',{name:pt.streakReminderOff}));
  expect(time()).toHaveDisplayValue('');
  expect(f.session.account().operations().at(-1)?.command).toEqual({type:'profile.patch',patch:{streakReminderTime:null}});
 } finally {f.close();device.runtime.close();}
});

test('denying Android permission preserves the saved task and leaves an inline settings action once',async()=>{
 const native=notificationDevice(),f=fixture(native.runtime);try {
  await f.session.login('a@example.test','password');f.journey.skip();f.journey.createTask('Consulta');
  await native.runtime.refreshPermission();
  await mount(f);await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
  await fireEvent.press(screen.getByRole('button',{name:pt.editTaskLabel('Consulta')}));
  await fireEvent.press(screen.getByRole('radio',{name:pt.deadlineTomorrow}));
  await fireEvent.press(screen.getByRole('button',{name:pt.saveTaskChanges}));
  expect(screen.getByRole('header',{name:pt.notificationPermissionPrompt})).toBeOnTheScreen();
  expect(native.request).not.toHaveBeenCalled();
  expect(f.session.account().operations().at(-1)?.command).toMatchObject({type:'task.patch',patch:{dueDate:'2026-10-10'}});
  await fireEvent.press(screen.getByRole('button',{name:pt.allowNotifications}));
  expect(screen.getByRole('header',{name:pt.editTask})).toBeOnTheScreen();
  expect(screen.getByText(pt.notificationPermissionDenied)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.openNotificationSettings}));
  expect(native.settings).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole('button',{name:pt.dismissNotificationNotice}));
  await fireEvent.press(screen.getByRole('button',{name:pt.editTaskLabel('Consulta')}));
  await fireEvent.changeText(screen.getByLabelText(pt.taskTitle),'Consulta médica');
  await fireEvent.press(screen.getByRole('button',{name:pt.saveTaskChanges}));
  expect(screen.queryByRole('header',{name:pt.notificationPermissionPrompt})).toBeNull();
  expect(screen.queryByText(pt.notificationPermissionDenied)).toBeNull();
  expect(native.request).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole('tab',{name:pt.settings}));
  expect(screen.getByRole('header',{name:pt.notificationsSection})).toBeOnTheScreen();
  expect(screen.getByText(pt.notificationPermissionStates.denied)).toBeOnTheScreen();
 } finally {f.close();native.runtime.close();}
});

test('a task notification opens only the current account task after navigation is bound',async()=>{
 const native=notificationDevice(),f=fixture(native.runtime);try {
  await f.session.login('a@example.test','password');f.journey.skip();f.journey.createTask('Consulta');
  const current=f.journey.state().local!,taskId=current.taskDetails.tasks[0]!.taskId;
  native.tap({accountId:current.profile.accountId,kind:'task',taskId});
  await mount(f);
  await waitFor(()=>expect(screen.getByRole('header',{name:pt.editTask})).toBeOnTheScreen());
  expect(screen.getByLabelText(pt.taskTitle)).toHaveDisplayValue('Consulta');
  await act(()=>native.tap({accountId:'different-account',kind:'briefing'}));
  expect(screen.getByRole('header',{name:pt.editTask})).toBeOnTheScreen();
  await act(()=>native.tap({accountId:current.profile.accountId,kind:'briefing'}));
  expect(screen.getByRole('tab',{name:pt.briefing,selected:true})).toBeOnTheScreen();
 } finally {f.close();native.runtime.close();}
});

test('a quantitative habit saves decimal values offline and opens its registration sheet from a reminder',async()=>{
 const native=notificationDevice(),f=fixture(native.runtime);
 try {
  await f.session.login('a@example.test','password');f.journey.skip();await mount(f);
  await fireEvent.press(screen.getByRole('button',{name:pt.firstHabitCreate}));
  await fireEvent.changeText(screen.getByLabelText(pt.habitName),'Beber água');
  await fireEvent.press(screen.getByRole('radio',{name:'Quantidade'}));
  expect(screen.getByRole('button',{name:pt.createHabit})).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText('Meta diária'),'1,2');
  await fireEvent.changeText(screen.getByLabelText('Unidade'),'L');
  await fireEvent.press(screen.getByRole('button',{name:pt.createHabit}));
  const current=f.journey.state().local!,habitId=current.habits[0]!.habitId;
  await fireEvent.press(screen.getByRole('button',{name:/Registrar valor para Beber água/}));
  await fireEvent.changeText(screen.getByLabelText('Valor registrado'),'0,5');
  await fireEvent.press(screen.getByRole('button',{name:'Salvar registro'}));
  expect(screen.getByText('0,5 de 1,2 L')).toBeOnTheScreen();
  await act(()=>native.tap({accountId:current.profile.accountId,kind:'habit.quantity',habitId}));
  expect(screen.getByRole('header',{name:'Registrar valor'})).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:'Usar último valor de 0,5 L'}));
  expect(screen.getByLabelText('Valor registrado')).toHaveDisplayValue('0,5');
  await fireEvent.changeText(screen.getByLabelText('Valor registrado'),'0.7');
  await fireEvent.press(screen.getByRole('button',{name:'Salvar registro'}));
  expect(screen.getByText('1,2 de 1,2 L')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:/Registrar valor para Beber água/}));
  await fireEvent.press(screen.getByRole('button',{name:/Desfazer registro [0-9]+ de 0,5 L/}));
  expect(f.session.account().operations().at(-1)?.command.type).toBe('habit.revertContribution');
  expect(screen.getByText('0,7 de 1,2 L')).toBeOnTheScreen();
 } finally {f.close();native.runtime.close();}
});

test('editing the goal displays the offline proposal and then its confirmed effective day',async()=>{
 const f=fixture();
 try {
  await f.session.login('a@example.test','password');f.journey.skip();
  f.journey.create('Beber água','water','accent',false,[],{targetAmount:'1',unit:'L'});
  await mount(f);
  await fireEvent.press(screen.getByRole('tab',{name:pt.habits}));
  const edit=()=>fireEvent.press(screen.getByRole('button',{name:pt.editLabel('Beber água')}));
  await edit();
  await fireEvent.changeText(screen.getByLabelText('Meta diária'),'2,5');
  await fireEvent.press(screen.getByRole('button',{name:pt.saveHabit}));
  expect(screen.getByText('Meta proposta de 2,5 L. Aguardando conexão.')).toBeOnTheScreen();
  await edit();
  expect(screen.getByLabelText('Meta diária')).toHaveDisplayValue('2,5');
  expect(screen.getByText('Meta em vigor de 1 L.')).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText('Meta diária'),'3');
  await fireEvent.press(screen.getByRole('button',{name:pt.saveHabit}));
  const store=f.session.account(),operation=store.operations().find(op=>op.command.type==='habit.proposeRule')!;
  expect(operation.command).toMatchObject({type:'habit.proposeRule',targetAmount:'3.000'});
  const day=f.journey.state().day!,effectiveDayKey=shiftDayKey(day,1);
  const habitId=f.journey.state().local!.managementHabits[0]!.habitId;
  await act(()=>store.applyAck([{receipt:{operationId:operation.operationId,operationHash:operationHash(operation),
   status:'accepted',acceptedRevision:'20'},replayed:false,projections:[{kind:'habitRule',value:{
   habitRuleId:'01996300-0000-7000-8000-000000000800',habitId,revision:'20',scheduleKind:'daily',
   targetAmount:'3.000',effectiveDayKey,proposedAt:operation.occurredAt,acceptedAt:operation.occurredAt,
  }}]}],Date.parse(operation.occurredAt)));
  expect(screen.getByText('Meta de 3 L a partir de 10/10/2026.')).toBeOnTheScreen();
  await edit();
  expect(screen.getByText('Meta em vigor de 1 L.')).toBeOnTheScreen();
 } finally {f.close();}
});

test('a recurrence with an inferred deadline keeps its saved editor for permission denial',async()=>{
 const native=notificationDevice(),f=fixture(native.runtime);try {
  await f.session.login('a@example.test','password');f.journey.skip();f.journey.createTask('Regar plantas');
  await native.runtime.refreshPermission();
  await mount(f);await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
  await fireEvent.press(screen.getByRole('button',{name:pt.editTaskLabel('Regar plantas')}));
  await fireEvent.press(screen.getByRole('radio',{name:pt.recurrenceKinds.daily}));
  await fireEvent.press(screen.getByRole('button',{name:pt.saveTaskChanges}));
  expect(screen.getByRole('header',{name:pt.notificationPermissionPrompt})).toBeOnTheScreen();
  expect(f.journey.state().local?.taskDetails.tasks[0]?.dueDate).toBe('2026-10-09');
  await fireEvent.press(screen.getByRole('button',{name:pt.allowNotifications}));
  expect(screen.getByRole('header',{name:pt.editTask})).toBeOnTheScreen();
  expect(screen.getByText(pt.notificationPermissionDenied)).toBeOnTheScreen();
  expect(screen.getByLabelText(pt.deadlineDate)).toHaveDisplayValue('09/10/2026');
 } finally {f.close();native.runtime.close();}
});

test('a met weekly quota collapses the Briefing row with its progress and keeps it tappable',async()=>{
 const f=fixture();
 try {
  await f.session.login('a@example.test','password');f.journey.skip();
  await mount(f);
  await fireEvent.press(screen.getByRole('button',{name:pt.firstHabitCreate}));
  await fireEvent.changeText(screen.getByLabelText(pt.habitName),'Nadar');
  await fireEvent.press(screen.getByRole('radio',{name:pt.habitScheduleWeekly}));
  await fireEvent.press(screen.getByRole('radio',{name:pt.habitWeeklyCadence(1)}));
  await fireEvent.press(screen.getByRole('button',{name:pt.createHabit}));
  expect(screen.getByText(pt.habitWeekProgress(0,1))).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('checkbox',{name:pt.habitLabel('Nadar',false)}));
  expect(screen.getByText(pt.habitWeekDone(1,1))).toBeOnTheScreen();
  expect(screen.getByText(pt.ratio(1,1))).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('checkbox',{name:pt.habitLabel('Nadar',true)}));
  expect(screen.getByText(pt.habitWeekProgress(0,1))).toBeOnTheScreen();
 } finally {f.close();}
});

test('a weekly habit needs a quota from 1 to 6 and announces that a weekly change waits for Monday',async()=>{
 const f=fixture();
 try {
  await f.session.login('a@example.test','password');f.journey.skip();
  await mount(f);
  await fireEvent.press(screen.getByRole('button',{name:pt.firstHabitCreate}));
  await fireEvent.changeText(screen.getByLabelText(pt.habitName),'Nadar');
  await fireEvent.press(screen.getByRole('radio',{name:pt.habitScheduleWeekly}));
  expect(screen.getByText(pt.invalidHabitSchedule('times_per_week'))).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.createHabit})).toBeDisabled();
  expect(screen.queryByRole('radio',{name:pt.habitWeeklyCadence(7)})).toBeNull();
  await fireEvent.press(screen.getByRole('radio',{name:pt.habitWeeklyCadence(3),checked:false}));
  expect(screen.getByRole('radio',{name:pt.habitWeeklyCadence(3),checked:true})).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.createHabit}));
  const store=f.session.account();
  expect(store.operations().at(-1)?.command).toMatchObject({type:'habit.create',scheduleKind:'times_per_week',timesPerWeek:3});
  await fireEvent.press(screen.getByRole('tab',{name:pt.habits}));
  expect(screen.getByText(pt.habitWeeklyCadence(3))).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.editLabel('Nadar')}));
  expect(screen.getByText(pt.habitScheduleCurrent(pt.habitWeeklyCadence(3)))).toBeOnTheScreen();
  expect(screen.getByText(pt.habitScheduleWeeklyHelp)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('radio',{name:pt.habitWeeklyCadence(2),checked:false}));
  await fireEvent.press(screen.getByRole('button',{name:pt.saveHabit}));
  expect(screen.getByText(pt.habitSchedulePending(pt.habitWeeklyCadence(2),true))).toBeOnTheScreen();
  expect(store.operations().at(-1)?.command).toMatchObject({type:'habit.proposeRule',schedule:{scheduleKind:'times_per_week',timesPerWeek:2}});
 } finally {f.close();}
});

test('an interval habit accepts only 2 to 365 days and proposes a new interval on edit',async()=>{
 const f=fixture();
 try {
  await f.session.login('a@example.test','password');f.journey.skip();
  await mount(f);
  await fireEvent.press(screen.getByRole('button',{name:pt.firstHabitCreate}));
  await fireEvent.changeText(screen.getByLabelText(pt.habitName),'Nadar');
  await fireEvent.press(screen.getByRole('radio',{name:pt.habitScheduleInterval}));
  expect(screen.getByRole('button',{name:pt.createHabit})).toBeDisabled();
  for(const invalid of ['1','366','2.5','x']) {
   await fireEvent.changeText(screen.getByLabelText(pt.habitIntervalDays),invalid);
   expect(screen.getByText(pt.invalidHabitSchedule('interval'))).toBeOnTheScreen();
   expect(screen.getByRole('button',{name:pt.createHabit})).toBeDisabled();
  }
  await fireEvent.changeText(screen.getByLabelText(pt.habitIntervalDays),'3');
  await fireEvent.press(screen.getByRole('button',{name:pt.createHabit}));
  const store=f.session.account();
  expect(store.operations().at(-1)?.command).toMatchObject({type:'habit.create',scheduleKind:'interval',intervalDays:3});
  await fireEvent.press(screen.getByRole('tab',{name:pt.habits}));
  expect(screen.getByText(pt.habitIntervalCadence(3))).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.editLabel('Nadar')}));
  expect(screen.getByText(pt.habitScheduleCurrent(pt.habitIntervalCadence(3)))).toBeOnTheScreen();
  expect(screen.getByLabelText(pt.habitIntervalDays)).toHaveDisplayValue('3');
  await fireEvent.changeText(screen.getByLabelText(pt.habitIntervalDays),'5');
  await fireEvent.press(screen.getByRole('button',{name:pt.saveHabit}));
  expect(screen.getByText(pt.habitSchedulePending(pt.habitIntervalCadence(5),true))).toBeOnTheScreen();
  expect(store.operations().at(-1)?.command).toMatchObject({type:'habit.proposeRule',schedule:{scheduleKind:'interval',intervalDays:5}});
 } finally {f.close();}
});

test('a fixed-weekday habit stays in management on a day off and only changes schedule after acceptance',async()=>{
 const f=fixture();
 try {
  await f.session.login('a@example.test','password');f.journey.skip();
  await mount(f);
  await fireEvent.press(screen.getByRole('button',{name:pt.firstHabitCreate}));
  await fireEvent.changeText(screen.getByLabelText(pt.habitName),'Caminhar');
  await fireEvent.press(screen.getByRole('radio',{name:pt.habitScheduleWeekdays}));
  expect(screen.getByRole('button',{name:pt.createHabit})).toBeDisabled();
  await fireEvent.press(screen.getByRole('checkbox',{name:pt.weekdayNames.MO,checked:false}));
  expect(screen.getByRole('checkbox',{name:pt.weekdayNames.MO,checked:true})).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.createHabit}));
  // Nothing else is due today, so the day-off card takes the place of "nenhum hábito devido" (Q362).
  expect(screen.getByText(pt.dayOffBody)).toBeOnTheScreen();
  const store=f.session.account();
  expect(store.operations().at(-1)?.command).toMatchObject({type:'habit.create',scheduleKind:'weekdays',weekdays:[1]});
  await fireEvent.press(screen.getByRole('tab',{name:pt.habits}));
  await fireEvent.press(screen.getByRole('button',{name:pt.editLabel('Caminhar')}));
  expect(screen.getByText(pt.habitScheduleCurrent('Seg'))).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('checkbox',{name:pt.weekdayNames.MO,checked:true}));
  await fireEvent.press(screen.getByRole('checkbox',{name:pt.weekdayNames.SA,checked:false}));
  await fireEvent.press(screen.getByRole('button',{name:pt.saveHabit}));
  expect(screen.getByText(pt.habitSchedulePending('Sáb',true))).toBeOnTheScreen();
  const operation=store.operations().at(-1)!;
  expect(operation.command).toMatchObject({type:'habit.proposeRule',schedule:{scheduleKind:'weekdays',weekdays:[6]}});
  const today=f.journey.state().day!,tomorrow=shiftDayKey(today,1);
  const habitId=f.journey.state().local!.managementHabits[0]!.habitId;
  expect(store.presentation(tomorrow).habits).toHaveLength(0);
  await act(()=>store.applyAck([{receipt:{operationId:operation.operationId,operationHash:operationHash(operation),
   status:'accepted',acceptedRevision:'20'},replayed:false,projections:[{kind:'habitRule',value:{
    habitRuleId:'01996300-0000-7000-8000-000000000800',habitId,revision:'20',scheduleKind:'weekdays',weekdays:[6],
    targetAmount:null,effectiveDayKey:tomorrow,proposedAt:operation.occurredAt,acceptedAt:operation.occurredAt,
   }}]}],Date.parse(operation.occurredAt)));
  expect(screen.getByText(pt.habitScheduleScheduled('Sáb',tomorrow))).toBeOnTheScreen();
  expect(store.presentation(today).habits).toHaveLength(0);
  expect(store.presentation(tomorrow).habits).toHaveLength(1);
 } finally {f.close();}
});
