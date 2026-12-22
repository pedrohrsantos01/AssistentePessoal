import {CLIENT} from '../sync/client-version.ts';
import type {Compatibility} from '../sync/compatibility.ts';
import {SyncHttpError} from '../sync/synchronize.ts';
import * as validate from '../sync/generated/validate.cjs';
import {apiErrorCode} from '../identity/account-deleted.ts';
import {httpOwnKey,type OwnKeyTransport} from './http-own-key.ts';
import type {AiConsent,AiConsentChange,AiInterpretRequest,AiStatus} from '../sync/protocol.ts';

/**
 * Spec/05 §6 / Q163: the server gives up on the model after 8 s and answers `ai_timeout`. The app waits a little longer, so the
 * network trip fits, and treats its own limit as the same timeout.
 */
export const INTERPRET_TIMEOUT_MS=10000;

/**
 * REQ-IA-001/013 (spec/13 §24): the online endpoints of the assistant, with the bearer of the session. No key of the server's
 * provider exists here (the person's own only passes by, see http-own-key.ts), and nothing goes through the local queue: the interpretation only proposes, the app writes.
 */
export type AssistantTransport={
  status():Promise<AiStatus>;
  consent(change:AiConsentChange):Promise<AiConsent>;
  /** The body is returned as received; each proposal is validated on its own by the assistant (REQ-IA-001b). */
  interpret(requestId:string,request:AiInterpretRequest):Promise<unknown>;
  /** REQ-IA-019: the own key of Ajustes → Assistente; absent, the app does not offer it. */
  readonly ownKey?:OwnKeyTransport;
};

export class HttpAssistant implements AssistantTransport {
  constructor(private origin:string,private token:(force:boolean)=>Promise<string>,private compatibility?:Compatibility) {}
  readonly ownKey:OwnKeyTransport=httpOwnKey((path,method,body)=>this.request(path,method,body,15000));
  private async request(path:string,method:string,body:unknown,timeout:number,extra:Record<string,string>={}):Promise<unknown> {
    const current=this.compatibility?.captureRequest()??(()=>{});
    const client=this.compatibility?.client??CLIENT;
    const headers:Record<string,string>={'Content-Type':'application/json','X-Ritmo-Protocol':client.protocol,'X-App-Version':client.appVersion,...extra};
    const send=async(force:boolean)=>{
      const init:RequestInit={method,headers:{...headers,Authorization:'Bearer '+await this.token(force)},signal:AbortSignal.timeout(timeout)};
      if(body!==undefined) init.body=JSON.stringify(body);
      current();
      const response=await fetch(this.origin+'/api/v1/'+path,init);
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
  async status():Promise<AiStatus> {
    const result=await this.request('ai/status','GET',undefined,15000);
    if(!validate.AiStatus(result)) throw new Error('invalid_response');
    return result as AiStatus;
  }
  async consent(change:AiConsentChange):Promise<AiConsent> {
    const result=await this.request('me/consents','PUT',{ai:change},15000);
    if(!validate.ConsentsResponse(result)) throw new Error('invalid_response');
    return result as AiConsent;
  }
  /** Spec/05 §10 item 9: the id of the request is the `Idempotency-Key`; it is not repeated in the body. */
  interpret(requestId:string,request:AiInterpretRequest):Promise<unknown> {
    return this.request('ai/interpret','POST',request,INTERPRET_TIMEOUT_MS,{'Idempotency-Key':requestId});
  }
}
