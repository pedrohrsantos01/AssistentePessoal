import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diff} from '../src/core/notifications/reconcile.ts';
import type {DesiredNotification,ScheduledNotification} from '../src/core/notifications/types.ts';
// REQ-HAB-008 item 4, spec/03 edge 11, Q256 (spec fatia 8 §6.1): desired × scheduled → operations, idempotent and per account.

const habitItem=(habitId:string,dayKey:string,title='Ler'):DesiredNotification=>({kind:'habit',key:`habit:${habitId}:${dayKey}:20:00`,at:`${dayKey}T23:00:00.000Z`,channel:'habits',habitId,dayKey,title,quickAction:true});
const taskItem=(taskId:string,at:string):DesiredNotification=>({kind:'task',key:`task:${taskId}:${at}`,at,channel:'tasks',taskId,title:'Pagar',dueDate:null,dueAt:at,quickAction:true});
let nextId=0;
/** Applies the operations the way the adapter would, giving system ids to the new schedules. */
function apply(accountId:string,scheduled:ScheduledNotification[],ops:ReturnType<typeof diff>):ScheduledNotification[] {
  const canceled=new Set(ops.cancel);
  return [...scheduled.filter(item=>!canceled.has(item.notificationId)),...ops.schedule.map(notification=>({notificationId:'n'+nextId++,accountId,notification}))];
}
const on=(accountId:string,notifications:DesiredNotification[]):ScheduledNotification[]=>notifications.map(notification=>({notificationId:'n'+nextId++,accountId,notification}));

test('empty map: schedules everything desired',()=>{
  const desired=[habitItem('a','2026-11-22'),taskItem('t','2026-11-25T12:00:00.000Z')];
  assert.deepEqual(diff(desired,[],'A'),{cancel:[],schedule:desired});
});

test('same desired and scheduled: no operation, whatever the field order of the stored item',()=>{
  const desired=[habitItem('a','2026-11-22')];
  const stored:ScheduledNotification[]=[{notificationId:'x',accountId:'A',notification:JSON.parse(JSON.stringify({...desired[0],quickAction:true,kind:'habit'})) as DesiredNotification}];
  assert.deepEqual(diff(desired,stored,'A'),{cancel:[],schedule:[]});
});

test('removed item is canceled; changed content under the same key is replaced',()=>{
  const stored=on('A',[habitItem('a','2026-11-22'),habitItem('b','2026-11-22')]);
  const renamed=habitItem('a','2026-11-22','Ler 10 páginas');
  const ops=diff([renamed],stored,'A');
  assert.deepEqual(ops.cancel.sort(),stored.map(item=>item.notificationId).sort());
  assert.deepEqual(ops.schedule,[renamed]);
});

test('a duplicated key in the map keeps one and cancels the others',()=>{
  const item=habitItem('a','2026-11-22');
  const stored=on('A',[item,item,item]);
  const ops=diff([item],stored,'A');
  assert.deepEqual(ops,{cancel:[stored[1]!.notificationId,stored[2]!.notificationId],schedule:[]});
});

test('deadline change (split "esta e as próximas"): the old key leaves, nothing orphan remains',()=>{
  const stored=on('A',[taskItem('occ1','2026-11-25T12:00:00.000Z')]);
  const desired=[taskItem('occ2','2026-11-26T12:00:00.000Z')];
  const next=apply('A',stored,diff(desired,stored,'A'));
  assert.deepEqual(next.map(item=>item.notification.key),['task:occ2:2026-11-26T12:00:00.000Z']);
});

test('applying the operations makes the second diff empty (idempotent)',()=>{
  const stored=on('A',[habitItem('a','2026-11-22'),habitItem('a','2026-11-22'),taskItem('old','2026-11-24T12:00:00.000Z')]);
  const desired=[habitItem('a','2026-11-22','Novo nome'),habitItem('a','2026-11-23'),taskItem('t','2026-11-25T12:00:00.000Z')];
  const next=apply('A',stored,diff(desired,stored,'A'));
  assert.deepEqual(diff(desired,next,'A'),{cancel:[],schedule:[]});
  assert.equal(next.length,desired.length);
});

test('account partition (Q256): another account\'s items are canceled; logout cancels everything',()=>{
  const item=habitItem('a','2026-11-22');
  const stored=[...on('B',[item]),...on('A',[item])];
  assert.deepEqual(diff([item],stored,'A'),{cancel:[stored[0]!.notificationId],schedule:[]});
  assert.deepEqual(diff([],stored,null),{cancel:stored.map(entry=>entry.notificationId),schedule:[]});
});

test('grouped habit notification (Q275): stable key, idempotent, replaced when its count changes',()=>{
  const group=(count:number):DesiredNotification=>({kind:'habitGroup',key:'habit-group:2026-11-23',at:'2026-11-23T11:00:00.000Z',channel:'habits',dayKey:'2026-11-23',count,quickAction:false});
  const next=apply('A',[],diff([group(26)],[],'A'));
  assert.deepEqual(diff([group(26)],next,'A'),{cancel:[],schedule:[]});
  const changed=diff([group(25)],next,'A');
  assert.deepEqual(changed,{cancel:[next[0]!.notificationId],schedule:[group(25)]});
  assert.deepEqual(diff([group(25)],apply('A',next,changed),'A'),{cancel:[],schedule:[]});
});
