import {act,fireEvent,render,screen,waitFor} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import type {SyncClock} from '../../src/core/sync/scheduler.ts';
import type {CalendarAccount,CalendarEvent,Entity} from '../../src/core/sync/protocol.ts';
import type {ConnectionOutcome} from '../../src/core/agenda/consent.ts';
import {fixture} from './fixture.ts';

// Spec/12 issue 04 (REQ-AGD-008/011, Q144, Q338): "Agenda de hoje" in the Briefing, in the device's time zone (São Paulo).
const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const local=(time:string)=>new Date(Date.parse(`${time}-03:00`)).toISOString();
const timed=(n:number,title:string,start:string,end:string,extra:Partial<CalendarEvent>={}):CalendarEvent=>({calendarEventId:id(n),calendarId:id(71),
 title,description:null,location:null,allDay:false,startsAt:local(start),endsAt:local(end),startDate:null,endDate:null,timeZone:'America/Sao_Paulo',
 status:'confirmed',cancelledAt:null,origin:'google',syncStatus:null,deletedAt:null,revision:'10',...extra});
const allDay=(n:number,title:string,startDate:string,endDate:string):CalendarEvent=>({...timed(n,title,'2026-10-09T00:00:00','2026-10-09T01:00:00'),
 allDay:true,startsAt:null,endsAt:null,startDate,endDate,timeZone:null});
const agenda:Entity[]=[
 {kind:'calendarAccount',value:{calendarAccountId:id(70),provider:'google',status:'active',email:'pessoa@example.test',scopes:[],deletedAt:null,revision:'8'}},
 {kind:'calendar',value:{calendarId:id(71),calendarAccountId:id(70),name:'pessoa@example.test',color:null,isPrimary:true,isSelected:true,deletedAt:null,revision:'8'}},
];
beforeEach(()=>{
 useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing',editingTaskId:null,taskFrom:'tasks'});
});
/** A clock the test moves; what the app schedules runs only when its moment comes. */
function controlledClock(start:string) {
 let now=Date.parse(start);const timers:{at:number;run:()=>void}[]=[];
 const clock:SyncClock={now:()=>now,schedule:(delay,run)=>{const timer={at:now+delay,run};timers.push(timer);return ()=>{const index=timers.indexOf(timer);if(index>=0) timers.splice(index,1);};}};
 const advance=(to:string)=>act(()=>{
  now=Date.parse(to);
  for(let due=timers.find(timer=>timer.at<=now);due;due=timers.find(timer=>timer.at<=now)) {timers.splice(timers.indexOf(due),1);due.run();}
 });
 return {clock,advance,pending:()=>timers.map(timer=>timer.at)};
}
async function open(entities:Entity[],clock?:SyncClock) {
 const connect=jest.fn(async():Promise<ConnectionOutcome>=>'connected');
 const f=fixture(clock,{zone:'America/Sao_Paulo'},{connect,disconnect:jest.fn(async()=>{})});
 await f.session.login('a@example.test','password');
 f.journey.confirmTime({timezone:'UTC',dayStartHour:4});
 await act(()=>{f.journey.skip();});
 if(entities.length) f.session.account().applyPull({changes:[{revision:'10',operationResults:[],entities}],nextCursor:'cursor-10',hasMore:false,highWaterRevision:'10',serverTime:'2026-10-09T13:00:00Z'});
 await render(<SafeAreaProvider initialMetrics={frame}><ThemeProvider value={tokens('dark')}><JourneyView journey={f.journey}/></ThemeProvider></SafeAreaProvider>);
 return Object.assign(f,{connect});
}

test('without a connection, or with nothing today, the Briefing has no Agenda card and does not invite (Q334)',async()=>{
 let f=await open([]);
 try {expect(screen.queryByText(pt.agendaTodayTitle)).toBeNull();expect(screen.queryByText(pt.agendaConnect)).toBeNull();} finally {f.close();}
 f=await open([...agenda,{kind:'calendarEvent',value:timed(1,'Amanhã','2026-10-10T09:00:00','2026-10-10T10:00:00')}]);
 try {expect(screen.queryByText(pt.agendaTodayTitle)).toBeNull();} finally {f.close();}
});

test('four events by start with a countdown for the next within the hour; all-day ones in one line; the device midnight rebuilds it',async()=>{
 // 09/10/2026 10:00 in São Paulo.
 const time=controlledClock('2026-10-09T13:00:00Z');
 const f=await open([...agenda,
  {kind:'calendarEvent',value:timed(1,'Cedo','2026-10-09T08:00:00','2026-10-09T09:00:00')},
  {kind:'calendarEvent',value:timed(2,'Daily','2026-10-09T10:30:00','2026-10-09T11:00:00',{location:'Sala 2'})},
  {kind:'calendarEvent',value:timed(3,'Almoço','2026-10-09T12:00:00','2026-10-09T13:00:00')},
  {kind:'calendarEvent',value:timed(4,'Reunião','2026-10-09T14:00:00','2026-10-09T15:00:00',{status:'tentative'})},
  {kind:'calendarEvent',value:timed(5,'Café','2026-10-09T16:00:00','2026-10-09T16:30:00')},
  {kind:'calendarEvent',value:timed(6,'Revisão','2026-10-09T17:00:00','2026-10-09T18:00:00')},
  {kind:'calendarEvent',value:timed(7,'Cancelada','2026-10-09T11:00:00','2026-10-09T11:30:00',{status:'cancelled',cancelledAt:'2026-10-09T12:00:00Z'})},
  {kind:'calendarEvent',value:allDay(8,'Feriado','2026-10-09','2026-10-10')},
  {kind:'calendarEvent',value:allDay(9,'Aniversário da Ana','2026-10-09','2026-10-10')},
  {kind:'calendarEvent',value:timed(10,'Amanhã cedo','2026-10-10T09:00:00','2026-10-10T10:00:00')}],time.clock);
 try {
  expect(screen.getByText(pt.agendaTodayTitle)).toBeOnTheScreen();
  expect(screen.getByText(pt.agendaAllDayLine(['Aniversário da Ana','Feriado']))).toBeOnTheScreen();
  expect(screen.getByLabelText(pt.agendaCardNext(pt.agendaStartsIn(30),'Daily','10:30–11:00','Sala 2',''))).toBeOnTheScreen();
  expect(screen.getByLabelText(pt.agendaCardEvent('Almoço','12:00–13:00',null,''))).toBeOnTheScreen();
  expect(screen.getByLabelText(pt.agendaCardEvent('Reunião','14:00–15:00',null,pt.agendaTentative))).toBeOnTheScreen();
  expect(screen.getByLabelText(pt.agendaCardEvent('Café','16:00–16:30',null,''))).toBeOnTheScreen();
  for(const gone of ['Cedo','Revisão','Cancelada','Amanhã cedo']) expect(screen.queryByText(gone)).toBeNull();

  // The countdown follows the minutes, redrawn at the moment it changes.
  await time.advance('2026-10-09T13:01:00Z');
  expect(screen.getByText(pt.agendaStartsIn(29))).toBeOnTheScreen();
  // Nothing is scheduled every minute once no event is within the hour.
  await time.advance('2026-10-09T13:45:00Z');
  expect(screen.queryByText(/Começa em/)).toBeNull();
  expect(Math.min(...time.pending())-Date.parse('2026-10-09T13:45:00Z')).toBeGreaterThan(60_000);

  // REQ-AGD-011: at the device's midnight (03:00 UTC), the card is rebuilt for the new day.
  await time.advance('2026-10-10T03:00:00Z');
  expect(screen.queryByText(pt.agendaAllDayLine(['Aniversário da Ana','Feriado']))).toBeNull();
  expect(screen.getByLabelText(pt.agendaCardEvent('Amanhã cedo','09:00–10:00',null,''))).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('button',{name:pt.agendaSeeAll}));
  expect(screen.getByText(pt.agendaShowEarlier)).toBeOnTheScreen();
 } finally {f.close();}
});

test('revoked at Google, the card leaves the Briefing for a non-blocking reconnect notice; reconnecting brings it back (REQ-AGD-005)',async()=>{
 const revoked=agenda.map((entity):Entity=>entity.kind==='calendarAccount'?{kind:'calendarAccount',value:{...entity.value,status:'disconnected'}}:entity);
 const f=await open([...revoked,{kind:'calendarEvent',value:timed(1,'Almoço','2026-10-09T12:00:00','2026-10-09T13:00:00')}]);
 try {
  expect(screen.queryByText(pt.agendaTodayTitle)).toBeNull();
  expect(screen.getByText(pt.agendaRevokedTitle)).toBeOnTheScreen();
  expect(screen.getByText(pt.agendaRevokedBody)).toBeOnTheScreen();
  // Non-blocking: the rest of the app stays in reach.
  expect(screen.getByRole('tab',{name:pt.tasks})).toBeOnTheScreen();
  const reconnect=screen.getByRole('button',{name:pt.agendaReconnectLabel('pessoa@example.test')});
  // Offline, it says so instead of failing silently.
  await fireEvent.press(reconnect);
  expect(f.connect).not.toHaveBeenCalled();
  expect(screen.getByText(pt.agendaNotice.offline)).toBeOnTheScreen();
  await act(()=>f.scheduler.update({active:true,online:true}));
  await fireEvent.press(screen.getByRole('button',{name:pt.agendaReconnectLabel('pessoa@example.test')}));
  await waitFor(()=>expect(screen.getByText(pt.agendaNotice.connected)).toBeOnTheScreen());
  expect(f.connect).toHaveBeenCalledTimes(1);
  // The server reactivates the same account; the selection and the events were kept.
  await act(()=>{f.session.account().applyPull({changes:[{revision:'11',operationResults:[],entities:[{kind:'calendarAccount',value:{...(agenda[0]!.value as CalendarAccount),revision:'11'}}]}],
   nextCursor:'cursor-11',hasMore:false,highWaterRevision:'11',serverTime:'2026-10-09T13:01:00Z'});});
  expect(screen.queryByText(pt.agendaRevokedTitle)).toBeNull();
  expect(screen.getByText(pt.agendaTodayTitle)).toBeOnTheScreen();
  expect(screen.getByLabelText(pt.agendaCardEvent('Almoço','12:00–13:00',null,''))).toBeOnTheScreen();
 } finally {f.close();}
});

test('the first use offers creating a habit and adding a task, never connecting the Agenda (spec/08 §7 item 1, Q334)',async()=>{
 const f=await open([]);
 try {
  expect(screen.getByRole('button',{name:pt.firstHabitCreate})).toBeOnTheScreen();
  await act(()=>f.scheduler.update({active:true,online:true}));
  expect(screen.queryByText(pt.agendaConnect)).toBeNull();
  await fireEvent.press(screen.getByRole('button',{name:pt.firstUseTask}));
  expect(useNavigation.getState().surface).toBe('tasks');
  expect(screen.getByLabelText(pt.taskTitle).props.autoFocus).toBe(true);
  await fireEvent.press(screen.getByRole('tab',{name:pt.briefing}));
  expect(useNavigation.getState().taskCreateFocus).toBe(false);
  expect(f.connect).not.toHaveBeenCalled();
 } finally {f.close();}
});

test('the first use creates the suggested habit in one tap (spec/08 §7 item 1)',async()=>{
 const f=await open([]);
 try {
  await fireEvent.press(screen.getByRole('button',{name:pt.firstUseSuggestion('Beber água')}));
  await waitFor(()=>expect(screen.getByRole('checkbox',{name:pt.habitLabel('Beber água',false)})).toBeOnTheScreen());
  expect(screen.queryByRole('button',{name:pt.firstHabitCreate})).toBeNull();
 } finally {f.close();}
});
