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
// Issue 14 of habitos-ampliados: visible Android acceptance of the type corrected before the first record (REQ-HAB-007) against the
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
const dayPlus=(day:string,days:number)=>new Date(Date.parse(day+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);

test('visible Android type correction: offline type and unit, restart, first record, sync, refused correction with a new habit and late record',
 {skip:!serial,timeout:1800000},async()=>{
 assert.ok(origin&&/^http:\/\/127[.]0[.]0[.]1:[0-9]+$/.test(origin));assert.match(serial!,/^emulator-[0-9]+$/);assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');
 assert.equal(adb('reverse','--list').includes(devicePort),false,'reserved test port already owned');
 const density=Number(adb('shell','wm','density').match(/(?:Override|Physical) density: ([0-9]+)/g)!.at(-1)!.split(':').pop()!.trim())/160;
 const targets:{label:string;widthPixels:number;heightPixels:number;density:number}[]=[];
 const assertTarget=async(label:string)=>{const minimum=Math.floor(44*density),b=box(await find(label,true,minimum)),width=b[2]!-b[0]!,height=b[3]!-b[1]!;
  targets.push({label,widthPixels:width,heightPixels:height,density});assert.ok(width>=minimum&&height>=minimum,'native_target_below_44dp_'+label);};
 const wifi=adb('shell','settings','get','global','wifi_on'),data=adb('shell','settings','get','global','mobile_data'),font=adb('shell','settings','get','system','font_scale');
 assert.equal(wifi,'1');const email=randomUUID()+'@example.test',password='type-correction-password';
 let succeeded=false,reversed=false,other:ReturnType<typeof openTestStore>|undefined;
 const connect=()=>{adb('reverse',devicePort,'tcp:'+new URL(origin!).port);reversed=true;};
 const disconnect=()=>{if(reversed){adb('reverse','--remove',devicePort);reversed=false;}};
 const restore=()=>{adb('shell','svc','wifi',wifi==='1'?'enable':'disable');adb('shell','svc','data',data==='1'?'enable':'disable');};
 const offline=async()=>{disconnect();adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');await tap(pt.briefing);await find(pt.offline,true);};
 const online=async()=>{connect();restore();await tap(pt.briefing);await find(pt.synced,true,0,90000);};
 const identity=new HttpIdentity(origin!);
 // The Briefing row carries the progress in its accessible name; amounts use the app's three-decimal form.
 const running=(amount:string,unit:string)=>pt.habitQuantityLabel('Correr',pt.habitQuantityProgress(amount,'5.000',unit));
 const review=async(operation:string)=>{await tap(pt.briefing);await tap(pt.syncPillLabel(pt.attention),true);await tap(pt.reviewChanges,true);await tap(pt.reviewOperation(operation),true);};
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
  const time=session.profile.timeContext,day=getDayKey(new Date(),time.timezone,time.dayStartHour);
  assert.equal(time.timezone,'UTC');
  // Every step reads the same logical day; a turn mid-run would move the start of the corrected series.
  const minutesToTurn=(Date.parse(dayPlus(day,1)+'T00:00:00Z')+time.dayStartHour*3600000-Date.now())/60000;
  assert.ok(minutesToTurn>=20,'journey_must_not_start_within_20_minutes_of_the_logical_day_turn');
  other=openTestStore(':memory:',session.accountId,uuid());
  const transport=new HttpSync(origin!,session.accountId,()=>session.accessToken,()=>uuid());
  const syncOther=async()=>{session={...session,...await identity.refresh(session.refreshToken)};await synchronize(other!,transport);};

  const context={timezone:time.timezone,dayStartHour:time.dayStartHour};
  const habit=(title:string)=>other!.presentation(day).managementHabits.filter(item=>item.title===title);

  // 1. Q323 offline: without records the edition frees the type, says it counts from today and saves another configuration.
  await offline();await tap(pt.habits);await tap(pt.newHabit,true);await fill(pt.habitName,'Correr');await tap(pt.createHabit,true);
  await tap(pt.editLabel('Correr'),true);await find(pt.habitTypeEditable,true);await assertTarget(pt.quantitativeHabit);capture('01-tipo-liberado');
  await tap(pt.quantitativeHabit,true);await find(pt.habitTypeRestart,true);
  assert.equal((await find(pt.saveHabit,true)).enabled,'false','a goal and a unit are required');
  await fill(pt.habitTarget,'5');await fill(pt.habitUnit,'km');capture('02-mudanca-para-quantidade');await tap(pt.saveHabit,true);
  await find(pt.quantitativeManagementCaption,true);await tap(pt.briefing);await find(running('0.000','km'),true);report('offline_type_corrected');

  // 2. The correction survives a restart and the unit can still change.
  launch();await find(running('0.000','km'),true);await tap(pt.habits);await tap(pt.editLabel('Correr'),true);
  await fill(pt.habitUnit,'min');await find(pt.habitTypeRestart,true);await tap(pt.saveHabit,true);
  await tap(pt.briefing);await find(running('0.000','min'),true);capture('03-unidade-corrigida');report('offline_unit_corrected_after_restart');

  // 3. Q130: the first record fixes type and unit.
  await tap(running('0.000','min'),true);await fill(pt.habitRegisteredValue,'5');await tap(pt.saveHabitContribution,true);
  await find(running('5.000','min'),true);await find(pt.totalXp(10),true);
  await tap(pt.habits);await tap(pt.editLabel('Correr'),true);await find(pt.habitTypeFixed,true);
  assert.ok(absent(pt.negativeHabit),'the other types leave the form');
  const help=box(await find(pt.habitTargetHelp,true)),goal=box(await find(pt.habitTarget,true));
  assert.ok(help[2]!<=goal[2]!,'the text beside the goal label fits the width of the field');capture('04-tipo-fixo');report('offline_first_record_fixes_type');

  // 4. The server accepts the last correction with the record made after it, and another client converges.
  await online();await syncOther();
  assert.deepEqual(habit('Correr').map(item=>[item.quantitative?.unit,item.quantitative?.amount,item.quantitative?.target,item.typeLocked]),[['min','5.000','5.000',true]]);
  assert.equal(other.presentation(day).streaks.habits.get(habit('Correr')[0]!.habitId),1);report('sync_converged');

  // 5. Q130: the other client records first, so the correction made offline is refused.
  for(const [sortOrder,title] of [[1,'Fumar'],[2,'Ler']] as const) other.enqueue({type:'habit.create',habitId:uuid(),title,habitType:'binary',scheduleKind:'daily',
   startDayKey:day,timeContext:context,iconKey:null,colorToken:null,sortOrder,reminderTimes:[]},uuid(),new Date().toISOString());
  await syncOther();launch();await find(pt.habitLabel('Fumar',false),true,0,90000);await find(pt.habitLabel('Ler',false),true);await find(pt.synced,true,0,90000);
  await offline();await tap(pt.habits);await tap(pt.editLabel('Fumar'),true);await tap(pt.negativeHabit,true);await tap(pt.saveHabit,true);await find(pt.negativeManagementCaption,true);
  const smoking=habit('Fumar')[0]!.habitId,reading=habit('Ler')[0]!.habitId;
  other.enqueue({type:'habit.mark',habitId:smoking,dayKey:day,timeContext:context,observedUndoIds:[]},uuid(),new Date().toISOString());await syncOther();
  connect();restore();await tap(pt.briefing);await find(pt.attention,true,0,90000);await find(pt.habitLabel('Fumar',true),true);capture('05-correcao-recusada');
  await review(pt.operationNames['habit.correctType']+pt.symbols.separator+'Fumar');
  await find(pt.rejectionReasons.habit_type_locked,true);await assertTarget(pt.replaceHabit);capture('06-arquivar-e-criar-outro');report('correction_refused');

  // 6. Archiving and creating another keeps the record in the old habit and starts the intended one.
  await tap(pt.replaceHabit,true);await tap(pt.close,true);await find(pt.synced,true,0,90000);
  await find(pt.resistedLabel('Fumar'),true);await find(pt.relapseLabel('Fumar'),true);capture('07-novo-habito');
  await tap(pt.habits);await find(pt.archivedHabitLabel('Fumar'),true);capture('08-anterior-arquivado');await syncOther();
  assert.deepEqual(habit('Fumar').map(item=>[item.habitId===smoking,Boolean(item.archived),Boolean(item.negative),item.typeLocked]).sort(),[[false,false,true,false],[true,true,false,true]]);
  report('archived_and_replaced');

  // 7. Q326: a record of the previous type, made offline, arrives after the correction of the other client.
  await offline();await tap(pt.habitLabel('Ler',false),true);await find(pt.habitLabel('Ler',true),true);
  other.enqueue({type:'habit.correctType',habitId:reading,timeContext:context,habitType:'negative',scheduleKind:'daily'},uuid(),new Date().toISOString());await syncOther();
  connect();restore();await tap(pt.briefing);await find(pt.attention,true,0,90000);await find(pt.resistedLabel('Ler'),true,0,90000);capture('09-tipo-mudou-em-outro-aparelho');
  await review(pt.operationNames['habit.mark']+pt.symbols.separator+'Ler'+pt.symbols.separator+day);
  await find(pt.rejectionReasons.habit_type_changed,true);assert.equal((await find(pt.correctOperation,true)).enabled,'false','the same record would be refused again');
  capture('10-registro-atrasado-recusado');await tap(pt.discardOperation,true);await tap(pt.discardConfirm,true);await tap(pt.close,true);
  await find(pt.synced,true,0,90000);await syncOther();
  assert.deepEqual(habit('Ler').map(item=>[item.negative,item.typeLocked]),[[{status:null},false]]);report('late_record_refused');
  console.log(JSON.stringify({phase:'targets',targets}));
  succeeded=true;
 } finally {
  disconnect();restore();adb('shell','settings','put','system','font_scale',font==='null'?'1.0':font);
  other?.close();
  // A failed capture must not hide the original failure.
  if(!succeeded) try {capture('falha');} catch(error) {console.log(JSON.stringify({phase:'failure_capture',error:String(error)}));}
 }
});
