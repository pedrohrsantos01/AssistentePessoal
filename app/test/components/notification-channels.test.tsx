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
 expect([...channels.keys()].sort()).toEqual(['briefing-private','gamification','habits-private','tasks-private']);
 expect([...channels.values()].every(options=>options.lockscreenVisibility===0)).toBe(true);
 expect(channels.get('habits-private')?.name).toBe(pt.notificationHabitsChannel);
 expect(channels.get('tasks-private')?.name).toBe(pt.notificationTasksChannel);
 expect(channels.get('briefing-private')?.name).toBe(pt.notificationBriefingChannel);
 expect(mockNative.deleteNotificationChannelAsync.mock.calls.map(call=>(call as unknown as [string])[0]).sort()).toEqual(['habits','tasks']);
 const [input]=mockNative.scheduleNotificationAsync.mock.calls[0] as unknown as [{trigger:{channelId:string}}];
 expect(input.trigger.channelId).toBe(ANDROID_CHANNELS.habits);
});

test('a reminder still scheduled on a legacy public channel is handed back for rescheduling',async()=>{
 mockNative.getAllScheduledNotificationsAsync.mockResolvedValueOnce([request('old','habits'),request('new','habits-private')]);
 const pending=await androidNotifications().pending();
 expect(pending.map(entry=>[entry.notificationId,entry.accountId])).toEqual([['old',null],['new','account-a']]);
});

test('the morning briefing goes to its private channel with the headline as text and stays with its account (REQ-BRF-006)',async()=>{
 const device=androidNotifications();
 await device.schedule('account-a',{kind:'briefing',key:'briefing:2026-12-21',at:'2026-12-21T10:00:00.000Z',channel:'briefing',date:'2026-12-21',
  headline:{kind:'event',title:'Dentista',start:Date.parse('2026-12-21T13:00:00Z'),timezone:'America/Sao_Paulo'},quickAction:false},'America/Sao_Paulo');
 const [input]=mockNative.scheduleNotificationAsync.mock.calls[0] as unknown as [{content:{title:string;body:string;data:Record<string,unknown>};trigger:{channelId:string}}];
 expect(input.trigger.channelId).toBe('briefing-private');
 expect(input.content.title).toBe(pt.briefingNotificationTitle);
 expect(input.content.body).toBe('Hoje às 10:00: Dentista');
 mockNative.getAllScheduledNotificationsAsync.mockResolvedValueOnce([{...request('b','briefing-private'),
  content:{...request('b','briefing-private').content,data:input.content.data}} as NotificationRequest]);
 expect((await device.pending()).map(entry=>[entry.notificationId,entry.accountId])).toEqual([['b','account-a']]);
});

test('the headline texts are short and plain',()=>{
 const {briefingText}=jest.requireActual<typeof import('../../src/core/notifications/expo-scheduler.ts')>('../../src/core/notifications/expo-scheduler.ts');
 expect(briefingText({kind:'tasks',count:3})).toBe('3 tarefas para hoje');
 expect(briefingText({kind:'tasks',count:1})).toBe('1 tarefa para hoje');
 expect(briefingText({kind:'habits',count:4})).toBe('4 hábitos para hoje');
 expect(briefingText({kind:'event',title:'Feriado',start:null,timezone:'UTC'})).toBe('Hoje: Feriado');
 expect(briefingText({kind:'event',title:null,start:Date.parse('2026-12-21T09:30:00Z'),timezone:'UTC'})).toBe('Hoje às 09:30: '+pt.agendaUntitled);
});
