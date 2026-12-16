import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {HttpIdentity} from '../../src/core/identity/http-identity.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
// Issue 15 of habitos-ampliados: visible Android acceptance of the time zone banner (REQ-HAB-011, Q137, Q179, Q327–Q330)
// against the disposable API of RuntimeTests. Opt-in: it only runs with RITMO_ANDROID_JOURNEY_SERIAL and a fresh
// dev.ritmo.journeytest install. It changes the zone of the emulator and puts the original one back at the end.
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
async function find(label:string,scroll=false,minPixels=0,timeout=60000) {
 const deadline=Date.now()+timeout;let swipes=0;
 while(Date.now()<deadline) {
  // Accessible names first: a visible caption may share the text of the control it labels.
  const list=nodes(),node=list.find(n=>described(n,label))??list.find(n=>matches(n,label));
  if(node) {const b=box(node);if(b[2]!>b[0]!&&b[3]!>b[1]!&&b[2]!-b[0]!>=minPixels&&b[3]!-b[1]!>=minPixels) return node;}
  // The sought control may be above the current position: go down the page first, then back up.
  if(scroll) swipe(list,swipes++%10<5);
  await pause(300);
 }
 throw new Error('native_ui_missing_'+label);
}
function swipe(list:UiNode[],down:boolean) {
 const viewport=(list.find(n=>n.package===pkg&&n.scrollable==='true'&&n.bounds)??list.find(n=>n.package===pkg&&n.bounds))?.bounds?.match(/\d+/g)?.map(Number);
 if(!viewport) return;
 const top=viewport[1]!,height=viewport[3]!-top,x=String(Math.floor(viewport[2]!/2)),at=(part:number)=>String(Math.floor(top+height*part));
 adb('shell','input','swipe',x,at(down?0.8:0.35),x,at(down?0.35:0.8),'400');
}
const absent=(label:string)=>!nodes().some(n=>matches(n,label));
function press(node:UiNode) {const b=box(node);adb('shell','input','tap',String(Math.floor((b[0]!+b[2]!)/2)),String(Math.floor((b[1]!+b[3]!)/2)));}
async function tap(label:string,scroll=false) {press(await find(label,scroll));await pause(250);}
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

const home='America/Sao_Paulo',trip_='Asia/Tokyo',other='Europe/Lisbon';

test('visible Android time zone banner: trip in the background, "Manter", other zone, back home, cold start and offline update',
 {skip:!serial,timeout:1200000},async()=>{
 assert.ok(origin&&/^http:\/\/127[.]0[.]0[.]1:[0-9]+$/.test(origin));assert.match(serial!,/^emulator-[0-9]+$/);assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');
 assert.equal(adb('reverse','--list').includes(devicePort),false,'reserved test port already owned');
 const density=Number(adb('shell','wm','density').match(/(?:Override|Physical) density: ([0-9]+)/g)!.at(-1)!.split(':').pop()!.trim())/160;
 const targets:{label:string;widthPixels:number;heightPixels:number;density:number}[]=[];
 const assertTarget=async(label:string)=>{const minimum=Math.floor(44*density),b=box(await find(label,true,minimum)),width=b[2]!-b[0]!,height=b[3]!-b[1]!;
  targets.push({label,widthPixels:width,heightPixels:height,density});assert.ok(width>=minimum&&height>=minimum,'native_target_below_44dp_'+label);};
 const wifi=adb('shell','settings','get','global','wifi_on'),data=adb('shell','settings','get','global','mobile_data'),font=adb('shell','settings','get','system','font_scale');
 const originalZone=adb('shell','getprop','persist.sys.timezone');
 assert.equal(wifi,'1');const email=randomUUID()+'@example.test',password='timezone-banner-password';
 let succeeded=false,reversed=false;
 const connect=()=>{adb('reverse',devicePort,'tcp:'+new URL(origin!).port);reversed=true;};
 const disconnect=()=>{if(reversed){adb('reverse','--remove',devicePort);reversed=false;}};
 const restore=()=>{adb('shell','svc','wifi',wifi==='1'?'enable':'disable');adb('shell','svc','data',data==='1'?'enable':'disable');};
 const offline=async()=>{disconnect();adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');await tap(pt.briefing);await find(pt.offline,true);};
 const online=async()=>{connect();restore();await tap(pt.briefing);await find(pt.synced,true,0,90000);};
 // IAlarmManager.setTimeZone: the shell may set the zone, and Android broadcasts the change to running apps.
 const zone=(id:string)=>{adb('shell','service','call','alarm','3','s16',id);assert.equal(adb('shell','getprop','persist.sys.timezone'),id);};
 const background=async()=>{adb('shell','input','keyevent','KEYCODE_HOME');await pause(1500);};
 const foreground=async()=>{adb('shell','am','start','-W','-n',pkg+'/.MainActivity');await pause(1000);};
 const trip=async(id:string)=>{await background();zone(id);await foreground();};
 const title=pt.timezoneChangeTitle;
 const identity=new HttpIdentity(origin!);
 try {
  adb('wait-for-device');adb('shell','settings','put','system','font_scale','1.0');connect();zone(home);
  const probe=adb('shell','(printf "GET /api/v1/ HTTP/1.0\\r\\n\\r\\n"; sleep 3) | toybox nc 127.0.0.1 18766 | head -1');
  console.log(JSON.stringify({phase:'device_api_probe',response:probe}));
  assert.match(probe,/^HTTP\/1\.[01] [0-9]{3}/,'device_cannot_reach_api');
  await identity.register(email,password,'Pedro',uuid());launch();
  let initial=nodes();const entryDeadline=Date.now()+45000;
  while(!initial.some(n=>[pt.settings,pt.register,pt.onboarding,pt.firstHabit].some(label=>matches(n,label)))&&Date.now()<entryDeadline) {await pause(300);initial=nodes();}
  if(initial.some(n=>n.text===pt.onboarding||n.text===pt.firstHabit)) {await tap(pt.logout,true);await tap(pt.logout);}
  else if(initial.some(n=>n['content-desc']===pt.settings)) {await tap(pt.settings);await tap(pt.logout,true);await tap(pt.logout);}
  await find(pt.register);await tap(pt.hasAccount);await fill(pt.email,email);await fill(pt.password,password);await tap(pt.login,true);
  // The onboarding proposes the zone of the device; the account starts in the same zone.
  await find(pt.onboarding);assert.equal((await find(pt.timezone,true)).text,home);
  await tap(pt.continue,true);await find(pt.firstHabit);await tap(pt.skip,true);await find(pt.emptyTitle,true);await find(pt.synced,true);
  assert.equal((await identity.login(email,password,uuid())).profile.timeContext.timezone,home);
  assert.ok(absent(title),'same zone: no banner');report('same_zone_no_banner');

  // 1. Q329: the trip happens with the app in the background; the return to the foreground reads the new zone.
  await trip(trip_);
  await find(title,true);await find(pt.timezoneChangeBody(trip_,home),true);
  await assertTarget(pt.timezoneUpdateLabel(trip_));await assertTarget(pt.timezoneKeepLabel(home));capture('01-banner');report('foreground_detects_trip');

  // 2. Q179 offline: "Manter" hides it, keeps the profile, and survives a return and a cold start in the same zone.
  await offline();await tap(pt.timezoneKeepLabel(home),true);await pause(500);assert.ok(absent(title),'kept: no banner');
  await background();await foreground();await find(pt.offline,true);assert.ok(absent(title),'kept after the return');
  launch();await find(pt.emptyTitle,true);await pause(1000);assert.ok(absent(title),'kept after a cold start');capture('02-mantido');report('kept_on_this_installation');

  // 3. Another zone than the refused one asks again.
  await trip(other);await find(pt.timezoneChangeBody(other,home),true);capture('03-outro-fuso');report('other_zone_asks');

  // 4. Q328: back home the mark is cleared; the next trip to the refused zone asks again, read at a cold start (Q329).
  await trip(home);await find(pt.emptyTitle,true);await pause(1000);assert.ok(absent(title),'home: no banner');
  await background();zone(trip_);launch();await find(pt.timezoneChangeBody(trip_,home),true);capture('04-nova-viagem');report('home_clears_mark_and_cold_start_asks');

  // 5. Q327/Q330 offline: "Atualizar" changes only the zone and explains the day left behind.
  await tap(pt.timezoneUpdateLabel(trip_),true);await find(pt.timezoneUpdated,true);assert.ok(absent(title),'updated: no banner');
  capture('05-fuso-atualizado');await tap(pt.dismissTimezoneNotice,true);await pause(500);assert.ok(absent(pt.timezoneUpdated),'notice closed');
  await tap(pt.settings);await find(trip_,true);capture('06-ajustes');report('updated_offline');

  // 6. The server receives the new zone with the start of the day unchanged.
  await online();
  assert.deepEqual((await identity.login(email,password,uuid())).profile.timeContext,{timezone:trip_,dayStartHour:4});report('sync_converged');
  console.log(JSON.stringify({phase:'targets',targets}));
  succeeded=true;
 } finally {
  disconnect();restore();adb('shell','settings','put','system','font_scale',font==='null'?'1.0':font);
  if(!succeeded) try {capture('falha');} catch(error) {console.log(JSON.stringify({phase:'failure_capture',error:String(error)}));}
  // The emulator returns to its own zone even when the journey fails.
  if(originalZone) adb('shell','service','call','alarm','3','s16',originalZone);
 }
});
