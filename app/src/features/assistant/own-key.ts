import type {OwnKeyTransport} from '../../core/assistant/http-own-key.ts';
import type {AiCredentialRequest,AiCredentialState,AiModel,AiModelsRequest} from '../../core/sync/protocol.ts';
import {failureKind} from '../../core/sync/retry.ts';
import {pt} from '../../i18n/pt-BR.ts';

export type OwnKeyView={
  state:AiCredentialState|null;models:AiModel[]|null;
  busy:'loading'|'models'|'save'|'remove'|null;
  error:string|null;notice:'saved'|'removed'|null;
};
const EMPTY:OwnKeyView={state:null,models:null,busy:null,error:null,notice:null};
/** The shape the server accepts; what the clipboard adds around or inside (spaces, line breaks) is dropped first. */
export const cleanKey=(typed:string)=>typed.replace(/\s+/g,'');
const validKey=(key:string)=>/^[!-~]{20,512}$/.test(key);
/** How many models are listed at once: OpenRouter has hundreds, found by name. */
export const MODELS_SHOWN=30;
/** Every word typed must be in the name or in the id. */
export function findModels(models:readonly AiModel[],search:string):{shown:AiModel[];more:number} {
  const words=search.toLowerCase().split(/\s+/).filter(Boolean);
  const found=models.filter(model=>{const text=(model.label+' '+model.id).toLowerCase();return words.every(word=>text.includes(word));});
  return {shown:found.slice(0,MODELS_SHOWN),more:Math.max(0,found.length-MODELS_SHOWN)};
}

/**
 * REQ-IA-019/020: the own key of Ajustes → Assistente, always online. The typed key belongs to the screen: it passes through
 * here to the server and is never part of the view, stored on the device or written to a log.
 */
export class OwnKey {
  private view:OwnKeyView=EMPTY;
  private listeners=new Set<()=>void>();
  /** Grows at every request and reset: an answer that is no longer the current one is dropped. */
  private run=0;
  constructor(private transport:()=>OwnKeyTransport|null,private account:()=>{key:string|null;online:boolean},private changed:()=>Promise<void>) {}
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  state=()=>this.view;
  get supported() {return this.transport()!==null;}
  private publish(patch:Partial<OwnKeyView>) {this.view={...this.view,...patch};for(const listener of this.listeners) listener();}
  /** Another account, or the screen opened again: nothing of the last visit stays. */
  reset() {this.run++;this.publish(EMPTY);}
  /** The provider or the key changed: the list belongs to the ones before. */
  edited() {
    if(this.view.busy==='models') {this.run++;this.publish({busy:null});}
    if(this.view.models||this.view.error||this.view.notice) this.publish({models:null,error:null,notice:null});
  }
  private async request<T>(busy:NonNullable<OwnKeyView['busy']>,call:(api:OwnKeyTransport)=>Promise<T>):Promise<T|undefined> {
    const {key,online}=this.account();
    if(!online) {this.publish({error:pt.ownKey.offline});return undefined;}
    const run=++this.run;this.publish({busy,error:null,notice:null});
    const current=()=>this.run===run&&this.account().key===key;
    try {
      const api=this.transport();
      if(!api) throw new Error('assistant_unavailable');
      const result=await call(api);
      if(!current()) return undefined;
      this.publish({busy:null});return result;
    } catch(error) {
      if(current()) this.publish({busy:null,error:this.problem(error)});
      return undefined;
    }
  }
  private problem(error:unknown):string {
    const kind=failureKind(error);
    if(kind==='update_required') return pt.assistantErrors.update;
    if(kind==='authentication_required') return pt.assistantErrors.reauth;
    const code=error instanceof Error&&'code' in error&&typeof error.code==='string'?error.code:'';
    return pt.ownKey.errors[code]??pt.ownKey.errors.failed;
  }
  async load() {
    if(this.view.busy) return;
    const state=await this.request('loading',api=>api.state());
    if(state) this.publish({state});
  }
  /** The body of a request: the typed key, or none to use the one saved for the same provider. Null when neither serves. */
  private body(provider:string,typed:string):AiModelsRequest|null {
    const key=cleanKey(typed);
    if(key) {
      if(validKey(key)) return {provider,key};
      this.publish({error:pt.ownKey.errors.key_format,notice:null});return null;
    }
    if(this.view.state?.credential?.provider.id===provider) return {provider};
    this.publish({error:pt.ownKey.errors.ai_key_required!,notice:null});return null;
  }
  async listModels(provider:string,typed:string) {
    if(this.view.busy) return;
    const body=this.body(provider,typed);if(!body) return;
    const models=await this.request('models',api=>api.models(body));
    if(models) this.publish({models});
  }
  /** True when saved: the screen then forgets the typed key. */
  async save(provider:string,model:string,typed:string):Promise<boolean> {
    if(this.view.busy) return false;
    const body=this.body(provider,typed);if(!body) return false;
    const request:AiCredentialRequest={...body,model};
    const state=await this.request('save',api=>api.save(request));
    if(!state) return false;
    this.publish({state,models:null});await this.changed();this.publish({notice:'saved'});
    return true;
  }
  async remove():Promise<boolean> {
    if(this.view.busy) return false;
    const state=await this.request('remove',api=>api.remove());
    if(!state) return false;
    this.publish({state,models:null});await this.changed();this.publish({notice:'removed'});
    return true;
  }
}
