import {refusalOutcome} from '../identity/account-deleted.ts';
import {failureKind,retryAfterDelay} from '../sync/retry.ts';

/** What the person is told when exporting or deleting the account does not finish (REQ-CTA-011/012). */
export type AccountProblem={kind:'wrongPassword'|'offline'|'unavailable'|'reauth'|'update'|'failed'}|{kind:'rateLimited';minutes:number|null};

/** 403 is a wrong password, never a lost session (Q349); 401 asks for a new login; 429 says how long to wait. */
export function accountProblem(error:unknown,now:number):AccountProblem {
  if(refusalOutcome(error)==='reauthenticate') return {kind:'reauth'};
  const status=error instanceof Error&&'status' in error&&typeof error.status==='number'?error.status:null;
  if(status===403) return {kind:'wrongPassword'};
  if(status===429) {const wait=retryAfterDelay(error,now);return {kind:'rateLimited',minutes:wait>0?Math.ceil(wait/60000):null};}
  const kind=failureKind(error);
  if(kind==='update_required') return {kind:'update'};
  if(kind==='retry') return {kind:status===null&&!(error instanceof Error&&error.message==='invalid_response')?'offline':'unavailable'};
  return {kind:'failed'};
}
