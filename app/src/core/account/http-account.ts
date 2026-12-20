import {CLIENT} from '../sync/client-version.ts';
import type {Compatibility} from '../sync/compatibility.ts';
import {SyncHttpError} from '../sync/synchronize.ts';
import {apiErrorCode} from '../identity/account-deleted.ts';

/** The confirmation word of the contract (`AccountDeletionRequest.confirmation`, Q349/G269). */
export const DELETION_CONFIRMATION='EXCLUIR';

/** REQ-CTA-011/012: the online account endpoints. Both need the session; neither goes through the local queue. */
export type AccountTransport={export():Promise<unknown>;delete(password:string):Promise<void>};

export class HttpAccount implements AccountTransport {
  constructor(private origin:string,private token:(force:boolean)=>Promise<string>,private compatibility?:Compatibility) {}
  private async request(path:string,method:string,body:unknown,timeout:number):Promise<unknown> {
    const current=this.compatibility?.captureRequest()??(()=>{});
    const client=this.compatibility?.client??CLIENT;
    const headers:Record<string,string>={'Content-Type':'application/json','X-Ritmo-Protocol':client.protocol,'X-App-Version':client.appVersion};
    const send=async(force:boolean)=>{
      const init:RequestInit={method,headers:{...headers,Authorization:'Bearer '+await this.token(force)},signal:AbortSignal.timeout(timeout)};
      if(body!==undefined) init.body=JSON.stringify(body);
      current();
      const response=await fetch(this.origin+'/api/v1/account/'+path,init);
      current();return response;
    };
    let response=await send(false);
    if(response.status===401) {
      // A deleted account is final (Q351): renewing the session would only be refused again.
      const code=apiErrorCode(await response.json().catch(()=>undefined));current();
      if(code==='account_deleted') throw new SyncHttpError(401,code,response.headers.get('Retry-After'));
      response=await send(true);
    }
    const result:unknown=response.status===204?null:await response.json().catch(()=>undefined);current();
    if(!response.ok) throw new SyncHttpError(response.status,apiErrorCode(result),response.headers.get('Retry-After'));
    this.compatibility?.accept();
    return result;
  }
  /** The body is validated by the export service; the file can be large, so it gets a longer timeout. */
  export() {return this.request('export','GET',undefined,60000);}
  async delete(password:string) {await this.request('delete','POST',{password,confirmation:DELETION_CONFIRMATION},15000);}
}
