import {planNotifications} from './plan.ts';
import {diff} from './reconcile.ts';
import type {DesiredNotification,PlanInput,ScheduledNotification} from './types.ts';
import {getDayKey} from '../../features/gamification/domain/day-key.ts';
import {dueOnHabitDay} from '../../features/habits/domain/schedule.ts';
import {shiftDayKey} from '../../features/gamification/domain/streak.ts';

export type NotificationPermission='unknown'|'undetermined'|'denied'|'granted'|'unavailable';
type DevicePermission={status:'undetermined'|'denied'|'granted';canAskAgain:boolean};
type NotificationState={permission:NotificationPermission;prompt:boolean;offerPending:boolean;deniedNotice:boolean};
export type NotificationTarget=
  | {accountId:string;kind:'briefing'}
  | {accountId:string;kind:'habit.quantity';habitId:string}
  | {accountId:string;kind:'task';taskId:string}
  | {accountId:string;kind:'task.complete';taskId:string}
  | {accountId:string;kind:'habit.mark';habitId:string;dayKey:string};
type DeviceNotification={notificationId:string;accountId:string|null;subject?:
  {kind:'task';taskId:string}|{kind:'habit';habitId:string;dayKey:string;quantitative?:true}|{kind:'streak';dayKey:string}};

export type NotificationDevice={
  supported:boolean;
  setActiveAccount?(accountId:string|null):void;
  permission():Promise<DevicePermission>;
  requestPermission():Promise<DevicePermission>;
  openSettings():Promise<void>;
  pending():Promise<DeviceNotification[]>;
  presented():Promise<DeviceNotification[]>;
  schedule(accountId:string,item:DesiredNotification,timezone:string):Promise<string>;
  cancel(notificationId:string):Promise<void>;
  dismiss(notificationId:string):Promise<void>;
  clearScheduled?():Promise<void>;
  clearPresented?():Promise<void>;
  subscribeTap(listener:(target:NotificationTarget)=>void):()=>void;
};

export type NotificationPreferences={
  state():{promptHandled:boolean;deniedNoticeShown:boolean};
  setPromptHandled():void;
  setDeniedNoticeShown():void;
};

export type StoredNotification=ScheduledNotification&{timezone:string};
export type NotificationSchedule={
  entries():StoredNotification[];
  record(entry:StoredNotification):void;
  remove(notificationId:string):void;
};
export type NotificationSnapshot={accountId:string;plan:PlanInput;schedule:NotificationSchedule};

/** Coordinates storage and Android for the current local projection. The native queue can outlive the app. */
export class NotificationRuntime {
  private snapshot:NotificationSnapshot|null=null;
  private accountGeneration=0;
  private accountObserved=false;
  private stateValue:NotificationState;
  private canAskAgain=false;
  private permissionGeneration=0;
  private permissionRead:Promise<void>|null=null;
  private requesting=false;
  private running:Promise<void>|null=null;
  private queued=false;
  private closed=false;
  private listeners=new Set<()=>void>();
  private tapListener:((target:NotificationTarget)=>void)|null=null;
  private pendingTap:NotificationTarget|null=null;
  private unsubscribeTap:()=>void;

  constructor(private device:NotificationDevice,private preferences:()=>NotificationPreferences) {
    this.stateValue={permission:device.supported?'unknown':'unavailable',prompt:false,offerPending:false,deniedNotice:false};
    this.unsubscribeTap=device.subscribeTap(target=>{
      if(this.closed||this.accountObserved&&target.accountId!==this.snapshot?.accountId) return;
      this.pendingTap=target;
      this.deliverTap();
    });
  }

  state() {return this.stateValue;}
  subscribe(listener:()=>void) {this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};}

  update(snapshot:NotificationSnapshot|null):Promise<void> {
    if(this.closed) return Promise.resolve();
    const changed=this.snapshot?.schedule!==snapshot?.schedule||this.snapshot?.accountId!==snapshot?.accountId;
    this.accountObserved=true;
    this.snapshot=snapshot;
    this.device.setActiveAccount?.(snapshot?.accountId??null);
    if(changed) {
      this.accountGeneration++;
      this.publish({prompt:false,offerPending:false,deniedNotice:false});
    }
    if(this.pendingTap?.accountId!==snapshot?.accountId) this.pendingTap=null;
    this.deliverTap();
    if(snapshot&&this.stateValue.permission==='unknown') return this.refreshPermission().then(()=>this.reconcileLater());
    return this.reconcileLater();
  }

  refreshPermission():Promise<void> {
    if(this.closed||!this.device.supported||this.requesting) return Promise.resolve();
    if(this.permissionRead) return this.permissionRead;
    const pending=this.readPermission().finally(()=>{this.permissionRead=null;});
    this.permissionRead=pending;
    return pending;
  }

  async offerPermission():Promise<void> {
    if(this.closed||!this.snapshot||this.requesting||this.stateValue.prompt||this.stateValue.offerPending||
      this.stateValue.permission==='granted'||this.stateValue.permission==='unavailable') return;
    const generation=this.accountGeneration;
    try {
      if(this.preferences().state().promptHandled) return;
      if(this.stateValue.permission==='unknown') {
        this.publish({offerPending:true});
        await this.refreshPermission();
      }
      if(this.closed||generation!==this.accountGeneration) return;
      const {permission}=this.state();
      if(this.canAskAgain&&permission!=='granted'&&permission!=='unavailable') {
        this.publish({prompt:true,offerPending:false});
      } else if(permission==='denied') {
        this.preferences().setPromptHandled();
        this.showDeniedNotice();
      }
    } catch {
      // A failure in this local preference must never turn a committed reminder into a failed save.
    } finally {
      if(generation===this.accountGeneration) this.publish({offerPending:false});
    }
  }

  async resolvePrompt(request:boolean):Promise<void> {
    if(this.closed||!this.stateValue.prompt||this.requesting) return;
    const generation=this.accountGeneration;
    try {
      this.preferences().setPromptHandled();
      if(request) {
        this.permissionGeneration++;
        this.requesting=true;
        this.publish({prompt:false,offerPending:true});
        const permission=await this.device.requestPermission();
        this.canAskAgain=permission.canAskAgain;
        this.publish({permission:permission.status});
        if(generation===this.accountGeneration&&permission.status==='denied') this.showDeniedNotice();
        await this.reconcileLater();
      }
    } catch {
      if(this.requesting) this.publish({permission:'unavailable'});
    } finally {
      this.requesting=false;
      if(generation===this.accountGeneration) this.publish({prompt:false,offerPending:false});
    }
  }

  dismissDeniedNotice() {this.publish({deniedNotice:false});}
  async openSettings() {
    if(this.closed||!this.device.supported) return;
    try {await this.device.openSettings();} catch {/* The OS may no longer expose the settings activity. */}
  }

  subscribeTap(listener:(target:NotificationTarget)=>void) {
    this.tapListener=listener;
    this.deliverTap();
    return ()=>{if(this.tapListener===listener) this.tapListener=null;};
  }

  close() {
    if(this.closed) return;
    this.closed=true;
    this.unsubscribeTap();
    this.listeners.clear();
    this.tapListener=null;
    this.pendingTap=null;
  }

  private publish(change:Partial<NotificationState>) {
    if(this.closed) return;
    const next={...this.stateValue,...change};
    if(next.permission===this.stateValue.permission&&next.prompt===this.stateValue.prompt&&
      next.offerPending===this.stateValue.offerPending&&next.deniedNotice===this.stateValue.deniedNotice) return;
    this.stateValue=next;
    for(const listener of this.listeners) listener();
  }

  private deliverTap() {
    const target=this.pendingTap;
    if(!this.tapListener||!target||target.accountId!==this.snapshot?.accountId) return;
    this.pendingTap=null;
    this.tapListener(target);
  }

  private showDeniedNotice() {
    const preferences=this.preferences();
    if(preferences.state().deniedNoticeShown) return;
    preferences.setDeniedNoticeShown();
    this.publish({deniedNotice:true});
  }

  private async readPermission() {
    const generation=this.permissionGeneration;
    try {
      const permission=await this.device.permission();
      if(generation!==this.permissionGeneration) return;
      this.canAskAgain=permission.canAskAgain;
      this.publish({permission:permission.status,...(permission.status==='granted'?{prompt:false,deniedNotice:false}:{})});
    } catch {
      // An OS read failure does not revoke the last confirmed permission.
      if(generation!==this.permissionGeneration) return;
    }
    void this.reconcileLater();
  }

  private reconcileLater():Promise<void> {
    if(this.closed||!this.device.supported) return Promise.resolve();
    this.queued=true;
    if(!this.running) this.running=Promise.resolve().then(async()=>{
      try {
        while(this.queued&&!this.closed) {
          this.queued=false;
          const snapshot=this.snapshot;
          for(let attempt=0;attempt<2&&snapshot===this.snapshot&&!this.closed;attempt++) {
            try {await this.reconcile(snapshot);break;}
            catch { /* Retry once, then wait for a projection or foreground change. */ }
          }
        }
      } finally {this.running=null;}
    });
    return this.running;
  }

  private async reconcile(snapshot:NotificationSnapshot|null) {
    const accountId=snapshot?.accountId??null,current=()=>!this.closed&&this.snapshot===snapshot;
    if(!snapshot&&this.device.clearScheduled&&this.device.clearPresented) {
      const cleanup=await Promise.allSettled([this.device.clearScheduled(),this.device.clearPresented()]);
      if(cleanup.some(result=>result.status==='rejected')) throw new Error('notification_cleanup_failed');
      return;
    }
    const [pendingRead,presentedRead]=await Promise.allSettled([this.device.pending(),this.device.presented()]);
    if(!current()) return;

    const pending=pendingRead.status==='fulfilled'?pendingRead.value:[];
    const presented=presentedRead.status==='fulfilled'?presentedRead.value:[];
    let failed=pendingRead.status==='rejected'||presentedRead.status==='rejected';
    const clean=async(operation:()=>Promise<void>)=>{
      if(!current()) return;
      try {await operation();} catch {failed=true;}
    };
    // Isolate these reads and removals. Failure to inspect the tray cannot protect another account's pending alarms.
    for(const entry of pending) if(!snapshot||entry.accountId!==accountId) await clean(()=>this.device.cancel(entry.notificationId));
    for(const entry of presented)
      if(!snapshot||entry.accountId!==accountId||obsolete(entry.subject,snapshot.plan)) await clean(()=>this.device.dismiss(entry.notificationId));
    if(!current()) return;
    if(failed) throw new Error('notification_cleanup_failed');
    const permission=this.stateValue.permission;
    if(!snapshot||permission==='unknown'||permission==='unavailable') return;

    const entries=snapshot.schedule.entries(),timezone=snapshot.plan.profile.timezone;
    const ownPending=pending.filter(entry=>entry.accountId===accountId);
    const deviceIds=new Set(ownPending.map(entry=>entry.notificationId));
    const present=entries.filter(entry=>deviceIds.has(entry.notificationId));
    const matching=present.filter(entry=>entry.timezone===timezone);
    const storedIds=new Set(matching.map(entry=>entry.notificationId));
    const {now,profile}=snapshot.plan;
    const today=getDayKey(now,timezone,profile.dayStartHour);
    const recentlyPresented=new Set(presented.map(entry=>entry.notificationId));
    // Keep the elapsed reminder's identity across reopening, tray dismissal and nearby timezone changes. A delivered morning
    // briefing keeps its date too, so a later time on the same date never brings a second one (REQ-BRF-007).
    const elapsed=entries.filter(({notification:item,notificationId})=>(item.kind==='streak'&&item.dayKey>=shiftDayKey(today,-2)||
      item.kind==='briefing'&&item.date>=shiftDayKey(today,-2))&&(Date.parse(item.at)<=now.getTime()||recentlyPresented.has(notificationId)));
    const retained=new Set(elapsed.map(entry=>entry.notificationId));
    const used=new Set(elapsed.map(entry=>entry.notification.key));
    const desired=permission==='granted'?planNotifications(snapshot.plan,used).filter(item=>!used.has(item.key)):[];
    const operations=diff(desired,matching,accountId);
    const cancel=[...ownPending.filter(entry=>!storedIds.has(entry.notificationId)).map(entry=>entry.notificationId),...operations.cancel];

    for(const entry of entries) if(!deviceIds.has(entry.notificationId)&&!retained.has(entry.notificationId)) snapshot.schedule.remove(entry.notificationId);
    for(const id of cancel) {
      if(!current()) return;
      await this.device.cancel(id);
      if(current()&&!retained.has(id)) snapshot.schedule.remove(id);
    }
    for(const item of operations.schedule) {
      if(!current()) return;
      const notificationId=await this.device.schedule(snapshot.accountId,item,timezone);
      if(!current()) {await this.device.cancel(notificationId);return;}
      try {snapshot.schedule.record({notificationId,accountId:snapshot.accountId,notification:item,timezone});}
      catch(error) {await this.device.cancel(notificationId);throw error;}
    }
  }
}

function obsolete(subject:DeviceNotification['subject'],plan:PlanInput) {
  if(!subject) return false;
  if(subject.kind==='streak') return !plan.streakReminder?.atRisk||
    subject.dayKey!==getDayKey(plan.now,plan.profile.timezone,plan.profile.dayStartHour);
  if(subject.kind==='habit') return !plan.habits.some(habit=>habit.habitId===subject.habitId&&habit.reminderTimes.length>0&&
    dueOnHabitDay(habit.scheduleVersions,subject.dayKey))||
    plan.completions.some(completion=>completion.habitId===subject.habitId&&completion.dayKey===subject.dayKey);
  return !plan.tasks.some(task=>task.taskId===subject.taskId&&task.parentId===null&&task.reminderEnabled&&
    (task.dueDate!==null||task.dueAt!==null)&&(task.status==='todo'||task.status==='doing')&&!task.deletedAt&&!task.withdrawnAt);
}
