import {registerRootComponent} from 'expo';
import {useEffect} from 'react';
import {Linking} from 'react-native';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import {openDatabaseSync} from 'expo-sqlite';
import {openExpoSession,nativeId} from '../src/core/identity/open-expo-session.ts';
import type {Credentials,IdentityTransport} from '../src/core/identity/types.ts';
import type {AccountStore} from '../src/core/db/account-store.ts';
import {applyHabitAction,habitActionData} from '../src/core/notifications/response.ts';
import {getDayKey} from '../src/features/gamification/domain/day-key.ts';
import {pt} from '../src/i18n/pt-BR.ts';
import {summarizeSpike,type SpikeResponse,type SpikeScheduled} from './notification-spike-report.ts';

// Spike REQ-HAB-008b, variant dev.ritmo.notificationspike only (EXPO_PUBLIC_RITMO_NOTIFICATION_SPIKE=1).
// No server: a synthetic offline account. The response handler runs headless and writes through AccountStore.
if(process.env.EXPO_PUBLIC_RITMO_NOTIFICATION_SPIKE!=='1') throw new Error('notification_spike_variant_required');

const TASK='ritmo-notification-spike-response',CATEGORY='ritmo-habit-reminder',CHANNEL='habits',ACTION='habit.mark';
const account='01996300-0000-7000-8000-000000888001';
const fixture:Credentials={accountId:account,sessionId:'01996300-0000-7000-8000-000000888006',
  accessToken:'fixture-access-spike',refreshToken:'fixture-refresh-spike',revokeToken:'fixture-revoke-spike',
  accessExpiresAt:'2099-10-25T13:00:00Z',refreshExpiresAt:'2099-11-25T13:00:00Z',
  profile:{accountId:account,displayName:'Spike',timeContext:{timezone:'America/Sao_Paulo',dayStartHour:4},plan:'free',onboardedAt:null,analyticsConsentAt:null,revision:'0'}};
// Fixture credentials are deliberately unusable by any real server.
const transport:IdentityTransport={
  async login(){return fixture;},
  async register(){throw new Error('unsupported_in_spike');},
  async refresh(){throw new Error('offline');},
  async revoke(){throw new Error('offline');},
};

function log(kind:string,value:unknown) {console.log('RITMO_SPIKE:'+JSON.stringify({kind,...value as object}));}
function measurements() {
  const db=openDatabaseSync('ritmo-notification-spike.db');
  db.execSync(`create table if not exists scheduled(run_id text not null,scenario text not null,habit_id text primary key,notification_id text not null,day_key text not null,scheduled_at text not null);
    create table if not exists responses(id integer primary key autoincrement,habit_id text,notification_id text not null,action text not null,delivered_at text not null,responded_at text not null,outcome text not null);`);
  return db;
}
// One response at a time: two quick taps must not open two sessions concurrently.
let queue:Promise<void>=Promise.resolve();
async function withStore<T>(work:(store:AccountStore)=>T):Promise<T> {
  const owner=await openExpoSession(transport);
  try {
    try {owner.session.account();} catch {await owner.session.login('spike@example.invalid','fixture-password');}
    return work(owner.session.account());
  } finally {owner.close();}
}
async function respond(response:Notifications.NotificationResponse) {
  const respondedAt=new Date(),request=response.notification.request,data=habitActionData(request.content.data);
  let outcome:string;
  try {
    outcome=response.actionIdentifier!==ACTION?'ignored_action':!data?'invalid_data':await withStore(store=>applyHabitAction(store,data,respondedAt,nativeId));
  } catch(error) {outcome='error:'+String(error);}
  const delivered=new Date(response.notification.date).toISOString(),db=measurements();
  try {
    db.runSync('insert into responses(habit_id,notification_id,action,delivered_at,responded_at,outcome) values(?,?,?,?,?,?)',
      data?.habitId??null,request.identifier,response.actionIdentifier,delivered,respondedAt.toISOString(),outcome);
  } finally {db.closeSync();}
  await Notifications.dismissNotificationAsync(request.identifier);
  log('response',{habitId:data?.habitId,outcome,deliveredAt:delivered,respondedAt:respondedAt.toISOString()});
}
TaskManager.defineTask<Notifications.NotificationTaskPayload>(TASK,async({data,error})=>{
  if(error||!('actionIdentifier' in data)) return;
  const run=queue.then(()=>respond(data));
  queue=run.catch(failure=>log('response_failed',{error:String(failure)}));
  await run;
});
void Notifications.registerTaskAsync(TASK).catch(error=>log('register_failed',{error:String(error)}));

async function schedule(scenario:string,count:number,firstSeconds:number,gapSeconds:number) {
  const permission=await Notifications.requestPermissionsAsync();
  if(!permission.granted) throw new Error('notification_permission_denied');
  await Notifications.setNotificationChannelAsync(CHANNEL,{name:pt.notificationHabitsChannel,importance:Notifications.AndroidImportance.HIGH});
  await Notifications.setNotificationCategoryAsync(CATEGORY,[{identifier:ACTION,buttonTitle:pt.notificationMarkDone,options:{opensAppToForeground:false}}]);
  const run=String(Date.now()),now=Date.now(),items:{habitId:string;dayKey:string;at:Date;title:string}[]=[];
  await withStore(store=>{
    const context=store.profile().timeContext,today=getDayKey(new Date(now),context.timezone,context.dayStartHour);
    const order=store.presentation(today).managementHabits.length;
    for(let index=0;index<count;index++) {
      const habitId=nativeId(),at=new Date(now+(firstSeconds+index*gapSeconds)*1000),title=`Spike ${scenario} ${run.slice(-6)} ${String(index+1).padStart(2,'0')}`;
      store.enqueue({type:'habit.create',habitId,title,habitType:'binary',scheduleKind:'daily',startDayKey:today,timeContext:context,iconKey:null,colorToken:null,sortOrder:order+index},nativeId(),new Date(now).toISOString());
      // Q257: the reminded logical day travels in the notification data.
      items.push({habitId,dayKey:getDayKey(at,context.timezone,context.dayStartHour),at,title});
    }
  });
  const db=measurements();
  try {
    for(const item of items) {
      const notificationId=await Notifications.scheduleNotificationAsync({
        content:{title:item.title,categoryIdentifier:CATEGORY,data:{kind:'habit.mark',accountId:account,habitId:item.habitId,dayKey:item.dayKey}},
        trigger:{type:Notifications.SchedulableTriggerInputTypes.DATE,date:item.at,channelId:CHANNEL}});
      db.runSync('insert into scheduled(run_id,scenario,habit_id,notification_id,day_key,scheduled_at) values(?,?,?,?,?,?)',
        run,scenario,item.habitId,notificationId,item.dayKey,item.at.toISOString());
    }
  } finally {db.closeSync();}
  log('scheduled',{run,scenario,count,first:items[0]?.at.toISOString(),last:items.at(-1)?.at.toISOString()});
}

async function report(run:string|null) {
  const db=measurements();
  try {
    const target=run??db.getFirstSync<{run_id:string}>('select run_id from scheduled order by run_id desc limit 1')?.run_id;
    if(!target) {log('report',{run:null});return;}
    const scheduled=db.getAllSync<{habit_id:string;scheduled_at:string;scenario:string}>('select habit_id,scheduled_at,scenario from scheduled where run_id=?',target);
    const responses=db.getAllSync<{habit_id:string;delivered_at:string;responded_at:string;outcome:string}>(
      'select r.habit_id,r.delivered_at,r.responded_at,r.outcome from responses r join scheduled s on s.habit_id=r.habit_id where s.run_id=? order by r.id',target);
    const marks=await withStore(store=>{
      const counts=new Map<string,number>();
      for(const operation of store.operations()) if(operation.command.type==='habit.mark') counts.set(operation.command.habitId,(counts.get(operation.command.habitId)??0)+1);
      return counts;
    });
    const items:SpikeScheduled[]=scheduled.map(row=>({habitId:row.habit_id,scheduledAt:row.scheduled_at}));
    const answered:SpikeResponse[]=responses.map(row=>({habitId:row.habit_id,deliveredAt:row.delivered_at,respondedAt:row.responded_at,outcome:row.outcome}));
    log('report',{run:target,scenario:scheduled[0]?.scenario,...summarizeSpike(items,answered,marks),outcomes:answered.map(item=>item.outcome)});
  } finally {db.closeSync();}
}

async function handle(url:string|null) {
  const match=url?.match(/^ritmo:\/\/notification-spike\/(schedule|report)(?:\?(.*))?$/);
  if(!match) return;
  const query=new URLSearchParams(match[2]??'');
  if(match[1]==='schedule') {
    const scenario=query.get('scenario')??'',count=Number(query.get('count')??'10'),first=Number(query.get('firstSeconds')??'120'),gap=Number(query.get('gapSeconds')??'60');
    if(!/^[a-z-]{1,20}$/.test(scenario)||!Number.isInteger(count)||count<1||count>20||!(first>=10)||!(gap>=5)) throw new Error('invalid_spike_parameters');
    await schedule(scenario,count,first,gap);
  } else await report(query.get('run'));
}
function Spike() {
  useEffect(()=>{
    const run=(url:string|null)=>{void handle(url).catch(error=>log('failed',{error:String(error)}));};
    void Linking.getInitialURL().then(url=>run(url??null));
    const subscription=Linking.addEventListener('url',event=>run(event.url));
    return ()=>subscription.remove();
  },[]);
  return null;
}
registerRootComponent(Spike);
