import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {HttpAccount} from '../../src/core/account/http-account.ts';
import {refusalOutcome} from '../../src/core/identity/account-deleted.ts';
import {HttpIdentity} from '../../src/core/identity/http-identity.ts';
import * as validate from '../../src/core/sync/generated/validate.cjs';
import {HttpSync,synchronize} from '../../src/core/sync/synchronize.ts';
import {openTestStore} from '../support/store.ts';

const origin=process.env.RITMO_TEST_API;
assert.ok(origin,'RITMO_TEST_API must point to the disposable integration server');
const id=()=>{const value=randomUUID();return value.slice(0,14)+'7'+value.slice(15);};
const context={timezone:'UTC',dayStartHour:4};

type Export={email:string;accountId:string;entities:{kind:string;value:{id?:string;habitId?:string;title?:string}}[]};
async function rejection(work:Promise<unknown>):Promise<unknown> {
 try {await work;} catch(error) {return error;}
 assert.fail('the request should have been refused');
}

test('REQ-CTA-011/012: export, deletion confirmed by password, the other device learns it, and the same e-mail starts empty',async(t)=>{
 const deviceA=id(),deviceB=id(),habitId=id(),identity=new HttpIdentity(origin);
 const email=id()+'@example.test',password='fixture-password';
 const first=await identity.register(email,password,'Pessoa A',deviceA);
 const second=await identity.login(email,password,deviceB);
 const apiA=new HttpSync(origin,first.accountId,()=>first.accessToken,id);
 const apiB=new HttpSync(origin,second.accountId,()=>second.accessToken,id);
 const accountA=new HttpAccount(origin,async()=>first.accessToken);
 const directory=mkdtempSync(join(tmpdir(),'ritmo-account-privacy-'));
 const a=openTestStore(join(directory,'a.db'),first.accountId,deviceA);
 const b=openTestStore(join(directory,'b.db'),first.accountId,deviceB);
 t.after(()=>{a.close();b.close();rmSync(directory,{recursive:true,force:true});});

 await synchronize(a,apiA);
 a.enqueue({type:'profile.setOnboarding',timeContext:context,completed:true,analyticsConsent:false},id(),'2026-12-10T12:00:00Z');
 a.enqueue({type:'habit.create',habitId,title:'Ler',habitType:'binary',scheduleKind:'daily',startDayKey:'2026-12-10',
  timeContext:context,iconKey:null,colorToken:null,sortOrder:0,reminderTimes:[]},id(),'2026-12-10T12:00:00Z');
 await synchronize(a,apiA);await synchronize(b,apiB);

 // Export: the contract shape, the account's e-mail and its habit.
 const exported=await accountA.export() as Export;
 assert.equal(validate.AccountExport(exported),true,'the export follows the contract');
 assert.equal(exported.email,email);
 assert.equal(exported.accountId,first.accountId);
 assert.ok(exported.entities.some(entity=>entity.kind==='habit'&&entity.value.title==='Ler'),'the habit is exported');
 assert.ok(!exported.entities.some(entity=>entity.kind==='calendarEvent'||entity.kind==='tombstone'));

 // A wrong password is 403, never a lost session, and changes nothing.
 const wrong=await rejection(accountA.delete('wrong-password'));
 assert.equal(refusalOutcome(wrong),'keep');
 assert.ok((await accountA.export() as Export).entities.some(entity=>entity.kind==='habit'),'nothing was deleted');

 await accountA.delete(password);

 // Device B: sync and refresh both prove the deletion, which erases its local data (G271).
 const pushed=await rejection(synchronize(b,apiB));
 assert.equal(refusalOutcome(pushed),'erase_account');
 const renewed=await rejection(identity.refresh(second.refreshToken));
 assert.equal(refusalOutcome(renewed),'erase_account');
 // Revocation stays quiet; login with the old e-mail is just wrong credentials.
 await identity.revoke(second.revokeToken);
 await assert.rejects(identity.login(email,password,deviceB),/invalid_credentials|credentials/);

 // G273: the same e-mail registers again at once, as a new and empty account.
 const again=await identity.register(email,password,'Pessoa A de novo',id());
 assert.notEqual(again.accountId,first.accountId);
 const fresh=await new HttpAccount(origin,async()=>again.accessToken).export() as Export;
 assert.equal(fresh.email,email);
 assert.ok(!fresh.entities.some(entity=>entity.kind==='habit'),'the new account inherits nothing');
});
