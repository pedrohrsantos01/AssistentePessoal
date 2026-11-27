import {sql} from 'drizzle-orm';
import type {LocalDatabase} from '../db/account-store.ts';
import type {NotificationPreferences,NotificationSchedule,StoredNotification} from './runtime.ts';
import type {DesiredNotification} from './types.ts';

export class SqliteNotificationSchedule implements NotificationSchedule {
  constructor(private db:LocalDatabase,private accountId:string,private guard:()=>void=()=>{}) {}

  entries():StoredNotification[] {
    this.guard();
    return this.db.all<{notification_id:string;notification_payload:string;profile_timezone:string}>(sql`
      select notification_id,notification_payload,profile_timezone from notification_schedule where account_id=${this.accountId}
    `).map(row=>({notificationId:row.notification_id,accountId:this.accountId,
      notification:JSON.parse(row.notification_payload) as DesiredNotification,timezone:row.profile_timezone}));
  }

  record(entry:StoredNotification) {
    this.guard();
    if(entry.accountId!==this.accountId) throw new Error('notification_account_mismatch');
    this.db.run(sql`
      insert into notification_schedule(account_id,notification_id,notification_payload,profile_timezone)
      values(${this.accountId},${entry.notificationId},${JSON.stringify(entry.notification)},${entry.timezone})
      on conflict(account_id,notification_id) do update set
        notification_payload=excluded.notification_payload,profile_timezone=excluded.profile_timezone
    `);
  }

  remove(notificationId:string) {
    this.guard();
    this.db.run(sql`delete from notification_schedule where account_id=${this.accountId} and notification_id=${notificationId}`);
  }
}

export class SqliteNotificationPreferences implements NotificationPreferences {
  constructor(private db:LocalDatabase) {}

  state() {
    const row=this.db.get<{prompt_handled:number;denied_notice_shown:number}>(sql`
      select prompt_handled,denied_notice_shown from notification_permission where singleton=1
    `);
    return {promptHandled:row?.prompt_handled===1,deniedNoticeShown:row?.denied_notice_shown===1};
  }

  setPromptHandled() {
    this.db.run(sql`insert into notification_permission(singleton,prompt_handled) values(1,1)
      on conflict(singleton) do update set prompt_handled=1`);
  }

  setDeniedNoticeShown() {
    this.db.run(sql`insert into notification_permission(singleton,denied_notice_shown) values(1,1)
      on conflict(singleton) do update set denied_notice_shown=1`);
  }
}
