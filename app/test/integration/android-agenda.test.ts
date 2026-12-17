import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {HttpIdentity} from '../../src/core/identity/http-identity.ts';
import {pt} from '../../src/i18n/pt-BR.ts';
import {clockTime} from '../../src/features/agenda/format.ts';
// Issue 06 of the Agenda slice (REQ-AGD-005b, Q332): the visible Android journey of the Agenda against the disposable
// API and the simulated Google of AgendaAndroidJourneyTests. Opt-in: only with RITMO_ANDROID_JOURNEY_SERIAL and a fresh
// dev.ritmo.journeytest install. The emulator reaches the API on 18766 and Google's consent page on 18767 by adb
// reverse; this driver changes what Google holds through RITMO_TEST_GOOGLE. Screenshots go to RITMO_JOURNEY_EVIDENCE.
const uuid=()=>{const value=randomUUID();return value.slice(0,14)+'7'+value.slice(15);};
const serial=process.env.RITMO_ANDROID_JOURNEY_SERIAL,origin=process.env.RITMO_TEST_API,google=process.env.RITMO_TEST_GOOGLE;
const pkg='dev.ritmo.journeytest',apiPort='tcp:18766',googlePort='tcp:18767';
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
const mine=(n:UiNode)=>n.package===pkg;
const described=(n:UiNode,label:string)=>mine(n)&&(n['content-desc']===label||n['content-desc']===pt.syncPillLabel(label));
const matches=(n:UiNode,label:string)=>described(n,label)||(mine(n)&&n.text===label);
const box=(n:UiNode)=>n.bounds!.match(/-?\d+/g)!.map(Number);
const visible=(n:UiNode)=>{const b=box(n);return b[2]!>b[0]!&&b[3]!>b[1]!;};
async function findWhere(test:(n:UiNode)=>boolean,what:string,scroll=false,timeout=60000,prefer?:(n:UiNode)=>boolean) {
 const deadline=Date.now()+timeout;let swipes=0;
 while(Date.now()<deadline) {
  const list=nodes(),node=(prefer&&list.find(n=>prefer(n)&&visible(n)))||list.find(n=>test(n)&&visible(n));
  if(node) return node;
  if(scroll) swipe(list,swipes++%10<5);
  await pause(300);
 }
 throw new Error('native_ui_missing_'+what);
}
// Accessible names first: a visible caption may share the text of the control it labels.
const find=(label:string,scroll=false,timeout=60000)=>findWhere(n=>matches(n,label),label,scroll,timeout,n=>described(n,label));
function swipe(list:UiNode[],down:boolean) {
 const viewport=(list.find(n=>mine(n)&&n.scrollable==='true'&&n.bounds)??list.find(n=>mine(n)&&n.bounds))?.bounds?.match(/\d+/g)?.map(Number);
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
  const typed=await find(label,true),masked=typed.password==='true';
  const ok=masked?Array.from(typed.text??'').length===Array.from(value).length:typed.text===value;
  if(ok||attempt>=3) {assert.ok(ok,'native_text_not_typed_'+label);break;}
 }
 if(/mInputShown=true/.test(adb('shell','dumpsys input_method | grep mInputShown || true'))) adb('shell','input','keyevent','KEYCODE_BACK');
 await pause(250);
}
function launch() {adb('shell','am','force-stop',pkg);adb('shell','am','start','-W','-n',pkg+'/.MainActivity');}
function report(phase:string,extra:Record<string,unknown>={}) {console.log(JSON.stringify({phase,passed:true,...extra}));}
function capture(name:string) {
 if(!process.env.RITMO_JOURNEY_EVIDENCE) return;
 const folder=resolve(process.env.RITMO_JOURNEY_EVIDENCE);mkdirSync(folder,{recursive:true});
 writeFileSync(join(folder,name+'.png'),execFileSync(process.env.RITMO_ADB??'adb',['-s',serial!,'exec-out','screencap','-p'],{windowsHide:true,timeout:30000,maxBuffer:64*1024*1024}));
}
async function control(path:string,body:object) {
 const response=await fetch(google+'/__control/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal(response.status,200,'google_control_'+path);
}
/** The consent screen opens in the browser; Chrome's first run may come first and is dismissed. */
async function consent(choice:'Permitir'|'Negar') {
 const firstRun=['Accept & continue','Aceitar e continuar','Use without an account','Usar sem uma conta','No thanks','Não, obrigado','Agora não','Continue','Continuar','Got it','Entendi'];
 const deadline=Date.now()+90000;
 while(Date.now()<deadline) {
  const list=nodes(),button=list.find(n=>!mine(n)&&(n.text===choice||n['content-desc']===choice)&&visible(n));
  if(button) {capture(choice==='Permitir'?'consentimento':'consentimento-negar');press(button);await pause(1500);return;}
  const step=list.find(n=>!mine(n)&&firstRun.includes(n.text??'')&&n.clickable==='true'&&visible(n))??list.find(n=>!mine(n)&&firstRun.includes(n.text??'')&&visible(n));
  if(step) {press(step);await pause(1000);continue;}
  await pause(500);
 }
 throw new Error('google_consent_page_missing');
}

const home='America/Sao_Paulo',away='Asia/Tokyo';

test('visible Android Agenda: connect in the browser, calendars, tab, card, detail, offline, device zone, outage, revocation, reconnection and disconnection',
 {skip:!serial,timeout:1800000},async()=>{
 assert.ok(origin&&/^http:\/\/127[.]0[.]0[.]1:[0-9]+$/.test(origin));assert.ok(google&&/^http:\/\/127[.]0[.]0[.]1:[0-9]+$/.test(google));
 assert.match(serial!,/^emulator-[0-9]+$/);assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');
 const reverse=adb('reverse','--list');assert.ok(!reverse.includes(apiPort)&&!reverse.includes(googlePort),'reserved test ports already owned');
 const wifi=adb('shell','settings','get','global','wifi_on'),data=adb('shell','settings','get','global','mobile_data'),font=adb('shell','settings','get','system','font_scale');
 const originalZone=adb('shell','getprop','persist.sys.timezone');
 assert.equal(wifi,'1');
 const email=randomUUID()+'@example.test',password='agenda-journey-password',googleAccount='pessoa-'+randomUUID().slice(0,8)+'@example.test';
 const work='trabalho-'+randomUUID().slice(0,8)+'@group.calendar.google.com';
 let succeeded=false,reversed=false;
 const connect=()=>{adb('reverse',apiPort,'tcp:'+new URL(origin!).port);adb('reverse',googlePort,'tcp:'+new URL(google!).port);reversed=true;};
 const disconnect=()=>{if(reversed){adb('reverse','--remove',apiPort);adb('reverse','--remove',googlePort);reversed=false;}};
 const restore=()=>{adb('shell','svc','wifi',wifi==='1'?'enable':'disable');adb('shell','svc','data',data==='1'?'enable':'disable');};
 const zone=(id:string)=>{adb('shell','service','call','alarm','3','s16',id);assert.equal(adb('shell','getprop','persist.sys.timezone'),id);};
 const background=async()=>{adb('shell','input','keyevent','KEYCODE_HOME');await pause(1500);};
 const foreground=async()=>{adb('shell','am','start','-W','-n',pkg+'/.MainActivity');await pause(1500);};
 /** Coming back to the foreground pulls; repeat until what the server changed has arrived. */
 const until=async(check:()=>boolean,what:string,timeout=90000)=>{
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline) {if(check()) return;await background();await foreground();await pause(2000);}
  throw new Error('never_arrived_'+what);
 };
 const identity=new HttpIdentity(origin!);
 try {
  adb('wait-for-device');adb('shell','settings','put','system','font_scale','1.0');connect();zone(home);
  const probe=adb('shell','(printf "GET /api/v1/ HTTP/1.0\\r\\n\\r\\n"; sleep 3) | toybox nc 127.0.0.1 18766 | head -1');
  assert.match(probe,/^HTTP\/1\.[01] [0-9]{3}/,'device_cannot_reach_api');

  // Google holds today's and tomorrow's events, relative to the emulator's clock in São Paulo.
  const now=Number(adb('shell','date','+%s%3N')),minute=60000,hour=60*minute;
  const localHour=Number(clockTime(now,home).slice(0,2));
  assert.ok(localHour<21,'run_before_21h_in_sao_paulo: the events of today must fit in the day');
  const start=Math.ceil((now+30*minute)/(5*minute))*5*minute;
  const iso=(at:number)=>new Date(at).toISOString();
  const day=(offset:number)=>new Intl.DateTimeFormat('en-CA',{timeZone:home}).format(new Date(now+offset*24*hour));
  await control('account',{email:googleAccount});
  await control('calendar',{email:googleAccount,id:work,summary:'Trabalho'});
  await control('event',{calendarId:googleAccount,event:{id:'consulta',status:'confirmed',summary:'Consulta',location:'Sala 3',description:'Levar exames.',
   start:{dateTime:iso(start)},end:{dateTime:iso(start+hour)}}});
  await control('event',{calendarId:googleAccount,event:{id:'feriado',status:'confirmed',summary:'Feriado do escritório',start:{date:day(0)},end:{date:day(1)}}});
  await control('event',{calendarId:googleAccount,event:{id:'dentista',status:'confirmed',summary:'Dentista',start:{dateTime:iso(start+24*hour)},end:{dateTime:iso(start+25*hour)}}});
  await control('event',{calendarId:work,event:{id:'planejamento',status:'confirmed',summary:'Planejamento',start:{dateTime:iso(start+hour)},end:{dateTime:iso(start+2*hour)}}});

  await identity.register(email,password,'Pedro',uuid());launch();
  let initial=nodes();const entryDeadline=Date.now()+45000;
  while(!initial.some(n=>[pt.settings,pt.register,pt.onboarding,pt.firstHabit].some(label=>matches(n,label)))&&Date.now()<entryDeadline) {await pause(300);initial=nodes();}
  if(initial.some(n=>n.text===pt.onboarding||n.text===pt.firstHabit)) {await tap(pt.logout,true);await tap(pt.logout);}
  else if(initial.some(n=>n['content-desc']===pt.settings)) {await tap(pt.settings);await tap(pt.logout,true);await tap(pt.logout);}
  await find(pt.register);await tap(pt.hasAccount);await fill(pt.email,email);await fill(pt.password,password);await tap(pt.login,true);
  await find(pt.onboarding);await tap(pt.continue,true);await find(pt.firstHabit);await tap(pt.skip,true);await find(pt.emptyTitle,true);await find(pt.synced,true);
  report('signed_in');

  // 1. Q334: without a connection the tab offers to connect and the Briefing does not invite.
  assert.ok(absent(pt.agendaTodayTitle),'no card without a connection');
  await tap(pt.agenda);await find(pt.agendaEmptyTitle);await find(pt.agendaConnect,true);capture('01-agenda-vazia');report('empty_tab');

  // 2. REQ-AGD-001a: connecting opens the browser, the consent returns to the app and the account arrives.
  // The "connected" notice lives in the empty state, which the pull replaces: wait for the events instead.
  await tap(pt.agendaConnect,true);await consent('Permitir');
  await until(()=>nodes().some(n=>mine(n)&&n['content-desc']?.startsWith('Consulta, ')),'consulta');
  capture('02-conectada');report('connected_through_the_browser');

  // 3. REQ-AGD-006/Q138: only the primary starts on; "Trabalho" is switched on in Ajustes.
  await tap(pt.settings);await find(googleAccount,true);
  const workSwitch=await find('Trabalho',true,90000);assert.equal(workSwitch.checked,'false','other calendars start off');
  press(workSwitch);await pause(500);assert.equal((await find('Trabalho',true)).checked,'true');capture('03-calendarios');report('calendar_selected');

  // 4. REQ-AGD-008: the card in the Briefing, with the countdown for the next event within the hour.
  await tap(pt.briefing);
  await until(()=>nodes().some(n=>mine(n)&&n.text===pt.agendaTodayTitle),'card');
  const next=await findWhere(n=>mine(n)&&(n['content-desc']??'').includes('Consulta')&&(n['content-desc']??'').startsWith('Começa em'),'next_event',true);
  assert.ok(next['content-desc']!.includes('Sala 3'));
  await until(()=>nodes().some(n=>mine(n)&&(n['content-desc']??'').startsWith('Planejamento, ')),'planejamento_in_card');
  await find(pt.agendaAllDayLine(['Feriado do escritório']),true);capture('04-card');report('briefing_card');

  // 5. REQ-AGD-009/010: the tab by day, the all-day band and tomorrow; the read-only detail.
  await tap(pt.agendaSeeAll,true);
  const consultaRow=()=>findWhere(n=>mine(n)&&(n['content-desc']??'').startsWith('Consulta, '),'consulta_row',true);
  assert.ok((await consultaRow())['content-desc']!.includes(clockTime(start,home)));
  await findWhere(n=>mine(n)&&(n['content-desc']??'').startsWith('Feriado do escritório, '),'band',true);
  await findWhere(n=>mine(n)&&(n['content-desc']??'').startsWith('Dentista, '),'tomorrow',true);
  capture('05-aba');
  press(await consultaRow());await find(pt.agendaReadOnly,true);await find('Sala 3',true);await find('Levar exames.',true);capture('06-detalhe');
  await tap(pt.agendaCloseEvent,true);await pause(500);report('tab_and_detail');

  // 6. Edge case 13: offline, the tab works from the local cache.
  disconnect();adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');
  await background();await foreground();await tap(pt.agenda);await consultaRow();capture('07-offline');
  connect();restore();await pause(3000);report('offline_cache');

  // 7. REQ-AGD-011/Q144: the tab follows the device's time zone.
  await background();zone(away);await foreground();await tap(pt.agenda);
  await findWhere(n=>mine(n)&&(n['content-desc']??'').startsWith('Consulta, ')&&(n['content-desc']??'').includes(clockTime(start,away)),'consulta_in_tokyo',true);
  capture('08-outro-fuso');
  await background();zone(home);await foreground();await tap(pt.agenda);
  await findWhere(n=>mine(n)&&(n['content-desc']??'').startsWith('Consulta, ')&&(n['content-desc']??'').includes(clockTime(start,home)),'consulta_back_home',true);
  report('device_zone');

  // 8. REQ-AGD-005: an outage at Google is said, not silent, and the next cycle recovers.
  await control('unavailable',{on:true});
  await until(()=>nodes().some(n=>mine(n)&&n.text===pt.agendaSyncError),'sync_error');
  await consultaRow();capture('09-indisponivel');
  await control('unavailable',{on:false});
  await until(()=>!nodes().some(n=>mine(n)&&n.text===pt.agendaSyncError),'recovered');report('outage_retried');

  // 9. REQ-AGD-005: revoked at Google, the card leaves the Briefing for the reconnect notice; the cache stays.
  await control('revoke',{email:googleAccount});
  await tap(pt.briefing);
  await until(()=>nodes().some(n=>mine(n)&&n.text===pt.agendaRevokedTitle),'revoked');
  assert.ok(absent(pt.agendaTodayTitle),'no card while revoked');capture('10-revogada');
  await tap(pt.agenda);await find(pt.agendaRevokedTitle,true);await consultaRow();report('revoked');

  // 10. Reconnecting the same account keeps the selection: "Planejamento" comes back with the card.
  await tap(pt.briefing);await tap(pt.agendaReconnectLabel(googleAccount),true);await consent('Permitir');
  await until(()=>nodes().some(n=>mine(n)&&n.text===pt.agendaTodayTitle),'card_again');
  assert.ok(absent(pt.agendaRevokedTitle),'notice gone');
  await until(()=>nodes().some(n=>mine(n)&&(n['content-desc']??'').startsWith('Planejamento, ')),'selection_kept');
  capture('11-reconectada');
  await tap(pt.settings);assert.equal((await find('Trabalho',true)).checked,'true','selection kept');report('reconnected');

  // 11. REQ-AGD-005a: disconnecting removes the account, its calendars and events from the device.
  await tap(pt.agendaDisconnectLabel(googleAccount),true);await find(pt.agendaNotice.disconnected,true,90000);
  await tap(pt.agenda);await until(()=>nodes().some(n=>mine(n)&&n.text===pt.agendaEmptyTitle),'empty_again');
  assert.ok(!nodes().some(n=>mine(n)&&(n['content-desc']??'').startsWith('Consulta, ')),'events removed');
  await tap(pt.briefing);assert.ok(absent(pt.agendaTodayTitle)&&absent(pt.agendaRevokedTitle));capture('12-desconectada');report('disconnected');
  succeeded=true;
 } finally {
  disconnect();restore();adb('shell','settings','put','system','font_scale',font==='null'?'1.0':font);
  if(!succeeded) try {capture('falha');} catch(error) {console.log(JSON.stringify({phase:'failure_capture',error:String(error)}));}
  if(originalZone) adb('shell','service','call','alarm','3','s16',originalZone);
 }
});
