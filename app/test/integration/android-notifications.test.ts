import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {HttpIdentity} from '../../src/core/identity/http-identity.ts';
import {HttpSync,synchronize} from '../../src/core/sync/synchronize.ts';
import {getDayKey} from '../../src/features/gamification/domain/day-key.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {parseReaderHierarchy,type ReaderNode} from '../support/reader-hierarchy.ts';
import {openTestStore} from '../support/store.ts';

const serial=process.env.RITMO_ANDROID_JOURNEY_SERIAL,origin=process.env.RITMO_TEST_API;
const pkg='dev.ritmo.notificationsjourney',devicePort='tcp:18766';
const adbBin=process.env.RITMO_ADB??'adb';
const adb=(...args:string[])=>execFileSync(adbBin,['-s',serial!,...args],{windowsHide:true,encoding:'utf8',timeout:30000}).trim();
const pause=(ms:number)=>new Promise<void>(done=>setTimeout(done,ms));
const uuid=()=>{const value=randomUUID();return value.slice(0,14)+'7'+value.slice(15);};
const phase=(name:string)=>console.log(JSON.stringify({phase:name,passed:true}));
const hierarchyPath='/sdcard/ritmo-notifications-journey.xml';

function nodes() {
  adb('shell','uiautomator','dump',hierarchyPath);
  return parseReaderHierarchy(adb('shell','cat',hierarchyPath)).nodes;
}
const bounds=(node:ReaderNode)=>node.bounds?.match(/-?\d+/g)?.map(Number);
const hasLabel=(node:ReaderNode,label:string)=>node.text===label||node['content-desc']===label||node['content-desc']===pt.syncPillLabel(label);
const visible=(node:ReaderNode)=>{
  const b=bounds(node);
  return Boolean(b&&b.length===4&&b[0]!<b[2]!&&b[1]!<b[3]!);
};
function tapNode(node:ReaderNode) {
  const b=bounds(node);assert.ok(b&&visible(node),'target has no visible bounds');
  adb('shell','input','tap',String(Math.floor((b[0]!+b[2]!)/2)),String(Math.floor((b[1]!+b[3]!)/2)));
}
async function waitForNode(predicate:(node:ReaderNode)=>boolean,name:string,scroll=false,timeout=45000,prefer?:(node:ReaderNode)=>boolean) {
  const deadline=Date.now()+timeout;
  let swipes=0;
  while(Date.now()<deadline) {
    const all=nodes(),node=(prefer&&all.find(item=>visible(item)&&prefer(item)))||all.find(item=>visible(item)&&predicate(item));
    if(node) return node;
    const pane=all.find(item=>item.package===pkg&&item.scrollable==='true'&&visible(item));
    if(scroll&&pane&&swipes++<8) {
      const b=bounds(pane)!,x=String(Math.floor((b[0]!+b[2]!)/2)),height=b[3]!-b[1]!;
      adb('shell','input','swipe',x,String(b[1]!+Math.floor(height*0.8)),x,String(b[1]!+Math.floor(height*0.3)),'400');
    }
    await pause(300);
  }
  throw new Error('native_ui_missing_'+name);
}
// Accessible names first: a visible caption may share the text of the control it labels ("E-mail", "Senha").
const find=(label:string,scroll=false)=>waitForNode(node=>node.package===pkg&&hasLabel(node,label),label,scroll,45000,
  node=>node.package===pkg&&(node['content-desc']===label||node['content-desc']===pt.syncPillLabel(label)));
async function tap(label:string,scroll=false) {tapNode(await find(label,scroll));await pause(250);}
async function fill(label:string,contents:string,clear=false) {
  const input=await find(label,true);
  tapNode(input);
  if(clear&&input.text) {
    adb('shell','input','keyevent','KEYCODE_MOVE_END',...Array.from(input.text,()=>'KEYCODE_DEL'));
  }
  adb('shell','input','text',contents.replace(/ /g,'%s'));
  adb('shell','input','keyevent','KEYCODE_BACK');
  await pause(250);
}
function capture(name:string) {
  const directory=process.env.RITMO_JOURNEY_EVIDENCE;
  if(!directory) return;
  const folder=resolve(directory);mkdirSync(folder,{recursive:true});
  writeFileSync(join(folder,name+'.png'),execFileSync(adbBin,['-s',serial!,'exec-out','screencap','-p'],{windowsHide:true,timeout:30000}));
}
function start() {adb('shell','am','start','-W','-n',pkg+'/.MainActivity');}
function deviceTime() {return Number(adb('shell','date','+%s'))*1000;}
async function openDelivered(title:string) {
  const deadline=Date.now()+240000;
  while(!adb('shell','cmd','notification','list').includes('|'+pkg+'|')) {
    assert.ok(Date.now()<deadline,'android_reminder_not_delivered_'+title);
    await pause(1500);
  }
  adb('shell','cmd','statusbar','expand-notifications');
  return waitForNode(node=>node.package==='com.android.systemui'&&hasLabel(node,title),title);
}

test('visible Android reminders preserve a denied save, open the task and brief, and synchronize one offline habit completion',
  {skip:!serial,timeout:1200000},async()=>{
  assert.ok(origin&&/^http:\/\/127[.]0[.]0[.]1:[0-9]+$/.test(origin));
  assert.match(serial!,/^emulator-[0-9]+$/);
  assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');
  assert.match(adb('shell','pm','path',pkg),/^package:/);
  assert.equal(adb('reverse','--list').includes(devicePort),false,'reserved test port already owned');

  const wifi=adb('shell','settings','get','global','wifi_on'),mobile=adb('shell','settings','get','global','mobile_data');
  const restore=()=>{adb('shell','svc','wifi',wifi==='1'?'enable':'disable');adb('shell','svc','data',mobile==='1'?'enable':'disable');};
  let reversed=false;
  const connect=()=>{adb('reverse',devicePort,'tcp:'+new URL(origin).port);reversed=true;};
  const disconnect=()=>{if(reversed){adb('reverse','--remove',devicePort);reversed=false;}};
  const email=randomUUID()+'@example.test',password='notifications-fixture-password';
  const identity=new HttpIdentity(origin);
  let other:ReturnType<typeof openTestStore>|undefined;
  try {
    connect();
    await identity.register(email,password,'Pedro',uuid());
    start();
    const initial=await waitForNode(node=>node.package===pkg&&(hasLabel(node,pt.register)||hasLabel(node,pt.settings)),
      'fresh_notification_journey');
    assert.ok(hasLabel(initial,pt.register),'use -FreshTestInstall for the disposable notification journey');
    await tap(pt.hasAccount);await fill(pt.email,email);await fill(pt.password,password);await tap(pt.login,true);
    await find(pt.onboarding);await fill(pt.timezone,'UTC',true);await tap(pt.continue,true);await find(pt.firstHabit);
    await tap(pt.skip,true);await find(pt.synced,true);
    assert.ok(!nodes().some(node=>hasLabel(node,pt.notificationPermissionPrompt)),'asked_permission_in_onboarding');

    // A first local save offers the explainer before Android can ask. Android denial keeps the task.
    const retained='Lembrete preservado';
    await fill(pt.taskTitle,retained);await tap(pt.saveTask,true);
    await tap(pt.tasks);await tap(pt.editTaskLabel(retained),true);
    await tap(pt.deadlineTomorrow,true);await find(pt.taskReminder);capture('01-toggle-lembrete');
    await tap(pt.saveTaskChanges,true);await find(pt.notificationPermissionPrompt);capture('02-explicacao-permissao');
    await tap(pt.allowNotifications);
    const deny=await waitForNode(node=>Boolean(node['resource-id']?.endsWith(':id/permission_deny_button')),'android_permission_deny');
    tapNode(deny);
    await find(pt.notificationPermissionDenied,true);capture('03-aviso-permissao-negada');
    await tap(pt.dismissNotificationNotice,true);await tap(pt.editTaskLabel(retained),true);
    await tap(pt.taskReminder,true);await tap(pt.saveTaskChanges,true);
    await find(pt.editTaskLabel(retained),true);
    assert.ok(!nodes().some(node=>hasLabel(node,pt.notificationPermissionPrompt)),'permission_requested_twice');
    await tap(pt.settings);await find(pt.notificationPermissionStates.denied,true);capture('04-ajustes-notificacoes');
    // The emulator plays the user's Settings grant. Foreground refresh discovers it without another prompt.
    adb('shell','pm','grant',pkg,'android.permission.POST_NOTIFICATIONS');
    adb('shell','input','keyevent','KEYCODE_HOME');start();
    await find(pt.notificationPermissionStates.granted,true);
    phase('permission_and_toggle');

    let session=await identity.login(email,password,uuid());
    other=openTestStore(':memory:',session.accountId,uuid());
    const otherStore=other;
    const transport=new HttpSync(origin,session.accountId,()=>session.accessToken,uuid);
    const syncOther=async()=>{session={...session,...await identity.refresh(session.refreshToken)};await synchronize(otherStore,transport);};
    await tap(pt.briefing);await find(pt.synced,true);await syncOther();
    const now=new Date(deviceTime());
    const day=()=>getDayKey(new Date(deviceTime()),session.profile.timeContext.timezone,session.profile.timeContext.dayStartHour);
    const first=otherStore.presentation(day()).taskDetails.tasks.find(task=>task.title===retained);
    assert.ok(first?.dueDate&&first.reminderEnabled===false);

    const timed='Notificar tarefa em teste',taskId=uuid();
    otherStore.enqueue({type:'task.create',taskId,title:timed,notes:null,priority:'none',parentId:null,tagIds:[],reminderEnabled:true,sortOrder:0,
      createdAt:now.toISOString(),dueDate:null,dueAt:new Date(now.getTime()+90000).toISOString()},uuid(),now.toISOString());
    await syncOther();
    adb('shell','input','keyevent','KEYCODE_HOME');start();
    await tap(pt.tasks);await find(pt.editTaskLabel(timed),true);
    adb('shell','input','keyevent','KEYCODE_HOME');
    const taskNotice=await openDelivered(timed);capture('05-bandeja-tarefa');tapNode(taskNotice);
    await find(pt.editTask);await find(pt.taskReminder,true);capture('06-edicao-pela-notificacao');
    phase('task_reminder_delivery_and_tap');

    await tap(pt.back,true);await tap(pt.briefing);
    const habit='Caminhar em teste';
    const time=new Date(Math.ceil((deviceTime()+90000)/60000)*60000).toISOString().slice(11,16);
    await tap(pt.firstHabitCreate,true);await fill(pt.habitName,habit);
    await tap(pt.addHabitReminder,true);await fill(pt.habitReminderLabel(0),time);capture('07-horario-habito');
    await tap(pt.createHabit,true);await find(pt.synced,true);await syncOther();
    const storedHabit=otherStore.presentation(day()).managementHabits.find(item=>item.title===habit);
    assert.deepEqual(storedHabit?.reminderTimes,[time]);

    disconnect();adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');
    await find(pt.offline,true);await tap(pt.tasks);await find(pt.editTaskLabel(timed),true);
    adb('shell','input','keyevent','KEYCODE_HOME');
    const habitNotice=await openDelivered(habit);capture('08-bandeja-habito');
    tapNode(habitNotice);
    await tap(pt.habitLabel(habit,false),true);
    await find(pt.totalXp(10),true);capture('09-cumprimento-offline');
    restore();connect();await find(pt.synced,true);await syncOther();
    assert.equal(otherStore.view(day()).habits.find(item=>item.habitId===storedHabit?.habitId)?.done,true);
    assert.equal(otherStore.view(day()).totalXp,40);
    phase('habit_reminder_briefing_and_offline_convergence');
  } catch(error) {capture('falha-notificacoes');throw error;}
  finally {
    other?.close();
    try {restore();} finally {disconnect();}
    adb('shell','rm','-f',hierarchyPath);
  }
});
