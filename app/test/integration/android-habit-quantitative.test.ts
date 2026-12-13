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
// Issue 11 of habitos-ampliados: visible Android acceptance of quantitative daily habits (issues 01 and 02) against the
// disposable API of RuntimeTests. Opt-in: it only runs with RITMO_ANDROID_JOURNEY_SERIAL and a fresh dev.ritmo.journeytest
// install. Screenshots go to RITMO_JOURNEY_EVIDENCE.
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
const absent=(label:string)=>!nodes().some(n=>matches(n,label));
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


test('visible Android quantitative habits: offline creation, contributions to the target, revert, restart, sync, offline target edit and convergence',
 {skip:!serial,timeout:1200000},async()=>{
 assert.ok(origin&&/^http:\/\/127[.]0[.]0[.]1:[0-9]+$/.test(origin));assert.match(serial!,/^emulator-[0-9]+$/);assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');
 assert.equal(adb('reverse','--list').includes(devicePort),false,'reserved test port already owned');
 const density=Number(adb('shell','wm','density').match(/(?:Override|Physical) density: ([0-9]+)/g)!.at(-1)!.split(':').pop()!.trim())/160;
 const targets:{label:string;widthPixels:number;heightPixels:number;density:number}[]=[];
 const assertTarget=async(label:string)=>{const minimum=Math.floor(44*density),b=box(await find(label,true,minimum)),width=b[2]!-b[0]!,height=b[3]!-b[1]!;
  targets.push({label,widthPixels:width,heightPixels:height,density});assert.ok(width>=minimum&&height>=minimum,'native_target_below_44dp_'+label);};
 const wifi=adb('shell','settings','get','global','wifi_on'),data=adb('shell','settings','get','global','mobile_data'),font=adb('shell','settings','get','system','font_scale');
 assert.equal(wifi,'1');const email=randomUUID()+'@example.test',password='quantitative-fixture-password';
 let succeeded=false,reversed=false,other:ReturnType<typeof openTestStore>|undefined;
 const connect=()=>{adb('reverse',devicePort,'tcp:'+new URL(origin!).port);reversed=true;};
 const disconnect=()=>{if(reversed){adb('reverse','--remove',devicePort);reversed=false;}};
 const restore=()=>{adb('shell','svc','wifi',wifi==='1'?'enable':'disable');adb('shell','svc','data',data==='1'?'enable':'disable');};
 const offline=async()=>{disconnect();adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');await tap(pt.briefing);await find(pt.offline,true);};
 const online=async()=>{connect();restore();await tap(pt.briefing);await find(pt.synced,true,0,90000);};
 const identity=new HttpIdentity(origin!);
 // The Briefing row carries the progress in its accessible name; amounts use the app's three-decimal form.
 const row=(amount:string,target='2.000')=>pt.habitQuantityLabel('Agua',pt.habitQuantityProgress(amount,target,'L'));
 try {
  adb('wait-for-device');adb('shell','settings','put','system','font_scale','1.0');connect();
  // The device must reach the disposable API through adb reverse (API in WSL, emulator on Windows).
  const probe=adb('shell','(printf "GET /api/v1/ HTTP/1.0\\r\\n\\r\\n"; sleep 3) | toybox nc 127.0.0.1 18766 | head -1');
  console.log(JSON.stringify({phase:'device_api_probe',response:probe}));
  assert.match(probe,/^HTTP\/1\.[01] [0-9]{3}/,'device_cannot_reach_api');
  await identity.register(email,password,'Pedro',uuid());launch();
  // Previous synthetic runs may retain a session; leave it through the same public UI.
  let initial=nodes();const entryDeadline=Date.now()+45000;
  while(!initial.some(n=>[pt.settings,pt.register,pt.onboarding,pt.firstHabit].some(label=>matches(n,label)))&&Date.now()<entryDeadline) {await pause(300);initial=nodes();}
  if(initial.some(n=>n.text===pt.onboarding||n.text===pt.firstHabit)) {await tap(pt.logout,true);await tap(pt.logout);}
  else if(initial.some(n=>n['content-desc']===pt.settings)) {await tap(pt.settings);await tap(pt.logout,true);await tap(pt.logout);}
  await find(pt.register);await tap(pt.hasAccount);await fill(pt.email,email);await fill(pt.password,password);await tap(pt.login,true);
  await find(pt.onboarding);await fill(pt.timezone,'UTC');await tap(pt.continue,true);await find(pt.firstHabit);await tap(pt.skip,true);await find(pt.emptyTitle,true);await find(pt.synced,true);
  let session:Credentials=await identity.login(email,password,uuid());
  const time=session.profile.timeContext,day=getDayKey(new Date(),time.timezone,time.dayStartHour),tomorrow=dayPlus(day,1);
  assert.equal(time.timezone,'UTC');
  // Every step reads the same logical day; a turn mid-run would apply the new target before the journey checks it.
  const minutesToTurn=(Date.parse(dayPlus(day,1)+'T00:00:00Z')+time.dayStartHour*3600000-Date.now())/60000;
  assert.ok(minutesToTurn>=20,'journey_must_not_start_within_20_minutes_of_the_logical_day_turn');
  other=openTestStore(':memory:',session.accountId,uuid());
  const transport=new HttpSync(origin!,session.accountId,()=>session.accessToken,()=>uuid());
  const syncOther=async()=>{session={...session,...await identity.refresh(session.refreshToken)};await synchronize(other!,transport);};

  // 1. REQ-HAB-001/005 offline: the form needs a target and a unit before it creates a quantitative habit.
  await offline();await tap(pt.habits);await tap(pt.newHabit,true);await fill(pt.habitName,'Agua');
  await tap(pt.quantitativeHabit,true);await assertTarget(pt.quantitativeHabit);
  assert.equal((await find(pt.createHabit,true)).enabled,'false','quantitative_without_target_must_disable_create');
  await fill(pt.habitTarget,'2');await fill(pt.habitUnit,'L');await assertTarget(pt.habitTarget);await assertTarget(pt.habitUnit);
  capture('01-formulario-quantitativo');await tap(pt.createHabit,true);
  await find(pt.quantitativeManagementCaption,true);capture('02-gestao-quantidade');report('offline_create_quantitative');

  // 2. Independent entries add up: comma input, then the last value; crossing the target grants 10 XP offline.
  await tap(pt.briefing);await assertTarget(row('0.000'));await tap(row('0.000'),true);
  await fill(pt.habitRegisteredValue,'1,5');await assertTarget(pt.saveHabitContribution);capture('03-folha-de-registro');
  await tap(pt.saveHabitContribution,true);await find(row('1.500'),true);await find(pt.totalXp(0),true);
  await tap(row('1.500'),true);await assertTarget(pt.useLastHabitValue('1.500','L'));await tap(pt.useLastHabitValue('1.500','L'),true);
  assert.equal((await find(pt.habitRegisteredValue,true)).text,'1,5');await tap(pt.saveHabitContribution,true);
  await find(row('3.000'),true);await find(pt.habitTargetReached,true);await find(pt.totalXp(10),true);
  capture('04-meta-atingida');report('offline_entries_reach_target');

  // 3. Reverting the first entry drops below the target and withdraws the XP; a dot entry crosses it again.
  await tap(row('3.000'),true);await find(pt.habitEntriesToday,true);
  await assertTarget(pt.undoHabitContribution(0,'1.500','L'));await tap(pt.undoHabitContribution(0,'1.500','L'),true);
  await find(pt.undoHabitContribution(0,'1.500','L'),true);assert.ok(absent(pt.undoHabitContribution(1,'1.500','L')),'only the chosen entry is reverted');
  capture('05-registro-desfeito');await tap(pt.close,true);
  await find(row('1.500'),true);await find(pt.totalXp(0),true);
  await tap(row('1.500'),true);await fill(pt.habitRegisteredValue,'0.5');await tap(pt.saveHabitContribution,true);
  await find(row('2.000'),true);await find(pt.totalXp(10),true);report('offline_revert_and_recross');

  // 4. The offline queue survives a restart, then the server and another client converge on 2 L and 10 XP.
  launch();await find(row('2.000'),true);await find(pt.totalXp(10),true);capture('06-reinicio-offline');report('offline_restart');
  await online();await find(row('2.000'),true);await syncOther();
  let synced=other.presentation(day).habits[0];
  assert.equal(synced?.quantitative?.amount,'2.000');assert.equal(synced?.quantitative?.target,'2.000');assert.equal(synced?.quantitative?.unit,'L');
  assert.equal(synced?.done,true);assert.equal(synced?.quantitative?.contributions.length,2);
  // Server-side milestones may add XP on top of the 10 XP of the target; the restored grant keeps its value.
  assert.ok(other.presentation(day).todayXp>=10);report('sync_converged');

  // 5. REQ-HAB-007b offline: a target proposal keeps the current target, a second edit replaces it, and it survives a restart.
  await offline();await tap(pt.habits);await tap(pt.editLabel('Agua'),true);await find(pt.habitTargetCurrent('2.000','L'),true);
  await fill(pt.habitTarget,'3');await tap(pt.saveHabit,true);await find(pt.habitTargetPending('3.000','L',true),true);
  await tap(pt.editLabel('Agua'),true);await find(pt.habitTargetHelp,true);await fill(pt.habitTarget,'4');await tap(pt.saveHabit,true);
  await find(pt.habitTargetPending('4.000','L',true),true);assert.ok(absent(pt.habitTargetPending('3.000','L',true)),'the new edit replaces the proposal');
  capture('07-meta-proposta-offline');
  launch();await find(row('2.000'),true);await tap(pt.habits);await find(pt.habitTargetPending('4.000','L',true),true);report('offline_target_proposal_restart');

  // 6. Sync: the target takes effect on the next logical day after acceptance; today keeps 2 L and the other client agrees.
  await online();await find(row('2.000'),true);await tap(pt.habits);
  await find(pt.habitTargetScheduled('4.000','L',tomorrow),true,0,90000);capture('08-meta-agendada');
  await tap(pt.editLabel('Agua'),true);await find(pt.habitTargetCurrent('2.000','L'),true);await find(pt.habitTargetScheduled('4.000','L',tomorrow),true);
  capture('09-edicao-com-vigencia');await tap(pt.briefing);await find(row('2.000'),true);
  await syncOther();synced=other.presentation(day).habits[0];
  assert.equal(synced?.quantitative?.target,'2.000');
  assert.deepEqual(synced?.quantitative?.nextTarget,{targetAmount:'4.000',effectiveDayKey:tomorrow});report('target_scheduled_next_day');

  // 7. An entry from the other client reaches the device.
  const habitId=synced!.habitId,context={timezone:time.timezone,dayStartHour:time.dayStartHour};
  other.enqueue({type:'habit.addContribution',habitId,contributionId:uuid(),dayKey:day,amount:'1.000',timeContext:context},uuid(),new Date().toISOString());
  await syncOther();launch();await tap(pt.briefing);await find(pt.synced,true,0,90000);await find(row('3.000'),true,0,90000);
  capture('10-registro-do-outro-aparelho');report('other_client_entry');
  console.log(JSON.stringify({phase:'targets',targets}));
  succeeded=true;
 } finally {
  disconnect();restore();adb('shell','settings','put','system','font_scale',font==='null'?'1.0':font);
  other?.close();
  // A failed capture must not hide the original failure.
  if(!succeeded) try {capture('falha');} catch(error) {console.log(JSON.stringify({phase:'failure_capture',error:String(error)}));}
 }
});
