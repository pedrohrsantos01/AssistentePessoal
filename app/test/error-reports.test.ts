import {test} from 'node:test';
import assert from 'node:assert/strict';
import {errorReportsDsn,filterCrumb,filterReport,SCREEN_CRUMB} from '../src/core/telemetry/filter.ts';
import {ErrorReports,REPORTS_PER_OPENING,type ReportSender,type ReportStorage} from '../src/core/telemetry/error-reports.ts';
import base from '../app.json' with {type:'json'};
import {resolveAppConfig} from '../app.config.ts';
import type {ExpoConfig} from 'expo/config';
const DSN='https://'+'a'.repeat(32)+'@o123.ingest.de.sentry.io/456';
const SECRET='Consulta da Marina marina@example.com';

test('a report keeps only the allow list: no title, e-mail, body, user, device name or loose message leaves (REQ-NFR-002)',()=>{
 const report=filterReport({event_id:'e1',level:'error',platform:'javascript',release:'ritmo-app@0.2.0',environment:'test',
  message:SECRET,logentry:{message:SECRET},user:{email:SECRET,ip_address:'10.0.0.1'},request:{data:SECRET,url:SECRET},extra:{title:SECRET},server_name:SECRET,
  contexts:{device:{name:SECRET},react:{componentStack:SECRET}},transaction:SECRET,
  tags:{os:'android',osVersion:'36',where:'tasks',title:SECRET},
  exception:{values:[{type:'TypeError',value:SECRET,mechanism:{type:'generic',handled:false,data:{x:SECRET}},
   stacktrace:{frames:[{filename:'/data/user/0/'+SECRET+'/index.android.bundle?title='+SECRET,function:'render',lineno:3,colno:9,in_app:true,vars:{title:SECRET},context_line:SECRET}]}}]},
  breadcrumbs:[{category:'console',message:SECRET},{category:'fetch',data:{url:SECRET}},{category:SCREEN_CRUMB,message:'tasks',data:{title:SECRET}},{category:SCREEN_CRUMB,message:SECRET}]} as never);
 assert.ok(report);
 assert.doesNotMatch(JSON.stringify(report),/Marina|example\.com|10\.0\.0\.1/);
 assert.deepEqual(report.tags,{os:'android',osVersion:'36',where:'tasks'});
 assert.deepEqual(report.exception?.values,[{type:'TypeError',mechanism:{type:'generic',handled:false},stacktrace:{frames:[{filename:'index.android.bundle',function:'render',lineno:3,colno:9,in_app:true}]}}]);
 assert.deepEqual(report.breadcrumbs,[{category:SCREEN_CRUMB,message:'tasks'}]);
});
test('our own error codes stay readable; a single word, a sentence or an odd type does not',()=>{
 const one=(type:string,value:string)=>filterReport({exception:{values:[{type,value}]}})?.exception?.values?.[0];
 assert.deepEqual(one('Error','invalid_appearance'),{type:'Error',value:'invalid_appearance'});
 assert.deepEqual(one('Error','terapia'),{type:'Error'});
 assert.deepEqual(one(SECRET,'SQLITE_CONSTRAINT: '+SECRET),{type:'Error'});
});
test('only errors are reported: a message without an exception is dropped, and so is any crumb that is not a screen name',()=>{
 assert.equal(filterReport({}),null);assert.equal(filterCrumb({category:'touch',message:'tasks'}),null);
 assert.deepEqual(filterCrumb({category:SCREEN_CRUMB,message:'habitDetail',timestamp:1}),{category:SCREEN_CRUMB,message:'habitDetail',timestamp:1});
});
test('the address must be an EU project over HTTPS; without one the build sends nothing (Q93, Q166)',()=>{
 assert.equal(errorReportsDsn(undefined),null);assert.equal(errorReportsDsn(''),null);assert.equal(errorReportsDsn(DSN),DSN);
 for(const wrong of ['x',DSN.replace('https','http'),DSN.replace('.de.','.us.'),DSN.replace('.de.sentry.io','.sentry.io'),DSN.replace('sentry.io','sentry.io.evil.test'),DSN+'?a=1',DSN.replace('@',':secret@')])
  assert.throws(()=>errorReportsDsn(wrong),/error_reports_dsn_invalid/);
 const env={EXPO_PUBLIC_RITMO_API_ORIGIN:'https://ritmo.phsdev.com'};
 assert.throws(()=>resolveAppConfig({...base.expo} as ExpoConfig,{...env,EXPO_PUBLIC_RITMO_SENTRY_DSN:'x'}),/error_reports_dsn_invalid/);
 assert.ok(resolveAppConfig({...base.expo} as ExpoConfig,{...env,EXPO_PUBLIC_RITMO_SENTRY_DSN:DSN}));
});

function setup(saved:string|null=null) {
 const calls:string[]=[],box={value:saved,read:false,write:false};
 const storage:ReportStorage={get:()=>{if(box.read)throw new Error('fixture');return box.value;},set:value=>{if(box.write)throw new Error('fixture');box.value=value;}};
 const sender:ReportSender={start:()=>calls.push('start'),stop:()=>calls.push('stop'),capture:(_error,where)=>calls.push('capture:'+where),crumb:crumb=>calls.push('crumb:'+crumb.message)};
 return {calls,box,reports:new ErrorReports(storage,sender)};
}
test('on by default without writing; off is saved, stops at once and is read before anything is sent (Q354)',()=>{
 const first=setup();first.reports.load();assert.deepEqual(first.reports.state(),{enabled:true,error:null});assert.equal(first.box.value,null);
 first.reports.screen('tasks');first.reports.capture(new Error('x'),'tasks');first.reports.choose(false);first.reports.capture(new Error('x'),'tasks');first.reports.screen('habits');
 assert.deepEqual(first.calls,['start','crumb:tasks','capture:tasks','stop']);assert.equal(first.box.value,'off');
 const second=setup('off');second.reports.load();second.reports.capture(new Error('x'),'tasks');assert.deepEqual(second.calls,[]);assert.equal(second.reports.state().enabled,false);
 second.reports.choose(true);assert.deepEqual(second.calls,['start']);assert.equal(second.box.value,'on');
});
test('an unreadable choice sends nothing until it can be read; off still stops when it cannot be saved',()=>{
 const unread=setup('off');unread.box.read=true;unread.reports.load();assert.deepEqual(unread.reports.state(),{enabled:false,error:'read'});assert.deepEqual(unread.calls,[]);
 unread.box.read=false;unread.reports.load();assert.deepEqual(unread.reports.state(),{enabled:false,error:null});assert.deepEqual(unread.calls,[]);
 const unsaved=setup();unsaved.reports.load();unsaved.box.write=true;unsaved.reports.choose(false);assert.deepEqual(unsaved.reports.state(),{enabled:false,error:'write'});assert.deepEqual(unsaved.calls,['start','stop']);
 unsaved.reports.choose(true);assert.deepEqual(unsaved.reports.state(),{enabled:false,error:'write'});assert.deepEqual(unsaved.calls,['start','stop']);
});
test('one opening of the app never sends more than its limit',()=>{
 const many=setup();many.reports.load();for(let i=0;i<REPORTS_PER_OPENING+5;i++) many.reports.capture(new Error('x'),'tasks');
 assert.equal(many.calls.filter(call=>call.startsWith('capture')).length,REPORTS_PER_OPENING);
});
