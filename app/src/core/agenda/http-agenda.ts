import {CLIENT} from '../sync/client-version.ts';
import type {Compatibility} from '../sync/compatibility.ts';
import {SyncHttpError} from '../sync/synchronize.ts';
import * as validate from '../sync/generated/validate.cjs';
import {apiErrorCode} from '../identity/account-deleted.ts';
import type {ConnectionAccess} from './consent.ts';

/** REQ-AGD-001a (Q140): online endpoints of the Google connection. Tokens of Google never reach this client. */
export type AgendaTransport={start(access?:ConnectionAccess):Promise<string>;complete(code:string,state:string):Promise<void>;disconnect():Promise<void>};

export class HttpAgenda implements AgendaTransport {
  constructor(private origin:string,private token:(force:boolean)=>Promise<string>,private compatibility?:Compatibility) {}
  private async request(path:string,method:string,body?:unknown):Promise<unknown> {
    const current=this.compatibility?.captureRequest()??(()=>{});
    const client=this.compatibility?.client??CLIENT;
    const headers:Record<string,string>={'Content-Type':'application/json','X-Ritmo-Protocol':client.protocol,'X-App-Version':client.appVersion};
    const send=async(force:boolean)=>{
      const init:RequestInit={method,headers:{...headers,Authorization:'Bearer '+await this.token(force)},signal:AbortSignal.timeout(15000)};
      if(body!==undefined) init.body=JSON.stringify(body);
      current();
      const response=await fetch(this.origin+'/api/v1/agenda/google'+path,init);
      current();return response;
    };
    let response=await send(false);
    // A token issued before the session claim, or expired, is renewed once; a deleted account is final (Q351).
    if(response.status===401) {
      const code=apiErrorCode(await response.json().catch(()=>undefined));current();
      if(code==='account_deleted') throw new SyncHttpError(401,code,response.headers.get('Retry-After'));
      response=await send(true);
    }
    const result:unknown=response.status===204?null:await response.json().catch(()=>undefined);current();
    if(!response.ok) throw new SyncHttpError(response.status,apiErrorCode(result),response.headers.get('Retry-After'));
    this.compatibility?.accept();
    return result;
  }
  async start(access:ConnectionAccess='read') {
    const result=await this.request('/connect','POST',access==='write'?{access}:{});
    if(!validate.CalendarConnectionStart(result)) throw new Error('invalid_response');
    return (result as {authorizationUrl:string}).authorizationUrl;
  }
  async complete(code:string,state:string) {await this.request('/complete','POST',{code,state});}
  async disconnect() {await this.request('','DELETE');}
}
