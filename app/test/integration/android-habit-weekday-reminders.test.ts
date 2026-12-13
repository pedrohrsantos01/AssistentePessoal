import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {HttpIdentity} from '../../src/core/identity/http-identity.ts';
import {getDayKey} from '../../src/features/gamification/domain/day-key.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
// Issue 03 of habitos-ampliados: real Android delivery of habit reminders on fixed weekdays, in the disposable notification
// variant against the disposable API of RuntimeTests. Opt-in: it only runs with RITMO_ANDROID_JOURNEY_SERIAL and a fresh
// dev.ritmo.notificationsjourney install. Screenshots go to RITMO_JOURNEY_EVIDENCE.
const uuid=()=>{const value=randomUUID();return value.slice(0,14)+'7'+value.slice(15);};
const serial=process.env.RITMO_ANDROID_JOURNEY_SERIAL,origin=process.env.RITMO_TEST_API,pkg='dev.ritmo.notificationsjourney',devicePort='tcp:18766';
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
const shade=(n:UiNode,title:string)=>n.package==='com.android.systemui'&&(n.text===title||n['content-desc']===title);

test('visible Android reminders: a fixed-weekday habit is reminded on a chosen day and stays silent on its day off',
 {skip:!serial,timeout:1200000},async()=>{
 assert.ok(origin&&/^http:\/\/127[.]0[.]0[.]1:[0-9]+$/.test(origin));assert.match(serial!,/^emulator-[0-9]+$/);assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');
 assert.match(adb('shell','pm','path',pkg),/^package:/);
 assert.equal(adb('reverse','--list').includes(devicePort),false,'reserved test port already owned');
 const email=randomUUID()+'@example.test',password='weekday-reminders-fixture-password';
 let succeeded=false,reversed=false;
 const connect=()=>{adb('reverse',devicePort,'tcp:'+new URL(origin!).port);reversed=true;};
 const disconnect=()=>{if(reversed){adb('reverse','--remove',devicePort);reversed=false;}};
 const identity=new HttpIdentity(origin!);
 try {
  adb('wait-for-device');connect();
  const probe=adb('shell','(printf "GET /api/v1/ HTTP/1.0\\r\\n\\r\\n"; sleep 3) | toybox nc 127.0.0.1 18766 | head -1');
  console.log(JSON.stringify({phase:'device_api_probe',response:probe}));
  assert.match(probe,/^HTTP\/1\.[01] [0-9]{3}/,'device_cannot_reach_api');
  // The emulator plays the user's grant; the permission explainer itself is covered by the notifications journey.
  adb('shell','pm','grant',pkg,'android.permission.POST_NOTIFICATIONS');
  await identity.register(email,password,'Pedro',uuid());launch();
  await find(pt.register);assert.ok(!absent(pt.register),'use a fresh install of the disposable notification variant');
  await tap(pt.hasAccount);await fill(pt.email,email);await fill(pt.password,password);await tap(pt.login,true);
  await find(pt.onboarding);await fill(pt.timezone,'UTC');await tap(pt.continue,true);await find(pt.firstHabit);await tap(pt.skip,true);await find(pt.synced,true);
  const session=await identity.login(email,password,uuid());
  const time=session.profile.timeContext;assert.equal(time.timezone,'UTC');
  const deviceNow=()=>Number(adb('shell','date','+%s'))*1000;
  const day=getDayKey(new Date(deviceNow()),time.timezone,time.dayStartHour);
  const minutesToTurn=(Date.parse(dayPlus(day,1)+'T00:00:00Z')+time.dayStartHour*3600000-deviceNow())/60000;
  assert.ok(minutesToTurn>=20,'journey_must_not_start_within_20_minutes_of_the_logical_day_turn');
  const today=new Date(day+'T00:00:00Z').getUTCDay()||7,tomorrowIso=today%7+1;
  const name=(weekday:number)=>pt.weekdayNames[weekdayKeys[weekday-1]!];
  // Both reminders share one minute about three minutes ahead (profile zone is UTC); only the chosen day may ring.
  const at=Math.ceil((deviceNow()+180000)/60000)*60000,clock=new Date(at).toISOString().slice(11,16);
  const create=async(title:string,weekday:number)=>{
   await tap(pt.habits);await tap(pt.newHabit,true);await fill(pt.habitName,title);
   await tap(pt.habitScheduleWeekdays,true);await tap(name(weekday),true);
   await tap(pt.addHabitReminder,true);await fill(pt.habitReminderLabel(0),clock);
   await tap(pt.createHabit,true);
   if(!absent(pt.notificationPermissionPrompt)) await tap(pt.allowNotifications);
   await find(pt.editLabel(title),true);
  };
  await create('Alongar hoje',today);await create('Folga hoje',tomorrowIso);capture('01-dois-habitos-mesmo-horario');
  report('habits_created_'+clock);

  adb('shell','input','keyevent','KEYCODE_HOME');
  const deadline=at+120000;
  while(!adb('shell','cmd','notification','list').includes('|'+pkg+'|')) {
   assert.ok(deviceNow()<deadline,'android_reminder_not_delivered');await pause(1500);
  }
  adb('shell','cmd','statusbar','expand-notifications');await pause(1500);
  let list=nodes();
  for(const deadlineShade=Date.now()+20000;!list.some(n=>shade(n,'Alongar hoje'))&&Date.now()<deadlineShade;) {await pause(500);list=nodes();}
  assert.ok(list.some(n=>shade(n,'Alongar hoje')),'chosen_day_reminder_missing_from_shade');
  assert.ok(!list.some(n=>shade(n,'Folga hoje')),'day_off_reminder_must_not_ring');
  capture('02-bandeja-so-dia-escolhido');report('chosen_day_reminder_delivered');
  // Keep watching past the shared minute: the day-off habit must stay silent.
  adb('shell','cmd','statusbar','collapse');
  while(deviceNow()<at+60000) await pause(5000);
  adb('shell','cmd','statusbar','expand-notifications');await pause(1500);list=nodes();
  assert.ok(list.some(n=>shade(n,'Alongar hoje')));assert.ok(!list.some(n=>shade(n,'Folga hoje')),'day_off_reminder_must_not_ring');
  capture('03-bandeja-apos-o-horario');adb('shell','cmd','statusbar','collapse');report('day_off_reminder_silent');
  succeeded=true;
 } finally {
  disconnect();
  if(!succeeded) try {capture('falha');} catch(error) {console.log(JSON.stringify({phase:'failure_capture',error:String(error)}));}
 }
});
