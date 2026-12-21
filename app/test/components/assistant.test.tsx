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
import {proposalIdOf} from '../../src/features/assistant/domain/interpretation.ts';
import type {AssistantTransport} from '../../src/core/assistant/http-assistant.ts';
import type {AiConsentChange,AiProposal,AiStatus} from '../../src/core/sync/protocol.ts';
import type {Journey} from '../../src/features/journey/journey.ts';
import {fixture} from './fixture.ts';
// Spec/05: the button, the consent, the list with one confirmation, clarify, undo and the failures, on the real screens.

const frame={frame:{x:0,y:0,width:390,height:844},insets:{top:0,left:0,right:0,bottom:0}};
const mount=(f:{journey:Journey})=>render(<GestureHandlerRootView style={{flex:1}}><SafeAreaProvider initialMetrics={frame}><ThemeProvider value={tokens('dark')}><JourneyView journey={f.journey}/></ThemeProvider></SafeAreaProvider></GestureHandlerRootView>);
const touch=tokens('dark').metrics.touch;
beforeEach(()=>{jest.useFakeTimers();useNavigation.setState({key:null,gate:null,surface:'welcome',privacy:false,logout:false,draft:'',editingId:null,formFrom:'briefing'});});
afterEach(()=>{jest.useRealTimers();});
const flush=()=>act(async()=>{for(let i=0;i<6;i++) await Promise.resolve();});

type Answer=(requestId:string)=>unknown;
function fake(initial:{provider?:AiStatus['provider'];fallback?:AiStatus['provider'];consented?:boolean}={}) {
 let provider=initial.provider??{id:'openai',label:'OpenAI',country:'US'};
 let consent:{at:string|null;provider:string|null}=initial.consented===false?{at:null,provider:null}:{at:'2026-10-01T12:00:00.000Z',provider:provider.id};
 const answers:Answer[]=[],consents:AiConsentChange[]=[];
 const transport:AssistantTransport={
  async status() {return {provider,fallback:initial.fallback??null,aiConsentAt:consent.at,aiConsentProvider:consent.provider,quota:{dayKey:'2026-10-09',limit:20,used:20},available:true};},
  async consent(change) {consents.push(change);consent=change.granted?{at:'2026-10-09T13:00:00.000Z',provider:change.provider}:{at:null,provider:null};return {aiConsentAt:consent.at,aiConsentProvider:consent.provider};},
  async interpret(requestId) {const answer=answers.shift();if(!answer) throw new Error('no_answer');return answer(requestId);},
 };
 return {transport,answers,consents,setProvider(value:AiStatus['provider']) {provider=value;}};
}
const proposal=<T extends AiProposal['tool']>(requestId:string,index:number,tool:T,args:Extract<AiProposal,{tool:T}>['args'],requiresConfirmation=false)=>
 ({proposalId:proposalIdOf(requestId,index),index,tool,args,requiresConfirmation});
const body=(requestId:string,proposals:unknown[],clarify:unknown=null)=>({requestId,proposals,clarify,usage:{tokensIn:1,tokensOut:1,latencyMs:1}});
async function start(api:ReturnType<typeof fake>,online=true) {
 const f=fixture(undefined,undefined,undefined,undefined,api.transport);
 await f.session.login('a@example.test','password');f.journey.skip();
 if(online) await act(()=>f.scheduler.update({active:true,online:true}));
 await mount(f);
 return f;
}
async function write(text:string) {
 await fireEvent.changeText(screen.getByLabelText(pt.assistantText),text);
 await fireEvent.press(screen.getByRole('button',{name:pt.assistantSend}));await flush();
}
const types=(f:ReturnType<typeof fixture>)=>f.session.account().operations().map(op=>op.command.type);

test('the button opens the assistant on the Briefing and the tabs, with a large target; offline it says so and makes a simple task',async()=>{
 const api=fake(),f=await start(api,false);
 try {
  const fab=screen.getByRole('button',{name:pt.assistantOpenOffline});
  expect(screen.getByText(pt.assistantFabOffline,{includeHiddenElements:true})).toBeOnTheScreen();
  expect(StyleSheet.flatten(fab.props.style).width).toBeGreaterThanOrEqual(touch);
  expect(StyleSheet.flatten(fab.props.style).height).toBeGreaterThanOrEqual(touch);
  await fireEvent.press(screen.getByRole('tab',{name:pt.tasks}));
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantOpenOffline}));
  expect(screen.getByRole('header',{name:pt.assistant})).toBeOnTheScreen();
  expect(screen.getByText(pt.assistantOfflineBody)).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText(pt.assistantText),'me lembra de comprar pão.');
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantCreateTask}));
  expect(screen.getByText(pt.assistantTaskCreated('Comprar pão'))).toBeOnTheScreen();
  expect(types(f)).toContain('task.create');
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantUndoLabel(pt.assistantTaskCreated('Comprar pão'))}));
  expect(types(f).at(-1)).toBe('task.delete');
  await fireEvent.press(screen.getAllByRole('button',{name:pt.assistantClose}).at(-1)!);
  // Settings has no button of its own: the assistant lives there as a section.
  await fireEvent.press(screen.getByRole('tab',{name:pt.settings}));
  expect(screen.queryByRole('button',{name:pt.assistantOpenOffline})).toBeNull();
  expect(screen.getByText(pt.assistantSection)).toBeOnTheScreen();
 } finally {f.close();}
});

test('the consent names the provider and the fallback, and warns about China; "Aceitar" opens the text field (REQ-IA-013)',async()=>{
 const api=fake({provider:{id:'anthropic',label:'Anthropic',country:'US'},fallback:{id:'deepseek',label:'DeepSeek',country:'CN'},consented:false}),f=await start(api);
 try {
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantOpen}));await flush();
  expect(screen.getByText(pt.assistantConsentBody)).toBeOnTheScreen();
  expect(screen.getByText(pt.assistantConsentProvider('Anthropic','Estados Unidos'))).toBeOnTheScreen();
  expect(screen.getByText(pt.assistantConsentFallback('DeepSeek','China'))).toBeOnTheScreen();
  expect(screen.getByText(pt.assistantConsentChina('DeepSeek'))).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantDecline}));
  expect(screen.getByText(pt.assistantManualBody)).toBeOnTheScreen();
  expect(screen.queryByRole('button',{name:pt.assistantSend})).toBeNull();
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantReconsent}));await flush();
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantAccept}));await flush();
  expect(api.consents).toEqual([{granted:true,provider:'anthropic',fallback:'deepseek'}]);
  expect(screen.getByLabelText(pt.assistantText)).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.assistantSend})).toBeDisabled();
 } finally {f.close();}
});

test('the list waits for one confirmation with the reason, then each item offers undo (REQ-IA-002a, REQ-IA-004)',async()=>{
 const api=fake(),f=await start(api);
 try {
  await act(()=>{f.journey.createTaskWith({title:'Velha',notes:null,priority:'none',dueDate:null,dueAt:null});});
  const old=f.journey.state().local!.taskDetails.tasks[0]!.taskId;
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantOpen}));await flush();
  api.answers.push(requestId=>body(requestId,[proposal(requestId,0,'create_task',{title:'Ligar pro João',dueDate:'2026-10-10',dueTime:'15:00'}),
   proposal(requestId,1,'delete_entity',{entityType:'task',entityId:old},true)]));
  await write('liga pro joão amanhã às 3 e apaga a velha');
  expect(screen.getByText(pt.assistantReviewIntro(2))).toBeOnTheScreen();
  expect(screen.getByText(pt.assistantItems.createTask('Ligar pro João'))).toBeOnTheScreen();
  expect(screen.getByText(pt.assistantDue(pt.assistantAt(pt.assistantTomorrow,'15:00')))).toBeOnTheScreen();
  expect(screen.getByText(pt.assistantItems.deleteTask('Velha'))).toBeOnTheScreen();
  expect(screen.getByText(pt.assistantConfirmWhy.delete)).toBeOnTheScreen();
  expect(types(f)).not.toContain('assistantAction.report');
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantConfirm(2)}));
  expect(screen.getByText(pt.assistantDone)).toBeOnTheScreen();
  expect(screen.getByText(pt.assistantHeld)).toBeOnTheScreen();
  const undo=screen.getByRole('button',{name:pt.assistantUndoLabel(pt.assistantItems.createTask('Ligar pro João'))});
  expect(StyleSheet.flatten(undo.props.style).minHeight).toBeGreaterThanOrEqual(touch);
  await fireEvent.press(undo);
  expect(screen.getByText(pt.assistantUndone)).toBeOnTheScreen();
  expect(types(f).filter(type=>type==='task.delete')).toHaveLength(1);
  expect(screen.getByRole('button',{name:pt.assistantNewCommand})).toBeOnTheScreen();
 } finally {f.close();}
});

test('clarify shows the question and the choices; a choice runs without asking the AI again (G277)',async()=>{
 const api=fake(),f=await start(api);
 try {
  await act(()=>{f.journey.createTaskWith({title:'Ligar mãe',notes:null,priority:'none',dueDate:null,dueAt:null});});
  const task=f.journey.state().local!.taskDetails.tasks[0]!.taskId;
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantOpen}));await flush();
  api.answers.push(requestId=>body(requestId,[],{reason:'ambiguous',message:'Qual ligação?',candidates:[{label:'Ligar mãe',proposal:proposal(requestId,0,'complete_task',{taskId:task})}]}));
  await write('conclui ligar');
  expect(screen.getByText('Qual ligação?')).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.assistantClarifyNone})).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantClarifyLabel('Ligar mãe')}));
  expect(f.journey.state().local!.taskDetails.tasks.find(item=>item.taskId===task)?.status).toBe('done');
  expect(screen.getByText(pt.assistantDone)).toBeOnTheScreen();
  expect(api.answers).toHaveLength(0);
 } finally {f.close();}
});

test('a request out of scope offers to create a task instead (REQ-IA-006)',async()=>{
 const api=fake(),f=await start(api);
 try {
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantOpen}));await flush();
  api.answers.push(requestId=>body(requestId,[],{reason:'unsupported',message:'Ainda não marco eventos na agenda.',candidates:[]}));
  await write('marca reunião com a Ana sexta');
  expect(screen.getByText('Ainda não marco eventos na agenda.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantAsTask}));
  expect(f.journey.state().local!.taskDetails.tasks.map(task=>task.title)).toEqual(['Marca reunião com a Ana sexta']);
 } finally {f.close();}
});

test('failures are shown plainly and manual entry stays: quota, unavailable and a discarded suggestion',async()=>{
 const api=fake(),f=await start(api);
 try {
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantOpen}));await flush();
  api.answers.push(()=>{throw new SyncHttpError(429,'ai_quota_exceeded');});
  await write('faz algo');
  expect(screen.getByText(pt.assistantQuota(20))).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.assistantAsTask})).toBeEnabled();
  api.answers.push(()=>{throw new SyncHttpError(503,'ai_unavailable');});
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantRetry}));await flush();
  expect(screen.getByText(pt.assistantErrors.ai_unavailable)).toBeOnTheScreen();
  api.answers.push(requestId=>body(requestId,[proposal(requestId,0,'create_task',{title:'Pão'}),proposal(requestId,1,'complete_task',{taskId:'nada'})]));
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantRetry}));await flush();
  expect(screen.getByText(pt.assistantDiscarded(1))).toBeOnTheScreen();
  expect(screen.getByText(pt.assistantItems.createTask('Pão'))).toBeOnTheScreen();
  expect(types(f).filter(type=>type==='task.create')).toHaveLength(1);
 } finally {f.close();}
});

test('a failed item says why and retries alone (REQ-IA-002b)',async()=>{
 const api=fake(),f=await start(api);
 try {
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantOpen}));await flush();
  api.answers.push(requestId=>body(requestId,[proposal(requestId,0,'complete_task',{taskId:'01996300-0000-7000-8000-000000000999'})]));
  await write('conclui a do banco');
  expect(screen.getByText(pt.assistantFailedPrefix+pt.symbols.separator+pt.assistantFailures.task_missing)).toBeOnTheScreen();
  expect(screen.getByRole('button',{name:pt.assistantRetryLabel(pt.assistantItems.completeTask(pt.assistantUnknownTask))})).toBeOnTheScreen();
 } finally {f.close();}
});

test('Settings show who processes and revoke at once, even offline (Q185)',async()=>{
 const api=fake(),f=await start(api);
 try {
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantOpen}));await flush();
  await fireEvent.press(screen.getAllByRole('button',{name:pt.assistantClose}).at(-1)!);
  await fireEvent.press(screen.getByRole('tab',{name:pt.settings}));await flush();
  expect(screen.getByText(pt.assistantSettingsOn(pt.assistantProviderLabel('OpenAI','Estados Unidos')))).toBeOnTheScreen();
  await act(()=>f.scheduler.update({active:true,online:false}));
  await fireEvent.press(screen.getByRole('button',{name:pt.assistantRevoke}));
  expect(screen.getByText(pt.assistantSettingsPending)).toBeOnTheScreen();
  expect(api.consents).toEqual([]);
  await act(()=>f.scheduler.update({active:true,online:true}));await flush();
  expect(api.consents).toEqual([{granted:false}]);
  expect(screen.getByText(pt.assistantSettingsOff)).toBeOnTheScreen();
 } finally {f.close();}
});
