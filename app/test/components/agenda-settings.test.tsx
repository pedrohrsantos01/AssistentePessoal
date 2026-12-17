import {act,fireEvent,render,screen,waitFor} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {SyncHttpError} from '../../src/core/sync/synchronize.ts';
import type {Calendar,CalendarAccount,Entity} from '../../src/core/sync/protocol.ts';
import type {ConnectionOutcome} from '../../src/core/agenda/consent.ts';
import {fixture} from './fixture.ts';

// Spec/12 issue 01 (REQ-AGD-005a; Q334, Q335): "Agenda Google" in Ajustes.
const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const account:CalendarAccount={calendarAccountId:id(70),provider:'google',status:'active',email:'pessoa@example.test',
 scopes:['https://www.googleapis.com/auth/calendar.readonly'],deletedAt:null,revision:'8'};
beforeEach(()=>{
 useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing',editingTaskId:null,taskFrom:'tasks'});
});
async function open(agenda:{connect:()=>Promise<ConnectionOutcome>;disconnect:()=>Promise<void>}) {
 const f=fixture(undefined,undefined,agenda);
 await f.session.login('a@example.test','password');
 f.journey.confirmTime({timezone:'UTC',dayStartHour:4});
 await act(()=>{f.journey.skip();});
 await render(<SafeAreaProvider initialMetrics={frame}><ThemeProvider value={tokens('dark')}><JourneyView journey={f.journey}/></ThemeProvider></SafeAreaProvider>);
 await fireEvent.press(screen.getByRole('tab',{name:pt.settings}));
 return f;
}
const pull=(f:ReturnType<typeof fixture>,value:CalendarAccount)=>act(()=>{f.session.account().applyPull({changes:[{revision:value.revision,operationResults:[],
 entities:[{kind:'calendarAccount',value}]}],nextCursor:'cursor-'+value.revision,hasMore:false,highWaterRevision:value.revision,serverTime:'2026-12-16T12:00:00Z'});});

test('without a connection Ajustes offers to connect; offline it says so without opening the browser',async()=>{
 const connect=jest.fn(async():Promise<ConnectionOutcome>=>'connected'),f=await open({connect,disconnect:jest.fn(async()=>{})});
 try {
  expect(screen.getByText(pt.agendaGoogleSection)).toBeOnTheScreen();
  expect(screen.getByText(pt.agendaDisconnectedBody)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.agendaConnect}));
  expect(connect).not.toHaveBeenCalled();
  expect(screen.getByText(pt.agendaNotice.offline)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.dismissAgendaNotice}));
  expect(screen.queryByText(pt.agendaNotice.offline)).toBeNull();
 } finally {f.close();}
});

test('connecting confirms it, asks for a sync and shows the account when it arrives; disconnecting removes it',async()=>{
 const connect=jest.fn(async():Promise<ConnectionOutcome>=>'connected'),disconnect=jest.fn(async()=>{});
 const f=await open({connect,disconnect});
 try {
  await act(()=>f.scheduler.update({active:true,online:true}));
  const sync=jest.spyOn(f.scheduler,'requestSync');
  await fireEvent.press(screen.getByRole('button',{name:pt.agendaConnect}));
  await waitFor(()=>expect(screen.getByText(pt.agendaNotice.connected)).toBeOnTheScreen());
  expect(connect).toHaveBeenCalledTimes(1);
  expect(sync).toHaveBeenCalled();
  await pull(f,account);
  expect(screen.getByText('pessoa@example.test')).toBeOnTheScreen();
  const button=screen.getByRole('button',{name:pt.agendaDisconnectLabel('pessoa@example.test')});
  expect(button).toBeOnTheScreen();
  await fireEvent.press(button);
  await waitFor(()=>expect(screen.getByText(pt.agendaNotice.disconnected)).toBeOnTheScreen());
  expect(disconnect).toHaveBeenCalledTimes(1);
  await pull(f,{...account,deletedAt:'2026-12-16T12:05:00Z',revision:'9'});
  expect(screen.queryByText('pessoa@example.test')).toBeNull();
  expect(screen.getByRole('button',{name:pt.agendaConnect})).toBeOnTheScreen();
 } finally {f.close();}
});

test('a refusal, an unavailable service and a failed answer each say what happened, never silently',async()=>{
 const answers:(()=>Promise<ConnectionOutcome>)[]=[async()=>'denied',async()=>{throw new SyncHttpError(503,'temporarily_unavailable');},
  async()=>{throw new SyncHttpError(400,'invalid_request');},async()=>{throw new TypeError('Network request failed');}];
 const connect=jest.fn(()=>answers.shift()!()),f=await open({connect,disconnect:jest.fn(async()=>{})});
 try {
  await act(()=>f.scheduler.update({active:true,online:true}));
  for(const notice of [pt.agendaNotice.denied,pt.agendaNotice.unavailable,pt.agendaNotice.failed,pt.agendaNotice.offline]) {
   await fireEvent.press(screen.getByRole('button',{name:pt.agendaConnect}));
   await waitFor(()=>expect(screen.getByText(notice)).toBeOnTheScreen());
  }
  expect(f.journey.state().agenda?.connection).toBeNull();
 } finally {f.close();}
});

test('the calendars of the connection can be switched offline; the primary is on and the others start off (Q138)',async()=>{
 const f=await open({connect:jest.fn(async():Promise<ConnectionOutcome>=>'connected'),disconnect:jest.fn(async()=>{})});
 try {
  const calendar=(n:number,name:string,extra:Partial<Calendar>={}):Entity=>({kind:'calendar',value:{calendarId:id(n),calendarAccountId:id(70),name,color:null,
   isPrimary:false,isSelected:false,deletedAt:null,revision:'8',...extra}});
  await act(()=>{f.session.account().applyPull({changes:[{revision:'8',operationResults:[],entities:[{kind:'calendarAccount',value:account},
   calendar(71,'pessoa@example.test',{isPrimary:true,isSelected:true}),calendar(72,'Feriados no Brasil'),calendar(73,'Aniversários')]}],
   nextCursor:'cursor-8',hasMore:false,highWaterRevision:'8',serverTime:'2026-12-16T12:00:00Z'});});
  expect(screen.getByText(pt.agendaCalendars)).toBeOnTheScreen();
  const primary=screen.getByRole('switch',{name:'pessoa@example.test'}),holidays=screen.getByRole('switch',{name:'Feriados no Brasil'});
  expect(primary).toBeChecked();
  expect(holidays).not.toBeChecked();
  expect(screen.getByRole('switch',{name:'Aniversários'})).not.toBeChecked();
  // Offline: the intent is queued and shown at once.
  await fireEvent.press(holidays);
  expect(screen.getByRole('switch',{name:'Feriados no Brasil'})).toBeChecked();
  const queued=f.session.account().operations().map(operation=>operation.command);
  expect(queued).toContainEqual({type:'calendar.select',calendarId:id(72),selected:true});
  await fireEvent.press(screen.getByRole('switch',{name:'pessoa@example.test'}));
  expect(screen.getByRole('switch',{name:'pessoa@example.test'})).not.toBeChecked();
  expect(f.journey.state().agenda?.calendars.map(c=>[c.name,c.color])).toEqual([['pessoa@example.test',null],['Aniversários',null],['Feriados no Brasil','accent']]);
 } finally {f.close();}
});


test('revoked at Google, Ajustes says so and offers to reconnect or disconnect; a transient failure says it retries (REQ-AGD-005)',async()=>{
 const f=await open({connect:jest.fn(async():Promise<ConnectionOutcome>=>'connected'),disconnect:jest.fn(async()=>{})});
 try {
  await pull(f,{...account,status:'disconnected',revision:'9'});
  expect(screen.getByText(pt.agendaRevokedTitle)).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.agendaReconnectLabel('pessoa@example.test')})).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.agendaDisconnectLabel('pessoa@example.test')})).toBeOnTheScreen();
  await pull(f,{...account,status:'error',revision:'10'});
  expect(screen.queryByText(pt.agendaRevokedTitle)).toBeNull();
  expect(screen.getByText(pt.agendaSyncError)).toBeOnTheScreen();
 } finally {f.close();}
});
