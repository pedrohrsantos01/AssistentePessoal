/** The answer of the Google consent, as the app link `ritmo://agenda/connected` brings it back (REQ-AGD-001a). */
export type ConsentResult={kind:'code';code:string;state:string}|{kind:'denied'}|{kind:'cancelled'}|{kind:'failed'};
export type ConsentBrowser=(authorizationUrl:string)=>Promise<ConsentResult>;
export const CONSENT_RETURN='ritmo://agenda/connected';

export function consentFromReturn(url:string):ConsentResult {
  let parsed:URL;
  try {parsed=new URL(url);} catch {return {kind:'failed'};}
  if(parsed.protocol!=='ritmo:'||parsed.hostname!=='agenda'||parsed.pathname!=='/connected') return {kind:'failed'};
  const error=parsed.searchParams.get('error'),code=parsed.searchParams.get('code'),state=parsed.searchParams.get('state');
  if(error) return error==='denied'?{kind:'denied'}:{kind:'failed'};
  return code&&state?{kind:'code',code,state}:{kind:'failed'};
}

/** `write`: the incremental consent that lets the Ritmo create events (REQ-AGD-002a); otherwise the read-only connection. */
export type ConnectionAccess='read'|'write';
export type ConnectionOutcome='connected'|'denied'|'cancelled';
/** Connect: ask the server for the consent address, open it, and complete with the same session. */
export async function connectGoogle(transport:{start(access?:ConnectionAccess):Promise<string>;complete(code:string,state:string):Promise<void>},browser:ConsentBrowser,access:ConnectionAccess='read'):Promise<ConnectionOutcome> {
  const result=await browser(await transport.start(access));
  if(result.kind==='failed') throw new Error('agenda_consent_failed');
  if(result.kind!=='code') return result.kind;
  await transport.complete(result.code,result.state);
  return 'connected';
}
