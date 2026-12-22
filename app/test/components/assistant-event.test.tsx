import {act,fireEvent,render,screen} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {StyleSheet} from 'react-native';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {describe as describeProposal} from '../../src/features/assistant/present.ts';
import {proposalIdOf} from '../../src/features/assistant/domain/interpretation.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import type {ConnectionAccess,ConnectionOutcome} from '../../src/core/agenda/consent.ts';
import type {AiCreateEventArgs,AiProposal,CalendarEvent,Entity} from '../../src/core/sync/protocol.ts';
import {fixture} from './fixture.ts';
// Issue 04 of the assistant (REQ-AGD-002a, 014, 014a) on the real screens. Now is 09/10/2026 13:00 UTC, 10:00 on the device.

const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}},touch=tokens('dark').metrics.touch;
const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const READ='https://www.googleapis.com/auth/calendar.readonly',WRITE='https://www.googleapis.com/auth/calendar.events.owned';
const dentist:AiCreateEventArgs={title:'Dentista',date:'2026-10-09',startTime:'14:00',location:'Rua das Flores'};
const summary=pt.assistantItems.createEvent('Dentista');
const proposal=(requestId:string,args:AiCreateEventArgs):AiProposal=>({proposalId:proposalIdOf(requestId,0),index:0,tool:'create_event',args,requiresConfirmation:true});
const connection=(scopes:string[]|null):Entity[]=>scopes?[{kind:'calendarAccount',value:{calendarAccountId:id(70),provider:'google',status:'active',email:'pessoa@example.test',scopes,deletedAt:null,revision:'10'}},
 {kind:'calendar',value:{calendarId:id(71),calendarAccountId:id(70),name:'pessoa@example.test',color:null,isPrimary:true,isSelected:true,deletedAt:null,revision:'10'}}]:[];
const failed=(n:number,title:string):Entity=>({kind:'calendarEvent',value:{calendarEventId:id(n),calendarId:id(71),title,description:null,location:null,allDay:false,startsAt:'2026-10-09T17:00:00.000Z',endsAt:'2026-10-09T18:00:00.000Z',
 startDate:null,endDate:null,timeZone:'America/Sao_Paulo',status:'confirmed',cancelledAt:null,origin:'local',syncStatus:'failed',deletedAt:null,revision:'10'} satisfies CalendarEvent});
beforeEach(()=>{jest.useFakeTimers();useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing'});});
afterEach(()=>{jest.useRealTimers();});
const flush=()=>act(async()=>{for(let i=0;i<8;i++) await Promise.resolve();});
async function start(entities:Entity[],outcome:ConnectionOutcome='connected') {
 const connect=jest.fn<Promise<ConnectionOutcome>,[ConnectionAccess?]>(async()=>outcome);
 const f=fixture(undefined,{zone:'America/Sao_Paulo'},{connect,disconnect:async()=>{}},undefined,{
  async status() {return {provider:{id:'openai',label:'OpenAI',country:'US'},fallback:null,aiConsentAt:'2026-10-01T12:00:00.000Z',aiConsentProvider:'openai',quota:null,available:true};},
  async consent() {throw new Error('unused');},
  async interpret(requestId) {return {requestId,proposals:[proposal(requestId,dentist)],clarify:null,usage:{tokensIn:1,tokensOut:1,latencyMs:1}};}});
 await f.session.login('a@example.test','password');f.journey.confirmTime({timezone:'America/Sao_Paulo',dayStartHour:4});
 await act(()=>{f.journey.skip();});
 if(entities.length) f.session.account().applyPull({changes:[{revision:'10',operationResults:[],entities}],nextCursor:'cursor-10',hasMore:false,highWaterRevision:'10',serverTime:'2026-10-09T13:00:00Z'});
 await act(()=>f.scheduler.update({active:true,online:true}));
 await render(<GestureHandlerRootView style={{flex:1}}><SafeAreaProvider initialMetrics={frame}><ThemeProvider value={tokens('dark')}><JourneyView journey={f.journey}/></ThemeProvider></SafeAreaProvider></GestureHandlerRootView>);
 return {f,connect,events:()=>f.session.account().operations().filter(op=>op.command.type.startsWith('event.')).map(op=>op.command.type)};
}
async function ask() {
 await fireEvent.press(screen.getByRole('button',{name:pt.assistantOpen}));await flush();
 await fireEvent.changeText(screen.getByLabelText(pt.assistantText),'dentista hoje às 14h');
 await fireEvent.press(screen.getByRole('button',{name:pt.assistantSend}));await flush();
}
const closeSheet=async()=>{await fireEvent.press(screen.getAllByRole('button',{name:pt.assistantClose}).at(-1)!);await flush();};

test('the confirmation shows the event in the device zone, its place, the next day and a calendar that is off',()=>{
 const base={taskTitle:()=>null,habit:()=>null},today={civil:'2026-10-09',logical:'2026-10-09'};
 const text=describeProposal(proposal(id(511),dentist),{...base,agenda:{timezone:'America/Sao_Paulo',today:'2026-10-09',hidden:true}},'UTC',today);
 expect(text.summary).toBe(summary);
 expect(text.details[0]).toMatch(/das 14:00 às 15:00$/);
 expect(text.details.slice(1)).toEqual([pt.assistantEventWhere('Rua das Flores'),pt.assistantEventHidden,pt.assistantConfirmWhy.event]);
 const night=describeProposal(proposal(id(511),{title:'Festa',date:'2026-10-09',startTime:'22:00',endTime:'01:00'}),base,'UTC',today);
 expect(night.details[0]).toMatch(/das 22:00 às 01:00 do dia seguinte$/);
});

test('nothing is written before the confirmation; then the event is in the Briefing and in the Agenda, marked, and can be undone',async()=>{
 const {f,events}=await start(connection([READ,WRITE]));
 try {
  await ask();
  expect(screen.getByText(summary)).toBeOnTheScreen();expect(events()).toEqual([]);
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantConfirm(1)}));await flush();
  expect(screen.getByText(pt.assistantEventHeld)).toBeOnTheScreen();expect(events()).toEqual(['event.create']);
  const undo=screen.getByRole('button',{name:pt.assistantUndoLabel(summary)});
  expect(StyleSheet.flatten(undo.props.style).minHeight).toBeGreaterThanOrEqual(touch);
  await closeSheet();
  expect(screen.getByLabelText(pt.agendaCardEvent('Dentista',pt.agendaTimeRange('14:00','15:00'),'Rua das Flores',pt.agendaPending))).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('tab',{name:pt.agenda}));
  await fireEvent.press(screen.getByRole('button',{name:/Dentista/}));
  expect(screen.getByText(pt.agendaPendingHelp)).toBeOnTheScreen();
 } finally {f.close();}
});

test('"Desfazer" takes the event back before it leaves the device',async()=>{
 const {f,events}=await start(connection([READ,WRITE]));
 try {
  await ask();await fireEvent.press(screen.getByRole('button',{name:pt.assistantConfirm(1)}));await flush();
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantUndoLabel(summary)}));await flush();
  expect(screen.getByText(pt.assistantUndone)).toBeOnTheScreen();expect(events()).toEqual([]);
 } finally {f.close();}
});

test('without Google the failure is clear and becomes a task with one touch',async()=>{
 const {f,events}=await start([]);
 try {
  await ask();await fireEvent.press(screen.getByRole('button',{name:pt.assistantConfirm(1)}));await flush();
  expect(screen.getByText(pt.assistantFailedPrefix+pt.symbols.separator+pt.assistantFailures.google_not_connected)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantEventAsTaskLabel(summary)}));
  expect(screen.getByText(pt.assistantTaskCreated('Dentista'))).toBeOnTheScreen();
  expect(screen.queryByRole('button',{name:pt.assistantEventAsTaskLabel(summary)})).toBeNull();expect(events()).toEqual([]);
 } finally {f.close();}
});

test('refusing the permission on the first event says why instead of promising to send',async()=>{
 const {f,connect}=await start(connection([READ]),'denied');
 try {
  await ask();await fireEvent.press(screen.getByRole('button',{name:pt.assistantConfirm(1)}));await flush();
  expect(connect).toHaveBeenCalledWith('write');
  expect(screen.getByText(pt.assistantEventNoAccess)).toBeOnTheScreen();expect(screen.queryByText(pt.assistantEventHeld)).toBeNull();
 } finally {f.close();}
});

test('events not taken by Google are said in the Briefing and in the Agenda; "Dar acesso" asks to write and sends them (REQ-AGD-014a)',async()=>{
 const {f,connect,events}=await start([...connection([READ]),failed(81,'Dentista'),failed(82,'Exame')]);
 try {
  expect(screen.getByText(pt.agendaFailedTitle(2))).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('tab',{name:pt.agenda}));
  expect(screen.getByText(pt.agendaFailedAccess)).toBeOnTheScreen();
  expect(screen.queryByRole('button',{name:pt.agendaRetryEventLabel('Dentista')})).toBeNull();
  await fireEvent.press(screen.getByRole('button',{name:pt.agendaGiveAccessLabel}));await flush();
  expect(connect).toHaveBeenCalledWith('write');
  expect(screen.queryByText(pt.agendaFailedTitle(2))).toBeNull();expect(screen.getByText(pt.agendaNotice.access)).toBeOnTheScreen();
  expect(events()).toEqual(['event.retry','event.retry']);
 } finally {f.close();}
});

test('with the permission each failed event has "Tentar de novo"',async()=>{
 const {f,events}=await start([...connection([READ,WRITE]),failed(81,'Dentista')]);
 try {
  await fireEvent.press(screen.getByRole('tab',{name:pt.agenda}));
  await fireEvent.press(screen.getByRole('button',{name:pt.agendaRetryEventLabel('Dentista')}));await flush();
  expect(events()).toEqual(['event.retry']);expect(screen.queryByText(pt.agendaFailedTitle(1))).toBeNull();
 } finally {f.close();}
});

test('"Descartar" asks first, then the event leaves the notice (REQ-AGD-014b)',async()=>{
 const {f,events}=await start([failed(81,'Dentista'),failed(82,'Exame')]);
 try {
  await fireEvent.press(screen.getByRole('tab',{name:pt.agenda}));
  const discard=screen.getByRole('button',{name:pt.agendaDiscardEventLabel('Dentista')});
  expect(StyleSheet.flatten(discard.props.style).minHeight).toBeGreaterThanOrEqual(touch);
  await fireEvent.press(discard);
  expect(screen.getByText(pt.agendaDiscardBody)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.agendaKeepEvent}));await flush();
  expect(events()).toEqual([]);expect(screen.getByText(pt.agendaFailedTitle(2))).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.agendaDiscardEventLabel('Dentista')}));
  await fireEvent.press(screen.getByRole('button',{name:pt.agendaDiscardEvent}));await flush();
  expect(events()).toEqual(['event.discard']);expect(screen.getByText(pt.agendaFailedTitle(1))).toBeOnTheScreen();
  expect(screen.queryByRole('button',{name:pt.agendaDiscardEventLabel('Dentista')})).toBeNull();
 } finally {f.close();}
});

test('an unsent event survives the disconnection only in the Agenda tab, asking to connect first',async()=>{
 const {f}=await start([failed(81,'Dentista')]);
 try {
  expect(screen.queryByText(pt.agendaFailedTitle(1))).toBeNull();
  await fireEvent.press(screen.getByRole('tab',{name:pt.agenda}));
  expect(screen.getByText(pt.agendaFailedConnect)).toBeOnTheScreen();
  expect(screen.queryByRole('button',{name:pt.agendaGiveAccessLabel})).toBeNull();
  expect(screen.getByRole('button',{name:pt.agendaConnect})).toBeOnTheScreen();
 } finally {f.close();}
});
