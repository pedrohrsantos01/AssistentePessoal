import type {NotificationRequest} from 'expo-notifications';
import {pt} from '../../src/i18n/pt-BR.ts';

// G264/Q344: the adapter talks to expo-notifications only; the native module is replaced by recording doubles.
const mockNative={
 setNotificationChannelAsync:jest.fn(async()=>null),
 deleteNotificationChannelAsync:jest.fn(async()=>undefined),
 scheduleNotificationAsync:jest.fn(async()=>'native-id'),
 getAllScheduledNotificationsAsync:jest.fn(async():Promise<NotificationRequest[]>=>[]),
};
jest.mock('expo-notifications',()=>({
 ...mockNative,
 AndroidImportance:{DEFAULT:3},
 AndroidNotificationVisibility:{PUBLIC:1,PRIVATE:0,SECRET:-1},
 SchedulableTriggerInputTypes:{DATE:'date'},
}));
jest.mock('react-native',()=>({Platform:{OS:'android'},Linking:{openSettings:jest.fn()}}));

const {androidNotifications,ANDROID_CHANNELS}=jest.requireActual<typeof import('../../src/core/notifications/expo-scheduler.ts')>('../../src/core/notifications/expo-scheduler.ts');
const request=(identifier:string,channelId:string):NotificationRequest=>({identifier,
 content:{title:'Caminhar',subtitle:null,body:null,data:{source:'ritmo-reminder-v1',accountId:'account-a',kind:'habit',habitId:'h1',dayKey:'2026-12-19'},
  sound:null,launchImageName:null,badge:null,attachments:[],categoryIdentifier:null,threadIdentifier:null,targetContentIdentifier:null,interruptionLevel:'active'},
 trigger:{type:'date',value:Date.parse('2026-12-19T12:00:00Z'),channelId}} as unknown as NotificationRequest);
beforeEach(()=>{for(const mock of Object.values(mockNative)) mock.mockClear();});

test('habit and task reminders use new private channels and the legacy public channels are deleted',async()=>{
 const device=androidNotifications();
 await device.schedule('account-a',{kind:'habit',key:'habit:h1:2026-12-19:09:00',at:'2026-12-19T12:00:00.000Z',channel:'habits',
  habitId:'h1',dayKey:'2026-12-19',title:'Caminhar',quickAction:true},'UTC');
 const channels=new Map(mockNative.setNotificationChannelAsync.mock.calls.map(call=>{
  const [id,options]=call as unknown as [string,{name:string;lockscreenVisibility:number}];return [id,options] as const;
 }));
 expect([...channels.keys()].sort()).toEqual(['gamification','habits-private','tasks-private']);
 expect([...channels.values()].every(options=>options.lockscreenVisibility===0)).toBe(true);
 expect(channels.get('habits-private')?.name).toBe(pt.notificationHabitsChannel);
 expect(channels.get('tasks-private')?.name).toBe(pt.notificationTasksChannel);
 expect(mockNative.deleteNotificationChannelAsync.mock.calls.map(call=>(call as unknown as [string])[0]).sort()).toEqual(['habits','tasks']);
 const [input]=mockNative.scheduleNotificationAsync.mock.calls[0] as unknown as [{trigger:{channelId:string}}];
 expect(input.trigger.channelId).toBe(ANDROID_CHANNELS.habits);
});

test('a reminder still scheduled on a legacy public channel is handed back for rescheduling',async()=>{
 mockNative.getAllScheduledNotificationsAsync.mockResolvedValueOnce([request('old','habits'),request('new','habits-private')]);
 const pending=await androidNotifications().pending();
 expect(pending.map(entry=>[entry.notificationId,entry.accountId])).toEqual([['old',null],['new','account-a']]);
});
