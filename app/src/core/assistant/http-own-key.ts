import * as validate from '../sync/generated/validate.cjs';
import type {AiCredentialRequest,AiCredentialState,AiModel,AiModelsRequest} from '../sync/protocol.ts';

/**
 * REQ-IA-019/020 (spec/13 §24): the person's own key, always online and never through the local queue. The key travels only in
 * the body of `models` and `save`; nothing here keeps it, and no answer brings it back.
 */
export type OwnKeyTransport={
  state():Promise<AiCredentialState>;
  models(request:AiModelsRequest):Promise<AiModel[]>;
  save(request:AiCredentialRequest):Promise<AiCredentialState>;
  remove():Promise<AiCredentialState>;
};

export function httpOwnKey(request:(path:string,method:string,body:unknown)=>Promise<unknown>):OwnKeyTransport {
  const state=(result:unknown):AiCredentialState=>{
    if(!validate.AiCredentialState(result)) throw new Error('invalid_response');
    return result as AiCredentialState;
  };
  return {
    state:async()=>state(await request('ai/credential','GET',undefined)),
    async models(body) {
      const result=await request('ai/credential/models','POST',body);
      if(!validate.AiModelsResponse(result)) throw new Error('invalid_response');
      return (result as {models:AiModel[]}).models;
    },
    save:async body=>state(await request('ai/credential','PUT',body)),
    remove:async()=>state(await request('ai/credential','DELETE',undefined)),
  };
}
