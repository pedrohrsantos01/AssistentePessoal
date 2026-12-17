import {act,fireEvent,render,screen,within} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {dayLabel} from '../../src/features/agenda/format.ts';
import type {Calendar,CalendarAccount,CalendarEvent,Entity} from '../../src/core/sync/protocol.ts';
import type {ConnectionOutcome} from '../../src/core/agenda/consent.ts';
import {fixture} from './fixture.ts';

// Spec/12 issue 03 (REQ-AGD-009/009a/010/011, Q333, Q334, Q336): the Agenda tab. The fixture's now is 09/10/2026 13:00 UTC,
// 10:00 on the device, in São Paulo.
const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const account:CalendarAccount={calendarAccountId:id(70),provider:'google',status:'active',email:'pessoa@example.test',
 scopes:['https://www.googleapis.com/auth/calendar.readonly'],deletedAt:null,revision:'8'};
const calendar=(selected:boolean):Calendar=>({calendarId:id(71),calendarAccountId:id(70),name:'pessoa@example.test',color:null,isPrimary:true,isSelected:selected,deletedAt:null,revision:'8'});
const timed=(n:number,title:string,startsAt:string,endsAt:string|null,extra:Partial<CalendarEvent>={}):CalendarEvent=>({calendarEventId:id(n),calendarId:id(71),
 title,description:null,location:null,allDay:false,startsAt,endsAt,startDate:null,endDate:null,timeZone:'America/Sao_Paulo',status:'confirmed',cancelledAt:null,
 origin:'google',syncStatus:null,deletedAt:null,revision:'10',...extra});
beforeEach(()=>{
 useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing',editingTaskId:null,taskFrom:'tasks'});
});
async function open(entities:Entity[]) {
 const connect=jest.fn(async():Promise<ConnectionOutcome>=>'connected');
 const f=fixture(undefined,{zone:'America/Sao_Paulo'},{connect,disconnect:jest.fn(async()=>{})});
 await f.session.login('a@example.test','password');
 f.journey.confirmTime({timezone:'UTC',dayStartHour:4});
 await act(()=>{f.journey.skip();});
 if(entities.length) f.session.account().applyPull({changes:[{revision:'10',operationResults:[],entities}],nextCursor:'cursor-10',hasMore:false,highWaterRevision:'10',serverTime:'2026-10-09T13:00:00Z'});
 await render(<SafeAreaProvider initialMetrics={frame}><ThemeProvider value={tokens('dark')}><JourneyView journey={f.journey}/></ThemeProvider></SafeAreaProvider>);
 await fireEvent.press(screen.getByRole('tab',{name:pt.agenda}));
 return {f,connect};
}

test('Agenda is a tab beside the Briefing; without a connection it offers to connect (Q333, Q334)',async()=>{
 const {f,connect}=await open([]);
 try {
  expect(screen.getAllByRole('tab').map(tab=>tab.props.accessibilityLabel)).toEqual([pt.briefing,pt.agenda,pt.tasks,pt.habits,pt.settings]);
  expect(screen.getByText(pt.agendaEmptyTitle)).toBeOnTheScreen();
  // Offline, the connection is not attempted and the reason is shown.
  await fireEvent.press(screen.getByRole('button',{name:pt.agendaConnect}));
  expect(connect).not.toHaveBeenCalled();
  expect(screen.getByText(pt.agendaNotice.offline)).toBeOnTheScreen();
 } finally {f.close();}
});

test('connected without any selected calendar, the Agenda points to Ajustes without an error (spec/12 §8.11)',async()=>{
 const {f}=await open([{kind:'calendarAccount',value:account},{kind:'calendar',value:calendar(false)}]);
 try {
  expect(screen.getByText(pt.agendaNoCalendars)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.agendaOpenSettings}));
  expect(screen.getByText(pt.agendaGoogleSection)).toBeOnTheScreen();
 } finally {f.close();}
});

test('the list by day in the device time zone: bands on top, cancelled struck, tentative and estimated marked, read-only detail',async()=>{
 const {f}=await open([{kind:'calendarAccount',value:account},{kind:'calendar',value:calendar(true)},
  {kind:'calendarEvent',value:timed(1,'Daily','2026-10-09T13:00:00Z','2026-10-09T13:30:00Z',{location:'Sala 2',description:'<p>Pauta: <b>metas</b></p>Traga o relatório &amp; os números'})},
  {kind:'calendarEvent',value:{...timed(2,'Viagem','x',null),allDay:true,startsAt:null,endsAt:null,startDate:'2026-10-08',endDate:'2026-10-11',timeZone:null}},
  {kind:'calendarEvent',value:timed(3,'Cancelada','2026-10-09T15:00:00Z','2026-10-09T16:00:00Z',{status:'cancelled',cancelledAt:'2026-10-09T12:00:00Z'})},
  {kind:'calendarEvent',value:timed(4,'Convite','2026-10-10T13:00:00Z','2026-10-10T14:00:00Z',{status:'tentative'})},
  {kind:'calendarEvent',value:timed(5,'Sem fim','2026-10-09T18:00:00Z',null)},
  {kind:'calendarEvent',value:timed(6,'Em Lisboa','2026-10-09T20:00:00Z','2026-10-09T21:00:00Z',{timeZone:'Europe/Lisbon'})},
  {kind:'calendarEvent',value:timed(7,'Passado','2026-10-01T13:00:00Z','2026-10-01T14:00:00Z')}]);
 try {
  expect(screen.getByText(dayLabel('2026-10-09','2026-10-09'))).toBeOnTheScreen();
  expect(screen.getByText(dayLabel('2026-10-10','2026-10-09'))).toBeOnTheScreen();
  // REQ-AGD-011: 13:00 UTC is 10:00 on the device.
  expect(screen.getByRole('button',{name:pt.agendaOpenEvent('Daily','10:00–10:30','')})).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.agendaOpenEvent('Cancelada','12:00–13:00',pt.agendaCancelled)})).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.agendaOpenEvent('Convite','10:00–11:00',pt.agendaTentative)})).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.agendaOpenEvent('Sem fim',`15:00–16:00 (${pt.agendaEstimatedEnd})`,'')})).toBeOnTheScreen();
  expect(screen.getByText(pt.agendaOriginZone('Europe/Lisbon'))).toBeOnTheScreen();
  // §8.8: the trip crosses today and tomorrow as a band, on top of each day.
  expect(screen.getAllByRole('button',{name:pt.agendaOpenEvent('Viagem',pt.agendaDateRange('8 de out.','10 de out.'),'')})).toHaveLength(2);
  const buttons=screen.getAllByRole('button').map(button=>button.props.accessibilityLabel as string);
  expect(buttons.findIndex(label=>label.startsWith('Viagem'))).toBeLessThan(buttons.findIndex(label=>label.startsWith('Daily')));
  expect(screen.getByText('Cancelada').props.style).toEqual(expect.objectContaining({textDecorationLine:'line-through'}));

  // Q336: tapping opens a read-only sheet with time, place, calendar and the text of the description.
  await fireEvent.press(screen.getByRole('button',{name:pt.agendaOpenEvent('Daily','10:00–10:30','')}));
  const sheet=within(screen.getByText(pt.agendaReadOnly).parent!.parent!);
  expect(sheet.getByText('Sala 2')).toBeOnTheScreen();
  // Q340: the primary calendar is "Principal", not the account e-mail Google gives as its name.
  expect(sheet.getByText(pt.agendaPrimaryName)).toBeOnTheScreen();
  expect(sheet.queryByText('pessoa@example.test')).toBeNull();
  expect(sheet.getByText('Pauta: metas\nTraga o relatório & os números')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.agendaCloseEvent}));
  expect(screen.queryByText(pt.agendaReadOnly)).toBeNull();

  // The 30 days before today appear on request.
  expect(screen.queryByText('Passado')).toBeNull();
  await fireEvent.press(screen.getByRole('button',{name:pt.agendaShowEarlier}));
  expect(screen.getByText('Passado')).toBeOnTheScreen();
 } finally {f.close();}
});

test('the tab labels fit in one line with large system fonts (REQ-AGD-009a)',async()=>{
 const {f}=await open([]);
 try {
  for(const label of [pt.briefing,pt.agenda,pt.tasks,pt.habits,pt.settings]) {
   const text=within(screen.getByRole('tab',{name:label})).getByText(label);
   expect(text.props.numberOfLines).toBe(1);
   expect(text.props.adjustsFontSizeToFit).toBe(true);
  }
 } finally {f.close();}
});

test('revoked at Google the cached days stay readable with "Reconectar"; a transient failure only says it retries (REQ-AGD-005)',async()=>{
 const pull=(f:ReturnType<typeof fixture>,status:CalendarAccount['status'],revision:string)=>act(()=>{f.session.account().applyPull({changes:[{revision,operationResults:[],
  entities:[{kind:'calendarAccount',value:{...account,status,revision}}]}],nextCursor:'cursor-'+revision,hasMore:false,highWaterRevision:revision,serverTime:'2026-10-09T13:00:00Z'});});
 const {f}=await open([{kind:'calendarAccount',value:{...account,status:'disconnected'}},{kind:'calendar',value:calendar(true)},
  {kind:'calendarEvent',value:timed(1,'Consulta','2026-10-09T18:00:00Z','2026-10-09T19:00:00Z')}]);
 try {
  expect(screen.getByText(pt.agendaRevokedTitle)).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.agendaReconnectLabel('pessoa@example.test')})).toBeOnTheScreen();
  expect(screen.getByText('Consulta')).toBeOnTheScreen();
  await pull(f,'error','11');
  expect(screen.queryByText(pt.agendaRevokedTitle)).toBeNull();
  expect(screen.getByText(pt.agendaSyncError)).toBeOnTheScreen();
  expect(screen.getByText('Consulta')).toBeOnTheScreen();
  await pull(f,'active','12');
  expect(screen.queryByText(pt.agendaSyncError)).toBeNull();
 } finally {f.close();}
});
