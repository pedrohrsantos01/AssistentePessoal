import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {HttpIdentity} from '../../src/core/identity/http-identity.ts';
import type {Credentials} from '../../src/core/identity/types.ts';
import {HttpSync,synchronize} from '../../src/core/sync/synchronize.ts';
import type {TaskPriority} from '../../src/core/sync/protocol.ts';
import {openTestStore} from '../support/store.ts';
import {getDayKey} from '../../src/features/gamification/domain/day-key.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {failureKind,retryDelay} from '../../src/core/sync/retry.ts';
// Issue 09 (slices 6 and 7): visible Android acceptance of tasks against the disposable API of RuntimeTests.
// Opt-in like the other product journeys: it only runs with RITMO_ANDROID_JOURNEY_SERIAL, through
// scripts/verify-android-journey.ps1 -Suite tasks. Screenshots for Q99 go to RITMO_JOURNEY_EVIDENCE.
const uuid=()=>{const value=randomUUID();return value.slice(0,14)+'7'+value.slice(15);};
const serial=process.env.RITMO_ANDROID_JOURNEY_SERIAL,origin=process.env.RITMO_TEST_API,pkg='dev.ritmo.journeytest',devicePort='tcp:18766';
const adb=(...args:string[])=>execFileSync(process.env.RITMO_ADB??'adb',['-s',serial!,...args],{encoding:'utf8',windowsHide:true,timeout:30000}).trim();
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
// UIAutomator serializes supplementary Unicode as decimal XML entities.
const decode=(s:string)=>s.replace(/&#(?:x([0-9a-f]+)|([0-9]+));/gi,(_match,hex:string|undefined,decimal:string|undefined)=>String.fromCodePoint(Number.parseInt(hex??decimal!,hex?16:10))).replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
type UiNode=Record<string,string|undefined>;
function nodes():UiNode[] {
 adb('shell','uiautomator','dump','/sdcard/ritmo-journey.xml');
 // Values containing a double quote (e.g. the deletion notice) are serialized between single quotes.
 return [...adb('shell','cat','/sdcard/ritmo-journey.xml').matchAll(/<node\s+([^>]+)>?/g)].map(match=>Object.fromEntries([...match[1]!.matchAll(/([\w-]+)=(?:"([^"]*)"|'([^']*)')/g)].map(pair=>[pair[1]!,decode(pair[2]??pair[3]!)])));
}
// Q339: a task row appends its deadline, priority and tags after the separator, so a row label also matches as a prefix.
const matches=(n:UiNode,label:string)=>n.package===pkg&&(n['content-desc']===label||n['content-desc']===pt.syncPillLabel(label)||Boolean(n['content-desc']?.startsWith(label+pt.symbols.separator)));
const box=(n:UiNode)=>n.bounds!.match(/-?\d+/g)!.map(Number);
async function find(label:string,scroll=false,minPixels=0,timeout=45000) {
 const deadline=Date.now()+timeout;let swipes=0;
 while(Date.now()<deadline) {
  const list=nodes(),node=list.find(n=>matches(n,label))??list.find(n=>n.package===pkg&&n.text===label);
  if(node) {const b=node.bounds?.match(/-?\d+/g)?.map(Number);if(b&&b[2]!>b[0]!&&b[3]!>b[1]!&&b[2]!-b[0]!>=minPixels&&b[3]!-b[1]!>=minPixels) return node;}
  if(scroll&&swipes++<10) swipeUp(list);
  await pause(300);
 }
 throw new Error('native_ui_missing_'+label);
}
function swipeUp(list:UiNode[]) {
 const viewport=(list.find(n=>n.package===pkg&&n.scrollable==='true'&&n.bounds)??list.find(n=>n.package===pkg&&n.bounds))?.bounds?.match(/\d+/g)?.map(Number);
 if(!viewport) return;
 const top=viewport[1]!,bottom=viewport[3]!,x=String(Math.floor(viewport[2]!/2));
 adb('shell','input','swipe',x,String(Math.floor(top+(bottom-top)*0.8)),x,String(Math.floor(top+(bottom-top)*0.35)),'400');
}
const absent=(label:string)=>!nodes().some(n=>matches(n,label)||(n.package===pkg&&n.text===label));
function top() {for(let i=0;i<4;i++) adb('shell','input','swipe','500','600','500','2000','200');}
let taps=0;
async function tap(label:string,scroll=false) {
 const b=box(await find(label,scroll));
 adb('shell','input','tap',String(Math.floor((b[0]!+b[2]!)/2)),String(Math.floor((b[1]!+b[3]!)/2)));taps++;await pause(250);
}
async function fill(label:string,value:string) {
 const current=await find(label,true);await tap(label);
 adb('shell','input','keyevent','KEYCODE_MOVE_END');
 const length=Array.from(current.text??'').length;
 if(length) adb('shell','input','keyevent',...Array.from({length},()=>'KEYCODE_DEL'));
 // Only ASCII without shell metacharacters: `adb shell input text` cannot type accents.
 adb('shell','input','text',value.replace(/ /g,'%s'));adb('shell','input','keyevent','KEYCODE_BACK');await pause(250);
}
/** Labels in visual order from the top of the list down to the "Ver concluídas" footer. */
async function scan(keep:(label:string)=>boolean) {
 top();const seen:string[]=[];
 for(let page=0;page<15;page++) {
  const list=nodes();
  for(const n of list) {const label=n['content-desc'];if(n.package===pkg&&label&&keep(label)&&!seen.includes(label)) seen.push(label);}
  if(list.some(n=>matches(n,pt.showDoneTasks)||(n.package===pkg&&n.text===pt.showDoneTasks))) break;
  swipeUp(list);await pause(400);
 }
 top();return seen;
}
/** Rows of `order` in visual order; Q339's detail after the separator is ignored. */
async function scanRows(order:readonly string[]) {
 const owner=(label:string)=>order.find(name=>label===name||label.startsWith(name+pt.symbols.separator));
 return (await scan(label=>Boolean(owner(label)))).map(label=>owner(label)!);
}
function launch() {adb('shell','am','force-stop',pkg);adb('shell','am','start','-W','-n',pkg+'/.MainActivity');}
function report(phase:string) {console.log(JSON.stringify({phase,passed:true}));}
function capture(name:string) {
 if(!process.env.RITMO_JOURNEY_EVIDENCE) return;
 const folder=resolve(process.env.RITMO_JOURNEY_EVIDENCE);mkdirSync(folder,{recursive:true});
 writeFileSync(join(folder,name+'.png'),execFileSync(process.env.RITMO_ADB??'adb',['-s',serial!,'exec-out','screencap','-p'],{windowsHide:true,timeout:30000}));
}
const row=(title:string,done=false)=>pt.taskLabel(title,done);
const rowWithProgress=(title:string,done:number,total:number)=>row(title)+pt.symbols.separator+pt.subtaskProgressLabel(done,total);
const civilPlus=(civil:string,days:number)=>new Date(Date.parse(civil+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
type Deadline={dueDate:string;dueAt:null}|{dueDate:null;dueAt:string}|{dueDate:null;dueAt:null};
const noDate:Deadline={dueDate:null,dueAt:null},onDate=(dueDate:string):Deadline=>({dueDate,dueAt:null});

test('visible Android tasks journey: Briefing in two taps offline, groups, search, expression, drag, tags, edit, delete undo, series, undo with successor, batch and convergence',
 {skip:!serial,timeout:1800000},async()=>{
 assert.ok(origin&&/^http:\/\/127[.]0[.]0[.]1:[0-9]+$/.test(origin));assert.match(serial!,/^emulator-[0-9]+$/);assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');
 assert.equal(adb('reverse','--list').includes(devicePort),false,'reserved test port already owned');
 const density=Number(adb('shell','wm','density').match(/(?:Override|Physical) density: ([0-9]+)/g)!.at(-1)!.split(':').pop()!.trim())/160;
 const targets:{label:string;widthPixels:number;heightPixels:number;density:number;scale:string}[]=[];let scale='100%';
 // Android exposes integer pixel rectangles; floor is the native lower rounding bound.
 const assertTarget=async(label:string,scroll=true)=>{const b=box(await find(label,scroll,Math.floor(44*density))),width=b[2]!-b[0]!,height=b[3]!-b[1]!;targets.push({label,widthPixels:width,heightPixels:height,density,scale});assert.ok(width>=Math.floor(44*density)&&height>=Math.floor(44*density),'native_target_smaller_than_44_'+label);};
 const wifi=adb('shell','settings','get','global','wifi_on'),data=adb('shell','settings','get','global','mobile_data'),font=adb('shell','settings','get','system','font_scale');
 const night=adb('shell','cmd','uimode','night').split(':').pop()!.trim();
 assert.equal(wifi,'1');const email=randomUUID()+'@example.test',password='tasks-fixture-password';
 let succeeded=false,reversed=false,other:ReturnType<typeof openTestStore>|undefined;
 const connect=()=>{adb('reverse',devicePort,'tcp:'+new URL(origin!).port);reversed=true;};
 const disconnect=()=>{if(reversed){adb('reverse','--remove',devicePort);reversed=false;}};
 const restore=()=>{adb('shell','svc','wifi',wifi==='1'?'enable':'disable');adb('shell','svc','data',data==='1'?'enable':'disable');};
 // The sync pill lives on the Briefing: each network step returns there first.
 const synced=async()=>{await tap(pt.briefing);await find(pt.synced,true,0,90000);};
 const offline=async()=>{disconnect();adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');await tap(pt.briefing);await find(pt.offline,true);};
 const online=async()=>{connect();restore();await synced();};
 const identity=new HttpIdentity(origin!);
 try {
  adb('wait-for-device');adb('shell','settings','put','system','font_scale','1.0');adb('shell','cmd','uimode','night','no');connect();
  await identity.register(email,password,'Pedro',uuid());launch();
  // Previous synthetic runs may retain a session; leave it through the same public UI.
  let initial=nodes();const entryDeadline=Date.now()+45000;
  while(!initial.some(n=>[pt.settings,pt.register,pt.onboarding,pt.firstHabit].some(label=>matches(n,label)||(n.package===pkg&&n.text===label)))&&Date.now()<entryDeadline) {await pause(300);initial=nodes();}
  if(initial.some(n=>n.text===pt.onboarding||n.text===pt.firstHabit)) {await tap(pt.logout,true);await tap(pt.logout);}
  else if(initial.some(n=>n['content-desc']===pt.settings)) {await tap(pt.settings);await tap(pt.logout,true);await tap(pt.logout);}
  await find(pt.register);await tap(pt.hasAccount);await fill(pt.email,email);await fill(pt.password,password);await tap(pt.login,true);
  await find(pt.onboarding);await fill(pt.timezone,'UTC');await tap(pt.continue,true);await find(pt.firstHabit);await tap(pt.skip,true);await find(pt.emptyTitle);await find(pt.synced,true);
  let session:Credentials=await identity.login(email,password,uuid());
  const time=session.profile.timeContext,now=new Date(),day=getDayKey(now,time.timezone,time.dayStartHour),civil=getDayKey(now,time.timezone,0);
  other=openTestStore(':memory:',session.accountId,uuid());
  const transport=new HttpSync(origin!,session.accountId,()=>session.accessToken,()=>uuid());
  const independent=async<T>(work:()=>Promise<T>):Promise<T>=>{for(let attempt=1;;attempt++) try {return await work();} catch(error) {if(attempt>=3||failureKind(error)!=='retry') throw error;await pause(retryDelay(attempt,error,Date.now()));}};
  // Access tokens last 15 minutes and the journey is longer: renew before every independent synchronization.
  const syncOther=async()=>{session={...session,...await identity.refresh(session.refreshToken)};await independent(()=>synchronize(other!,transport));};
  const at=()=>new Date().toISOString();
  const seed=(title:string,deadline:Deadline,extra:{priority?:TaskPriority;notes?:string;sortOrder?:number;tagIds?:string[]}={})=>{
   const taskId=uuid();
   other!.enqueue({type:'task.create',taskId,title,notes:extra.notes??null,priority:extra.priority??'none',parentId:null,tagIds:extra.tagIds??[],reminderEnabled:true,sortOrder:extra.sortOrder??0,createdAt:at(),...deadline},uuid(),at());
   return taskId;
  };
  const view=()=>other!.presentation(day,civil);
  const titles=(key:string)=>view().tasks.groups.find(group=>group.key===key)?.tasks.map(task=>task.title)??[];

  // 1. Empty states and the Briefing card (Q205): the card is always present with quick creation.
  await find(pt.todayTasks,true);await find(pt.symbols.firstTask+' '+pt.tasksEmptyTitle,true);capture('01-briefing-card-vazio');
  await tap(pt.tasks);await find(pt.tasksEmptyTitle);capture('02-lista-vazia');await assertTarget(pt.tasks,false);await assertTarget(pt.saveTask);
  await tap(pt.briefing);report('empty_states');

  // 2. REQ-TAR-001 offline: from the Briefing, focus the title (tap 1), type, save (tap 2). Without deadline it goes to "Sem data".
  await offline();await find(pt.taskTitle,true);
  taps=0;await tap(pt.taskTitle);adb('shell','input','text','Pagar%sconta');await tap(pt.saveTask);assert.equal(taps,2,'quick_create_must_take_two_taps');
  await find(pt.tasksNothingDue,true);capture('03-briefing-criada-offline');
  await tap(pt.tasks);await find(pt.groupCount(pt.taskGroups.noDate,1));await find(row('Pagar conta'));await assertTarget(row('Pagar conta'));await assertTarget(pt.editTaskLabel('Pagar conta'));
  // REQ-TAR-004: completing grants 5 XP; with nothing open in Atrasadas/Hoje the list is "Tudo concluído hoje" (Q209).
  await tap(row('Pagar conta'));await find(pt.symbols.allDone+' '+pt.tasksAllDoneTitle);capture('04-tudo-concluido-hoje');
  await tap(pt.briefing);await find(pt.totalXp(5),true);await find(pt.symbols.allDone+' '+pt.tasksAllDoneTitle,true);capture('05-briefing-tudo-concluido');report('offline_create_complete');
  launch();await find(pt.totalXp(5),true);await tap(pt.tasks);await tap(pt.showDoneTasks,true);await find(row('Pagar conta',true));capture('06-concluidas');report('offline_reopened');
  // Uncomplete within 24 h reverts the XP; completing again restores it without a new grant.
  await tap(row('Pagar conta',true));await tap(pt.back);await find(row('Pagar conta'),true);await tap(pt.briefing);await find(pt.totalXp(0),true);
  await tap(pt.tasks);await tap(row('Pagar conta'),true);await tap(pt.briefing);await find(pt.totalXp(5),true);report('offline_uncomplete_redo');
  await online();await syncOther();
  assert.equal(view().tasks.done.find(task=>task.title==='Pagar conta')?.status,'done');assert.equal(other.view(day).totalXp,5);report('offline_converged');

  // 3. Groups (Q223) and order (Q224), seeded by the independent client.
  seed('Atrasada',onDate(civilPlus(civil,-1)));
  // Q224 "with time" fixture: due now + 1 h in the profile zone (UTC, set in onboarding), capped at the end of the civil day.
  // Without 45 min of margin before midnight it could turn overdue mid-run, so only that scenario is skipped.
  assert.equal(time.timezone,'UTC');
  const timedAt=Math.min(Date.now()+3600000,Date.parse(civil+'T23:59:00.000Z')),timed=timedAt-Date.now()>=45*60000;
  if(timed) seed('Com horario',{dueDate:null,dueAt:new Date(timedAt).toISOString()});
  else console.log(JSON.stringify({phase:'timed_order_q224',skipped:true,reason:'less_than_45_minutes_before_civil_midnight'}));
  const todayBase=timed?3:2,todayOrder=[row('Prioridade alta'),...(timed?[row('Com horario')]:[]),row('Sem horario')];
  seed('Sem horario',onDate(civil),{sortOrder:0});seed('Prioridade alta',onDate(civil),{priority:'high'});
  seed('Amanha tarefa',onDate(civilPlus(civil,1)));seed('Semana tarefa',onDate(civilPlus(civil,3)));seed('Distante',onDate(civilPlus(civil,10)));
  // Quick creation uses sortOrder 0, so these start at 1 and "Comprar pao"/"Ligar banco" stay adjacent.
  seed('Comprar pao',noDate,{sortOrder:1});seed('Ligar banco',noDate,{sortOrder:2});seed('Revisão do orçamento',noDate,{sortOrder:3,notes:'Conferir o café'});
  await syncOther();launch();await synced();await tap(pt.tasks);await find(row('Atrasada'));capture('07-lista-grupos-atrasadas');
  const groupLabels=Object.values(pt.taskGroups);
  assert.deepEqual(await scan(label=>groupLabels.some(group=>label.startsWith(group+', '))),[
   pt.groupCount(pt.taskGroups.overdue,1),pt.groupCount(pt.taskGroups.today,todayBase),pt.groupCount(pt.taskGroups.tomorrow,1),
   pt.groupCount(pt.taskGroups.nextDays,1),pt.groupCount(pt.taskGroups.later,1),pt.groupCount(pt.taskGroups.noDate,3)]);
  assert.deepEqual(await scanRows(todayOrder),todayOrder);
  await find(pt.groupCount(pt.taskGroups.later,1),true);capture('08-lista-grupos-mais-tarde');top();report('groups_and_order');

  // 4. REQ-TAR-009: search ignores accents and covers notes.
  await fill(pt.taskSearch,'orcamento');await find(pt.taskSearchCount(1));await find(row('Revisão do orçamento'));capture('09-busca-acento');
  await fill(pt.taskSearch,'cafe');await find(pt.taskSearchCount(1));await find(row('Revisão do orçamento'));
  await fill(pt.taskSearch,'inexistente');await find(pt.taskSearchEmpty);capture('10-busca-vazia');await tap(pt.taskSearchClear);await find(row('Atrasada'));report('search_accent_notes');

  // 5. REQ-TAR-008a: the expression result is shown beside the title, which is kept.
  await fill(pt.taskTitle,'Mercado =10+5');await tap(pt.saveTask);
  await find(pt.taskExpressionLabel(row('Mercado =10+5'),'15'),true);capture('11-expressao');top();report('expression');

  // 6. REQ-TAR-003 / Q207: drag "Ligar banco" above "Comprar pao" (same group, priority and no time); the order persists and syncs.
  const handleA=box(await find(pt.taskReorder('Comprar pao'),true)),handleB=box(await find(pt.taskReorder('Ligar banco'),true));
  await assertTarget(pt.taskReorder('Comprar pao'));
  const x=String(Math.floor((handleB[0]!+handleB[2]!)/2));
  adb('shell','input','swipe',x,String(Math.floor((handleB[1]!+handleB[3]!)/2)),x,String(Math.floor((handleA[1]!+handleA[3]!)/2)),'1200');await pause(800);
  const dragged=[row('Ligar banco'),row('Comprar pao')];
  assert.deepEqual(await scanRows(dragged),dragged);capture('12-arrastar');
  // Wait for the rows: while the list is still empty, scan's top() swipes start on the search field, which takes focus,
  // and the following swipes over the IME type into it ("to to to...").
  launch();await tap(pt.tasks);await find(row('Ligar banco'),true);assert.deepEqual(await scanRows(dragged),dragged);
  await synced();await syncOther();assert.ok(titles('noDate').indexOf('Ligar banco')<titles('noDate').indexOf('Comprar pao'));await tap(pt.tasks);report('drag_persisted_and_synced');

  // 7. REQ-TAR-008: create a tag with colour.
  await tap(pt.manageTags,true);await find(pt.tagsEmpty);capture('13-etiquetas-vazio');
  await fill(pt.tagName,'Casa');await tap(pt.tagColorChoice('Casa',pt.colors.blue,false));await assertTarget(pt.tagColorChoice('Casa',pt.colors.blue,true));await tap(pt.createTag);
  await find(pt.renameTag('Casa'),true);capture('14-etiquetas');await tap(pt.back);report('tag_created');

  // 8. REQ-TAR-002/007: edit, discard confirmation, notes, priority, deadline, tag and subtask.
  await tap(pt.editTaskLabel('Comprar pao'),true);await find(pt.editTask);capture('15-edicao');
  await fill(pt.taskTitle,'Comprar pao integral');await tap(pt.back);await find(pt.discardTitle);capture('16-dialogo-descartar');await tap(pt.keepEditing);
  await fill(pt.taskNotes,'Padaria da esquina');await tap(pt.taskPriorities.medium,true);await tap(pt.deadlineTomorrow,true);await tap(pt.tagChoice('Casa',false),true);
  await fill(pt.subtaskTitle,'Levar sacola');await tap(pt.addSubtask,true);await find(row('Levar sacola'),true);await assertTarget(pt.deleteSubtaskLabel('Levar sacola'));
  capture('17-edicao-subtarefa-etiqueta');await tap(pt.saveTaskChanges,true);
  await find(rowWithProgress('Comprar pao integral',0,1),true);await find(pt.groupCount(pt.taskGroups.tomorrow,2),true);capture('18-lista-progresso');top();
  await tap(pt.filterLabel('Casa',false));await find(rowWithProgress('Comprar pao integral',0,1));assert.ok(absent(row('Atrasada')));await assertTarget(pt.filterLabel('Casa',true),false);capture('19-filtro-etiqueta');
  await tap(pt.filterLabel(pt.filterAll,false));await find(row('Atrasada'));report('edit_tag_subtask');
  // Q203: completing a parent with an open subtask asks first.
  await tap(rowWithProgress('Comprar pao integral',0,1),true);await find(pt.parentTitle);capture('20-dialogo-subtarefas');await tap(pt.completeAll);
  await tap(pt.briefing);await find(pt.totalXp(13),true);await tap(pt.tasks);report('parent_completed_with_subtasks');

  // 9. Q98: delete asks, then 5 s local undo; the second deletion expires and syncs.
  await tap(pt.editTaskLabel('Semana tarefa'),true);await tap(pt.deleteTask,true);await find(pt.deleteTaskTitle);capture('21-dialogo-excluir');await tap(pt.deleteTask);
  await tap(pt.undoDeletionLabel('Semana tarefa'));await find(row('Semana tarefa'),true);top();report('delete_undone');
  await tap(pt.editTaskLabel('Semana tarefa'),true);await tap(pt.deleteTask,true);await find(pt.deleteTaskTitle);await tap(pt.deleteTask);
  // The notice lasts 5 s and a UI dump takes about 2 s here: check its text and measure its undo target in one dump,
  // then capture it (a capture taken before the dump still showed the closing editor).
  const notice=nodes(),undoNode=notice.find(n=>matches(n,pt.undoDeletionLabel('Semana tarefa')));
  assert.ok(notice.some(n=>n.package===pkg&&n.text===pt.taskDeleted('Semana tarefa'))&&undoNode,'deletion_notice_missing');capture('22-desfazer-exclusao');
  {const b=box(undoNode),width=b[2]!-b[0]!,height=b[3]!-b[1]!;targets.push({label:pt.undoDeletionLabel('Semana tarefa'),widthPixels:width,heightPixels:height,density,scale});
   assert.ok(width>=Math.floor(44*density)&&height>=Math.floor(44*density),'native_target_smaller_than_44_'+pt.undoDeletionLabel('Semana tarefa'));}
  await pause(6000);assert.ok(absent(row('Semana tarefa')));assert.ok(absent(pt.taskDeleted('Semana tarefa')));report('delete_expired');

  // 10. REQ-TAR-005: a daily series due today; completing generates tomorrow's successor.
  await fill(pt.taskTitle,'Regar plantas');await tap(pt.saveTask);await tap(pt.editTaskLabel('Regar plantas'),true);
  await tap(pt.deadlineToday,true);await tap(pt.recurrenceKinds.daily,true);await find(pt.recurrenceEnd,true);capture('23-editor-repeticao');await assertTarget(pt.recurrenceKinds.daily);
  await tap(pt.saveTaskChanges,true);await find(pt.groupCount(pt.taskGroups.today,todayBase+1),true);top();
  await tap(row('Regar plantas'),true);await find(pt.groupCount(pt.taskGroups.tomorrow,2),true);await find(row('Regar plantas'),true);capture('24-recorrente-sucessora');
  await tap(pt.briefing);await find(pt.totalXp(18),true);await tap(pt.tasks);report('series_successor');
  // Q106: deleting an occurrence offers "Pular esta" / "Excluir a série"; the series dialog is cancelled.
  await tap(pt.editTaskLabel('Regar plantas'),true);await tap(pt.deleteTask,true);await find(pt.deleteOccurrenceTitle);capture('25-dialogo-ocorrencia');
  await tap(pt.deleteSeries);await find(pt.deleteSeriesTitle);capture('26-dialogo-excluir-serie');await tap(pt.cancel);
  // Q238: "Pular esta" has the same 5 s undo; nothing is queued while the window is open.
  await tap(pt.deleteTask,true);await find(pt.deleteOccurrenceTitle);await tap(pt.skipOccurrence);await tap(pt.undoSkipLabel('Regar plantas'));
  await find(row('Regar plantas'),true);await find(pt.groupCount(pt.taskGroups.tomorrow,2),true);top();report('skip_undone');
  // REQ-TAR-005b: reopening the completed occurrence withdraws the untouched successor; completing again restores it.
  await tap(pt.showDoneTasks,true);await tap(row('Regar plantas',true),true);await tap(pt.back);
  await find(pt.groupCount(pt.taskGroups.tomorrow,1),true);await find(pt.groupCount(pt.taskGroups.today,todayBase+1),true);top();
  await tap(row('Regar plantas'),true);await find(pt.groupCount(pt.taskGroups.tomorrow,2),true);top();report('undo_with_untouched_successor');
  // Q242: "Esta e as próximas" edits the successor; reopening the previous occurrence is then refused.
  await tap(pt.editTaskLabel('Regar plantas'),true);await tap(pt.taskPriorities.high,true);await tap(pt.saveTaskChanges,true);
  await find(pt.scopeTitle);capture('27-dialogo-escopo');await tap(pt.scopeFollowing);await find(row('Regar plantas'),true);top();
  await tap(pt.showDoneTasks,true);await tap(row('Regar plantas',true),true);await find(pt.undoSuccessorInUse,true);await find(row('Regar plantas',true),true);capture('28-desfazer-recusado');
  await tap(pt.back);report('undo_refused_after_split');
  await synced();await syncOther();
  const regar=view().taskDetails.tasks.filter(task=>task.title==='Regar plantas');
  assert.deepEqual(regar.map(task=>task.status).sort(),['done','todo']);assert.equal(regar.find(task=>task.status==='todo')?.priority,'high');
  const comprar=view().taskDetails.tasks.find(task=>task.title==='Comprar pao integral');
  assert.equal(comprar?.status,'done');assert.equal(comprar?.notes,'Padaria da esquina');assert.equal(comprar?.priority,'medium');
  assert.deepEqual(comprar?.tagIds,[view().taskDetails.tags.find(tag=>tag.name==='Casa')?.tagId]);
  assert.equal(view().taskDetails.tasks.find(task=>task.title==='Levar sacola')?.status,'done');
  assert.ok(!view().taskDetails.tasks.some(task=>task.title==='Semana tarefa'));
  assert.equal(other.view(day).totalXp,18);report('edits_series_converged');

  // 11. Offline completion of the series occurrence, restart and convergence with the independent client.
  await offline();await tap(pt.tasks);await tap(row('Atrasada'),true);launch();await tap(pt.tasks);await tap(pt.showDoneTasks,true);await find(row('Atrasada',true),true);await tap(pt.back);
  await online();await syncOther();assert.equal(view().taskDetails.tasks.find(task=>task.title==='Atrasada')?.status,'done');assert.equal(other.view(day).totalXp,23);report('offline_restart_converged');

  // 12. "> 20 atrasadas" and Q235: with a tag filter the batch reschedules only the visible overdue tasks.
  const lote=uuid();other.enqueue({type:'tag.create',tagId:lote,name:'Lote',colorToken:null},uuid(),at());
  seed('Fora do lote',onDate(civilPlus(civil,-2)));
  for(let index=1;index<=21;index++) seed('Lote '+String(index).padStart(2,'0'),onDate(civilPlus(civil,-2)),{tagIds:[lote],sortOrder:index});
  await syncOther();launch();await synced();await tap(pt.tasks);
  await find(pt.manyOverdueTitle(22));capture('29-muitas-atrasadas');await find(pt.rescheduleOverdue,true);top();
  await tap(pt.filterLabel('Lote',false));await find(pt.rescheduleFiltered(21),true);capture('30-lote-filtrado');await tap(pt.rescheduleFiltered(21),true);
  await find(pt.groupCount(pt.taskGroups.today,21),true);top();await tap(pt.filterLabel(pt.filterAll,false));await find(pt.groupCount(pt.taskGroups.overdue,1),true);top();
  await synced();await syncOther();
  const rescheduled=view().taskDetails.tasks.filter(task=>task.tagIds.includes(lote));
  assert.equal(rescheduled.length,21);assert.ok(rescheduled.every(task=>task.dueDate===civil));
  assert.equal(view().taskDetails.tasks.find(task=>task.title==='Fora do lote')?.dueDate,civilPlus(civil,-2));report('batch_respects_filter');

  // 13. Accessibility spot checks at 200% text and the dark mode screenshots of spec/11.
  adb('shell','settings','put','system','font_scale','2.0');scale='200%';launch();await tap(pt.tasks);await find(row('Fora do lote'),true);capture('31-lista-texto-200');
  await assertTarget(pt.tasks,false);await assertTarget(pt.saveTask);await assertTarget(row('Fora do lote'));await assertTarget(pt.editTaskLabel('Fora do lote'));
  await assertTarget(pt.taskReorder('Fora do lote'));await assertTarget(pt.filterLabel(pt.filterAll,true));await assertTarget(pt.showDoneTasks);
  // The previous targets scroll down to the footer; find only scrolls further down, so return to the overdue group first.
  top();await tap(pt.editTaskLabel('Fora do lote'),true);await find(pt.editTask);capture('32-edicao-texto-200');await assertTarget(pt.back,false);await assertTarget(pt.taskPriorities.high);await assertTarget(pt.deadlineTomorrow);
  // Back sits at the top of the editor, scrolled away by the last targets.
  await assertTarget(pt.saveTaskChanges);await assertTarget(pt.deleteTask);top();await tap(pt.back);report('targets_200');
  adb('shell','settings','put','system','font_scale','1.0');scale='100%';adb('shell','cmd','uimode','night','yes');adb('wait-for-device');launch();
  await tap(pt.tasks);await find(row('Fora do lote'),true);top();capture('33-lista-escuro');await tap(pt.briefing);await find(pt.todayTasks,true);capture('34-briefing-card-escuro');
  adb('shell','cmd','uimode','night','no');adb('wait-for-device');launch();await find(pt.todayTasks,true);capture('35-briefing-card-claro');report('dark_and_light');
  if(process.env.RITMO_JOURNEY_EVIDENCE) writeFileSync(join(resolve(process.env.RITMO_JOURNEY_EVIDENCE),'native-targets.json'),JSON.stringify({minimumLogicalUnits:44,pixelRounding:'floor',measurements:targets,passed:true},null,2)+'\n');
  report('tasks_verified');succeeded=true;
 } catch(error) {console.error(error instanceof Error?error.message:'native_tasks_journey_failed');try {capture('debug-failure');const folder=resolve('../.scratch/runtime/ritmo-app');mkdirSync(folder,{recursive:true});writeFileSync(join(folder,'failure-ui.json'),JSON.stringify(nodes().filter(n=>n.package===pkg),null,2));} catch { /* Preserve the original failure if the device is disconnected. */ }throw error;} finally {
  other?.close();const cleanupErrors:unknown[]=[];
  const cleanup=[()=>adb('wait-for-device'),()=>adb('shell','am','force-stop',pkg),disconnect,restore,()=>adb('shell','settings','put','system','font_scale',font),()=>adb('shell','cmd','uimode','night',night),()=>adb('shell','rm','-f','/sdcard/ritmo-journey.xml')];
  for(const work of cleanup) try {work();} catch(error) {cleanupErrors.push(error);}
  if(cleanupErrors.length) {if(succeeded) throw new AggregateError(cleanupErrors,'native_cleanup_failed');console.error('native_cleanup_incomplete');}
 }
});
