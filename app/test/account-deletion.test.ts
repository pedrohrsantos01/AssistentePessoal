import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {refusalOutcome} from '../src/core/identity/account-deleted.ts';
import {accountProblem} from '../src/core/account/failure.ts';
import {IdentityHttpError} from '../src/core/identity/http-identity.ts';
import {SyncHttpError} from '../src/core/sync/synchronize.ts';
import {openLocalSession} from '../src/core/identity/session-opening.ts';
import {openingFixture} from './support/opening.ts';
import {id,command,at,day} from './support/scheduler.ts';

// REQ-CTA-011 (Q351/G271), spec/01 edge cases 5 and 8: only `account_deleted` proves a deletion.
const origin='https://ritmo.example.test';
const deleted=()=>Response.json({error:{code:'account_deleted',requestId:id(30),fields:[],retryAfterSeconds:null}},{status:401});
const refused=(status:number,code:string,headers?:Record<string,string>)=>
  Response.json({error:{code,requestId:id(31),fields:[],retryAfterSeconds:null}},{status,...(headers?{headers}:{})});

test('the decision: account_deleted erases, any other 401 asks for login, 403 and the rest keep everything',()=>{
  assert.equal(refusalOutcome(new SyncHttpError(401,'account_deleted')),'erase_account');
  assert.equal(refusalOutcome(new IdentityHttpError(401,'account_deleted')),'erase_account');
  assert.equal(refusalOutcome(new SyncHttpError(401,'session_invalid')),'reauthenticate');
  assert.equal(refusalOutcome(new IdentityHttpError(401,'session_invalid')),'reauthenticate');
  assert.equal(refusalOutcome(new Error('authentication_required')),'reauthenticate');
  // A wrong password on deletion is never a lost session (Q349).
  assert.equal(refusalOutcome(new SyncHttpError(403,'invalid_credentials')),'keep');
  // The code alone, without 401, proves nothing.
  assert.equal(refusalOutcome(new SyncHttpError(400,'account_deleted')),'keep');
  for(const error of [new SyncHttpError(429,'rate_limited'),new SyncHttpError(503,'temporarily_unavailable'),new TypeError('Network request failed'),'account_deleted',null])
    assert.equal(refusalOutcome(error),'keep');
});

test('what the person is told: wrong password, wait, offline, unavailable, login again, update',()=>{
  const now=Date.parse(at);
  assert.deepEqual(accountProblem(new SyncHttpError(403,'invalid_credentials'),now),{kind:'wrongPassword'});
  assert.deepEqual(accountProblem(new SyncHttpError(429,'rate_limited','90'),now),{kind:'rateLimited',minutes:2});
  assert.deepEqual(accountProblem(new SyncHttpError(429,'rate_limited'),now),{kind:'rateLimited',minutes:null});
  assert.deepEqual(accountProblem(new SyncHttpError(503,'temporarily_unavailable'),now),{kind:'unavailable'});
  assert.deepEqual(accountProblem(new Error('invalid_response'),now),{kind:'unavailable'});
  assert.deepEqual(accountProblem(new TypeError('Network request failed'),now),{kind:'offline'});
  assert.deepEqual(accountProblem(new SyncHttpError(401,'session_invalid'),now),{kind:'reauth'});
  assert.deepEqual(accountProblem(new Error('authentication_required'),now),{kind:'reauth'});
  assert.deepEqual(accountProblem(new SyncHttpError(426,'unsupported_version'),now),{kind:'update'});
  assert.deepEqual(accountProblem(new SyncHttpError(400,'invalid_request'),now),{kind:'failed'});
});

test('account_deleted on sync erases only that account: its database, pending work and credentials (edge case 8)',async t=>{
  const f=openingFixture();const owner=await openLocalSession(f.storage,f.vault,f.identity,f.nextId);
  try {
    // A keeps pending work after an offline logout; B is then used and deleted elsewhere.
    await owner.session.login('a','fixture-password');
    const pendingA=owner.session.account().enqueue(command,id(10),at);
    await owner.session.logout();
    await owner.session.login('b','fixture-password');
    owner.session.account().enqueue({...command,title:'Conta B'},id(11),at);
    const keysA=[...f.values.keys()].filter(key=>f.values.get(key)?.includes(id(1)));
    assert.equal(keysA.length,1);
    const requests:string[]=[];
    t.mock.method(globalThis,'fetch',async(url:RequestInfo|URL)=>{requests.push(String(url));return deleted();});
    await assert.rejects(owner.session.synchronize(origin));
    // Not renewed: the deletion is final.
    assert.equal(requests.length,1);
    assert.equal(owner.session.accountDeleted(),true);
    assert.equal(owner.session.localState(),'locked');
    assert.throws(()=>owner.session.account(),/session_locked/);
    assert.equal(existsSync(f.path(id(99))),false);
    assert.ok([...f.values.values()].every(value=>!value.includes(id(99))));
    // A is untouched: its database, its pending intention and its revocation.
    assert.equal(existsSync(f.path(id(1))),true);
    for(const key of keysA) assert.ok(f.values.has(key));
    await owner.session.login('a','fixture-password');
    assert.equal(owner.session.accountDeleted(),false);
    assert.deepEqual(owner.session.account().operations(),[pendingA]);
    assert.equal(owner.session.account().view(day).habits[0]?.title,'Caminhar');
  } finally {owner.close();f.close();}
});

test('session_invalid on sync preserves the data, the pending work and the database (edge case 5)',async t=>{
  const f=openingFixture();const owner=await openLocalSession(f.storage,f.vault,f.identity,f.nextId);
  try {
    await owner.session.login('a','fixture-password');
    const pending=owner.session.account().enqueue(command,id(10),at);
    f.identity.refresh=async()=>{throw new IdentityHttpError(401,'session_invalid');};
    t.mock.method(globalThis,'fetch',async()=>refused(401,'session_invalid'));
    await assert.rejects(owner.session.synchronize(origin),(error:unknown)=>refusalOutcome(error)==='reauthenticate');
    assert.equal(owner.session.accountDeleted(),false);
    assert.equal(owner.session.localState(),'active');
    assert.deepEqual(owner.session.account().operations(),[pending]);
    assert.equal(existsSync(f.path(id(1))),true);
  } finally {owner.close();f.close();}
});

test('a refresh refused with account_deleted erases the account like any other request',async()=>{
  const f=openingFixture();const owner=await openLocalSession(f.storage,f.vault,f.identity,f.nextId);
  try {
    await owner.session.login('a','fixture-password');
    owner.session.account().enqueue(command,id(10),at);
    f.identity.refresh=async()=>{throw new IdentityHttpError(401,'account_deleted');};
    await assert.rejects(owner.session.accessToken(true),(error:unknown)=>refusalOutcome(error)==='erase_account');
    assert.equal(owner.session.accountDeleted(),true);
    assert.equal(existsSync(f.path(id(1))),false);
    assert.equal(f.values.size,0);
    owner.session.dismissAccountDeleted();assert.equal(owner.session.accountDeleted(),false);
  } finally {owner.close();f.close();}
});

test('deletion sends the password and EXCLUIR; a wrong password (403) changes nothing and is not a lost session',async t=>{
  const f=openingFixture();const owner=await openLocalSession(f.storage,f.vault,f.identity,f.nextId);
  try {
    await owner.session.login('a','fixture-password');
    const pending=owner.session.account().enqueue(command,id(10),at),stored=new Map(f.values);
    const sent:{url:string;init:RequestInit|undefined}[]=[];
    t.mock.method(globalThis,'fetch',async(url:RequestInfo|URL,init?:RequestInit)=>{sent.push({url:String(url),init});return refused(403,'invalid_credentials');});
    await assert.rejects(owner.session.deleteAccount(origin,'wrong-password'),(error:unknown)=>error instanceof SyncHttpError&&error.status===403);
    assert.equal(sent.length,1);
    assert.equal(sent[0]!.url,origin+'/api/v1/account/delete');
    assert.equal(sent[0]!.init?.method,'POST');
    assert.deepEqual(JSON.parse(String(sent[0]!.init?.body)),{password:'wrong-password',confirmation:'EXCLUIR'});
    const headers=sent[0]!.init?.headers as Record<string,string>;
    assert.equal(headers['X-Ritmo-Protocol'],'m1.1');assert.ok(headers['X-App-Version']);
    assert.equal(headers.Authorization,'Bearer access-fixture-'+id(1));
    assert.equal(owner.session.localState(),'active');
    assert.equal(owner.session.accountDeleted(),false);
    assert.deepEqual(owner.session.account().operations(),[pending]);
    assert.deepEqual(f.values,stored);
  } finally {owner.close();f.close();}
});

test('a confirmed deletion (204) erases the account here; already deleted elsewhere (401 account_deleted) too',async t=>{
  for(const answer of [()=>new Response(null,{status:204}),deleted]) {
    const f=openingFixture();const owner=await openLocalSession(f.storage,f.vault,f.identity,f.nextId);
    try {
      await owner.session.login('a','fixture-password');
      owner.session.account().enqueue(command,id(10),at);
      const fetch=t.mock.method(globalThis,'fetch',async()=>answer());
      await owner.session.deleteAccount(origin,'fixture-password');
      assert.equal(fetch.mock.callCount(),1);fetch.mock.restore();
      assert.equal(owner.session.accountDeleted(),true);
      assert.equal(owner.session.localState(),'locked');
      assert.equal(existsSync(f.path(id(1))),false);
      assert.equal(f.values.size,0);
      // Restarting finds no session and no database of the deleted account.
      owner.close();
      const reopened=await openLocalSession(f.storage,f.vault,f.identity,f.nextId);
      try {
        assert.equal(reopened.session.localState(),'locked');
        assert.equal(reopened.session.networkState().key,null);
        assert.equal(existsSync(f.path(id(1))),false);
      } finally {reopened.close();}
    } finally {owner.close();f.close();}
  }
});

test('a failed erase keeps the account readable and the next refusal erases it again',async t=>{
  const f=openingFixture();const remove=f.storage.remove;let failing=true;
  f.storage.remove=name=>{if(failing) throw new Error('storage_busy');remove(name);};
  const owner=await openLocalSession(f.storage,f.vault,f.identity,f.nextId);
  try {
    await owner.session.login('a','fixture-password');
    const pending=owner.session.account().enqueue(command,id(10),at);
    t.mock.method(globalThis,'fetch',async()=>deleted());
    await assert.rejects(owner.session.synchronize(origin));
    assert.equal(owner.session.accountDeleted(),false);
    assert.deepEqual(owner.session.account().operations(),[pending]);
    failing=false;
    await assert.rejects(owner.session.synchronize(origin));
    assert.equal(owner.session.accountDeleted(),true);
    assert.equal(existsSync(f.path(id(1))),false);
  } finally {owner.close();f.close();}
});

test('the Agenda connection and the export also erase on account_deleted; neither renews the session first',async t=>{
  for(const request of [(session:Awaited<ReturnType<typeof openLocalSession>>['session'])=>session.agenda(origin).disconnect(),
    (session:Awaited<ReturnType<typeof openLocalSession>>['session'])=>session.exportAccount(origin)]) {
    const f=openingFixture();const owner=await openLocalSession(f.storage,f.vault,f.identity,f.nextId);
    try {
      await owner.session.login('a','fixture-password');
      let refreshes=0;f.identity.refresh=async()=>{refreshes++;throw new IdentityHttpError(401,'account_deleted');};
      const fetch=t.mock.method(globalThis,'fetch',async()=>deleted());
      await assert.rejects(request(owner.session),(error:unknown)=>refusalOutcome(error)==='erase_account');
      assert.equal(fetch.mock.callCount(),1);assert.equal(refreshes,0);fetch.mock.restore();
      assert.equal(owner.session.accountDeleted(),true);
      assert.equal(existsSync(f.path(id(1))),false);
    } finally {owner.close();f.close();}
  }
});
