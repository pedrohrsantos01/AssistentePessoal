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
// Issue 04 of habitos-ampliados: visible Android acceptance of binary habits every N days against the disposable API of
// RuntimeTests. Opt-in like the other product journeys: it only runs with RITMO_ANDROID_JOURNEY_SERIAL. Screenshots go to
// RITMO_JOURNEY_EVIDENCE.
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

test('visible Android interval habits: form validation, offline creation, due marking, offline rule proposal, restart, sync and rest day',
 {skip:!serial,timeout:1200000},async()=>{
 assert.ok(origin&&/^http:\/\/127[.]0[.]0[.]1:[0-9]+$/.test(origin));assert.match(serial!,/^emulator-[0-9]+$/);assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');
 assert.equal(adb('reverse','--list').includes(devicePort),false,'reserved test port already owned');
 const density=Number(adb('shell','wm','density').match(/(?:Override|Physical) density: ([0-9]+)/g)!.at(-1)!.split(':').pop()!.trim())/160;
 const targets:{label:string;widthPixels:number;heightPixels:number;density:number}[]=[];
 const assertTarget=async(label:string)=>{const minimum=Math.floor(44*density),b=box(await find(label,true,minimum)),width=b[2]!-b[0]!,height=b[3]!-b[1]!;
  targets.push({label,widthPixels:width,heightPixels:height,density});assert.ok(width>=minimum&&height>=minimum,'native_target_below_44dp_'+label);};
 const wifi=adb('shell','settings','get','global','wifi_on'),data=adb('shell','settings','get','global','mobile_data'),font=adb('shell','settings','get','system','font_scale');
 assert.equal(wifi,'1');const email=randomUUID()+'@example.test',password='intervals-fixture-password';
 let succeeded=false,reversed=false,other:ReturnType<typeof openTestStore>|undefined;
 const connect=()=>{adb('reverse',devicePort,'tcp:'+new URL(origin!).port);reversed=true;};
 const disconnect=()=>{if(reversed){adb('reverse','--remove',devicePort);reversed=false;}};
 const restore=()=>{adb('shell','svc','wifi',wifi==='1'?'enable':'disable');adb('shell','svc','data',data==='1'?'enable':'disable');};
 const offline=async()=>{disconnect();adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');await tap(pt.briefing);await find(pt.offline,true);};
 const online=async()=>{connect();restore();await tap(pt.briefing);await find(pt.synced,true,0,90000);};
 const identity=new HttpIdentity(origin!);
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
  const time=session.profile.timeContext,day=getDayKey(new Date(),time.timezone,time.dayStartHour),tomorrow=dayPlus(day,1),yesterday=dayPlus(day,-1);
  assert.equal(time.timezone,'UTC');
  // Every step reads the same logical day; a turn mid-run would move due days and the effective rule day.
  const minutesToTurn=(Date.parse(dayPlus(day,1)+'T00:00:00Z')+time.dayStartHour*3600000-Date.now())/60000;
  assert.ok(minutesToTurn>=20,'journey_must_not_start_within_20_minutes_of_the_logical_day_turn');
  other=openTestStore(':memory:',session.accountId,uuid());
  const transport=new HttpSync(origin!,session.accountId,()=>session.accessToken,()=>uuid());
  const syncOther=async()=>{session={...session,...await identity.refresh(session.refreshToken)};await synchronize(other!,transport);};
  const every=(days:number)=>pt.habitIntervalCadence(days);

  // 1. REQ-HAB-002 / Q277 offline: the form accepts only whole days from 2 to 365.
  await offline();await tap(pt.habits);await tap(pt.newHabit,true);await fill(pt.habitName,'Nadar');
  await tap(pt.habitScheduleInterval,true);await assertTarget(pt.habitScheduleInterval);
  for(const invalid of ['1','366']) {
   await fill(pt.habitIntervalDays,invalid);await find(pt.invalidHabitSchedule('interval'),true);
   assert.equal((await find(pt.createHabit,true)).enabled,'false','interval_outside_range_must_disable_create');
  }
  capture('01-intervalo-fora-da-faixa');
  await fill(pt.habitIntervalDays,'3');assert.ok(absent(pt.invalidHabitSchedule('interval')));await assertTarget(pt.habitIntervalDays);
  capture('02-intervalo-valido');await tap(pt.createHabit,true);
  await find(every(3),true);capture('03-gestao-a-cada-3-dias');report('offline_create_interval');

  // 2. The first occurrence is the effective day: today is due and marking grants 10 XP offline.
  await tap(pt.briefing);await tap(pt.habitLabel('Nadar',false),true);await find(pt.habitLabel('Nadar',true),true);await find(pt.totalXp(10),true);
  capture('04-briefing-dia-devido-marcado');report('offline_due_mark');

  // 3. Offline schedule edit: the proposal survives a restart before any acceptance.
  await tap(pt.habits);await tap(pt.editLabel('Nadar'),true);await find(pt.habitScheduleCurrent(every(3)),true);
  assert.equal((await find(pt.habitIntervalDays,true)).text,'3');
  await fill(pt.habitIntervalDays,'2');await tap(pt.saveHabit,true);await find(pt.habitSchedulePending(every(2),true),true);
  capture('05-proposta-offline');
  launch();await find(pt.habitLabel('Nadar',true),true);await tap(pt.habits);await find(pt.habitSchedulePending(every(2),true),true);report('offline_proposal_restart');

  // 4. Sync: the rule takes effect on the next logical day and another client converges.
  await online();await tap(pt.habits);await find(pt.habitScheduleScheduled(every(2),tomorrow),true,0,90000);capture('06-nova-frequencia-agendada');
  await syncOther();
  const synced=other.presentation(day);
  // Server-side milestones may add XP on top of the 10 XP fulfilment; the rest day must not add any.
  assert.equal(synced.habits[0]?.done,true);assert.ok(synced.todayXp>=10);const syncedXp=synced.todayXp;
  assert.deepEqual(synced.managementHabits[0]?.nextSchedule?.schedule,{scheduleKind:'interval',intervalDays:2});
  assert.equal(synced.managementHabits[0]?.nextSchedule?.effectiveDayKey,tomorrow);report('sync_converged');

  // 5. Rest day (Q278): a habit anchored yesterday every 3 days is out of today's Briefing; a record still counts as activity without XP.
  const restId=uuid(),context={timezone:time.timezone,dayStartHour:time.dayStartHour};
  other.enqueue({type:'habit.create',habitId:restId,title:'Ler',habitType:'binary',scheduleKind:'interval',intervalDays:3,startDayKey:yesterday,
   timeContext:context,iconKey:null,colorToken:null,sortOrder:1,reminderTimes:[]},uuid(),yesterday+'T12:00:00Z');
  await syncOther();launch();await tap(pt.briefing);await find(pt.synced,true,0,90000);await find(pt.habitLabel('Nadar',true),true);
  assert.ok(absent(pt.habitLabel('Ler',false)),'rest_day_habit_must_stay_out_of_briefing');
  await tap(pt.habits);await find(pt.editLabel('Ler'),true);capture('07-folga-fora-do-briefing');
  other.enqueue({type:'habit.mark',habitId:restId,dayKey:day,timeContext:context,observedUndoIds:[]},uuid(),new Date().toISOString());
  await syncOther();
  assert.equal(other.presentation(day).todayXp,syncedXp,'rest_day_record_must_not_grant_xp');assert.equal(other.presentation(day).streaks.registeredToday,true);
  launch();await tap(pt.briefing);await find(pt.synced,true,0,90000);await find(pt.totalXp(syncedXp),true);capture('08-folga-registrada-sem-xp');report('rest_day_activity');
  console.log(JSON.stringify({phase:'targets',targets}));
  succeeded=true;
 } finally {
  disconnect();restore();adb('shell','settings','put','system','font_scale',font==='null'?'1.0':font);
  other?.close();
  // A failed capture must not hide the original failure.
  if(!succeeded) try {capture('falha');} catch(error) {console.log(JSON.stringify({phase:'failure_capture',error:String(error)}));}
 }
});
