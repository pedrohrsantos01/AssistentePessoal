import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HttpAssistant} from '../src/core/assistant/http-assistant.ts';
import {SyncHttpError} from '../src/core/sync/synchronize.ts';
// REQ-IA-001/013 (spec/13 §24): the online endpoints of the assistant, with the bearer of the session and no provider key.

type Seen={url:string;method:string;headers:Record<string,string>;body:unknown};
function stub(answers:Response[]) {
 const seen:Seen[]=[],original=globalThis.fetch;
 globalThis.fetch=(async(url:string|URL|Request,init?:RequestInit)=>{
  seen.push({url:String(url),method:init?.method??'GET',headers:init?.headers as Record<string,string>,body:init?.body?JSON.parse(String(init.body)):undefined});
  const answer=answers.shift();if(!answer) throw new Error('unexpected_request');return answer;
 }) as typeof fetch;
 return {seen,restore(){globalThis.fetch=original;}};
}
const status={provider:{id:'deepseek',label:'DeepSeek',country:'CN'},fallback:null,aiConsentAt:null,aiConsentProvider:null,quota:{dayKey:'2026-09-25',limit:20,used:0},available:true};

test('status, consent and interpret go to /api/v1 with the bearer; the request id is the Idempotency-Key',async()=>{
 const tokens:boolean[]=[];
 const fake=stub([Response.json(status),Response.json({aiConsentAt:'2026-09-25T13:00:00Z',aiConsentProvider:'deepseek'}),Response.json({requestId:'r',proposals:[],clarify:null})]);
 try {
  const api=new HttpAssistant('https://ritmo.test',async force=>{tokens.push(force);return 'token';});
  assert.deepEqual(await api.status(),status);
  assert.deepEqual(await api.consent({granted:true,provider:'deepseek',fallback:null}),{aiConsentAt:'2026-09-25T13:00:00Z',aiConsentProvider:'deepseek'});
  const context={screen:'tasks' as const,now:'2026-09-25T13:00:00.000Z',timeContext:{timezone:'UTC',dayStartHour:4},habits:[],tasks:[]};
  await api.interpret('01996300-0000-7000-8000-000000000001',{text:'oi',inputMode:'text',context});
  assert.deepEqual(fake.seen.map(item=>[item.method,item.url]),[['GET','https://ritmo.test/api/v1/ai/status'],['PUT','https://ritmo.test/api/v1/me/consents'],
   ['POST','https://ritmo.test/api/v1/ai/interpret']]);
  assert.deepEqual(fake.seen[1]?.body,{ai:{granted:true,provider:'deepseek',fallback:null}});
  assert.equal(fake.seen[2]?.headers['Idempotency-Key'],'01996300-0000-7000-8000-000000000001');
  assert.deepEqual(fake.seen[2]?.body,{text:'oi',inputMode:'text',context});
  assert.ok(fake.seen.every(item=>item.headers.Authorization==='Bearer token'));
  assert.deepEqual(tokens,[false,false,false]);
 } finally {fake.restore();}
});

test('a 401 renews the token once; error codes and an invalid answer are failures, never success',async()=>{
 const tokens:boolean[]=[];
 const fake=stub([new Response('{}',{status:401}),Response.json(status),
  Response.json({error:{code:'ai_provider_changed',message:'x'}},{status:409}),
  Response.json({...status,provider:{id:'X',label:'',country:'Brasil'}})]);
 try {
  const api=new HttpAssistant('https://ritmo.test',async force=>{tokens.push(force);return force?'new':'old';});
  assert.deepEqual(await api.status(),status);
  assert.deepEqual(tokens,[false,true]);
  await assert.rejects(api.consent({granted:true,provider:'deepseek',fallback:null}),(error:unknown)=>error instanceof SyncHttpError&&error.status===409&&error.code==='ai_provider_changed');
  await assert.rejects(api.status(),/invalid_response/);
 } finally {fake.restore();}
});
