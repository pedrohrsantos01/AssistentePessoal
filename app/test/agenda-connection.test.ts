import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connectGoogle,consentFromReturn,type ConsentResult} from '../src/core/agenda/consent.ts';
import {HttpAgenda} from '../src/core/agenda/http-agenda.ts';
import {openTestStore} from './support/store.ts';
import type {CalendarAccount} from '../src/core/sync/protocol.ts';

// Spec/12 issue 01 (REQ-AGD-001a, 005a; Q181, Q334, Q335): the Google connection seen by the app.
const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');

test('the app link brings back the code and state, a refusal or a broken answer, and nothing else',()=>{
  assert.deepEqual(consentFromReturn('ritmo://agenda/connected?code=4%2Fabc&state=s.t'),{kind:'code',code:'4/abc',state:'s.t'});
  assert.deepEqual(consentFromReturn('ritmo://agenda/connected?error=denied'),{kind:'denied'});
  assert.deepEqual(consentFromReturn('ritmo://agenda/connected?error=failed'),{kind:'failed'});
  assert.deepEqual(consentFromReturn('ritmo://agenda/connected?code=only'),{kind:'failed'});
  assert.deepEqual(consentFromReturn('ritmo://other/connected?code=a&state=b'),{kind:'failed'});
  assert.deepEqual(consentFromReturn('https://evil.example/agenda/connected?code=a&state=b'),{kind:'failed'});
  assert.deepEqual(consentFromReturn('not a url'),{kind:'failed'});
});

test('only a consent that returns a code is completed, with the same state',async()=>{
  for(const [answer,outcome] of [[{kind:'denied'},'denied'],[{kind:'cancelled'},'cancelled']] as [ConsentResult,string][]) {
    let completed=false;
    assert.equal(await connectGoogle({start:async()=>'https://consent.test',complete:async()=>{completed=true;}},async()=>answer),outcome);
    assert.equal(completed,false);
  }
  await assert.rejects(connectGoogle({start:async()=>'https://consent.test',complete:async()=>{}},async()=>({kind:'failed'})),/agenda_consent_failed/);
  const calls:string[]=[];let opened='';
  assert.equal(await connectGoogle({start:async()=>'https://consent.test/?state=s',complete:async(code,state)=>{calls.push(code+'|'+state);}},
    async url=>{opened=url;return {kind:'code',code:'4/c',state:'s'};}),'connected');
  assert.equal(opened,'https://consent.test/?state=s');
  assert.deepEqual(calls,['4/c|s']);
});

test('the online calls carry the protocol and the session, renew once on 401 and type their errors',async()=>{
  const original=globalThis.fetch,seen:{url:string;method:string;auth:string;protocol:string;body:string|null}[]=[];
  let unauthorized=1;
  globalThis.fetch=(async(input:string|URL|Request,init?:RequestInit)=>{
    const headers=new Headers(init?.headers);
    seen.push({url:String(input),method:init?.method??'GET',auth:headers.get('Authorization')??'',protocol:headers.get('X-Ritmo-Protocol')??'',body:typeof init?.body==='string'?init.body:null});
    if(String(input).endsWith('/connect')&&unauthorized-->0) return new Response(JSON.stringify({error:{code:'session_invalid'}}),{status:401});
    if(String(input).endsWith('/connect')) return new Response(JSON.stringify({authorizationUrl:'https://accounts.google.com/o/oauth2/v2/auth?state=x'}),{status:200});
    if(String(input).endsWith('/complete')) return new Response(JSON.stringify({error:{code:'temporarily_unavailable',requestId:id(9),fields:[],retryAfterSeconds:null}}),{status:503});
    return new Response(null,{status:204});
  }) as typeof fetch;
  try {
    const tokens:boolean[]=[];
    const api=new HttpAgenda('https://api.test',async force=>{tokens.push(force);return force?'renewed-token':'old-token';});
    assert.equal(await api.start(),'https://accounts.google.com/o/oauth2/v2/auth?state=x');
    assert.deepEqual(tokens,[false,true]);
    assert.deepEqual(seen.map(call=>[call.url,call.method,call.auth,call.protocol,call.body]),[
      ['https://api.test/api/v1/agenda/google/connect','POST','Bearer old-token','m1.1','{}'],
      ['https://api.test/api/v1/agenda/google/connect','POST','Bearer renewed-token','m1.1','{}']]);
    await assert.rejects(api.complete('4/c','s'),(error:Error&{status?:number;code?:string})=>error.status===503&&error.code==='temporarily_unavailable');
    assert.deepEqual(JSON.parse(seen.at(-1)!.body!),{code:'4/c',state:'s'});
    await api.disconnect();
    assert.deepEqual([seen.at(-1)!.url,seen.at(-1)!.method],['https://api.test/api/v1/agenda/google','DELETE']);
  } finally {globalThis.fetch=original;}
});

test('a consent address that is not a web address is refused as an unsupported answer',async()=>{
  const original=globalThis.fetch;
  globalThis.fetch=(async()=>new Response(JSON.stringify({authorizationUrl:'ritmo://phish'}),{status:200})) as typeof fetch;
  try {await assert.rejects(new HttpAgenda('https://api.test',async()=>'token').start(),/unsupported_protocol/);}
  finally {globalThis.fetch=original;}
});

test('the local cache shows the live connection and forgets it when the disconnection arrives',()=>{
  const store=openTestStore(':memory:',id(1),id(2));
  try {
    const account:CalendarAccount={calendarAccountId:id(70),provider:'google',status:'active',email:'pessoa@example.test',
      scopes:['https://www.googleapis.com/auth/calendar.readonly'],deletedAt:null,revision:'8'};
    assert.equal(store.calendarConnection(),null);
    const pull=(value:CalendarAccount)=>store.applyPull({changes:[{revision:value.revision,operationResults:[],entities:[{kind:'calendarAccount',value}]}],
      nextCursor:'cursor-'+value.revision,hasMore:false,highWaterRevision:value.revision,serverTime:'2026-12-16T12:00:00Z'});
    pull(account);
    assert.deepEqual(store.calendarConnection(),{email:'pessoa@example.test',status:'active'});
    pull({...account,deletedAt:'2026-12-16T12:05:00Z',revision:'9'});
    assert.equal(store.calendarConnection(),null);
    // Q334: a reconnection is a new connection, alongside the removed one.
    pull({...account,calendarAccountId:id(71),revision:'10'});
    assert.deepEqual(store.calendarConnection(),{email:'pessoa@example.test',status:'active'});
  } finally {store.close();}
});
