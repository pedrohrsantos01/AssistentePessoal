import {test} from 'node:test';
import assert from 'node:assert/strict';
import {agendaDays,agendaEntries,civilDay,shiftDay} from '../src/features/agenda/domain/events.ts';
import type {CalendarChoice} from '../src/features/agenda/domain/calendars.ts';
import {openTestStore} from './support/store.ts';
import type {CalendarEvent,Entity} from '../src/core/sync/protocol.ts';

// Spec/12 issue 03 (REQ-AGD-009/010/011, §8): the Agenda list from the read-only event cache, in the device's time zone.
const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const ZONE='America/Sao_Paulo';
// 16/12/2026 12:00 in São Paulo (UTC-3).
const NOW=Date.parse('2026-12-16T15:00:00Z');
const calendars:CalendarChoice[]=[{calendarId:id(71),name:'pessoa@example.test',isPrimary:true,isSelected:true,color:'accent'},
  {calendarId:id(72),name:'Feriados',isPrimary:false,isSelected:false,color:null}];
const timed=(n:number,title:string,startsAt:string,endsAt:string|null,extra:Partial<CalendarEvent>={}):CalendarEvent=>({calendarEventId:id(n),calendarId:id(71),
  title,description:null,location:null,allDay:false,startsAt,endsAt,startDate:null,endDate:null,timeZone:ZONE,status:'confirmed',cancelledAt:null,
  origin:'google',syncStatus:null,deletedAt:null,revision:'10',...extra});
const allDay=(n:number,title:string,startDate:string,endDate:string,extra:Partial<CalendarEvent>={}):CalendarEvent=>({...timed(n,title,'x',null),
  allDay:true,startsAt:null,endsAt:null,startDate,endDate,timeZone:null,...extra});

test('only live events of selected calendars; a cancellation stays struck for 24 hours, then leaves (§8.3)',()=>{
  const entries=agendaEntries([
    timed(1,'Daily','2026-12-16T16:00:00Z','2026-12-16T16:30:00Z'),
    timed(2,'Feriado escondido','2026-12-16T16:00:00Z','2026-12-16T17:00:00Z',{calendarId:id(72)}),
    timed(3,'Removido','2026-12-16T16:00:00Z','2026-12-16T17:00:00Z',{deletedAt:'2026-12-16T10:00:00Z',title:null}),
    timed(4,'Cancelado há 2 horas','2026-12-16T18:00:00Z','2026-12-16T19:00:00Z',{status:'cancelled',cancelledAt:'2026-12-16T13:00:00Z'}),
    timed(5,'Cancelado ontem cedo','2026-12-16T18:00:00Z','2026-12-16T19:00:00Z',{status:'cancelled',cancelledAt:'2026-12-15T14:00:00Z'}),
    timed(6,'Convite','2026-12-17T13:00:00Z','2026-12-17T14:00:00Z',{status:'tentative'}),
    timed(7,'Sem fim','2026-12-16T20:00:00Z',null),
    timed(8,'Em Lisboa','2026-12-16T21:00:00Z','2026-12-16T22:00:00Z',{timeZone:'Europe/Lisbon'}),
  ],calendars,NOW,ZONE);
  assert.deepEqual(entries.map(e=>e.title),['Daily','Cancelado há 2 horas','Convite','Sem fim','Em Lisboa']);
  const by=(title:string)=>entries.find(e=>e.title===title)!;
  assert.equal(by('Cancelado há 2 horas').cancelled,true);
  assert.equal(by('Convite').tentative,true);
  // §8.12: no end is one hour, marked as estimated.
  assert.equal(by('Sem fim').end-by('Sem fim').start,3_600_000);
  assert.equal(by('Sem fim').estimatedEnd,true);
  // REQ-AGD-011: the time zone of origin only when it differs from the device's.
  assert.equal(by('Em Lisboa').originZone,'Europe/Lisbon');
  assert.equal(by('Daily').originZone,null);
  assert.equal(by('Daily').color,'accent');
  assert.equal(by('Daily').calendarName,'pessoa@example.test');
  assert.equal(by('Daily').primaryCalendar,true);
});

test('days in the device time zone: bands on top of every day they cross, timed events by start, today always (§8.8, REQ-AGD-010/011)',()=>{
  const entries=agendaEntries([
    timed(1,'Tarde','2026-12-16T18:00:00Z','2026-12-16T19:00:00Z'),
    timed(2,'Manhã','2026-12-16T12:00:00Z','2026-12-16T13:00:00Z'),
    // 01:30 UTC on the 17th is still the 16th in São Paulo.
    timed(3,'Noite','2026-12-17T01:30:00Z','2026-12-17T02:00:00Z'),
    allDay(4,'Viagem','2026-12-15','2026-12-18'),
    timed(5,'Congresso','2026-12-18T12:00:00Z','2026-12-20T12:00:00Z'),
    allDay(6,'Feriado','2026-12-25','2026-12-26'),
  ],calendars,NOW,ZONE);
  const {today,days}=agendaDays(entries,NOW,ZONE);
  assert.equal(today,'2026-12-16');
  const day=(key:string)=>days.find(d=>d.dayKey===key)!;
  assert.deepEqual(day('2026-12-16').timed.map(e=>e.title),['Manhã','Tarde','Noite']);
  assert.deepEqual(['2026-12-15','2026-12-16','2026-12-17'].map(key=>day(key).bands.map(e=>e.title)),[['Viagem'],['Viagem'],['Viagem']]);
  assert.equal(days.some(d=>d.dayKey==='2026-12-18'&&d.bands.some(e=>e.title==='Viagem')),false);
  // A timed event of two days is a band on each day it crosses, never in the timeline.
  assert.deepEqual(['2026-12-18','2026-12-19','2026-12-20'].map(key=>day(key).bands.map(e=>e.title)),[['Congresso'],['Congresso'],['Congresso']]);
  assert.deepEqual(day('2026-12-18').timed,[]);
  assert.deepEqual(day('2026-12-25').bands.map(e=>e.title),['Feriado']);
  assert.deepEqual(days.map(d=>d.dayKey),[...days.map(d=>d.dayKey)].sort());
  // Without events, today is still there, empty.
  assert.deepEqual(agendaDays([],NOW,ZONE).days,[{dayKey:'2026-12-16',bands:[],timed:[]}]);
});

test('the window goes 30 days back and 90 ahead; a long band is cut at its edges',()=>{
  const entries=agendaEntries([
    timed(1,'Antes da janela','2026-11-10T12:00:00Z','2026-11-10T13:00:00Z'),
    timed(2,'Dentro, 30 dias atrás','2026-11-16T12:00:00Z','2026-11-16T13:00:00Z'),
    timed(3,'Depois da janela','2027-03-20T12:00:00Z','2027-03-20T13:00:00Z'),
    allDay(4,'Ano sabático','2026-01-01','2028-01-01'),
  ],calendars,NOW,ZONE);
  const {days}=agendaDays(entries,NOW,ZONE);
  assert.equal(days[0]!.dayKey,shiftDay('2026-12-16',-30));
  assert.equal(days.at(-1)!.dayKey,shiftDay('2026-12-16',90));
  assert.equal(days.length,121);
  const titles=days.flatMap(d=>d.timed.map(e=>e.title));
  assert.deepEqual(titles,['Dentro, 30 dias atrás']);
  assert.equal(civilDay(Date.parse('2026-12-17T02:59:59Z'),ZONE),'2026-12-16');
});

test('offline the list comes from the local cache; removals and an unselected calendar leave it',()=>{
  const store=openTestStore(':memory:',id(1),id(2));
  try {
    const entities:Entity[]=[
      {kind:'calendarAccount',value:{calendarAccountId:id(70),provider:'google',status:'active',email:'pessoa@example.test',scopes:[],deletedAt:null,revision:'8'}},
      {kind:'calendar',value:{calendarId:id(71),calendarAccountId:id(70),name:'pessoa@example.test',color:null,isPrimary:true,isSelected:true,deletedAt:null,revision:'8'}},
      {kind:'calendarEvent',value:timed(1,'Daily','2026-12-16T16:00:00Z','2026-12-16T16:30:00Z')},
      {kind:'calendarEvent',value:allDay(2,'Viagem','2026-12-15','2026-12-18')},
    ];
    store.applyPull({changes:[{revision:'10',operationResults:[],entities}],nextCursor:'cursor-10',hasMore:false,highWaterRevision:'10',serverTime:'2026-12-16T12:00:00Z'});
    assert.deepEqual(store.calendarEvents().map(e=>e.title).sort(),['Daily','Viagem']);
    store.applyPull({changes:[{revision:'11',operationResults:[],entities:[{kind:'calendarEvent',value:{...timed(1,'Daily','2026-12-16T16:00:00Z','2026-12-16T16:30:00Z'),
      title:null,deletedAt:'2026-12-16T13:00:00Z',revision:'11'}}]}],nextCursor:'cursor-11',hasMore:false,highWaterRevision:'11',serverTime:'2026-12-16T13:00:00Z'});
    assert.deepEqual(store.calendarEvents().map(e=>e.title),['Viagem']);
    // Unselecting hides the events at once, offline, from the queued intent.
    store.enqueue({type:'calendar.select',calendarId:id(71),selected:false},id(20),'2026-12-16T13:01:00Z');
    assert.deepEqual(agendaEntries(store.calendarEvents(),store.calendarChoices(),NOW,ZONE),[]);
  } finally {store.close();}
});
