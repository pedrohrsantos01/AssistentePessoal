import {CLIENT} from '../sync/client-version.ts';
import type {Compatibility} from '../sync/compatibility.ts';
import {SyncHttpError} from '../sync/synchronize.ts';
import * as validate from '../sync/generated/validate.cjs';

/** REQ-AGD-001a (Q140): online endpoints of the Google connection. Tokens of Google never reach this client. */
export type AgendaTransport={start():Promise<string>;complete(code:string,state:string):Promise<void>;disconnect():Promise<void>};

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
    // A token issued before the session claim, or expired, is renewed once.
    if(response.status===401) response=await send(true);
    const result:unknown=response.status===204?null:await response.json().catch(()=>undefined);current();
    if(!response.ok) {
      let code='http_error';
      if(result&&typeof result==='object'&&'error' in result&&result.error&&typeof result.error==='object'&&'code' in result.error&&typeof result.error.code==='string') code=result.error.code;
      throw new SyncHttpError(response.status,code,response.headers.get('Retry-After'));
    }
    this.compatibility?.accept();
    return result;
  }
  async start() {
    const result=await this.request('/connect','POST',{});
    if(!validate.CalendarConnectionStart(result)) throw new Error('unsupported_protocol');
    return (result as {authorizationUrl:string}).authorizationUrl;
  }
  async complete(code:string,state:string) {await this.request('/complete','POST',{code,state});}
  async disconnect() {await this.request('','DELETE');}
}
