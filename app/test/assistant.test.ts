import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {AiProposal} from '../src/core/sync/protocol.ts';
import {assistantContext,relevantTasks,activeHabits,CONTEXT_TASKS,type TaskSource} from '../src/features/assistant/domain/context.ts';
import {confirmationReason,needsConfirmation} from '../src/features/assistant/domain/confirmation.ts';
import {deadlineOf,intentOf,inverseOf,previousValues,reportedEntity,type Executed} from '../src/features/assistant/domain/actions.ts';
import {offlineTaskTitle} from '../src/features/assistant/domain/offline.ts';
import {answerAgenda,answerHabits,answerTasks,queryDays} from '../src/features/assistant/domain/query.ts';
import {proposalIdOf,readInterpretation} from '../src/features/assistant/domain/interpretation.ts';
// Spec/05 and spec/13 §24: the pure rules of the text assistant (issue 03 of the assistant slice).

const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const requestId='01996300-0000-7000-8000-0000000001ff';
const today={civil:'2026-09-25',logical:'2026-09-25'};
function proposal<T extends AiProposal['tool']>(tool:T,args:Extract<AiProposal,{tool:T}>['args'],index=0,requiresConfirmation=false):AiProposal {
 return {proposalId:proposalIdOf(requestId,index),index,tool,args,requiresConfirmation} as AiProposal;
}
const task=(n:number,patch:Partial<TaskSource>={}):TaskSource=>({taskId:id(n),title:'Tarefa '+n,status:'todo',parentId:null,dueDate:null,dueAt:null,sortOrder:n,
 createdAt:'2026-09-01T12:00:00.000Z',...patch});

test('the proposal id is the request id with the index in its last two hex digits, still a UUID v7 (spec/13 §24)',()=>{
 assert.equal(proposalIdOf(requestId,0),'01996300-0000-7000-8000-000000000100');
 assert.equal(proposalIdOf(requestId,10),'01996300-0000-7000-8000-00000000010a');
 assert.equal(proposalIdOf(requestId,14),'01996300-0000-7000-8000-00000000010e');
 assert.throws(()=>proposalIdOf(requestId,15),RangeError);
 assert.throws(()=>proposalIdOf(requestId,-1),RangeError);
 assert.match(proposalIdOf(requestId,3),/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('candidates of clarify continue the numbering after the proposals; a wrong id or index is discarded',()=>{
 const first=proposal('create_task',{title:'Ligar'},0);
 const candidate=proposal('complete_task',{taskId:id(5)},1);
 const result=readInterpretation(requestId,{requestId,proposals:[first,{...proposal('create_task',{title:'Outra'},1),proposalId:id(9)}],
  clarify:{reason:'ambiguous',message:'Qual tarefa?',candidates:[{label:'A',proposal:{...candidate,index:2,proposalId:proposalIdOf(requestId,2)}},{label:'B',proposal:candidate}]},usage:{tokensIn:1,tokensOut:1,latencyMs:1}});
 assert.deepEqual(result.proposals,[first]);
 assert.equal(result.clarify?.candidates.length,1);
 assert.equal(result.clarify?.candidates[0]?.proposal?.index,2);
 // The second proposal claimed another id; the second candidate reused index 1, which belongs to a proposal.
 assert.deepEqual(result.discarded.map(item=>item.position),[1,3]);
 assert.throws(()=>readInterpretation(id(1),{requestId,proposals:[first],clarify:null}),/invalid_response/);
 assert.throws(()=>readInterpretation(requestId,{requestId,proposals:[],clarify:null}),/invalid_response/);
 assert.throws(()=>readInterpretation(requestId,'texto'),/invalid_response/);
});

test('the context carries only the request, the screen, the instant, the zone and the titles it needs (REQ-IA-012)',()=>{
 const context=assistantContext({screen:'tasks',now:Date.parse('2026-09-25T13:00:00Z'),timeContext:{timezone:'America/Sao_Paulo',dayStartHour:4},
  habits:[{habitId:id(1),title:'Água',archived:false,quantitative:{unit:'copos'}},{habitId:id(2),title:'Fumar',archived:false,negative:{}},
   {habitId:id(3),title:'Antigo',archived:true},{habitId:id(4),title:'Ler',archived:false}],
  tasks:[task(10,{dueDate:'2026-09-30'}),task(11,{status:'done'}),task(12,{parentId:id(10)}),task(13,{dueAt:'2026-09-26T03:00:00.000Z'}),task(14),task(15,{status:'doing',dueDate:'2026-09-20'})]});
 assert.deepEqual(Object.keys(context).sort(),['habits','now','screen','tasks','timeContext']);
 assert.equal(context.now,'2026-09-25T13:00:00.000Z');
 assert.deepEqual(context.timeContext,{timezone:'America/Sao_Paulo',dayStartHour:4});
 assert.deepEqual(context.habits,[{habitId:id(1),title:'Água',habitType:'quantitative',unit:'copos'},{habitId:id(2),title:'Fumar',habitType:'negative',unit:null},
  {habitId:id(4),title:'Ler',habitType:'binary',unit:null}]);
 // Open main tasks only; the earliest deadline first, the ones without a date after, in list order.
 assert.deepEqual(context.tasks.map(item=>item.taskId),[id(15),id(13),id(10),id(14)]);
 assert.deepEqual(Object.keys(context.tasks[0]!).sort(),['dueAt','dueDate','taskId','title']);
});

test('at most 20 tasks and 100 habits go, the most relevant ones',()=>{
 const many=Array.from({length:30},(_,n)=>task(n+1,{dueDate:n<25?`2026-10-${String(n+1).padStart(2,'0')}`:null}));
 const chosen=relevantTasks(many,'UTC');
 assert.equal(chosen.length,CONTEXT_TASKS);
 assert.equal(chosen[0]?.taskId,id(1));assert.equal(chosen.at(-1)?.taskId,id(20));
 assert.equal(activeHabits(Array.from({length:120},(_,n)=>({habitId:id(n+1),title:'H'+n,archived:false}))).length,100);
});

test('one confirmation for the list: deletion, habit, date beyond 7 days, more than 3 items or the server flag (REQ-IA-003)',()=>{
 const create=(dueDate?:string)=>proposal('create_task',dueDate?{title:'Ligar',dueDate}:{title:'Ligar'});
 assert.equal(confirmationReason(proposal('delete_entity',{entityType:'task',entityId:id(1)}),today),'delete');
 assert.equal(confirmationReason(proposal('create_habit',{title:'Ler',habitType:'binary',scheduleKind:'daily'}),today),'habit');
 assert.equal(confirmationReason(create('2026-10-02'),today),null);
 assert.equal(confirmationReason(create('2026-10-03'),today),'distant');
 assert.equal(confirmationReason(create('2026-09-17'),today),'distant');
 assert.equal(confirmationReason(proposal('update_task',{taskId:id(1),patch:{dueDate:'2026-12-01',dueTime:null}}),today),'distant');
 assert.equal(confirmationReason(proposal('log_habit',{habitId:id(1),habitType:'binary',dayKey:'2026-09-10'}),today),'distant');
 assert.equal(confirmationReason(proposal('query_data',{intent:'tasks_due',range:'date',date:'2027-01-01'}),today),null);
 assert.equal(needsConfirmation([create(),create(),create()],today),false);
 assert.equal(needsConfirmation([create(),create(),create(),create()],today),true);
 assert.equal(needsConfirmation([create(),{...create(),requiresConfirmation:true}],today),true);
 assert.equal(needsConfirmation([create(),proposal('delete_entity',{entityType:'habit',entityId:id(1)})],today),true);
});

test('a deadline goes through the form parser: date alone stays civil, date and time become an instant in the profile zone',()=>{
 assert.deepEqual(deadlineOf('2026-09-26',undefined,'America/Sao_Paulo'),{dueDate:'2026-09-26',dueAt:null});
 assert.deepEqual(deadlineOf('2026-09-26','15:00','America/Sao_Paulo'),{dueDate:null,dueAt:'2026-09-26T18:00:00.000Z'});
 assert.deepEqual(deadlineOf(null,null,'UTC'),{dueDate:null,dueAt:null});
 assert.equal(deadlineOf(null,'15:00','UTC'),null);
 assert.equal(deadlineOf('2026-02-30',undefined,'UTC'),null);
});

test('each tool becomes the intent of its screen, from known fields only (REQ-IA-002, G278)',()=>{
 const tz='America/Sao_Paulo';
 assert.deepEqual(intentOf(proposal('create_task',{title:'Ligar',priority:'high',dueDate:'2026-09-26',dueTime:'15:00'}),tz),
  {ok:true,intent:{kind:'createTask',title:'Ligar',notes:null,priority:'high',deadline:{dueDate:null,dueAt:'2026-09-26T18:00:00.000Z'}}});
 assert.deepEqual(intentOf(proposal('create_task',{title:'Ligar'}),tz),{ok:true,intent:{kind:'createTask',title:'Ligar',notes:null,priority:'none',deadline:{dueDate:null,dueAt:null}}});
 assert.deepEqual(intentOf(proposal('complete_task',{taskId:id(1)}),tz),{ok:true,intent:{kind:'completeTask',taskId:id(1)}});
 assert.deepEqual(intentOf(proposal('update_task',{taskId:id(1),patch:{title:'Novo',dueDate:'2026-09-27',dueTime:null}}),tz),
  {ok:true,intent:{kind:'updateTask',taskId:id(1),changes:{title:'Novo',deadline:{dueDate:'2026-09-27',dueAt:null}}}});
 assert.deepEqual(intentOf(proposal('update_task',{taskId:id(1),patch:{dueDate:null,dueTime:null,status:'doing'}}),tz),
  {ok:true,intent:{kind:'updateTask',taskId:id(1),changes:{status:'doing',deadline:{dueDate:null,dueAt:null}}}});
 assert.deepEqual(intentOf(proposal('log_habit',{habitId:id(2),habitType:'binary'}),tz),{ok:true,intent:{kind:'markHabit',habitId:id(2),dayKey:null}});
 assert.deepEqual(intentOf(proposal('log_habit',{habitId:id(2),habitType:'quantitative',amount:'2.000',dayKey:'2026-09-24'}),tz),
  {ok:true,intent:{kind:'addAmount',habitId:id(2),amount:'2.000',dayKey:'2026-09-24'}});
 assert.deepEqual(intentOf(proposal('log_habit',{habitId:id(2),habitType:'negative',status:'resisted'}),tz),
  {ok:true,intent:{kind:'recordNegative',habitId:id(2),status:'resisted',dayKey:null}});
 assert.deepEqual(intentOf(proposal('create_habit',{title:'Ler',habitType:'binary',scheduleKind:'weekdays',weekdays:[1,3],reminderTimes:['07:00']}),tz),
  {ok:true,intent:{kind:'createHabit',title:'Ler',type:{habitType:'binary',schedule:{scheduleKind:'weekdays',weekdays:[1,3]}},reminderTimes:['07:00']}});
 assert.deepEqual(intentOf(proposal('create_habit',{title:'Água',habitType:'quantitative',scheduleKind:'daily',unit:'copos',targetAmount:'8.000'}),tz),
  {ok:true,intent:{kind:'createHabit',title:'Água',type:{habitType:'quantitative',targetAmount:'8.000',unit:'copos'},reminderTimes:[]}});
 assert.deepEqual(intentOf(proposal('delete_entity',{entityType:'task',entityId:id(1)}),tz),{ok:true,intent:{kind:'deleteTask',taskId:id(1)}});
 assert.deepEqual(intentOf(proposal('delete_entity',{entityType:'habit',entityId:id(2)}),tz),{ok:true,intent:{kind:'deleteHabit',habitId:id(2)}});
 assert.deepEqual(intentOf(proposal('query_data',{intent:'xp_summary',range:'today'}),tz),{ok:true,intent:{kind:'query',args:{intent:'xp_summary',range:'today'}}});
 assert.deepEqual(intentOf(proposal('create_task',{title:'Ligar',dueDate:'2026-02-30'}),tz),{ok:false,error:'invalid_deadline'});
});

test('every executed action has its inverse; what has no inverse on the server is only cancelled (REQ-IA-004, G279)',()=>{
 const cases:[Executed,ReturnType<typeof inverseOf>][]=[
  [{kind:'createTask',taskId:id(1)},{kind:'deleteTask',taskId:id(1)}],
  [{kind:'completeTask',taskId:id(1)},{kind:'uncompleteTask',taskId:id(1)}],
  [{kind:'updateTask',taskId:id(1),before:{title:'Antes'}},{kind:'restoreTask',taskId:id(1),before:{title:'Antes'}}],
  [{kind:'markHabit',habitId:id(2),dayKey:'2026-09-25'},{kind:'unmarkHabit',habitId:id(2),dayKey:'2026-09-25'}],
  [{kind:'addAmount',habitId:id(2),dayKey:'2026-09-25',contributionId:id(3)},{kind:'revertAmount',habitId:id(2),dayKey:'2026-09-25',contributionId:id(3)}],
  [{kind:'createHabit',habitId:id(2)},{kind:'deleteHabit',habitId:id(2)}],
  [{kind:'heldTaskDeletion',taskId:id(1)},{kind:'cancelTaskDeletion',taskId:id(1)}],
  [{kind:'heldHabitDeletion',habitId:id(2)},{kind:'cancelHabitDeletion',habitId:id(2)}],
  [{kind:'heldNegative',habitId:id(2),dayKey:'2026-09-25'},{kind:'cancelNegative',habitId:id(2),dayKey:'2026-09-25'}],
  [{kind:'answered'},null],
 ];
 for(const [executed,inverse] of cases) assert.deepEqual(inverseOf(executed),inverse,executed.kind);
 assert.deepEqual(reportedEntity({kind:'addAmount',habitId:id(2),dayKey:'2026-09-25',contributionId:id(3)}),{entityType:'habitContribution',entityId:id(3)});
 assert.deepEqual(reportedEntity({kind:'heldTaskDeletion',taskId:id(1)}),{entityType:'task',entityId:id(1)});
 assert.deepEqual(reportedEntity({kind:'answered'}),{entityType:null,entityId:null});
 // The inverse patch keeps only the previous value of what the edit changed.
 assert.deepEqual(previousValues({title:'Novo',deadline:{dueDate:'2026-09-30',dueAt:null}},{title:'Antigo',notes:'segredo',status:'todo',priority:'low',dueDate:null,dueAt:'2026-09-26T18:00:00.000Z'}),
  {title:'Antigo',deadline:{dueDate:null,dueAt:'2026-09-26T18:00:00.000Z'}});
});

test('offline, the text becomes a simple task by a local heuristic (spec/05 §6)',()=>{
 assert.equal(offlineTaskTitle('me lembra de ligar pro João amanhã.'),'Ligar pro João amanhã');
 assert.equal(offlineTaskTitle('  cria uma tarefa para pagar a luz!'),'Pagar a luz');
 assert.equal(offlineTaskTitle('tarefa: comprar pão'),'Comprar pão');
 assert.equal(offlineTaskTitle('preciso   renovar a CNH'),'Renovar a CNH');
 assert.equal(offlineTaskTitle('Lembrar'),'Lembrar');
 assert.equal(offlineTaskTitle('comprar leite'),'Comprar leite');
 assert.equal(offlineTaskTitle(' .! '),null);
 assert.equal(Array.from(offlineTaskTitle('😀'.repeat(600))!).length,500);
});

test('query_data is answered from the local copy: habits and XP look back, tasks and agenda look ahead (REQ-IA-002c)',()=>{
 assert.deepEqual(queryDays({intent:'habits_status',range:'today'},'2026-09-25'),['2026-09-25']);
 assert.deepEqual(queryDays({intent:'xp_summary',range:'yesterday'},'2026-09-25'),['2026-09-24']);
 assert.deepEqual(queryDays({intent:'tasks_due',range:'date',date:'2026-10-01'},'2026-09-25'),['2026-10-01']);
 assert.deepEqual(queryDays({intent:'habits_status',range:'week'},'2026-09-25'),['2026-09-19','2026-09-20','2026-09-21','2026-09-22','2026-09-23','2026-09-24','2026-09-25']);
 assert.deepEqual(queryDays({intent:'agenda_day',range:'week'},'2026-09-25').at(-1),'2026-10-01');
 assert.deepEqual(answerHabits({intent:'habits_status',range:'week'},[{dayKey:'2026-09-24',due:2,done:1,xp:10},{dayKey:'2026-09-25',due:2,done:2,xp:20}]),
  {intent:'habits_status',range:'week',date:'2026-09-24',done:3,due:4});
 assert.deepEqual(answerHabits({intent:'xp_summary',range:'today'},[{dayKey:'2026-09-25',due:2,done:2,xp:20}]),{intent:'xp_summary',range:'today',date:'2026-09-25',xp:20});
 const tasks=[{title:'Hoje',status:'todo',parentId:null,dueDate:'2026-09-25',dueAt:null},{title:'Atrasada',status:'doing',parentId:null,dueDate:'2026-09-20',dueAt:null},
  {title:'Feita',status:'done',parentId:null,dueDate:'2026-09-25',dueAt:null},{title:'Sub',status:'todo',parentId:id(1),dueDate:'2026-09-25',dueAt:null},
  {title:'Noite',status:'todo',parentId:null,dueDate:null,dueAt:'2026-09-26T01:00:00.000Z'}] as const;
 // 01:00 UTC on the 26th is still the 25th in São Paulo.
 assert.deepEqual(answerTasks({intent:'tasks_due',range:'today'},['2026-09-25'],tasks,'2026-09-25','America/Sao_Paulo'),
  {intent:'tasks_due',range:'today',date:'2026-09-25',open:2,overdue:1,titles:['Hoje','Noite']});
 assert.equal((answerTasks({intent:'tasks_due',range:'yesterday'},['2026-09-24'],tasks,'2026-09-25','America/Sao_Paulo') as {overdue:number}).overdue,0);
 const agenda=answerAgenda({intent:'agenda_day',range:'today'},['2026-09-25'],[{title:'B',start:20,allDay:false,cancelled:false,dayKey:'2026-09-25'},
  {title:'A',start:10,allDay:true,cancelled:false,dayKey:'2026-09-25'},{title:'X',start:5,allDay:false,cancelled:true,dayKey:'2026-09-25'},
  {title:'Outro dia',start:1,allDay:false,cancelled:false,dayKey:'2026-09-26'}],'Europe/Lisbon');
 assert.deepEqual(agenda,{intent:'agenda_day',range:'today',date:'2026-09-25',events:[{title:'A',start:10,allDay:true},{title:'B',start:20,allDay:false}],timezone:'Europe/Lisbon'});
});
