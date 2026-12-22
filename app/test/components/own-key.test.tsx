import {act,fireEvent,render,screen} from '@testing-library/react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {StyleSheet} from 'react-native';
import {ThemeProvider} from '../../src/theme/theme.tsx';
import {tokens} from '../../src/theme/tokens.ts';
import {JourneyView} from '../../src/features/journey/screens.tsx';
import {useNavigation} from '../../src/features/journey/navigation.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {SyncHttpError} from '../../src/core/sync/synchronize.ts';
import type {AssistantTransport} from '../../src/core/assistant/http-assistant.ts';
import type {AiCredentialRequest,AiCredentialState,AiModelsRequest} from '../../src/core/sync/protocol.ts';
import {fixture} from './fixture.ts';
// REQ-IA-019/020/021: Ajustes → Assistente → Chave própria, on the real screens.

const KEY='sk-or-v1-teste-0123456789-WXYZ';
const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}},touch=tokens('dark').metrics.touch;
const openrouter={id:'openrouter',label:'OpenRouter',country:'US'},deepseek={id:'deepseek',label:'DeepSeek',country:'CN'};
beforeEach(()=>{jest.useFakeTimers();useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing'});});
afterEach(()=>{jest.useRealTimers();});
const flush=()=>act(async()=>{for(let i=0;i<8;i++) await Promise.resolve();});

function fake({available=true,credential=null}:{available?:boolean;credential?:AiCredentialState['credential']}={}) {
 let current=credential,consent:string|null='openai';
 const calls:{models:AiModelsRequest[];save:AiCredentialRequest[];removed:number}={models:[],save:[],removed:0},failures:Error[]=[];
 const state=():AiCredentialState=>({available,providers:[openrouter,deepseek],credential:current});
 const fail=()=>{const error=failures.shift();if(error) throw error;};
 const transport:AssistantTransport={
  // As the server does: the consent only counts for who processes now (REQ-IA-023).
  async status() {const provider=current?.provider??{id:'openai',label:'OpenAI',country:'US'},given=consent===provider.id;
   return {provider,fallback:null,aiConsentAt:given?'2026-10-01T12:00:00.000Z':null,aiConsentProvider:given?consent:null,quota:current?null:{dayKey:'2026-10-09',limit:50,used:12},available:true};},
  async consent(change) {consent=change.granted?change.provider:null;return {aiConsentAt:consent?'2026-10-09T13:00:00.000Z':null,aiConsentProvider:consent};},
  async interpret() {throw new Error('unexpected');},
  ownKey:{
   async state() {fail();return state();},
   async models(request) {calls.models.push(request);fail();return [{id:'maker/model-a',label:'Model A'},{id:'maker/model-b',label:'Model B'}];},
   async save(request) {calls.save.push(request);fail();current={provider:request.provider==='deepseek'?deepseek:openrouter,model:request.model,keyLast4:(request.key??KEY).slice(-4),updatedAt:'2026-10-09T13:00:00Z'};return state();},
   async remove() {calls.removed++;fail();current=null;return state();},
  },
 };
 return {transport,calls,failures};
}
async function open(api:ReturnType<typeof fake>) {
 const f=fixture(undefined,undefined,undefined,undefined,api.transport);
 await f.session.login('a@example.test','password');f.journey.skip();
 await act(()=>f.scheduler.update({active:true,online:true}));
 await render(<GestureHandlerRootView style={{flex:1}}><SafeAreaProvider initialMetrics={frame}><ThemeProvider value={tokens('dark')}><JourneyView journey={f.journey}/></ThemeProvider></SafeAreaProvider></GestureHandlerRootView>);
 await fireEvent.press(screen.getByRole('tab',{name:pt.settings}));await flush();
 return f;
}
const enter=async()=>{await fireEvent.press(screen.getByRole('button',{name:pt.ownKey.title}));await flush();};
const press=async(name:string)=>{await fireEvent.press(screen.getByRole('button',{name}));await flush();};
const radio=(label:string,detail:string)=>screen.getByRole('radio',{name:label+pt.symbols.separator+detail});

test('from Settings: the key is hidden, the model comes from the list, and after saving only the last 4 are left',async()=>{
 const api=fake(),f=await open(api);
 try {
  expect(screen.getByText(pt.ownKey.usage(12,50))).toBeOnTheScreen();
  await enter();
  expect(screen.getByRole('header',{name:pt.ownKey.title})).toBeOnTheScreen();
  expect(radio('OpenRouter',pt.countries.US!)).toBeChecked();
  expect(screen.getByText(pt.ownKey.training('OpenRouter'))).toBeOnTheScreen();
  expect(screen.queryByText(pt.ownKey.china('DeepSeek'))).toBeNull();
  const input=screen.getByLabelText(pt.ownKey.key);
  expect(input.props.secureTextEntry).toBe(true);
  expect(screen.getByRole('button',{name:pt.ownKey.list})).toBeDisabled();
  await fireEvent.changeText(input,KEY);
  await press(pt.ownKey.list);
  expect(api.calls.models).toEqual([{provider:'openrouter',key:KEY}]);
  expect(screen.getByRole('button',{name:pt.ownKey.save})).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText(pt.ownKey.modelSearch),'model b');
  expect(screen.queryByRole('radio',{name:'Model A'+pt.symbols.separator+'maker/model-a'})).toBeNull();
  const model=radio('Model B','maker/model-b');
  expect(StyleSheet.flatten(model.props.style).minHeight).toBeGreaterThanOrEqual(touch);
  await fireEvent.press(model);
  await press(pt.ownKey.save);
  expect(api.calls.save).toEqual([{provider:'openrouter',model:'maker/model-b',key:KEY}]);
  // The people who process changed: the next use asks for the consent again, and the notice says so.
  expect(screen.getByText(pt.ownKey.savedConsent)).toBeOnTheScreen();
  expect(screen.getByText(pt.ownKey.currentKey('WXYZ'))).toBeOnTheScreen();
  expect(screen.getByText(pt.ownKey.currentModel('maker/model-b'))).toBeOnTheScreen();
  expect(screen.getByLabelText(pt.ownKey.key).props.value).toBe('');
  expect(JSON.stringify(screen.toJSON())).not.toContain(KEY);
  // Nothing of it goes through the queue.
  expect(JSON.stringify(f.session.account().operations())).not.toContain(KEY);
  await press(pt.back);
  expect(screen.queryByText(pt.ownKey.usage(12,50))).toBeNull();
 } finally {f.close();}
});

test('a refused key keeps what was typed and says what is wrong; China is announced; another provider starts with no key',async()=>{
 const api=fake(),f=await open(api);
 try {
  await enter();
  await fireEvent.changeText(screen.getByLabelText(pt.ownKey.key),KEY);
  api.failures.push(new SyncHttpError(422,'ai_key_rejected'));
  await press(pt.ownKey.list);
  expect(screen.getByText(pt.ownKey.errors.ai_key_rejected!)).toBeOnTheScreen();
  expect(screen.getByLabelText(pt.ownKey.key).props.value).toBe(KEY);
  await press(pt.ownKey.list);
  await fireEvent.press(radio('Model A','maker/model-a'));
  api.failures.push(new SyncHttpError(422,'ai_model_unsupported'));
  await press(pt.ownKey.save);
  expect(screen.getByText(pt.ownKey.errors.ai_model_unsupported!)).toBeOnTheScreen();
  expect(screen.queryByText(pt.ownKey.current)).toBeNull();
  await fireEvent.press(radio('DeepSeek',pt.countries.CN!));
  expect(screen.getByText(pt.ownKey.china('DeepSeek'))).toBeOnTheScreen();
  expect(screen.getByLabelText(pt.ownKey.key).props.value).toBe('');
  expect(screen.queryByLabelText(pt.ownKey.modelSearch)).toBeNull();
  expect(screen.getByRole('button',{name:pt.ownKey.list})).toBeDisabled();
 } finally {f.close();}
});

test('a saved key: the model is changed without typing it again, and removing asks first',async()=>{
 const api=fake({credential:{provider:openrouter,model:'maker/model-a',keyLast4:'WXYZ',updatedAt:'2026-10-01T12:00:00Z'}}),f=await open(api);
 try {
  await enter();
  expect(screen.getByText(pt.ownKey.keyKeep('WXYZ'))).toBeOnTheScreen();
  await press(pt.ownKey.list);
  await fireEvent.press(radio('Model B','maker/model-b'));
  await press(pt.ownKey.save);
  expect(api.calls.save).toEqual([{provider:'openrouter',model:'maker/model-b'}]);
  await press(pt.ownKey.remove);
  expect(screen.getByText(pt.ownKey.removeConfirm)).toBeOnTheScreen();
  expect(api.calls.removed).toBe(0);
  await press(pt.ownKey.removeNo);
  await press(pt.ownKey.remove);await press(pt.ownKey.removeYes);
  expect(api.calls.removed).toBe(1);
  expect(screen.getByText(pt.ownKey.removed)).toBeOnTheScreen();
  expect(screen.queryByText(pt.ownKey.current)).toBeNull();
 } finally {f.close();}
});

test('offline, unavailable and failed loading say so instead of an empty screen',async()=>{
 const api=fake({available:false}),f=await open(api);
 try {
  api.failures.push(new Error('network'));
  await enter();
  expect(screen.getByText(pt.ownKey.errors.failed)).toBeOnTheScreen();
  await press(pt.assistantRetry);
  expect(screen.getByText(pt.ownKey.unavailable)).toBeOnTheScreen();
  expect(screen.queryByLabelText(pt.ownKey.key)).toBeNull();
  await act(()=>f.scheduler.update({active:true,online:false}));
  expect(screen.getByText(pt.ownKey.offline)).toBeOnTheScreen();
 } finally {f.close();}
});
