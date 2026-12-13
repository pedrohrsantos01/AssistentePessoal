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
// Issue 03 of habitos-ampliados: visible Android acceptance of binary habits on fixed weekdays against the disposable API of
// RuntimeTests. Opt-in like the other product journeys: it only runs with RITMO_ANDROID_JOURNEY_SERIAL. Screenshots go to
// RITMO_JOURNEY_EVIDENCE. The accessibility tree read here is what TalkBack announces: full day names and checked state.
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

const weekdayKeys=['MO','TU','WE','TH','FR','SA','SU'] as const;

test('visible Android fixed-weekday habits: at least one day, accessible day names, offline creation, replaceable proposal, restart, sync and day off',
 {skip:!serial,timeout:1200000},async()=>{
 assert.ok(origin&&/^http:\/\/127[.]0[.]0[.]1:[0-9]+$/.test(origin));assert.match(serial!,/^emulator-[0-9]+$/);assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');
 assert.equal(adb('reverse','--list').includes(devicePort),false,'reserved test port already owned');
 const density=Number(adb('shell','wm','density').match(/(?:Override|Physical) density: ([0-9]+)/g)!.at(-1)!.split(':').pop()!.trim())/160;
 const targets:{label:string;widthPixels:number;heightPixels:number;density:number}[]=[];
 const assertTarget=async(label:string)=>{const minimum=Math.floor(44*density),b=box(await find(label,true,minimum)),width=b[2]!-b[0]!,height=b[3]!-b[1]!;
  targets.push({label,widthPixels:width,heightPixels:height,density});assert.ok(width>=minimum&&height>=minimum,'native_target_below_44dp_'+label);};
 const wifi=adb('shell','settings','get','global','wifi_on'),data=adb('shell','settings','get','global','mobile_data'),font=adb('shell','settings','get','system','font_scale');
 assert.equal(wifi,'1');const email=randomUUID()+'@example.test',password='weekdays-fixture-password';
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
  const time=session.profile.timeContext,day=getDayKey(new Date(),time.timezone,time.dayStartHour),tomorrow=dayPlus(day,1);
  assert.equal(time.timezone,'UTC');
  // Every step reads the same logical day; a turn mid-run would move due days and the effective rule day.
  const minutesToTurn=(Date.parse(dayPlus(day,1)+'T00:00:00Z')+time.dayStartHour*3600000-Date.now())/60000;
  assert.ok(minutesToTurn>=20,'journey_must_not_start_within_20_minutes_of_the_logical_day_turn');
  other=openTestStore(':memory:',session.accountId,uuid());
  const transport=new HttpSync(origin!,session.accountId,()=>session.accessToken,()=>uuid());
  const syncOther=async()=>{session={...session,...await identity.refresh(session.refreshToken)};await synchronize(other!,transport);};
  // ISO weekdays (Monday = 1) relative to today's logical day.
  const today=new Date(day+'T00:00:00Z').getUTCDay()||7,iso=(offset:number)=>(today-1+offset)%7+1;
  const key=(weekday:number)=>weekdayKeys[weekday-1]!,name=(weekday:number)=>pt.weekdayNames[key(weekday)];
  const caption=(days:number[])=>[...days].sort((a,b)=>a-b).map(weekday=>pt.weekdayShort[key(weekday)]).join(' · ');
  const dayBox=async(weekday:number)=>{
   const node=await find(name(weekday),true);
   // TalkBack reads the full day name and the checkbox state from this node.
   assert.equal(node.checkable,'true','weekday_must_be_checkable_'+key(weekday));return node;
  };

  // 1. REQ-HAB-002 offline: fixed days need at least one day; every day is a named, checkable target.
  await offline();await tap(pt.habits);await tap(pt.newHabit,true);await fill(pt.habitName,'Caminhar');
  await tap(pt.habitScheduleWeekdays,true);await assertTarget(pt.habitScheduleWeekdays);
  await find(pt.invalidHabitSchedule('weekdays'),true);
  assert.equal((await find(pt.createHabit,true)).enabled,'false','weekdays_without_day_must_disable_create');
  for(let weekday=1;weekday<=7;weekday++) assert.equal((await dayBox(weekday)).checked,'false');
  await assertTarget(name(today));capture('01-dias-fixos-sem-dia');
  const initialDays=[today,iso(2)];
  for(const weekday of initialDays) {await tap(name(weekday),true);assert.equal((await dayBox(weekday)).checked,'true');}
  assert.ok(absent(pt.invalidHabitSchedule('weekdays')));capture('02-dias-fixos-selecionados');await tap(pt.createHabit,true);
  await find(caption(initialDays),true);capture('03-gestao-dias-fixos');report('offline_create_weekdays');

  // 2. Today is a chosen day: the Briefing shows the habit and marking grants 10 XP offline.
  await tap(pt.briefing);await tap(pt.habitLabel('Caminhar',false),true);await find(pt.habitLabel('Caminhar',true),true);await find(pt.totalXp(10),true);
  capture('04-briefing-dia-escolhido-marcado');report('offline_due_mark');

  // 3. Offline edit: a proposal can be replaced on the device before its first dispatch and survives a restart.
  const firstProposal=[today,iso(4)],finalProposal=[today,iso(5)];
  await tap(pt.habits);await tap(pt.editLabel('Caminhar'),true);await find(pt.habitScheduleCurrent(caption(initialDays)),true);
  await tap(name(iso(2)),true);await tap(name(iso(4)),true);await tap(pt.saveHabit,true);await find(pt.habitSchedulePending(caption(firstProposal),true),true);
  await tap(pt.editLabel('Caminhar'),true);await tap(name(iso(4)),true);await tap(name(iso(5)),true);await tap(pt.saveHabit,true);
  await find(pt.habitSchedulePending(caption(finalProposal),true),true);
  assert.ok(absent(pt.habitSchedulePending(caption(firstProposal),true)),'replaced_proposal_must_not_remain');capture('05-proposta-substituida-offline');
  launch();await find(pt.habitLabel('Caminhar',true),true);await tap(pt.habits);await find(pt.habitSchedulePending(caption(finalProposal),true),true);report('offline_replaced_proposal_restart');

  // 4. Sync: only the replacement is accepted, effective on the next logical day, and another client converges.
  await online();await tap(pt.habits);await find(pt.habitScheduleScheduled(caption(finalProposal),tomorrow),true,0,90000);capture('06-nova-frequencia-agendada');
  await syncOther();
  const synced=other.presentation(day),caminhar=synced.managementHabits.find(habit=>habit.title==='Caminhar');
  // Server-side milestones may add XP on top of the 10 XP fulfilment; the day off must not add any.
  assert.equal(synced.habits[0]?.done,true);assert.ok(synced.todayXp>=10);const syncedXp=synced.todayXp;
  assert.deepEqual(caminhar?.schedule,{scheduleKind:'weekdays',weekdays:[...initialDays].sort((a,b)=>a-b)});
  assert.deepEqual(caminhar?.nextSchedule?.schedule,{scheduleKind:'weekdays',weekdays:[...finalProposal].sort((a,b)=>a-b)});
  assert.equal(caminhar?.nextSchedule?.effectiveDayKey,tomorrow);report('sync_converged');

  // 5. Day off: a habit only on tomorrow's weekday is out of today's Briefing; a record still counts as activity without XP.
  const offId=uuid(),context={timezone:time.timezone,dayStartHour:time.dayStartHour},at=new Date().toISOString();
  other.enqueue({type:'habit.create',habitId:offId,title:'Alongar',habitType:'binary',scheduleKind:'weekdays',weekdays:[iso(1)],startDayKey:day,
   timeContext:context,iconKey:null,colorToken:null,sortOrder:1,reminderTimes:[]},uuid(),at);
  await syncOther();launch();await tap(pt.briefing);await find(pt.synced,true,0,90000);await find(pt.habitLabel('Caminhar',true),true);
  assert.ok(absent(pt.habitLabel('Alongar',false)),'day_off_habit_must_stay_out_of_briefing');
  await tap(pt.habits);await find(pt.editLabel('Alongar'),true);await find(caption([iso(1)]),true);capture('07-folga-fora-do-briefing');
  other.enqueue({type:'habit.mark',habitId:offId,dayKey:day,timeContext:context,observedUndoIds:[]},uuid(),new Date().toISOString());
  await syncOther();
  assert.equal(other.presentation(day).todayXp,syncedXp,'day_off_record_must_not_grant_xp');assert.equal(other.presentation(day).streaks.registeredToday,true);
  launch();await tap(pt.briefing);await find(pt.synced,true,0,90000);await find(pt.totalXp(syncedXp),true);capture('08-folga-registrada-sem-xp');report('day_off_activity');
  console.log(JSON.stringify({phase:'targets',targets}));
  succeeded=true;
 } finally {
  disconnect();restore();adb('shell','settings','put','system','font_scale',font==='null'?'1.0':font);
  other?.close();
  // A failed capture must not hide the original failure.
  if(!succeeded) try {capture('falha');} catch(error) {console.log(JSON.stringify({phase:'failure_capture',error:String(error)}));}
 }
});
