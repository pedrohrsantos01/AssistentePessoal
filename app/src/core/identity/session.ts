import {HttpAgenda,type AgendaTransport} from '../agenda/http-agenda.ts';
import {HttpAccount} from '../account/http-account.ts';
import {HttpAssistant,type AssistantTransport} from '../assistant/http-assistant.ts';
import {refusalOutcome} from './account-deleted.ts';
import {LocalRecoveryRequired,type DatabaseRecovery} from '../db/local-migrations.ts';
import {Compatibility} from '../sync/compatibility.ts';
import {failureKind} from '../sync/retry.ts';
import {CLIENT,type ClientVersion} from '../sync/client-version.ts';
import {HttpSync,synchronize} from '../sync/synchronize.ts';
import * as validate from '../sync/generated/validate.cjs';
import type {AccountStore} from '../db/account-store.ts';
import {InstallationStore} from './installation-store.ts';
import type {Credentials,IdentityTransport,RenewedCredentials,SecureVault} from './types.ts';

/** Q342/G263: 401 or another 4xx refusal is final; 408, 426, 429, 5xx, timeouts and unreadable answers keep the refresh. */
function refusedRefresh(error:unknown):boolean {
  if(!(error instanceof Error)) return false;
  if(error.message==='session_mismatch'||error.message==='authentication_required') return true;
  if(!('status' in error)||typeof error.status!=='number') return false;
  return error.status>=400&&error.status<500&&![408,426,429].includes(error.status);
}

type OpenAccount=(accountId:string,guard:(write?:boolean)=>void)=>Promise<AccountStore>;
export type IdentitySource=IdentityTransport|((compatibility:Compatibility)=>IdentityTransport);
export type VaultRecovery={unavailable:boolean;cleanupPending:boolean};
export class Session {
  private vaultUnavailable=false;
  vaultRecovery():VaultRecovery {
    const current=this.control.state();
    return {unavailable:this.vaultUnavailable,cleanupPending:this.control.keys().some(key=>key.purpose==='credentials'&&
      (current.session_state!=='active'||key.key!==current.credentials_key))};
  }
  private markVault(unavailable:boolean) {
    if(this.vaultUnavailable===unavailable) return;
    this.vaultUnavailable=unavailable;this.notify();
  }
  private assertVault() {if(this.vaultUnavailable) throw new Error('vault_unavailable');}
  private async protectedOperation<T>(request:()=>Promise<T>,generation:number):Promise<T> {
    let value:T;
    try {value=await request();} catch {
      this.assertGeneration(generation);this.markVault(true);throw new Error('vault_unavailable');
    }
    this.assertGeneration(generation);return value;
  }
  async retryVault():Promise<VaultRecovery> {await this.restore();return this.vaultRecovery();}

  private listeners=new Set<()=>void>();
  subscribe(listener:()=>void) {this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};}
  private notify() {for(const listener of this.listeners) listener();}
  networkState() {
    const state=this.control.state();
    return {vaultUnavailable:this.vaultUnavailable,updateRequired:!this.compatibility.requestsAllowed(),key:this.store&&state.session_state==='active'?state.selected_account_id+':'+state.session_generation:null,
      revocations:state.session_state!=='logging_out'&&this.control.keys().some(key=>key.purpose==='revocation'&&
        (state.session_state!=='active'||key.key!==state.revoke_key))};
  }
  private databaseFailure:LocalRecoveryRequired|null=null;
  private openEpoch=0;
  databaseRecovery():DatabaseRecovery|null {return this.databaseFailure?.diagnostic('account')??null;}
  retryDatabase():Promise<void> {
    const generation=this.control.state().session_generation,epoch=this.openEpoch;
    return this.exclusive(async()=>{
      this.assertGeneration(generation);if(epoch!==this.openEpoch) throw new Error('session_locked');
      if(!this.store) await this.openCurrent();
    });
  }
  private store:AccountStore|null=null;
  private credentials:Credentials|null=null;
  private serial:Promise<unknown>=Promise.resolve();
  private compatibility:Compatibility;
  private identity:IdentityTransport;
  localState() {return this.control.state().session_state;}
  access() {return this.compatibility.status();}
  /** `discard` deletes the local database of a deleted account (REQ-CTA-011); without it, nothing is ever erased. */
  constructor(private control:InstallationStore,private vault:SecureVault,identity:IdentitySource,
    private open:OpenAccount,private nextId:()=>string,client:ClientVersion=CLIENT,
    private discard:(account:string)=>void|Promise<void>=()=>{throw new Error('local_discard_unavailable');}) {
    this.compatibility=new Compatibility(control,client,()=>this.notify());
    this.identity=typeof identity==='function'?identity(this.compatibility):identity;
  }
  private exclusive<T>(work:()=>Promise<T>):Promise<T> {
    const result=this.serial.then(work);this.serial=result.catch(()=>undefined);return result;
  }
  private assertGeneration(generation:number) {
    if(this.control.state().session_generation!==generation) throw new Error('session_locked');
  }
  private async openCurrent() {
    const state=this.control.state();
    if(state.session_state!=='active'||!state.selected_account_id) return;
    const generation=state.session_generation,account=state.selected_account_id,epoch=this.openEpoch;
    const guard=(write=false)=>{
      const current=this.control.state();
      if(epoch!==this.openEpoch||current.session_generation!==generation||current.session_state!=='active'||current.selected_account_id!==account)
        throw new Error('session_locked');
      if(write) this.compatibility.assertWritable();
    };
    let opened:AccountStore|undefined;
    try {opened=await this.open(account,guard);guard();this.store=opened;if(this.credentials?.profile.plan==='free') opened.seedProfile({...this.credentials.profile,plan:this.credentials.profile.plan});this.databaseFailure=null;this.notify();}
    catch(error) {
      opened?.close();guard();
      this.databaseFailure=error instanceof LocalRecoveryRequired?error:new LocalRecoveryRequired('account-'+account+'.db','local_initialization_failed',error,'initialize');
      this.notify();
    }
  }
  account():AccountStore {
    if(!this.store||this.control.state().session_state!=='active') throw new Error('session_locked');
    return this.store;
  }
  login(email:string,password:string) {
    return this.authenticate(device=>this.identity.login(email,password,device));
  }
  register(email:string,password:string,displayName:string) {
    return this.authenticate(device=>this.identity.register(email,password,displayName,device));
  }
  private async identityRequest<T>(request:()=>Promise<T>):Promise<T> {
    this.assertVault();this.compatibility.assertRequestAllowed();
    const generation=this.control.state().session_generation;
    try {
      const result=await request();this.assertGeneration(generation);this.compatibility.assertRequestAllowed();return result;
    } catch(error) {
      this.assertGeneration(generation);
      if(failureKind(error)==='update_required') this.compatibility.requireUpdate();
      throw error;
    }
  }
  private async authenticate(request:(device:string)=>Promise<Credentials>) {
    const state=this.control.state();
    if(state.session_state==='logging_out') throw new Error('session_locked');
    const session=await this.identityRequest(async()=>{
      const result=await request(state.device_id);
      if(!validate.SessionResponse(result)||result.profile.accountId!==result.accountId) throw new Error('invalid_response');
      return result;
    });
    await this.exclusive(async()=>{
      this.assertGeneration(state.session_generation);
      if(state.session_state==='active'&&state.selected_account_id!==session.accountId) throw new Error('logout_required');
      this.compatibility.accept();
      const key='ritmo.credentials.'+this.nextId(),revoke='ritmo.revocation.'+this.nextId();
      this.control.remember(revoke,'revocation',session.accountId,session.sessionId);
      await this.protectedOperation(()=>this.vault.set(revoke,session.revokeToken),state.session_generation);
      this.control.remember(key,'credentials',session.accountId,session.sessionId);
      await this.protectedOperation(()=>this.vault.set(key,JSON.stringify(session)),state.session_generation);
      this.assertGeneration(state.session_generation);
      this.close();
      this.control.activate(session.accountId,key,revoke);
      this.credentials=session;this.deleted=false;
      await this.tryCleanCredentials();
      await this.openCurrent();
    });
  }
  async synchronize(origin:string,now:()=>number=Date.now,allowed:()=>boolean=()=>true) {
    this.assertVault();this.compatibility.assertRequestAllowed();
    const store=this.account(),generation=this.control.state().session_generation;
    const api=new HttpSync(origin,store.accountId,async force=>{
      if(!allowed()) throw new Error('sync_paused');
      this.assertGeneration(generation);
      const token=await this.accessToken(force);
      this.assertGeneration(generation);if(!allowed()) throw new Error('sync_paused');return token;
    },this.nextId,this.compatibility);
    try {return await synchronize(store,api,now);}
    catch(error) {
      await this.observe(store.accountId,error);
      this.assertGeneration(generation);
      if(failureKind(error)==='update_required') this.compatibility.requireUpdate();
      throw error;
    }
  }
  /** REQ-AGD-001a: the Google connection travels online, with this session's credentials. */
  agenda(origin:string):AgendaTransport {
    this.assertVault();this.compatibility.assertRequestAllowed();
    const {session_generation:generation,selected_account_id:account}=this.control.state();
    const http=new HttpAgenda(origin,async force=>{
      this.assertGeneration(generation);
      const token=await this.accessToken(force);
      this.assertGeneration(generation);return token;
    },this.compatibility);
    const watched=<T>(request:()=>Promise<T>)=>this.watched(account,request);
    return {start:()=>watched(()=>http.start()),complete:(code,state)=>watched(()=>http.complete(code,state)),disconnect:()=>watched(()=>http.disconnect())};
  }
  /** REQ-IA-001/013: the assistant travels online with this session's credentials; a deleted account is observed as anywhere else. */
  assistant(origin:string):AssistantTransport {
    this.assertVault();this.compatibility.assertRequestAllowed();
    const {session_generation:generation,selected_account_id:account}=this.control.state();
    const http=new HttpAssistant(origin,async force=>{
      this.assertGeneration(generation);
      const token=await this.accessToken(force);
      this.assertGeneration(generation);return token;
    },this.compatibility);
    const watched=<T>(request:()=>Promise<T>)=>this.watched(account,async()=>{
      try {return await request();}
      catch(error) {if(failureKind(error)==='update_required') this.compatibility.requireUpdate();throw error;}
    });
    return {status:()=>watched(()=>http.status()),consent:change=>watched(()=>http.consent(change)),
      interpret:(requestId,request)=>watched(()=>http.interpret(requestId,request)),
      ownKey:{state:()=>watched(()=>http.ownKey.state()),models:request=>watched(()=>http.ownKey.models(request)),
        save:request=>watched(()=>http.ownKey.save(request)),remove:()=>watched(()=>http.ownKey.remove())}};
  }
  private accountApi(origin:string) {
    this.assertVault();this.compatibility.assertRequestAllowed();
    const account=this.account().accountId,generation=this.control.state().session_generation;
    const http=new HttpAccount(origin,async force=>{
      this.assertGeneration(generation);
      const token=await this.accessToken(force);
      this.assertGeneration(generation);return token;
    },this.compatibility);
    return {account,http,request:<T>(request:()=>Promise<T>)=>this.watched(account,async()=>{
      try {return await request();}
      catch(error) {if(failureKind(error)==='update_required') this.compatibility.requireUpdate();throw error;}
    })};
  }
  /** REQ-CTA-012: the `ritmo-export-v1` body of the account in use, as the server sent it (validated by the export service). */
  exportAccount(origin:string):Promise<unknown> {
    const api=this.accountApi(origin);
    return api.request(()=>api.http.export());
  }
  /**
   * REQ-CTA-011 (Q349): deletion confirmed by the server, then every local trace of the account on this device.
   * A 401 `account_deleted` means another device already deleted it: same outcome. 403 (wrong password) changes nothing.
   */
  async deleteAccount(origin:string,password:string):Promise<void> {
    const api=this.accountApi(origin);
    try {await api.request(()=>api.http.delete(password));}
    catch(error) {if(refusalOutcome(error)==='erase_account'&&this.deleted) return;throw error;}
    await this.eraseAccount(api.account);
  }
  private deleted=false;
  /** Q351/G271: true after this device erased the account in use because it was deleted, until the person dismisses it. */
  accountDeleted() {return this.deleted;}
  dismissAccountDeleted() {if(!this.deleted) return;this.deleted=false;this.notify();}
  private async watched<T>(account:string|null,request:()=>Promise<T>):Promise<T> {
    try {return await request();} catch(error) {if(account) await this.observe(account,error);throw error;}
  }
  /** Only 401 `account_deleted` erases (refusalOutcome); a failed erase is repeated by the next refusal. */
  private async observe(account:string,error:unknown) {
    if(refusalOutcome(error)!=='erase_account') return;
    try {await this.eraseAccount(account);} catch { /* The files stay; the next request is refused again and erases. */ }
  }
  /**
   * Erases one account from this device: its database (domain data, pending work, sync state, cursors, notification schedule)
   * and its credentials. Other accounts' databases, pending work and keys stay untouched (spec/01 edge case 8).
   * The database goes first: if the app stops halfway, the credentials still open an empty copy, whose next request is
   * refused with `account_deleted` and erases again.
   */
  private eraseAccount(account:string):Promise<void> {
    return this.exclusive(async()=>{
      const selected=this.control.state().selected_account_id===account;
      if(selected&&this.store) {this.openEpoch++;this.store.close();this.store=null;this.notify();}
      try {await this.discard(account);}
      catch(error) {if(selected&&this.control.state().session_state==='active') await this.openCurrent();throw error;}
      this.control.forgetAccount(account);
      if(selected) this.close();
      for(const key of this.control.keys().filter(key=>key.account_id===account)) {
        // A credential that cannot be removed now stays listed, so the usual cleanup retries it; a revocation is pointless.
        try {await this.vault.remove(key.key);this.control.forget(key.key);}
        catch {if(key.purpose==='revocation') this.control.forget(key.key);}
      }
      if(selected) {this.deleted=true;this.notify();}
    });
  }
  private renewal:Promise<string>|null=null;
  async accessToken(force=false):Promise<string> {
    this.assertVault();this.compatibility.assertRequestAllowed();
    if(this.control.state().session_state!=='active') throw new Error('session_locked');
    if(this.renewal) return this.renewal;
    const current=this.credentials;
    if(!current) throw new Error('authentication_required');
    if(!force&&Date.parse(current.accessExpiresAt)>Date.now()+30000) return current.accessToken;
    const {session_generation:generation,credentials_key:key}=this.control.state();
    // Q342: the current refresh stays stored while the request travels. A refusal that did not rotate (429, 503) or a lost
    // answer is retried with the same token, which the server accepts again for a short window; only a definitive refusal drops it.
    const renewal=this.rotate(current,generation,key);
    this.renewal=renewal;
    try {return await renewal;} finally {if(this.renewal===renewal) this.renewal=null;}
  }
  private async rotate(previous:Credentials,generation:number,previousKey:string|null):Promise<string> {
    let renewed:RenewedCredentials;
    try {
      renewed=await this.identityRequest(async()=>{
        const result=await this.identity.refresh(previous.refreshToken);
        if(!validate.RefreshResponse(result)||result.profile.accountId!==previous.accountId) throw new Error('invalid_response');
        return result;
      });
      if(renewed.accountId!==previous.accountId||renewed.sessionId!==previous.sessionId) throw new Error('session_mismatch');
    } catch(error) {
      if(refusalOutcome(error)==='erase_account') await this.observe(previous.accountId,error);
      else if(refusedRefresh(error)) await this.dropCredentials(generation,previousKey);
      throw error;
    }
    return this.exclusive(async()=>{
      this.assertGeneration(generation);
      this.compatibility.accept();
      const session={...renewed,revokeToken:previous.revokeToken};
      const key='ritmo.credentials.'+this.nextId();
      this.control.remember(key,'credentials',session.accountId,session.sessionId);
      await this.protectedOperation(()=>this.vault.set(key,JSON.stringify(session)),generation);
      this.assertGeneration(generation);
      this.control.useCredentials(key);this.credentials=session;
      await this.tryCleanCredentials();
      this.assertVault();return session.accessToken;
    });
  }
  /** A definitive refusal ends this refresh for good: online login is required, local data stays. */
  private dropCredentials(generation:number,key:string|null):Promise<void> {
    return this.exclusive(async()=>{
      const state=this.control.state();
      if(state.session_generation!==generation||state.session_state!=='active'||state.credentials_key!==key) return;
      this.control.useCredentials(null);this.credentials=null;
      await this.tryCleanCredentials();
    });
  }
  private async cleanCredentials() {
    const current=this.control.state();
    for(const key of this.control.keys().filter(key=>key.purpose==='credentials'&&
      (current.session_state!=='active'||key.key!==current.credentials_key))) {
      await this.protectedOperation(()=>this.vault.remove(key.key),current.session_generation);this.control.forget(key.key);
    }
  }
  private async tryCleanCredentials():Promise<boolean> {
    try {await this.cleanCredentials();return true;}
    catch(error) {if(!(error instanceof Error)||error.message!=='vault_unavailable') throw error;return false;}
  }
  logout():Promise<void> {
    // This durable fence precedes every await and every deletion of a secret.
    this.control.fence();
    this.close();
    return this.exclusive(async()=>{
      await this.cleanCredentials();
      this.control.lock();this.markVault(false);this.notify();
    });
  }
  flushRevocations(allowed:()=>boolean=()=>true):Promise<void> {
    return this.exclusive(async()=>{
      this.assertVault();
      for(const key of this.control.keys().filter(key=>key.purpose==='revocation')) {
        const current=this.control.state();
        if(current.session_state==='logging_out') throw new Error('session_locked');
        if(current.session_state==='active'&&current.revoke_key===key.key) continue;
        if(!allowed()) throw new Error('sync_paused');
        const token=await this.protectedOperation(()=>this.vault.get(key.key),current.session_generation);
        if(!allowed()) throw new Error('sync_paused');
        if(token) await this.identityRequest(()=>this.identity.revoke(token));
        await this.protectedOperation(()=>this.vault.remove(key.key),current.session_generation);this.control.forget(key.key);
      }
    });
  }
  async restore() {
    const generation=this.control.state().session_generation,epoch=this.openEpoch;
    if(this.control.state().session_state==='logging_out') {await this.logout();return;}
    await this.exclusive(async()=>{
      this.assertGeneration(generation);
      const state=this.control.state();let healthy=true;
      if(state.session_state==='active'&&state.credentials_key) {
        let value:string|null|undefined;
        try {value=await this.protectedOperation(()=>this.vault.get(state.credentials_key!),state.session_generation);}
        catch(error) {if(!(error instanceof Error)||error.message!=='vault_unavailable') throw error;healthy=false;}
        if(value!==undefined) {
          this.assertGeneration(state.session_generation);
          let parsed:unknown=null;
          try {parsed=value?JSON.parse(value):null;} catch { /* Invalid protected data requires online authentication. */ }
          const metadata=this.control.keys().find(key=>key.key===state.credentials_key);
          const candidate=validate.SessionResponse(parsed)?parsed as Credentials:null;
          if(candidate&&candidate.accountId===state.selected_account_id&&candidate.profile.accountId===candidate.accountId&&candidate.sessionId===metadata?.session_id) {
            this.credentials=candidate;
          } else {this.control.useCredentials(null);this.credentials=null;}
        }
      }
      if(!await this.tryCleanCredentials()) healthy=false;
      if(epoch!==this.openEpoch) throw new Error('session_locked');
      if(!this.store) await this.openCurrent();
      this.markVault(!healthy);
    });
  }
  close() {this.openEpoch++;this.databaseFailure=null;this.store?.close();this.store=null;this.credentials=null;this.renewal=null;this.notify();}
}
