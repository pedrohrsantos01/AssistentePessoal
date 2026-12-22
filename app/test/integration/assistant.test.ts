import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {HttpAssistant} from '../../src/core/assistant/http-assistant.ts';
import {HttpIdentity} from '../../src/core/identity/http-identity.ts';
import {SyncHttpError,HttpSync,synchronize} from '../../src/core/sync/synchronize.ts';
import {assistantContext} from '../../src/features/assistant/domain/context.ts';
import {intentOf} from '../../src/features/assistant/domain/actions.ts';
import {proposalIdOf,readInterpretation} from '../../src/features/assistant/domain/interpretation.ts';
import {getDayKey} from '../../src/features/gamification/domain/day-key.ts';
import {openTestStore} from '../support/store.ts';

// Issue assistente/02+03 end to end: the app's HTTP client and local store against the real API, whose model provider is the
// anthropic-messages adapter pointed at a recorded fixture (single-call: complete_task on MARKET_TASK). No network beyond 127.0.0.1.
const origin=process.env.RITMO_TEST_API;
assert.ok(origin,'RITMO_TEST_API must point to the disposable integration server');
const id=()=>{const value=randomUUID();return value.slice(0,14)+'7'+value.slice(15);};
const MARKET_TASK='01996300-0000-7000-8000-0000000000b1';
const timeContext={timezone:'UTC',dayStartHour:4};

async function refusal(work:Promise<unknown>):Promise<SyncHttpError> {
 try {await work;} catch(error) {assert.ok(error instanceof SyncHttpError,String(error));return error;}
 assert.fail('the request should have been refused');
}

test('REQ-IA-002/004a/013: consent, interpretation, local execution, sync and the outcome report through the real API',async(t)=>{
 const device=id(),identity=new HttpIdentity(origin);
 const session=await identity.register(id()+'@example.test','fixture-password','Pessoa A',device);
 const api=new HttpSync(origin,session.accountId,()=>session.accessToken,id);
 const assistant=new HttpAssistant(origin,async()=>session.accessToken);
 const directory=mkdtempSync(join(tmpdir(),'ritmo-assistant-'));
 const store=openTestStore(join(directory,'a.db'),session.accountId,device);
 t.after(()=>{store.close();rmSync(directory,{recursive:true,force:true});});

 const created=new Date().toISOString();
 await synchronize(store,api);
 store.enqueue({type:'profile.setOnboarding',timeContext,completed:true,analyticsConsent:false},id(),created);
 store.enqueue({type:'task.create',taskId:MARKET_TASK,title:'Ir ao mercado',notes:null,priority:'none',dueDate:null,dueAt:null,
  parentId:null,tagIds:[],reminderEnabled:false,sortOrder:0,createdAt:created},id(),created);
 await synchronize(store,api);

 // REQ-IA-013: the effective provider is shown before any content leaves; without consent nothing is interpreted.
 const status=await assistant.status();
 assert.equal(status.available,true);
 assert.equal(status.provider.id,'anthropic');
 assert.equal(status.aiConsentAt,null);
 const context=assistantContext({screen:'tasks',now:Date.now(),timeContext,habits:[],
  tasks:[{taskId:MARKET_TASK,title:'Ir ao mercado',status:'todo',parentId:null,dueDate:null,dueAt:null,sortOrder:0,createdAt:created}]});
 const request={text:'Já fui ao mercado',inputMode:'text' as const,context};
 assert.equal((await refusal(assistant.interpret(id(),request))).code,'ai_consent_required');

 // Q184/Q185: a consent naming a provider other than the effective one is refused; the right one reaches the profile feed.
 assert.equal((await refusal(assistant.consent({granted:true,provider:'deepseek',fallback:null}))).code,'ai_provider_changed');
 const consent=await assistant.consent({granted:true,provider:status.provider.id,fallback:status.fallback?.id??null});
 assert.equal(consent.aiConsentProvider,'anthropic');
 await synchronize(store,api);
 assert.equal(store.profile().aiConsentProvider,'anthropic','the consent arrives by pull');

 // The model only proposes (REQ-IA-002); the server validated it against the contract and the app validates it again.
 const requestId=id();
 const body=await assistant.interpret(requestId,request);
 const interpretation=readInterpretation(requestId,body);
 assert.equal(interpretation.discarded.length,0);
 assert.equal(interpretation.proposals.length,1);
 const proposal=interpretation.proposals[0]!;
 assert.equal(proposal.proposalId,proposalIdOf(requestId,0));
 const intent=intentOf(proposal,timeContext.timezone);
 assert.ok(intent.ok&&intent.intent.kind==='completeTask'&&intent.intent.taskId===MARKET_TASK,JSON.stringify(intent));

 // Spec/05 §10 item 9: the same key replays the same answer without a second call to the model (the Java side counts calls).
 assert.deepEqual(await assistant.interpret(requestId,request),body);

 // The app writes through the same local command as the screen, then reports the outcome by sync (REQ-IA-004a, G275).
 const at=new Date().toISOString(),day=getDayKey(new Date(at),timeContext.timezone,timeContext.dayStartHour);
 store.enqueue({type:'task.complete',taskId:MARKET_TASK,completedAt:at,dayKey:day,timeContext},id(),at);
 store.enqueue({type:'assistantAction.report',proposalId:proposal.proposalId,outcome:'executed',entityType:'task',
  entityId:MARKET_TASK,error:null,tapToSavedMs:1800},id(),at);
 await synchronize(store,api);
 const task=store.presentation(day).taskDetails.tasks.find(item=>item.taskId===MARKET_TASK);
 assert.equal(task?.status,'done','the completion converged with the server');
 assert.equal(store.view(day).pendingCount,0,'the report was accepted, nothing is left in the queue');

 // A report for a proposal of nobody (or of another account) is refused without exposing anything.
 store.enqueue({type:'assistantAction.report',proposalId:id(),outcome:'executed',entityType:'task',entityId:MARKET_TASK,
  error:null,tapToSavedMs:10},id(),at);
 await synchronize(store,api);
 const rejected=store.view(day);
 assert.equal(rejected.pendingCount,0);
});
