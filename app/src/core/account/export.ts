import * as validate from '../sync/generated/validate.cjs';
import {getDayKey} from '../../features/gamification/domain/day-key.ts';

/** Where the export goes on this device: the cache directory and the native share sheet (REQ-CTA-012, Q168). */
export type ExportFiles={
  /** Removes earlier export files left in the cache. */
  clear():Promise<void>;
  /** Writes the file in the cache directory and returns its address. */
  write(name:string,contents:string):Promise<string>;
  share(uri:string):Promise<void>;
};

/** `ritmo-export-AAAA-MM-DD.json`, with the civil date of the profile's time zone. */
export function exportFileName(instant:number,timezone:string):string {
  return 'ritmo-export-'+getDayKey(new Date(instant),timezone,0)+'.json';
}

/**
 * REQ-CTA-012: download the `ritmo-export-v1` file, check it against the contract, then hand it to the share sheet.
 * `current` is asked after the download: an answer that arrives after the account changed is never written or shared.
 */
export async function exportAccount(download:()=>Promise<unknown>,files:ExportFiles,name:string,current:()=>boolean=()=>true):Promise<void> {
  const body=await download();
  if(!validate.AccountExport(body)) throw new Error('invalid_response');
  if(!current()) throw new Error('session_locked');
  await files.clear();
  const uri=await files.write(name,JSON.stringify(body,null,2));
  await files.share(uri);
}
