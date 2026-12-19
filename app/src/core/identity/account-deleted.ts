/** The typed code of an API error body (`{error:{code}}`), or `http_error` when the body has none. */
export function apiErrorCode(body:unknown):string {
  if(body&&typeof body==='object'&&'error' in body&&body.error&&typeof body.error==='object'&&'code' in body.error&&typeof body.error.code==='string') return body.error.code;
  return 'http_error';
}

/**
 * What a remote refusal means for the local data of the account that asked (REQ-CTA-011, Q351/G271, spec/01 edge cases 5 and 8).
 * - `erase_account`: only 401 `account_deleted` proves the account no longer exists; its local data, pending work and credentials go.
 * - `reauthenticate`: any other 401 (`session_invalid`, a refused refresh) is a lost session, never a deletion; everything stays.
 * - `keep`: every other answer, including 403 `invalid_credentials` (wrong password on deletion), touches neither data nor session.
 */
export type RefusalOutcome='erase_account'|'reauthenticate'|'keep';
export function refusalOutcome(error:unknown):RefusalOutcome {
  if(!(error instanceof Error)) return 'keep';
  if(error.message==='authentication_required') return 'reauthenticate';
  if(!('status' in error)||error.status!==401) return 'keep';
  return 'code' in error&&error.code==='account_deleted'?'erase_account':'reauthenticate';
}
