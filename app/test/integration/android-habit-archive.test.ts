import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {HttpIdentity} from '../../src/core/identity/http-identity.ts';
import type {Credentials} from '../../src/core/identity/types.ts';
import {HttpSync,synchronize} from '../../src/core/sync/synchronize.ts';
import {openTestStore} from '../support/store.ts';
import {getDayKey} from '../../src/features/gamification/domain/day-key.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
// Issue 07 of habitos-ampliados: visible Android acceptance of archiving and reactivating a habit against the disposable
// API of RuntimeTests. Opt-in: it only runs with RITMO_ANDROID_JOURNEY_SERIAL and a fresh dev.ritmo.journeytest install.
// Screenshots go to RITMO_JOURNEY_EVIDENCE.
const uuid=()=>{const value=randomUUID();return value.slice(0,14)+'7'+value.slice(15);};
const serial=process.env.RITMO_ANDROID_JOURNEY_SERIAL,origin=process.env.RITMO_TEST_API,pkg='dev.ritmo.journeytest',devicePort='tcp:18766';
const adb=(...args:string[])=>execFileSync(process.env.RITMO_ADB??'adb',['-s',serial!,...args],{encoding:'utf8',windowsHide:true,timeout:30000}).trim();
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
// UIAutomator serializes supplementary Unicode as decimal XML entities.
const decode=(s:string)=>s.replace(/&#(?:x([0-9a-f]+)|([0-9]+));/gi,(_match,hex:string|undefined,decimal:string|undefined)=>String.fromCodePoint(Number.parseInt(hex??decimal!,hex?16:10)))
 .replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
type UiNode=Record<string,string|undefined>;
function nodes():UiNode[] {
 adb('shell','uiautomator','dump','/sdcard/ritmo-journey.xml');
 return [...adb('shell','cat','/sdcard/ritmo-journey.xml').matchAll(/<node\s+([^>]+)>?/g)].map(match=>Object.fromEntries([...match[1]!.matchAll(/([\w-]+)=(?:"([^"]*)"|'([^']*)')/g)].map(pair=>[pair[1]!,decode(pair[2]??pair[3]!)])));
}
const described=(n:UiNode,label:string)=>n.package===pkg&&(n['content-desc']===label||n['content-desc']===pt.syncPillLabel(label));
const matches=(n:UiNode,label:string)=>described(n,label)||(n.package===pkg&&n.text===label);
const box=(n:UiNode)=>n.bounds!.match(/-?\d+/g)!.map(Number);
async function find(label:string,scroll=false,minPixels=0,timeout=45000) {
 const deadline=Date.now()+timeout;let swipes=0;
 while(Date.now()<deadline) {
  // Accessible names first: a visible caption may share the text of the control it labels.
  const list=nodes(),node=list.find(n=>described(n,label))??list.find(n=>matches(n,label));
  if(node) {const b=box(node);if(b[2]!>b[0]!&&b[3]!>b[1]!&&b[2]!-b[0]!>=minPixels&&b[3]!-b[1]!>=minPixels) return node;}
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
async function tap(label:string,scroll=false) {
 const b=box(await find(label,scroll));
 adb('shell','input','tap',String(Math.floor((b[0]!+b[2]!)/2)),String(Math.floor((b[1]!+b[3]!)/2)));await pause(250);
}
async function fill(label:string,value:string) {
 for(let attempt=1;;attempt++) {
  const current=await find(label,true);await tap(label);
  adb('shell','input','keyevent','KEYCODE_MOVE_END');
  const length=Array.from(current.text??'').length;
  if(length) adb('shell','input','keyevent',...Array.from({length},()=>'KEYCODE_DEL'));
  // Only ASCII without shell metacharacters: `adb shell input text` cannot type accents.
  adb('shell','input','text',value.replace(/ /g,'%s'));await pause(250);
  // The emulator may drop a keystroke under load; a masked field can only be checked by length.
  const typed=await find(label,true),masked=typed.password==='true';
  const ok=masked?Array.from(typed.text??'').length===Array.from(value).length:typed.text===value;
  if(ok||attempt>=3) {assert.ok(ok,'native_text_not_typed_'+label);break;}
 }
 // BACK only dismisses a visible keyboard; without one it would leave the current screen.
 if(/mInputShown=true/.test(adb('shell','dumpsys input_method | grep mInputShown || true'))) adb('shell','input','keyevent','KEYCODE_BACK');
 await pause(250);
}
function launch() {adb('shell','am','force-stop',pkg);adb('shell','am','start','-W','-n',pkg+'/.MainActivity');}
function report(phase:string) {console.log(JSON.stringify({phase,passed:true}));}
function capture(name:string) {
 if(!process.env.RITMO_JOURNEY_EVIDENCE) return;
 const folder=resolve(process.env.RITMO_JOURNEY_EVIDENCE);mkdirSync(folder,{recursive:true});
 writeFileSync(join(folder,name+'.png'),execFileSync(process.env.RITMO_ADB??'adb',['-s',serial!,'exec-out','screencap','-p'],{windowsHide:true,timeout:30000,maxBuffer:64*1024*1024}));
}
const dayPlus=(day:string,days:number)=>new Date(Date.parse(day+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);

// Day cells carry a formatted date; match them by the state that ends their accessible name.
async function findWhere(predicate:(n:UiNode)=>boolean,name:string,timeout=45000) {
 const deadline=Date.now()+timeout;
 while(Date.now()<deadline) {const node=nodes().find(n=>n.package===pkg&&predicate(n));if(node) return node;await pause(300);}
 throw new Error('native_ui_missing_'+name);
}
const dayCell=(suffix:string)=>(n:UiNode)=>Boolean(n['content-desc']?.endsWith(', '+suffix)&&n.clickable==='true');

const absent=(label:string)=>!nodes().some(n=>matches(n,label));

test('visible Android archiving: local undo, offline archive, restart, read-only history, sync and reactivation with a new title',
 {skip:!serial,timeout:1200000},async()=>{
 assert.ok(origin&&/^http:\/\/127[.]0[.]0[.]1:[0-9]+$/.test(origin));assert.match(serial!,/^emulator-[0-9]+$/);assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');
 assert.equal(adb('reverse','--list').includes(devicePort),false,'reserved test port already owned');
 const wifi=adb('shell','settings','get','global','wifi_on'),data=adb('shell','settings','get','global','mobile_data'),font=adb('shell','settings','get','system','font_scale');
 assert.equal(wifi,'1');const email=randomUUID()+'@example.test',password='archive-fixture-password';
 let succeeded=false,reversed=false,other:ReturnType<typeof openTestStore>|undefined;
 const connect=()=>{adb('reverse',devicePort,'tcp:'+new URL(origin!).port);reversed=true;};
 const disconnect=()=>{if(reversed){adb('reverse','--remove',devicePort);reversed=false;}};
 const restore=()=>{adb('shell','svc','wifi',wifi==='1'?'enable':'disable');adb('shell','svc','data',data==='1'?'enable':'disable');};
 const offline=async()=>{disconnect();adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');await tap(pt.briefing);await find(pt.offline,true);};
 const online=async()=>{connect();restore();await tap(pt.briefing);await find(pt.synced,true,0,90000);};
 const identity=new HttpIdentity(origin!);
 try {
  adb('wait-for-device');adb('shell','settings','put','system','font_scale','1.0');connect();
  const probe=adb('shell','(printf "GET /api/v1/ HTTP/1.0\\r\\n\\r\\n"; sleep 3) | toybox nc 127.0.0.1 18766 | head -1');
  console.log(JSON.stringify({phase:'device_api_probe',response:probe}));
  assert.match(probe,/^HTTP\/1\.[01] [0-9]{3}/,'device_cannot_reach_api');
  await identity.register(email,password,'Pedro',uuid());launch();
  await find(pt.register);await tap(pt.hasAccount);await fill(pt.email,email);await fill(pt.password,password);await tap(pt.login,true);
  await find(pt.onboarding);await fill(pt.timezone,'UTC');await tap(pt.continue,true);await find(pt.firstHabit);await tap(pt.skip,true);await find(pt.emptyTitle,true);await find(pt.synced,true);
  let session:Credentials=await identity.login(email,password,uuid());
  const time=session.profile.timeContext,day=getDayKey(new Date(),time.timezone,time.dayStartHour);
  assert.equal(time.timezone,'UTC');
  const minutesToTurn=(Date.parse(dayPlus(day,1)+'T00:00:00Z')+time.dayStartHour*3600000-Date.now())/60000;
  assert.ok(minutesToTurn>=20,'journey_must_not_start_within_20_minutes_of_the_logical_day_turn');
  other=openTestStore(':memory:',session.accountId,uuid());
  const transport=new HttpSync(origin!,session.accountId,()=>session.accessToken,()=>uuid());
  const syncOther=async()=>{session={...session,...await identity.refresh(session.refreshToken)};await synchronize(other!,transport);};
  const context={timezone:time.timezone,dayStartHour:time.dayStartHour},lerId=uuid(),start=dayPlus(day,-3);

  // Seed: 'Ler' daily since three days ago, done on each of them.
  other.enqueue({type:'habit.create',habitId:lerId,title:'Ler',habitType:'binary',scheduleKind:'daily',startDayKey:start,
   timeContext:context,iconKey:null,colorToken:null,sortOrder:0,reminderTimes:[]},uuid(),start+'T12:00:00Z');
  for(const offset of [-3,-2,-1]) other.enqueue({type:'habit.mark',habitId:lerId,dayKey:dayPlus(day,offset),timeContext:context,observedUndoIds:[]},uuid(),new Date().toISOString());
  await syncOther();launch();await find(pt.synced,true,0,90000);await find(pt.habitLabel('Ler',false),true);

  // 1. Q300: archiving needs no confirmation and offers a local Desfazer.
  await tap(pt.habits);await tap(pt.editLabel('Ler'),true);await tap(pt.archiveHabit,true);
  // The undo lives 5 s: tap the node already found, without another hierarchy dump.
  const undo=box(await find(pt.undoArchiveLabel('Ler'),true));capture('01-arquivado-com-desfazer');
  adb('shell','input','tap',String(Math.floor((undo[0]!+undo[2]!)/2)),String(Math.floor((undo[1]!+undo[3]!)/2)));
  await find(pt.editLabel('Ler'),true);assert.ok(absent(pt.archivedHabitLabel('Ler')),'undo must keep the habit active');report('local_undo');

  // 2. Offline archive: it leaves the Briefing, survives a restart and keeps the history read-only.
  await offline();await tap(pt.habits);await tap(pt.editLabel('Ler'),true);await tap(pt.archiveHabit,true);
  await find(pt.archivedHabitLabel('Ler'),true);await pause(6500);
  launch();await find(pt.emptyTitle,true);assert.ok(absent(pt.habitLabel('Ler',false)),'archived habit must leave the Briefing');
  await tap(pt.habits);await tap(pt.archivedHabitLabel('Ler'),true);await find(pt.habitArchivedNotice,true);
  assert.equal((await findWhere(dayCell(pt.dayStates.done),'done day')).enabled,'false','archived history is read-only');
  await find(pt.streakCount(3,'days'),true);capture('02-historico-arquivado');report('offline_archive_restart');

  // 3. Sync: the other client converges; the title is free for a new active habit (Q134).
  await online();await syncOther();
  assert.equal(other.presentation(day).managementHabits.find(habit=>habit.habitId===lerId)?.archived,true);
  other.enqueue({type:'habit.create',habitId:uuid(),title:'Ler',habitType:'binary',scheduleKind:'daily',startDayKey:day,
   timeContext:context,iconKey:null,colorToken:null,sortOrder:1,reminderTimes:[]},uuid(),new Date().toISOString());
  await syncOther();launch();await find(pt.synced,true,0,90000);report('sync_converged');

  // 4. Q298/Q301: reactivating with the title in use asks for another and starts a new series.
  await tap(pt.habits);await tap(pt.archivedHabitLabel('Ler'),true);await tap(pt.reactivateHabit,true);
  await find(pt.reactivationTitleTaken,true);capture('03-titulo-em-uso');
  await fill(pt.habitName,'Ler livros');await tap(pt.reactivateWithTitle,true);
  await tap(pt.habits);await find(pt.editLabel('Ler livros'),true);
  // The sync pill lives on the Briefing.
  await tap(pt.briefing);await find(pt.synced,true,0,90000);await syncOther();await tap(pt.habits);
  const reactivated=other.presentation(day).managementHabits.find(habit=>habit.habitId===lerId);
  assert.equal(reactivated?.archived,undefined);assert.equal(reactivated?.title,'Ler livros');assert.equal(reactivated?.seriesStartDayKey,day);
  await tap(pt.historyLabel('Ler livros'),true);await find(pt.streakCount(0,'days'),true);await find(pt.streakCount(3,'days'),true);
  capture('04-reativado-nova-serie');report('reactivated_new_series');
  succeeded=true;
 } finally {
  disconnect();restore();adb('shell','settings','put','system','font_scale',font==='null'?'1.0':font);
  other?.close();
  if(!succeeded) try {capture('falha');} catch(error) {console.log(JSON.stringify({phase:'failure_capture',error:String(error)}));}
 }
});
