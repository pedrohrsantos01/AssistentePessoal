import {AccessibilityInfo,StyleSheet} from 'react-native';
import {act,fireEvent,render,screen} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import type {AssistantTransport} from '../../src/core/assistant/http-assistant.ts';
import {FakeRecognizer} from '../support/speech.ts';
import {fixture} from './fixture.ts';
// Spec/05 §3 on the real sheet: hold to speak, the toggle of the screen reader, the notices and the text field.

const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const touch=tokens('dark').metrics.touch;
const reader=(enabled:boolean)=>{jest.spyOn(AccessibilityInfo,'isScreenReaderEnabled').mockResolvedValue(enabled);};
beforeEach(()=>{jest.useFakeTimers();reader(false);useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing'});});
afterEach(()=>{jest.useRealTimers();});
const flush=()=>act(async()=>{for(let i=0;i<8;i++) await Promise.resolve();});
const transport:AssistantTransport={
 async status() {return {provider:{id:'openai',label:'OpenAI',country:'US'},fallback:null,aiConsentAt:'2026-10-01T12:00:00.000Z',aiConsentProvider:'openai',quota:{dayKey:'2026-10-09',limit:20,used:1},available:true};},
 async consent() {throw new Error('unexpected');},async interpret() {throw new Error('unexpected');},
};
async function start(speech?:FakeRecognizer) {
 const f=fixture(undefined,undefined,undefined,undefined,transport,speech);
 await f.session.login('a@example.test','password');f.journey.skip();
 await act(()=>f.scheduler.update({active:true,online:true}));
 await render(<GestureHandlerRootView style={{flex:1}}><SafeAreaProvider initialMetrics={frame}><ThemeProvider value={tokens('dark')}><JourneyView journey={f.journey}/></ThemeProvider></SafeAreaProvider></GestureHandlerRootView>);
 await fireEvent.press(screen.getByRole('button',{name:pt.assistantOpen}));await flush();
 return f;
}
const button=()=>screen.getByTestId('voice-button');
const send=()=>screen.getByRole('button',{name:pt.assistantSend});

test('holding shows the level, the time left and what is heard; the text arrives in the field, editable, and is not sent alone',async()=>{
 const speech=new FakeRecognizer(),f=await start(speech);
 try {
  expect(StyleSheet.flatten(button().props.style).minHeight).toBeGreaterThanOrEqual(touch);
  expect(screen.getByText(pt.voice.hold)).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText(pt.assistantText),'Hoje:');
  await fireEvent(button(),'pressIn');await flush();
  expect(screen.getByText(pt.voice.preparing)).toBeOnTheScreen();
  const {events}=speech.last();
  await act(()=>{events.started();events.level(0.5);events.partial('comprar pão');});
  expect(screen.getByText(pt.voice.listening(30))).toBeOnTheScreen();
  expect(screen.getByText('comprar pão')).toBeOnTheScreen();
  expect(StyleSheet.flatten(screen.getByTestId('voice-level-fill',{includeHiddenElements:true}).props.style).width).toBe('50%');
  expect(button().props.accessibilityLabel).toBe(pt.voice.stop);
  expect(send()).toBeDisabled();
  await fireEvent(button(),'pressOut');await fireEvent.press(button());
  expect(speech.last().stopped).toBe(1);expect(speech.sessions).toHaveLength(1);
  expect(screen.getByText(pt.voice.finishing)).toBeOnTheScreen();
  await act(()=>{events.final('comprar pão');events.end(null);});
  expect(screen.getByLabelText(pt.assistantText).props.value).toBe('Hoje: comprar pão');
  expect(screen.getByText(pt.voice.notices.check)).toBeOnTheScreen();
  expect(send()).toBeEnabled();
  await fireEvent.changeText(screen.getByLabelText(pt.assistantText),'Hoje: comprar leite');
  expect(screen.getByLabelText(pt.assistantText).props.value).toBe('Hoje: comprar leite');
 } finally {f.close();}
});

test('a tap so quick that the press arrives before the release does not leave the microphone open',async()=>{
 const speech=new FakeRecognizer(),f=await start(speech);
 try {
  await fireEvent(button(),'pressIn');await flush();
  await fireEvent.press(button());
  expect(speech.last().cancelled).toBe(1);
  await fireEvent(button(),'pressOut');
  expect(screen.getByText(pt.voice.notices.hold)).toBeOnTheScreen();expect(speech.sessions).toHaveLength(1);
 } finally {f.close();}
});

test('with a screen reader the same button starts and stops, with the name of what it does',async()=>{
 reader(true);
 const speech=new FakeRecognizer(),f=await start(speech);
 try {
  expect(button().props.accessibilityLabel).toBe(pt.voice.start);expect(button().props.accessibilityHint).toBe(pt.voice.hint);
  await fireEvent.press(button());await flush();
  const {events}=speech.last();await act(()=>{events.started();events.partial('beber água');});
  expect(button().props.accessibilityLabel).toBe(pt.voice.stop);
  await fireEvent.press(button());expect(speech.last().stopped).toBe(1);
  await act(()=>{events.end(null);});
  expect(screen.getByLabelText(pt.assistantText).props.value).toBe('beber água');
 } finally {f.close();}
});

test('a blocked microphone explains, offers the settings and leaves the text ready (REQ-IA-010)',async()=>{
 const speech=new FakeRecognizer();speech.current={granted:false,canAskAgain:false};const f=await start(speech);
 try {
  await fireEvent(button(),'pressIn');await flush();
  expect(screen.getByText(pt.voice.notices.blocked)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.voice.settings}));expect(speech.settings).toBe(1);
  await fireEvent.changeText(screen.getByLabelText(pt.assistantText),'escrevo');expect(send()).toBeEnabled();
 } finally {f.close();}
});

test('before the first online use the sheet says that the voice goes to Google (Q187)',async()=>{
 const speech=new FakeRecognizer();speech.local=false;const f=await start(speech);
 try {
  await fireEvent(button(),'pressIn');await flush();
  expect(screen.getByText(pt.voice.onlineBody)).toBeOnTheScreen();expect(speech.sessions).toHaveLength(0);
  await fireEvent.press(screen.getByRole('button',{name:pt.voice.onlineDecline}));
  expect(screen.queryByText(pt.voice.onlineBody)).toBeNull();
  await fireEvent(button(),'pressIn');await flush();
  await fireEvent.press(screen.getByRole('button',{name:pt.voice.onlineAccept}));
  expect(screen.getByText(pt.voice.notices.ready)).toBeOnTheScreen();
  await fireEvent(button(),'pressIn');await flush();
  expect(speech.last().onDevice).toBe(false);
 } finally {f.close();}
});

test('closing the sheet stops the microphone; without a recognizer there is only the text',async()=>{
 const speech=new FakeRecognizer(),f=await start(speech);
 try {
  await fireEvent(button(),'pressIn');await flush();
  await fireEvent.press(screen.getAllByRole('button',{name:pt.assistantClose}).at(-1)!);
  expect(speech.last().cancelled).toBe(1);expect(screen.queryByTestId('voice-button')).toBeNull();
 } finally {f.close();}
 await screen.unmount();
 const textOnly=await start();
 try {expect(screen.queryByTestId('voice-button')).toBeNull();expect(screen.getByLabelText(pt.assistantText)).toBeOnTheScreen();} finally {textOnly.close();}
});
