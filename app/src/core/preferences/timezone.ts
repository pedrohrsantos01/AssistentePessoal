import {sql} from 'drizzle-orm';
import type {LocalDatabase} from '../db/account-store.ts';

/** REQ-HAB-011 (Q137, Q179): the zone refused with "Manter" belongs to this installation and is never synchronized. */
export class SqliteTimezonePreferences {
  constructor(private db:LocalDatabase) {}
  kept():string|null {
    return this.db.get<{kept_timezone:string|null}>(sql`select kept_timezone from timezone_prompt where singleton=1`)?.kept_timezone??null;
  }
  keep(timezone:string|null) {
    this.db.run(sql`insert into timezone_prompt(singleton,kept_timezone) values(1,${timezone})
      on conflict(singleton) do update set kept_timezone=${timezone}`);
  }
}

/** The zone of the device, read only when the app opens or returns to the foreground (spec/02 §edge 14). */
export type DeviceTimezone={device():string;kept():string|null;keep(timezone:string|null):void};
export const systemTimezone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
export function createDeviceTimezone(preferences:()=>SqliteTimezonePreferences,device:()=>string=systemTimezone):DeviceTimezone {
  return {device,kept:()=>preferences().kept(),keep:timezone=>preferences().keep(timezone)};
}
