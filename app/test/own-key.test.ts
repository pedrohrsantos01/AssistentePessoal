import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HttpAssistant} from '../src/core/assistant/http-assistant.ts';
import type {OwnKeyTransport} from '../src/core/assistant/http-own-key.ts';
import {SyncHttpError} from '../src/core/sync/synchronize.ts';
import {MODELS_SHOWN,OwnKey,cleanKey,findModels} from '../src/features/assistant/own-key.ts';
import type {AiCredentialState} from '../src/core/sync/protocol.ts';
import {pt} from '../src/i18n/pt-BR.ts';
// REQ-IA-019/020: the own key goes straight to the server, once, and stays out of everything the app keeps.

const KEY='sk-or-v1-teste-0123456789-WXYZ';
const openrouter={id:'openrouter',label:'OpenRouter',country:'US'},deepseek={id:'deepseek',label:'DeepSeek',country:'CN'};
const none:AiCredentialState={available:true,providers:[openrouter,deepseek],credential:null};
const saved:AiCredentialState={...none,credential:{provider:openrouter,model:'maker/model-a',keyLast4:'WXYZ',updatedAt:'2026-12-21T12:00:00Z'}};

test('the four operations go to /api/v1/ai/credential with the bearer, and the key only in the body',async()=>{
 const seen:{url:string;method:string;body:unknown;headers:Record<string,string>}[]=[],original=globalThis.fetch;
 const answers=[Response.json(none),Response.json({models:[{id:'maker/model-a',label:'Model A'}]}),Response.json(saved),Response.json(none),
  Response.json({error:{code:'ai_key_rejected',message:'x'}},{status:422}),Response.json({...saved,credential:{...saved.credential,keyLast4:KEY}})];
 globalThis.fetch=(async(url:string|URL|Request,init?:RequestInit)=>{
  seen.push({url:String(url),method:init?.method??'GET',body:init?.body?JSON.parse(String(init.body)):undefined,headers:init?.headers as Record<string,string>});
  return answers.shift()!;
 }) as typeof fetch;
 try {
  const api=new HttpAssistant('https://ritmo.test',async()=>'token').ownKey;
  assert.deepEqual(await api.state(),none);
  assert.deepEqual(await api.models({provider:'openrouter',key:KEY}),[{id:'maker/model-a',label:'Model A'}]);
  assert.deepEqual(await api.save({provider:'openrouter',model:'maker/model-a',key:KEY}),saved);
  assert.deepEqual(await api.remove(),none);
  await assert.rejects(api.save({provider:'openrouter',model:'maker/model-a',key:KEY}),(error:unknown)=>error instanceof SyncHttpError&&error.status===422&&error.code==='ai_key_rejected'&&!String(error.stack).includes(KEY));
  // More than the last 4 characters is outside the contract, never accepted.
  await assert.rejects(api.state(),/invalid_response/);
  assert.deepEqual(seen.slice(0,4).map(item=>[item.method,item.url]),[['GET','https://ritmo.test/api/v1/ai/credential'],['POST','https://ritmo.test/api/v1/ai/credential/models'],
   ['PUT','https://ritmo.test/api/v1/ai/credential'],['DELETE','https://ritmo.test/api/v1/ai/credential']]);
  assert.deepEqual(seen[2]?.body,{provider:'openrouter',model:'maker/model-a',key:KEY});
  assert.ok(seen.every(item=>item.headers.Authorization==='Bearer token'&&!item.url.includes(KEY)&&!JSON.stringify(item.headers).includes(KEY)));
 } finally {globalThis.fetch=original;}
});

function store(api:Partial<OwnKeyTransport>) {
 const account={key:'a' as string|null,online:true};let refreshed=0;
 const transport:OwnKeyTransport={state:async()=>none,models:async()=>[],save:async()=>saved,remove:async()=>none,...api};
 return {own:new OwnKey(()=>transport,()=>account,async()=>{refreshed++;}),account,refreshed:()=>refreshed};
}

test('the key passes through and is never part of the view, whatever the answer',async()=>{
 const sent:unknown[]=[];
 const {own,refreshed}=store({models:async request=>{sent.push(request);return [{id:'maker/model-a',label:'A'}];},save:async request=>{sent.push(request);return saved;}});
 const views:string[]=[];own.subscribe(()=>views.push(JSON.stringify(own.state())));
 await own.load();await own.listModels('openrouter',` ${KEY.slice(0,9)}\n${KEY.slice(9)} `);
 assert.equal(await own.save('openrouter','maker/model-a',KEY),true);
 assert.deepEqual(sent,[{provider:'openrouter',key:KEY},{provider:'openrouter',key:KEY,model:'maker/model-a'}]);
 assert.equal(own.state().notice,'saved');assert.equal(own.state().models,null);assert.equal(refreshed(),1);
 // Without typing again, the saved key of the same provider serves; another provider needs its own.
 await own.listModels('openrouter','');
 assert.deepEqual(sent.at(-1),{provider:'openrouter'});
 await own.listModels('deepseek','');
 assert.equal(own.state().error,pt.ownKey.errors.ai_key_required);assert.equal(sent.length,3);
 assert.equal(await own.remove(),true);
 assert.equal(own.state().notice,'removed');assert.equal(own.state().state?.credential,null);assert.equal(refreshed(),2);
 assert.ok(views.length>0&&views.every(view=>!view.includes(KEY)&&!JSON.stringify(own).includes(KEY)));
});

test('each refusal has its own text, nothing changes, and offline nothing is sent',async()=>{
 let fails:unknown=new SyncHttpError(422,'ai_key_rejected'),calls=0;
 const {own,account,refreshed}=store({save:async()=>{calls++;throw fails;}});
 await own.load();
 for(const [status,code] of [[422,'ai_key_rejected'],[422,'ai_key_quota'],[422,'ai_model_unsupported'],[409,'ai_key_required'],[503,'ai_key_unavailable'],[504,'ai_timeout'],[503,'ai_unavailable'],[429,'rate_limited']] as const) {
  fails=new SyncHttpError(status,code);
  assert.equal(await own.save('openrouter','m',KEY),false);
  assert.equal(own.state().error,pt.ownKey.errors[code],code);assert.ok(own.state().error);
 }
 fails=new Error('network');assert.equal(await own.save('openrouter','m',KEY),false);
 assert.equal(own.state().error,pt.ownKey.errors.failed);
 assert.deepEqual(own.state().state,none);assert.equal(refreshed(),0);
 const before=calls;
 assert.equal(await own.save('openrouter','m','curta'),false);assert.equal(own.state().error,pt.ownKey.errors.key_format);
 account.online=false;
 assert.equal(await own.save('openrouter','m',KEY),false);assert.equal(own.state().error,pt.ownKey.offline);
 assert.equal(calls,before);
});

test('an answer of another account, or of a list already replaced, is dropped',async()=>{
 const pending:((models:{id:string;label:string}[])=>void)[]=[];
 const {own,account}=store({models:()=>new Promise(resolve=>{pending.push(resolve);})});
 await own.load();
 const first=own.listModels('openrouter',KEY);own.edited();
 pending[0]!([{id:'old',label:'old'}]);await first;
 assert.equal(own.state().models,null);assert.equal(own.state().busy,null);
 const second=own.listModels('openrouter',KEY);account.key='b';own.reset();
 pending[1]!([{id:'old',label:'old'}]);await second;
 assert.deepEqual(own.state(),{state:null,models:null,busy:null,error:null,notice:null});
});

test('models are found by any part of the name, a limited number at a time',()=>{
 const models=Array.from({length:MODELS_SHOWN+5},(_,index)=>({id:`maker/model-${index}`,label:`Model ${index}`})).concat({id:'other/fast-one',label:'Rápido'});
 assert.equal(findModels(models,'').shown.length,MODELS_SHOWN);assert.equal(findModels(models,'').more,6);
 assert.deepEqual(findModels(models,'FAST other').shown.map(item=>item.id),['other/fast-one']);
 assert.deepEqual(findModels(models,'nada'),{shown:[],more:0});
 assert.equal(cleanKey(' ab\r\ncd '),'abcd');
});
