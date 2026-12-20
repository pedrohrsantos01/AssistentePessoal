import * as Notifications from 'expo-notifications';
import {Linking,Platform} from 'react-native';
import {draftOf} from '../../features/tasks/domain/deadline.ts';
import {pt} from '../../i18n/pt-BR.ts';
import {NotificationRuntime,type NotificationDevice,type NotificationPreferences} from './runtime.ts';
import type {DesiredNotification,NotificationChannel} from './types.ts';
import type {BriefingHeadline} from '../../features/briefing/domain/headline.ts';
import {clockTime} from '../../features/agenda/format.ts';

const MARKER='ritmo-reminder-v1';
/**
 * G264/Q344: Android fixes a channel's lock screen visibility when it is created, so the private habit and task channels
 * have new ids. The legacy public channels are deleted, and the reminders still scheduled on them are scheduled again.
 * expo-notifications has no public version of a notification: with PRIVATE, Android follows the person's lock screen setting.
 */
export const ANDROID_CHANNELS:Readonly<Record<NotificationChannel,string>>={habits:'habits-private',tasks:'tasks-private',gamification:'gamification',
  // REQ-BRF-006 (Q363): the morning briefing is private on the lock screen too.
  briefing:'briefing-private'};
export const LEGACY_CHANNELS:readonly string[]=['habits','tasks'];
type NativeRequest=Notifications.NotificationRequest;
type DeviceEntry=Awaited<ReturnType<NotificationDevice['pending']>>[number];

function asEntry(request:NativeRequest):DeviceEntry|null {
  const data=request.content.data;
  if(data?.source!==MARKER) return null;
  const accountId=typeof data.accountId==='string'?data.accountId:null;
  const entry={notificationId:request.identifier,accountId};
  if(data.kind==='task'&&typeof data.taskId==='string') return {...entry,subject:{kind:'task',taskId:data.taskId}};
  if(data.kind==='streak'&&typeof data.dayKey==='string') return {...entry,subject:{kind:'streak',dayKey:data.dayKey}};
  // A tap on the morning briefing opens the Briefing, like a group of habits.
  if(data.kind==='briefing') return entry;
  if(data.kind==='habit'&&typeof data.habitId==='string'&&typeof data.dayKey==='string') {
    return {...entry,subject:{kind:'habit',habitId:data.habitId,dayKey:data.dayKey,...(data.quantitative===true?{quantitative:true as const}:{})}};
  }
  return data.kind==='habitGroup'?entry:{...entry,accountId:null};
}

function channelOf(request:NativeRequest):string|null {
  const trigger:unknown=request.trigger;
  return trigger&&typeof trigger==='object'&&'channelId' in trigger&&typeof trigger.channelId==='string'?trigger.channelId:null;
}
/** A reminder scheduled on a legacy public channel is not kept: the reconciliation cancels it and schedules it again. */
function scheduledEntry(request:NativeRequest):DeviceEntry|null {
  const entry=asEntry(request),channel=channelOf(request);
  return entry&&channel!==null&&LEGACY_CHANNELS.includes(channel)?{...entry,accountId:null}:entry;
}

function permissionOf(value:Notifications.NotificationPermissionsStatus) {
  const {canAskAgain,status}=value;
  return {status,canAskAgain};
}

/** REQ-BRF-006: the headline in pt-BR; an event's time is written in the Agenda's zone (Q144). */
export function briefingText(headline:BriefingHeadline):string {
  if(headline.kind==='tasks') return pt.briefingTasksHeadline(headline.count);
  if(headline.kind==='habits') return pt.briefingHabitsHeadline(headline.count);
  const title=headline.title??pt.agendaUntitled;
  return headline.start===null?pt.briefingAllDayHeadline(title):pt.briefingEventHeadline(clockTime(headline.start,headline.timezone),title);
}

function contentFor(accountId:string,item:DesiredNotification,timezone:string):Notifications.NotificationContentInput {
  const data={source:MARKER,accountId,kind:item.kind};
  if(item.kind==='streak') return {title:pt.streakNotificationTitle,body:pt.streakNotificationBody,data:{...data,dayKey:item.dayKey}};
  if(item.kind==='habitGroup') return {title:pt.notificationHabitGroupTitle(item.count),data};
  if(item.kind==='briefing') return {title:pt.briefingNotificationTitle,body:briefingText(item.headline),data:{...data,date:item.date}};
  if(item.kind==='habit'&&item.negative) return {title:pt.negativeReminderTitle(item.title),data:{...data,habitId:item.habitId,dayKey:item.dayKey}};
  if(item.kind==='habit') return {title:item.title,body:item.quantitative?pt.quantitativeReminderBody:pt.notificationHabitBody,
    data:{...data,habitId:item.habitId,dayKey:item.dayKey,...(item.quantitative?{quantitative:true}:{})}};
  const deadline=draftOf(item,timezone);
  return {title:item.title,body:pt.notificationTaskBody([deadline.date,deadline.time].filter(Boolean).join(' ')),
    data:{...data,taskId:item.taskId}};
}

export function androidNotifications():NotificationDevice {
  const supported=Platform.OS==='android';
  let activeAccount:string|null=null;
  let channels:Promise<void>|null=null;
  const ensureChannels=()=>channels??=Promise.all([
    Notifications.setNotificationChannelAsync(ANDROID_CHANNELS.habits,{name:pt.notificationHabitsChannel,
      importance:Notifications.AndroidImportance.DEFAULT,lockscreenVisibility:Notifications.AndroidNotificationVisibility.PRIVATE}),
    Notifications.setNotificationChannelAsync(ANDROID_CHANNELS.tasks,{name:pt.notificationTasksChannel,
      importance:Notifications.AndroidImportance.DEFAULT,lockscreenVisibility:Notifications.AndroidNotificationVisibility.PRIVATE}),
    Notifications.setNotificationChannelAsync(ANDROID_CHANNELS.gamification,{name:pt.gamification,
      importance:Notifications.AndroidImportance.DEFAULT,lockscreenVisibility:Notifications.AndroidNotificationVisibility.PRIVATE}),
    Notifications.setNotificationChannelAsync(ANDROID_CHANNELS.briefing,{name:pt.notificationBriefingChannel,
      importance:Notifications.AndroidImportance.DEFAULT,lockscreenVisibility:Notifications.AndroidNotificationVisibility.PRIVATE}),
  ]).then(()=>Promise.all(LEGACY_CHANNELS.map(channel=>Notifications.deleteNotificationChannelAsync(channel))))
    .then(()=>undefined).catch(error=>{channels=null;throw error;});
  const entries=(requests:NativeRequest[],read:(request:NativeRequest)=>DeviceEntry|null=asEntry)=>requests.map(read).filter(entry=>entry!==null);

  return {
    supported,
    setActiveAccount(accountId){activeAccount=accountId;},
    async permission(){return permissionOf(await Notifications.getPermissionsAsync());},
    async requestPermission(){await ensureChannels();return permissionOf(await Notifications.requestPermissionsAsync());},
    openSettings:()=>Linking.openSettings(),
    async pending(){return entries(await Notifications.getAllScheduledNotificationsAsync(),scheduledEntry);},
    async presented(){return entries((await Notifications.getPresentedNotificationsAsync()).map(notification=>notification.request));},
    async schedule(accountId,item,timezone) {
      await ensureChannels();
      return Notifications.scheduleNotificationAsync({content:contentFor(accountId,item,timezone),trigger:{
        type:Notifications.SchedulableTriggerInputTypes.DATE,date:new Date(item.at),channelId:ANDROID_CHANNELS[item.channel],
      }});
    },
    cancel:Notifications.cancelScheduledNotificationAsync,
    dismiss:Notifications.dismissNotificationAsync,
    clearScheduled:Notifications.cancelAllScheduledNotificationsAsync,
    clearPresented:Notifications.dismissAllNotificationsAsync,
    subscribeTap(listener) {
      if(!supported) return ()=>{};
      Notifications.setNotificationHandler({handleNotification:async notification=>{
        const show=activeAccount!==null&&asEntry(notification.request)?.accountId===activeAccount;
        return {shouldShowBanner:show,shouldShowList:show,shouldPlaySound:show,shouldSetBadge:false};
      }});
      let lastId:string|null=null;
      const open=(response:Notifications.NotificationResponse|null)=>{
        if(response?.actionIdentifier!==Notifications.DEFAULT_ACTION_IDENTIFIER) return;
        const entry=asEntry(response.notification.request);
        if(!entry?.accountId||entry.notificationId===lastId) return;
        lastId=entry.notificationId;
        Notifications.clearLastNotificationResponse();
        if(entry.subject?.kind==='task') listener({kind:'task',accountId:entry.accountId,taskId:entry.subject.taskId});
        else if(entry.subject?.kind==='habit'&&entry.subject.quantitative)
          listener({kind:'habit.quantity',accountId:entry.accountId,habitId:entry.subject.habitId});
        else listener({kind:'briefing',accountId:entry.accountId});
      };
      const subscription=Notifications.addNotificationResponseReceivedListener(open);
      open(Notifications.getLastNotificationResponse());
      return ()=>{subscription.remove();Notifications.setNotificationHandler(null);};
    },
  };
}

export function createExpoNotificationRuntime(preferences:()=>NotificationPreferences) {
  return new NotificationRuntime(androidNotifications(),preferences);
}
