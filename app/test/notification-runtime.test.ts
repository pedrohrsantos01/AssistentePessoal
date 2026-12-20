import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import SQLite from 'better-sqlite3';
import {drizzle} from 'drizzle-orm/better-sqlite3';
import {migrate} from 'drizzle-orm/better-sqlite3/migrator';
import {SqliteNotificationPreferences} from '../src/core/notifications/storage.ts';
import {NotificationRuntime,type NotificationDevice,type NotificationPreferences,type NotificationSchedule,type NotificationSnapshot,type NotificationTarget,type StoredNotification} from '../src/core/notifications/runtime.ts';
import {openTestStore} from './support/store.ts';

function deferred<T>() {
  let resolve!:(value:T)=>void;
  const promise=new Promise<T>(complete=>{resolve=complete;});
  return {promise,resolve};
}

function fixture() {
  let permission:Awaited<ReturnType<NotificationDevice['permission']>>={status:'denied',canAskAgain:true};
  let promptHandled=false,deniedNoticeShown=false,requested=0;
  const preferences:NotificationPreferences={
    state:()=>({promptHandled,deniedNoticeShown}),
    setPromptHandled(){promptHandled=true;},
    setDeniedNoticeShown(){deniedNoticeShown=true;},
  };
  const native:NotificationDevice={
    supported:true,async permission(){return permission;},
    async requestPermission(){assert.equal(promptHandled,true);requested++;return {status:'denied',canAskAgain:true};},
    async openSettings(){},async pending(){return [];},async presented(){return [];},
    async schedule(){return 'notification-1';},async cancel(){},async dismiss(){},subscribeTap(){return ()=>{};},
  };
  const entries=new Map<string,StoredNotification>();
  const schedule:NotificationSchedule={entries:()=>[...entries.values()],
    record(entry){entries.set(entry.notificationId,entry);},remove(id){entries.delete(id);}};
  const snapshot:NotificationSnapshot={accountId:'account-a',schedule,
    plan:{profile:{timezone:'America/Sao_Paulo',dayStartHour:4},now:new Date('2026-11-25T12:00:00Z'),tasks:[],habits:[],completions:[]}};
  return {native,preferences,snapshot,requests:()=>requested,
    setPermission(value:typeof permission){permission=value;}};
}

test('only saving the first reminder offers permission and the native request follows confirmation',async()=>{
  const {native,preferences,snapshot,requests}=fixture();
  const runtime=new NotificationRuntime(native,()=>preferences);
  try {
    await runtime.update(snapshot);
    await runtime.refreshPermission();
    assert.equal(runtime.state().prompt,false);
    assert.equal(requests(),0);

    const offer=runtime.offerPermission();
    assert.equal(runtime.state().prompt,true);
    await offer;
    assert.equal(requests(),0);

    await runtime.resolvePrompt(true);
    assert.equal(requests(),1);
    assert.equal(runtime.state().deniedNotice,true);
    runtime.dismissDeniedNotice();
    await runtime.offerPermission();
    assert.equal(runtime.state().prompt,false);
    assert.equal(runtime.state().deniedNotice,false);

    const reopened=new NotificationRuntime(native,()=>preferences);
    try {
      await reopened.update(snapshot);
      await reopened.offerPermission();
      assert.equal(reopened.state().prompt,false);
      assert.equal(reopened.state().deniedNotice,false);
      assert.equal(requests(),1);
    } finally {reopened.close();}
  } finally {runtime.close();}
});

test('editing the streak time after its scheduled instant does not send another alert after reopening',async()=>{
  const {native,preferences,snapshot,setPermission}=fixture();
  setPermission({status:'granted',canAskAgain:true});
  const pending=new Map<string,{notificationId:string;accountId:string}>();
  let scheduled=0;
  native.pending=async()=>[...pending.values()];
  native.cancel=async id=>{pending.delete(id);};
  native.schedule=async accountId=>{
    const notificationId=String(++scheduled);pending.set(notificationId,{notificationId,accountId});return notificationId;
  };
  const plan=(now:string,time:string,atRisk=true)=>({...snapshot,plan:{...snapshot.plan,now:new Date(now),streakReminder:{time,atRisk}}});
  const first=new NotificationRuntime(native,()=>preferences);
  try {
    await first.update(plan('2026-11-25T12:00:00Z','18:00'));
    assert.equal(scheduled,1);
    await first.update(plan('2026-11-25T13:00:00Z','19:00'));
    assert.deepEqual([...pending.keys()],['2']);
  } finally {first.close();}
  pending.clear(); // Android already delivered it and the user dismissed it from the tray.
  const reopened=new NotificationRuntime(native,()=>preferences);
  try {
    await reopened.update(plan('2026-11-25T22:30:00Z','20:00'));
    assert.equal(scheduled,2);
    await reopened.update(plan('2026-11-26T12:00:00Z','20:00'));
    assert.deepEqual([...pending.keys()],['3']);
    await reopened.update(plan('2026-11-26T13:00:00Z','20:00',false));
    assert.deepEqual([...pending.keys()],[]);
  } finally {reopened.close();}
});

test('the morning briefing is rescheduled when its headline changes and a later time never brings a second one that day',async()=>{
  const {native,preferences,snapshot,setPermission}=fixture();
  setPermission({status:'granted',canAskAgain:true});
  const pending=new Map<string,{notificationId:string;accountId:string}>(),scheduled:string[]=[];
  native.pending=async()=>[...pending.values()];
  native.cancel=async id=>{pending.delete(id);};
  native.schedule=async(accountId,item)=>{
    const notificationId=String(scheduled.push(item.key));pending.set(notificationId,{notificationId,accountId});return notificationId;
  };
  const habits=[{habitId:'h1',startDayKey:'2026-01-01'},{habitId:'h2',startDayKey:'2026-01-01'}];
  // 25/11/2026 09:00 in São Paulo; the briefing at 10:00.
  const plan=(now:string,time:string,completions:{habitId:string;dayKey:string}[]=[])=>({...snapshot,plan:{...snapshot.plan,now:new Date(now),
    briefing:{time,habits,completions}}});
  const runtime=new NotificationRuntime(native,()=>preferences);
  try {
    await runtime.update(plan('2026-11-25T12:00:00Z','10:00'));
    assert.deepEqual(scheduled,['briefing:2026-11-25']);
    await runtime.update(plan('2026-11-25T12:05:00Z','10:00',[{habitId:'h1',dayKey:'2026-11-25'}]));
    assert.deepEqual(scheduled,['briefing:2026-11-25','briefing:2026-11-25'],'the text is calculated again (§7 item 9)');
    assert.equal(pending.size,1);
    pending.clear(); // Android delivered it at 10:00.
    await runtime.update(plan('2026-11-25T13:30:00Z','11:00'));
    assert.deepEqual(scheduled.at(-1),'briefing:2026-11-26','one per day: the new time waits for tomorrow');
    assert.deepEqual([...pending.keys()],[String(scheduled.length)]);
  } finally {runtime.close();}
});

test('a repeatedly reconciled schedule removes orphans, respects edits and cleans up on logout',async()=>{
  const {native,preferences,snapshot,setPermission}=fixture();
  setPermission({status:'granted',canAskAgain:true});
  const pending=new Map([['foreign',{notificationId:'foreign',accountId:'old-account'}]]);
  const presented=[{notificationId:'older-presentation',accountId:'old-account'}];
  const cancelled:string[]=[],dismissed:string[]=[];
  let scheduled=0;
  native.pending=async()=>[...pending.values()];
  native.presented=async()=>presented.filter(entry=>!dismissed.includes(entry.notificationId));
  native.schedule=async(accountId,item,timezone)=>{
    assert.equal(item.at,'2026-11-26T12:00:00.000Z');
    assert.equal(timezone,'America/Sao_Paulo');
    const notificationId='schedule-'+(++scheduled);
    pending.set(notificationId,{notificationId,accountId});return notificationId;
  };
  native.cancel=async id=>{cancelled.push(id);pending.delete(id);};
  native.dismiss=async id=>{dismissed.push(id);};
  const task={taskId:'task-1',title:'Levar livro',status:'todo' as const,priority:'none' as const,parentId:null,
    reminderEnabled:true,dueDate:'2026-11-26',dueAt:null,deletedAt:null};
  const withTask=()=>({...snapshot,plan:{...snapshot.plan,tasks:[task]}});
  const runtime=new NotificationRuntime(native,()=>preferences);
  try {
    await runtime.update(withTask());
    await runtime.update(withTask());
    assert.deepEqual(cancelled,['foreign']);
    assert.deepEqual(dismissed,['older-presentation']);
    assert.equal(scheduled,1);
    const old=snapshot.schedule.entries()[0]!;
    assert.equal(old.notificationId,'schedule-1');

    // Reconstruct from the projection after loss of the installation's map.
    snapshot.schedule.remove(old.notificationId);
    await runtime.update(withTask());
    assert.deepEqual([...pending.keys()],['schedule-2']);
    assert.deepEqual(cancelled,['foreign','schedule-1']);

    task.title='Devolver livro';
    await runtime.update(withTask());
    const changed=snapshot.schedule.entries()[0]?.notification;
    assert.ok(changed?.kind==='task');
    assert.equal(changed.title,'Devolver livro');
    assert.deepEqual([...pending.keys()],['schedule-3']);

    presented.push({notificationId:'active-presentation',accountId:snapshot.accountId});
    await runtime.update(null);
    assert.deepEqual([...pending.keys()],[]);
    assert.deepEqual(dismissed,['older-presentation','active-presentation']);
  } finally {runtime.close();}
});

test('a schedule that completes during account switching is cancelled before the next account is reconciled',async()=>{
  const {native,preferences,snapshot,setPermission}=fixture();
  setPermission({status:'granted',canAskAgain:true});
  const calls:string[]=[];
  const started=deferred<void>(),finish=deferred<string>();
  native.schedule=async accountId=>{calls.push('schedule:'+accountId);started.resolve();return finish.promise;};
  native.cancel=async id=>{calls.push('cancel:'+id);};
  const withTask={...snapshot,plan:{...snapshot.plan,tasks:[{taskId:'task-a',title:'Da conta A',status:'todo' as const,
    priority:'none' as const,parentId:null,reminderEnabled:true,dueDate:'2026-11-26',dueAt:null,deletedAt:null}]}};
  const runtime=new NotificationRuntime(native,()=>preferences);
  try {
    const updating=runtime.update(withTask);
    await started.promise;
    const switched=runtime.update({...snapshot,accountId:'account-b'});
    finish.resolve('late-android-id');
    await Promise.all([updating,switched]);
    assert.deepEqual(calls,['schedule:account-a','cancel:late-android-id']);
    assert.deepEqual(snapshot.schedule.entries(),[]);
  } finally {runtime.close();}
});

test('logout cancels pending reminders even when the Android tray cannot be read',async()=>{
  const {native,preferences,snapshot}=fixture();
  const pending=[{notificationId:'old',accountId:snapshot.accountId}];
  native.pending=async()=>pending;
  native.presented=async()=>{throw new Error('tray_unavailable');};
  native.cancel=async id=>{assert.equal(id,'old');pending.length=0;};
  const runtime=new NotificationRuntime(native,()=>preferences);
  try {
    await runtime.update(snapshot);
    await runtime.update(null);
    assert.deepEqual(pending,[]);
  } finally {runtime.close();}
});

test('a failed permission read keeps the granted state and the valid native reminder',async()=>{
  const {native,preferences,snapshot,setPermission}=fixture();
  const pending:{notificationId:string;accountId:string}[]=[];
  setPermission({status:'granted',canAskAgain:true});
  native.pending=async()=>pending;
  native.schedule=async accountId=>{pending.push({notificationId:'planned',accountId});return 'planned';};
  native.cancel=async()=>{pending.length=0;};
  snapshot.plan.tasks=[{taskId:'task-a',title:'Levar livro',status:'todo',priority:'none',parentId:null,
    reminderEnabled:true,dueDate:'2026-11-26',dueAt:null,deletedAt:null}];
  const runtime=new NotificationRuntime(native,()=>preferences);
  try {
    await runtime.update(snapshot);
    native.permission=async()=>{throw new Error('permission_read_failed');};
    await runtime.refreshPermission();
    await runtime.update(snapshot);
    assert.equal(runtime.state().permission,'granted');
    assert.deepEqual(pending,[{notificationId:'planned',accountId:snapshot.accountId}]);
  } finally {runtime.close();}
});

test('the Android map survives reopening for its account and permission state survives account changes',()=>{
  const directory=mkdtempSync(join(tmpdir(),'ritmo-notifications-'));
  const openAccount=(accountId:string)=>openTestStore(join(directory,accountId+'.sqlite'),accountId,'device-1');
  const openInstallation=()=>{
    const sqlite=new SQLite(join(directory,'installation.sqlite'));
    const db=drizzle(sqlite);
    const migrationsFolder=fileURLToPath(new URL('../drizzle-control',import.meta.url));
    migrate(db,{migrationsFolder});
    return {preferences:new SqliteNotificationPreferences(db),close:()=>sqlite.close()};
  };
  const entry:StoredNotification={notificationId:'android-id',accountId:'account-a',timezone:'America/Sao_Paulo',
    notification:{kind:'habit',key:'habit:habit-a:2026-11-26:09:00',at:'2026-11-26T12:00:00.000Z',channel:'habits',
      habitId:'habit-a',dayKey:'2026-11-26',title:'Caminhar',quickAction:true}};
  try {
    const original=openAccount('account-a');
    const installation=openInstallation();
    try {
      assert.deepEqual(installation.preferences.state(),{promptHandled:false,deniedNoticeShown:false});
      installation.preferences.setPromptHandled();
      installation.preferences.setDeniedNoticeShown();
      original.notificationSchedule.record(entry);
    } finally {installation.close();original.close();}

    const restored=openAccount('account-a'),second=openAccount('account-b');
    const retainedInstallation=openInstallation();
    try {
      assert.deepEqual(restored.notificationSchedule.entries(),[entry]);
      assert.deepEqual(second.notificationSchedule.entries(),[]);
      assert.throws(()=>second.notificationSchedule.record(entry),/notification_account_mismatch/);
      second.notificationSchedule.remove(entry.notificationId);
      assert.deepEqual(restored.notificationSchedule.entries(),[entry]);
      assert.deepEqual(retainedInstallation.preferences.state(),{promptHandled:true,deniedNoticeShown:true});
    } finally {retainedInstallation.close();second.close();restored.close();}
  } finally {rmSync(directory,{recursive:true,force:true});}
});

test('a tap on cold start waits for its account and a subscriber, and stale taps are discarded',async()=>{
  const {native,preferences,snapshot}=fixture();
  const target={accountId:'account-a',kind:'task' as const,taskId:'task-a'};
  let tap:((incoming:NotificationTarget)=>void)|undefined;
  native.subscribeTap=listener=>{tap=listener;listener(target);return ()=>{tap=undefined;};};
  const runtime=new NotificationRuntime(native,()=>preferences);
  const seen:NotificationTarget[]=[];
  try {
    await runtime.update(snapshot);
    runtime.subscribeTap(item=>seen.push(item));
    assert.deepEqual(seen,[target]);
    await runtime.update({...snapshot,accountId:'account-b'});
    tap?.(target);
    assert.deepEqual(seen,[target]);
    const b={accountId:'account-b',kind:'briefing' as const};
    tap?.(b);
    assert.deepEqual(seen,[target,b]);
  } finally {runtime.close();}
});
