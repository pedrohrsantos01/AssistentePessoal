import {test} from 'node:test';
import assert from 'node:assert/strict';
import {exportAccount,exportFileName,type ExportFiles} from '../src/core/account/export.ts';
import {HttpAccount} from '../src/core/account/http-account.ts';
import {SyncHttpError} from '../src/core/sync/synchronize.ts';
import {id} from './support/scheduler.ts';

// REQ-CTA-012 (Q168, Q352): the server's `ritmo-export-v1`, validated, written to the cache and handed to the share sheet.
const profile={accountId:id(1),displayName:'Pessoa',timeContext:{timezone:'America/Sao_Paulo',dayStartHour:4},plan:'free',
  onboardedAt:null,analyticsConsentAt:null,revision:'3'} as const;
const body={format:'ritmo-export-v1',exportedAt:'2026-12-19T12:00:00Z',accountId:id(1),email:'pessoa@example.test',profile,
  entities:[{kind:'profile',value:profile}]};
function files() {
  const calls:string[]=[],written=new Map<string,string>();
  const fake:ExportFiles={
    async clear() {calls.push('clear');},
    async write(name,contents) {calls.push('write:'+name);written.set(name,contents);return 'file:///cache/'+name;},
    async share(uri) {calls.push('share:'+uri);},
  };
  return {fake,calls,written};
}

test('the file is named with the civil date of the profile, not the UTC date',()=>{
  // 02:30 UTC on the 20th is still the 19th in São Paulo.
  assert.equal(exportFileName(Date.parse('2026-12-20T02:30:00Z'),'America/Sao_Paulo'),'ritmo-export-2026-12-19.json');
  assert.equal(exportFileName(Date.parse('2026-12-20T02:30:00Z'),'UTC'),'ritmo-export-2026-12-20.json');
});

test('a valid export is written to the cache under its name and shared; the content is the server body',async()=>{
  const f=files();
  await exportAccount(async()=>body,f.fake,'ritmo-export-2026-12-19.json');
  assert.deepEqual(f.calls,['clear','write:ritmo-export-2026-12-19.json','share:file:///cache/ritmo-export-2026-12-19.json']);
  assert.deepEqual(JSON.parse(f.written.get('ritmo-export-2026-12-19.json')!),body);
});

test('a body outside the contract is neither written nor shared',async()=>{
  for(const invalid of [{...body,format:'ritmo-export-v2'},{...body,entities:undefined},{...body,email:'not-an-email'},null,'texto']) {
    const f=files();
    await assert.rejects(exportAccount(async()=>invalid,f.fake,'ritmo-export-2026-12-19.json'),/invalid_response/);
    assert.deepEqual(f.calls,[]);
  }
});

test('an answer that arrives after the account changed is never written or shared',async()=>{
  const f=files();
  await assert.rejects(exportAccount(async()=>body,f.fake,'ritmo-export-2026-12-19.json',()=>false),/session_locked/);
  assert.deepEqual(f.calls,[]);
});

test('a download failure reaches the caller untouched, with nothing written',async()=>{
  const f=files();
  await assert.rejects(exportAccount(async()=>{throw new SyncHttpError(429,'rate_limited','60');},f.fake,'x.json'),
    (error:unknown)=>error instanceof SyncHttpError&&error.status===429&&error.retryAfter==='60');
  assert.deepEqual(f.calls,[]);
});

test('the export request carries the session and the client headers; an expired token is renewed once',async t=>{
  const tokens:boolean[]=[],seen:{url:string;init:RequestInit|undefined}[]=[];
  const answers=[Response.json({error:{code:'session_invalid'}},{status:401}),Response.json(body)];
  t.mock.method(globalThis,'fetch',async(url:RequestInfo|URL,init?:RequestInit)=>{seen.push({url:String(url),init});return answers.shift()!;});
  const http=new HttpAccount('https://ritmo.example.test',async force=>{tokens.push(force);return force?'renewed':'current';});
  assert.deepEqual(await http.export(),body);
  assert.deepEqual(tokens,[false,true]);
  assert.equal(seen[0]!.url,'https://ritmo.example.test/api/v1/account/export');
  assert.equal(seen[0]!.init?.method,'GET');
  const headers=seen[1]!.init?.headers as Record<string,string>;
  assert.equal(headers.Authorization,'Bearer renewed');
  assert.equal(headers['X-Ritmo-Protocol'],'m1.1');assert.ok(headers['X-App-Version']);
});
