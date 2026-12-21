import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Journey} from '../src/features/journey/journey.ts';
import {SyncScheduler} from '../src/core/sync/scheduler.ts';
import {SyncHttpError} from '../src/core/sync/synchronize.ts';
import type {AssistantTransport} from '../src/core/assistant/http-assistant.ts';
import type {AiConsentChange,AiInterpretRequest,AiProposal,AiStatus,Command,Entity} from '../src/core/sync/protocol.ts';
import {ASSISTANT_UNDO_WINDOW_MS} from '../src/features/assistant/assistant.ts';
import {proposalIdOf} from '../src/features/assistant/domain/interpretation.ts';
import {pt} from '../src/i18n/pt-BR.ts';
import {fixture,id,settle,Clock} from './support/scheduler.ts';
// Spec/05 through the Journey: the assistant writes with the screens' commands, reports each outcome through the sync queue
// (REQ-IA-004a) and undoes with the inverse command (REQ-IA-004). The clock is 2026-09-25 13:00 UTC; the profile is in UTC.

type Reply=(requestId:string,request:AiInterpretRequest)=>unknown;
const provider={id:'openai',label:'OpenAI',country:'US'};
function fakeTransport(consented=true) {
 const calls={status:0,consent:[] as AiConsentChange[],interpret:[] as {requestId:string;request:AiInterpretRequest}[]};
 let consent:{at:string|null;provider:string|null}=consented?{at:'2026-09-20T12:00:00.000Z',provider:provider.id}:{at:null,provider:null};
 const replies:Reply[]=[],consentErrors:Error[]=[];
 let current:AiStatus['provider']=provider,fallback:AiStatus['fallback']=null;
 const quota:AiStatus['quota']={dayKey:'2026-09-25',limit:20,used:3};
 const transport:AssistantTransport={
  async status() {calls.status++;return {provider:current,fallback,aiConsentAt:consent.at,aiConsentProvider:consent.provider,quota,available:true};},
  async consent(change) {
   calls.consent.push(change);
   const error=consentErrors.shift();if(error) throw error;
   consent=change.granted?{at:'2026-09-25T13:00:00.000Z',provider:change.provider}:{at:null,provider:null};
   return {aiConsentAt:consent.at,aiConsentProvider:consent.provider};
  },
  async interpret(requestId,request) {calls.interpret.push({requestId,request});const reply=replies.shift();if(!reply) throw new Error('no_reply');return reply(requestId,request);},
 };
 return {transport,calls,replies,consentErrors,forget() {consent={at:null,provider:null};},setProvider(value:AiStatus['provider'],second:AiStatus['fallback']=null) {current=value;fallback=second;}};
}
function setup(consented=true) {
 const f=fixture(),clock=new Clock(),scheduler=new SyncScheduler(f.session,'http://fixture.invalid',clock),fake=fakeTransport(consented);
 let sequence=200;
 const journey=new Journey({session:f.session,sync:scheduler,assistant:()=>fake.transport,recovery:()=>f.session.databaseRecovery(),
  retryDatabase:()=>f.session.retryDatabase(),close:()=>{}},()=>id(++sequence),clock);
 const online=(value:boolean)=>scheduler.update({active:false,online:value});
 return {f,clock,journey,fake,online,assistant:journey.assistant,
  commands:():Command[]=>f.session.account().operationStates().map(item=>item.operation.command),
  reports:()=>f.session.account().operationStates().map(item=>item.operation.command).filter(command=>command.type==='assistantAction.report'),
  close(){journey.dispose();scheduler.dispose();f.close();}};
}
async function ready(s:ReturnType<typeof setup>) {
 await s.f.session.login('a','password');s.journey.confirmTime({timezone:'UTC',dayStartHour:4});s.journey.skip();
 s.f.session.synchronize=async()=>undefined;s.online(true);await settle();
}
const reply=(build:(requestId:string)=>{proposals:unknown[];clarify?:unknown}):Reply=>requestId=>{const {proposals,clarify=null}=build(requestId);
 return {requestId,proposals,clarify,usage:{tokensIn:10,tokensOut:10,latencyMs:300}};};
const at=<T extends AiProposal['tool']>(requestId:string,index:number,tool:T,args:Extract<AiProposal,{tool:T}>['args'],requiresConfirmation=false)=>
 ({proposalId:proposalIdOf(requestId,index),index,tool,args,requiresConfirmation});
const taskEntity=(taskId:string,title:string):Entity=>({kind:'task',value:{taskId,title,notes:null,status:'todo',priority:'none',dueDate:null,dueAt:null,parentId:null,
 seriesId:null,seriesPosition:null,generatedUntouched:false,reminderEnabled:true,tagIds:[],completedAt:null,sortOrder:0,createdAt:'2026-09-20T12:00:00.000Z',
 updatedAt:'2026-09-20T12:00:00.000Z',deletedAt:null,revision:'5'}});
const taskOf=(s:ReturnType<typeof setup>,title:string)=>s.journey.state().local!.taskDetails.tasks.find(task=>task.title===title);
async function ask(s:ReturnType<typeof setup>,text:string,answer:Reply) {
 s.fake.replies.push(answer);s.assistant.setText(text);await s.assistant.send();await settle();
}

test('the consent names the fallback too, and one recorded before a swap of the two still counts (REQ-IA-023)',async()=>{
 const s=setup(false),second={id:'anthropic',label:'Anthropic',country:'US'};
 try {
  await ready(s);
  s.fake.setProvider(provider,second);
  s.assistant.open('tasks');await settle();
  assert.equal(s.assistant.state().stage,'consent');
  assert.deepEqual(s.assistant.state().fallback,second);
  await s.assistant.accept();await settle();
  assert.deepEqual(s.fake.calls.consent,[{granted:true,provider:'openai',fallback:'anthropic'}]);
  assert.deepEqual(s.assistant.providers()?.map(item=>item.id),['openai','anthropic']);
 } finally {s.close();}
 const swapped=setup(true);
 try {
  await ready(swapped);
  // The server keeps the consent: it covers both. The device has not pulled the profile yet and reads it from the status.
  swapped.fake.setProvider(second,provider);
  swapped.assistant.open('tasks');await settle();
  assert.equal(swapped.assistant.state().stage,'input');
  assert.equal(swapped.fake.calls.consent.length,0);
 } finally {swapped.close();}
});

test('the consent shows the effective provider; a 409 shows the new one and "Aceitar" registers what was shown (REQ-IA-013)',async()=>{
 const s=setup(false);
 try {
  await ready(s);
  s.fake.setProvider({id:'deepseek',label:'DeepSeek',country:'CN'});
  s.assistant.open('tasks');await settle();
  assert.equal(s.assistant.state().stage,'consent');
  assert.deepEqual(s.assistant.state().provider,{id:'deepseek',label:'DeepSeek',country:'CN'});
  // The provider changed on the server between the status and the tap.
  s.fake.consentErrors.push(new SyncHttpError(409,'ai_provider_changed'));s.fake.setProvider(provider);
  await s.assistant.accept();await settle();
  assert.equal(s.assistant.state().stage,'consent');
  assert.equal(s.assistant.state().notice,pt.assistantProviderChanged);
  assert.equal(s.assistant.state().provider?.id,'openai');
  await s.assistant.accept();await settle();
  assert.equal(s.assistant.state().stage,'input');
  assert.deepEqual(s.fake.calls.consent,[{granted:true,provider:'deepseek',fallback:null},{granted:true,provider:'openai',fallback:null}]);
  assert.equal(s.assistant.consent()?.provider,'openai');
 } finally {s.close();}
});

test('"Agora não" leaves only the manual task: the typed title is used as is and nothing goes to the AI',async()=>{
 const s=setup(false);
 try {
  await ready(s);
  s.assistant.open('briefing');await settle();
  s.assistant.decline();
  assert.equal(s.assistant.state().stage,'manual');
  s.assistant.setText('  me lembra de nada  ');s.assistant.createTask();
  assert.equal(taskOf(s,'me lembra de nada')?.status,'todo');
  assert.equal(s.fake.calls.interpret.length,0);
  assert.equal(s.assistant.state().created?.title,'me lembra de nada');
 } finally {s.close();}
});

test('a request carries its id and the minimal context; simple proposals run at once and are reported with tapToSavedMs',async()=>{
 const s=setup();
 try {
  await ready(s);
  s.journey.createTaskWith({title:'Pagar luz',notes:'senha 1234',priority:'none',dueDate:null,dueAt:null});
  const bill=taskOf(s,'Pagar luz')!.taskId;
  s.assistant.open('tasks');await settle();
  assert.equal(s.assistant.state().stage,'input');
  await s.clock.advance(1500);
  await ask(s,'ligar pro João amanhã às 15h e paguei a luz',reply(requestId=>({proposals:[
   at(requestId,0,'create_task',{title:'Ligar pro João',dueDate:'2026-09-26',dueTime:'15:00'}),at(requestId,1,'complete_task',{taskId:bill})]})));
  const [call]=s.fake.calls.interpret;
  assert.ok(call);
  assert.equal(call.request.context.screen,'tasks');
  assert.equal(call.request.context.now,'2026-09-25T13:00:01.500Z');
  assert.deepEqual(call.request.context.tasks,[{taskId:bill,title:'Pagar luz',dueDate:null,dueAt:null}]);
  assert.equal(JSON.stringify(call.request).includes('senha'),false);
  assert.equal(call.request.inputMode,'text');
  const view=s.assistant.state();
  assert.deepEqual(view.items.map(item=>item.status),['executed','executed']);
  const created=taskOf(s,'Ligar pro João')!;
  assert.equal(created.dueAt,'2026-09-26T15:00:00.000Z');
  assert.equal(taskOf(s,'Pagar luz')?.status,'done');
  assert.deepEqual(s.reports(),[
   {type:'assistantAction.report',proposalId:proposalIdOf(call.requestId,0),outcome:'executed',entityType:'task',entityId:created.taskId,error:null,tapToSavedMs:1500},
   {type:'assistantAction.report',proposalId:proposalIdOf(call.requestId,1),outcome:'executed',entityType:'task',entityId:bill,error:null,tapToSavedMs:1500}]);
  // Undo emits the inverse command of each one, through the screens' path.
  s.assistant.undo(0);s.assistant.undo(1);
  const commands=s.commands();
  assert.deepEqual(commands.at(-4),{type:'task.delete',taskId:created.taskId});
  assert.equal((commands.at(-3) as {outcome?:string}).outcome,'reverted');
  assert.deepEqual(commands.at(-2),{type:'task.uncomplete',taskId:bill});
  assert.deepEqual(s.assistant.state().items.map(item=>item.status),['undone','undone']);
 } finally {s.close();}
});

test('undo is offered for 10 seconds only; an edit is undone with the previous values of the fields it changed',async()=>{
 const s=setup();
 try {
  await ready(s);
  s.journey.createTaskWith({title:'Dentista',notes:null,priority:'low',dueDate:'2026-09-27',dueAt:null});
  const task=taskOf(s,'Dentista')!.taskId;
  s.assistant.open('tasks');await settle();
  await ask(s,'muda o dentista pra amanhã às 9',reply(requestId=>({proposals:[at(requestId,0,'update_task',{taskId:task,patch:{dueDate:'2026-09-26',dueTime:'09:00',priority:'high'}})]})));
  assert.equal(taskOf(s,'Dentista')?.dueAt,'2026-09-26T09:00:00.000Z');
  assert.equal(taskOf(s,'Dentista')?.priority,'high');
  s.assistant.undo(0);
  assert.equal(taskOf(s,'Dentista')?.dueDate,'2026-09-27');
  assert.equal(taskOf(s,'Dentista')?.dueAt,null);
  assert.equal(taskOf(s,'Dentista')?.priority,'low');
  await ask(s,'conclui o dentista',reply(requestId=>({proposals:[at(requestId,0,'complete_task',{taskId:task})]})));
  await s.clock.advance(ASSISTANT_UNDO_WINDOW_MS+1);
  s.assistant.undo(0);
  assert.equal(taskOf(s,'Dentista')?.status,'done');
  assert.equal(s.assistant.state().items[0]?.status,'executed');
 } finally {s.close();}
});

test('a deletion waits for one confirmation, stays on the device for 10 s and is cancelled by undo without sending (G279)',async()=>{
 const s=setup();
 try {
  await ready(s);
  s.journey.createTaskWith({title:'Velha',notes:null,priority:'none',dueDate:null,dueAt:null});
  const habit=s.journey.createHabitWith('Ler',{habitType:'binary',schedule:{scheduleKind:'daily'}})!;
  const task=taskOf(s,'Velha')!.taskId;
  s.assistant.open('tasks');await settle();
  await ask(s,'apaga a tarefa velha',reply(requestId=>({proposals:[at(requestId,0,'delete_entity',{entityType:'task',entityId:task},true)]})));
  assert.equal(s.assistant.state().awaitingConfirmation,true);
  assert.equal(s.reports().length,0);
  s.assistant.confirm();
  assert.deepEqual(s.reports().map(report=>report.type==='assistantAction.report'&&report.outcome),['confirmed','executed']);
  assert.equal(s.assistant.state().items[0]?.status,'held');
  assert.equal(taskOf(s,'Velha'),undefined);
  s.assistant.undo(0);
  assert.equal(taskOf(s,'Velha')?.taskId,task);
  await s.clock.advance(ASSISTANT_UNDO_WINDOW_MS+1);
  assert.equal(s.commands().some(command=>command.type==='task.delete'),false);
  assert.equal((s.reports().at(-1) as {outcome?:string}).outcome,'reverted');
  // A habit deletion is sent only after the window.
  await ask(s,'apaga o hábito ler',reply(requestId=>({proposals:[at(requestId,0,'delete_entity',{entityType:'habit',entityId:habit},true)]})));
  s.assistant.confirm();
  assert.equal(s.journey.state().local!.managementHabits.some(item=>item.habitId===habit),false);
  assert.equal(s.commands().some(command=>command.type==='habit.delete'),false);
  await s.clock.advance(ASSISTANT_UNDO_WINDOW_MS+1);
  assert.deepEqual(s.commands().filter(command=>command.type==='habit.delete'),[{type:'habit.delete',habitId:habit}]);
 } finally {s.close();}
});

test('cancelling the list writes nothing and reports each proposal as rejected',async()=>{
 const s=setup();
 try {
  await ready(s);
  s.assistant.open('habits');await settle();
  await ask(s,'cria o hábito ler',reply(requestId=>({proposals:[at(requestId,0,'create_habit',{title:'Ler',habitType:'binary',scheduleKind:'daily'},true)]})));
  assert.equal(s.assistant.state().awaitingConfirmation,true);
  s.assistant.cancel();
  assert.equal(s.journey.state().local!.managementHabits.length,0);
  assert.deepEqual(s.reports().map(report=>report.type==='assistantAction.report'&&report.outcome),['rejected']);
 } finally {s.close();}
});

test('partial execution: the successes stay, the failure says why and only it runs again (REQ-IA-002b)',async()=>{
 const s=setup();
 try {
  await ready(s);
  const missing=id(900);
  s.assistant.open('tasks');await settle();
  await ask(s,'compra pão e conclui a do banco',reply(requestId=>({proposals:[at(requestId,0,'create_task',{title:'Comprar pão'}),
   at(requestId,1,'complete_task',{taskId:missing}),{...at(requestId,2,'create_task',{title:''})}]})));
  const view=s.assistant.state();
  assert.deepEqual(view.items.map(item=>item.status),['executed','failed']);
  assert.equal(view.items[1]?.error,pt.assistantFailures.task_missing);
  assert.equal(view.discarded,1);
  assert.deepEqual(s.reports().map(report=>report.type==='assistantAction.report'&&[report.outcome,report.error]),
   [['failed','invalid_proposal'],['executed',null],['failed','task_missing']]);
  // The task arrives from another device; only the failed one runs again.
  s.f.session.account().applyPull({changes:[{revision:'5',operationResults:[],entities:[taskEntity(missing,'Banco')]}],nextCursor:'c',hasMore:false,highWaterRevision:'5',serverTime:'2026-09-25T13:00:00Z'});
  s.assistant.retry(1);
  assert.deepEqual(s.assistant.state().items.map(item=>item.status),['executed','executed']);
  assert.equal(s.commands().filter(command=>command.type==='task.create').length,1);
  assert.equal(taskOf(s,'Banco')?.status,'done');
 } finally {s.close();}
});

test('habits: marking, a contribution and a negative answer, each with its own inverse; a record beyond 7 days fails',async()=>{
 const s=setup();
 try {
  await ready(s);
  const read=s.journey.createHabitWith('Ler',{habitType:'binary',schedule:{scheduleKind:'daily'}})!;
  const water=s.journey.createHabitWith('Água',{habitType:'quantitative',targetAmount:'8.000',unit:'copos'})!;
  const smoke=s.journey.createHabitWith('Fumar',{habitType:'negative'})!;
  s.assistant.open('habits');await settle();
  await ask(s,'li hoje, bebi 2 copos e não fumei',reply(requestId=>({proposals:[at(requestId,0,'log_habit',{habitId:read,habitType:'binary'}),
   at(requestId,1,'log_habit',{habitId:water,habitType:'quantitative',amount:'2.000'}),at(requestId,2,'log_habit',{habitId:smoke,habitType:'negative',status:'resisted'})]})));
  assert.deepEqual(s.assistant.state().items.map(item=>item.status),['executed','executed','held']);
  const types=()=>s.commands().map(command=>command.type).filter(type=>type.startsWith('habit.')&&type!=='habit.create');
  assert.deepEqual(types(),['habit.mark','habit.addContribution']);
  s.assistant.undo(0);s.assistant.undo(1);s.assistant.undo(2);
  assert.deepEqual(types(),['habit.mark','habit.addContribution','habit.unmark','habit.revertContribution']);
  await s.clock.advance(ASSISTANT_UNDO_WINDOW_MS+1);
  assert.equal(s.commands().some(command=>command.type==='habit.recordNegative'),false);
  await ask(s,'li no dia 10',reply(requestId=>({proposals:[at(requestId,0,'log_habit',{habitId:read,habitType:'binary',dayKey:'2026-09-10'})]})));
  s.assistant.confirm();
  assert.equal(s.assistant.state().items[0]?.error,pt.assistantFailures.out_of_range);
 } finally {s.close();}
});

test('query_data is answered by the app from the local copy, and only the report is written (REQ-IA-002c)',async()=>{
 const s=setup();
 try {
  await ready(s);
  const read=s.journey.createHabitWith('Ler',{habitType:'binary',schedule:{scheduleKind:'daily'}})!;
  s.journey.createHabitWith('Correr',{habitType:'binary',schedule:{scheduleKind:'daily'}});
  s.journey.toggleDay(read,'2026-09-25',false);
  const before=s.commands().length;
  s.assistant.open('briefing');await settle();
  await ask(s,'como estão meus hábitos hoje?',reply(requestId=>({proposals:[at(requestId,0,'query_data',{intent:'habits_status',range:'today'})]})));
  const item=s.assistant.state().items[0]!;
  assert.equal(item.status,'answered');
  assert.deepEqual(item.answer,{intent:'habits_status',range:'today',date:'2026-09-25',done:1,due:2});
  assert.equal(item.undoUntil,null);
  const written=s.commands().slice(before);
  assert.deepEqual(written.map(command=>command.type),['assistantAction.report']);
  assert.equal((written[0] as {tapToSavedMs:number|null}).tapToSavedMs,null);
 } finally {s.close();}
});

test('clarify: a candidate runs its proposal without a new call to the AI; the other is rejected (G277)',async()=>{
 const s=setup();
 try {
  await ready(s);
  s.journey.createTaskWith({title:'Ligar mãe',notes:null,priority:'none',dueDate:null,dueAt:null});
  s.journey.createTaskWith({title:'Ligar banco',notes:null,priority:'none',dueDate:null,dueAt:null});
  const mother=taskOf(s,'Ligar mãe')!.taskId,bank=taskOf(s,'Ligar banco')!.taskId;
  s.assistant.open('tasks');await settle();
  await ask(s,'conclui ligar',reply(requestId=>({proposals:[],clarify:{reason:'ambiguous',message:'Qual delas?',candidates:[
   {label:'Ligar mãe',proposal:at(requestId,0,'complete_task',{taskId:mother})},{label:'Ligar banco',proposal:at(requestId,1,'complete_task',{taskId:bank})}]}})));
  assert.equal(s.assistant.state().clarify?.message,'Qual delas?');
  s.assistant.choose(1);
  assert.equal(taskOf(s,'Ligar banco')?.status,'done');
  assert.equal(taskOf(s,'Ligar mãe')?.status,'todo');
  assert.equal(s.fake.calls.interpret.length,1);
  assert.deepEqual(s.reports().map(report=>report.type==='assistantAction.report'&&report.outcome),['rejected','executed']);
 } finally {s.close();}
});

test('failures say what happened and never simulate success; the manual task stays available (spec/05 §6)',async()=>{
 const s=setup();
 try {
  await ready(s);
  s.assistant.open('tasks');await settle();
  const fail=(error:Error):Reply=>()=>{throw error;};
  await ask(s,'faz algo',fail(new SyncHttpError(429,'ai_quota_exceeded')));
  assert.equal(s.assistant.state().stage,'error');
  assert.equal(s.assistant.state().error,pt.assistantQuota(20));
  await ask(s,'faz algo',fail(new SyncHttpError(503,'ai_unavailable')));
  assert.equal(s.assistant.state().error,pt.assistantErrors.ai_unavailable);
  await ask(s,'faz algo',fail(new SyncHttpError(504,'ai_timeout')));
  assert.equal(s.assistant.state().error,pt.assistantErrors.ai_timeout);
  await ask(s,'faz algo',fail(Object.assign(new Error('timeout'),{name:'TimeoutError'})));
  assert.equal(s.assistant.state().error,pt.assistantErrors.ai_timeout);
  await ask(s,'faz algo',()=>({requestId:id(1),proposals:[],clarify:null}));
  assert.equal(s.assistant.state().error,pt.assistantErrors.ai_invalid_output);
  assert.equal(s.commands().some(command=>command.type==='task.create'||command.type==='assistantAction.report'),false);
  s.assistant.setText('me lembra de comprar pão.');s.assistant.createTask();
  assert.equal(taskOf(s,'Comprar pão')?.status,'todo');
  s.assistant.undoCreated();
  assert.equal(taskOf(s,'Comprar pão'),undefined);
  // A consent revoked on another device brings the consent back.
  s.fake.forget();
  await ask(s,'faz algo',fail(new SyncHttpError(403,'ai_consent_required')));
  assert.equal(s.assistant.state().notice,pt.assistantErrors.ai_consent_required);
 } finally {s.close();}
});

test('offline, the text becomes a simple task by the local heuristic and nothing is sent',async()=>{
 const s=setup();
 try {
  await ready(s);s.online(false);await settle();
  s.assistant.open('briefing');
  assert.equal(s.assistant.state().stage,'offline');
  s.assistant.setText('me lembra de ligar pro João amanhã.');await s.assistant.send();
  assert.equal(s.fake.calls.interpret.length,0);
  s.assistant.createTask();
  assert.equal(taskOf(s,'Ligar pro João amanhã')?.status,'todo');
  assert.equal(s.fake.calls.status,0);
 } finally {s.close();}
});

test('revoking holds at once even offline and is sent when the network returns (Q185)',async()=>{
 const s=setup();
 try {
  await ready(s);
  s.assistant.open('settings');await settle();
  assert.equal(s.assistant.consent()?.provider,'openai');
  s.assistant.close();s.online(false);await settle();
  assert.equal(s.assistant.revoke(),true);
  assert.equal(s.assistant.consent(),null);
  assert.equal(s.journey.state().aiConsentRevocationPending,true);
  assert.equal(s.fake.calls.consent.length,0);
  s.online(true);await settle();await settle();
  assert.deepEqual(s.fake.calls.consent,[{granted:false}]);
  assert.equal(s.journey.state().aiConsentRevocationPending,false);
  assert.equal(s.assistant.consent(),null);
  // Opening again asks for the consent once more.
  s.assistant.open('tasks');await settle();
  assert.equal(s.assistant.state().stage,'consent');
 } finally {s.close();}
});
