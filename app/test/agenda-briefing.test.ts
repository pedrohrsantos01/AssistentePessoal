import {test} from 'node:test';
import assert from 'node:assert/strict';
import {agendaCard,agendaCardChange,AGENDA_CARD_LIMIT} from '../src/features/agenda/domain/briefing.ts';
import {agendaEntries} from '../src/features/agenda/domain/events.ts';
import type {CalendarChoice} from '../src/features/agenda/domain/calendars.ts';
import type {CalendarEvent} from '../src/core/sync/protocol.ts';

// Spec/12 issue 04 (REQ-AGD-008/011, Q144, Q338): the Agenda card of the Briefing, in the device's time zone.
const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const ZONE='America/Sao_Paulo';
const at=(local:string)=>Date.parse(`${local}-03:00`);
// 16/12/2026 10:00 in São Paulo.
const NOW=at('2026-12-16T10:00:00');
const MINUTE=60_000,HOUR=60*MINUTE;
const calendars:CalendarChoice[]=[{calendarId:id(71),name:'pessoa@example.test',isPrimary:true,isSelected:true,color:'accent'}];
const timed=(n:number,title:string,start:string,end:string|null,extra:Partial<CalendarEvent>={}):CalendarEvent=>({calendarEventId:id(n),calendarId:id(71),
  title,description:null,location:null,allDay:false,startsAt:new Date(at(start)).toISOString(),endsAt:end===null?null:new Date(at(end)).toISOString(),
  startDate:null,endDate:null,timeZone:ZONE,status:'confirmed',cancelledAt:null,origin:'google',syncStatus:null,deletedAt:null,revision:'10',...extra});
const allDay=(n:number,title:string,startDate:string,endDate:string):CalendarEvent=>({...timed(n,title,'2026-12-16T00:00:00',null),allDay:true,
  startsAt:null,endsAt:null,startDate,endDate,timeZone:null});
const card=(events:CalendarEvent[],now=NOW)=>agendaCard(agendaEntries(events,calendars,now,ZONE),now,ZONE);

test('today’s events not ended, at most four by start; all-day ones in their own line, outside the limit (Q338)',()=>{
  const result=card([
    timed(1,'Cedo','2026-12-16T08:00:00','2026-12-16T09:00:00'),
    timed(2,'Em andamento','2026-12-16T09:30:00','2026-12-16T10:30:00'),
    timed(3,'Almoço','2026-12-16T12:00:00','2026-12-16T13:00:00'),
    timed(4,'Reunião','2026-12-16T14:00:00','2026-12-16T15:00:00',{location:'Sala 2'}),
    timed(5,'Café','2026-12-16T16:00:00','2026-12-16T16:30:00'),
    timed(6,'Revisão','2026-12-16T17:00:00','2026-12-16T18:00:00'),
    timed(7,'Cancelada','2026-12-16T11:00:00','2026-12-16T12:00:00',{status:'cancelled',cancelledAt:'2026-12-16T12:00:00Z'}),
    timed(8,'Amanhã','2026-12-17T09:00:00','2026-12-17T10:00:00'),
    allDay(9,'Feriado','2026-12-16','2026-12-17'),
    allDay(10,'Aniversário da Ana','2026-12-16','2026-12-17'),
    allDay(11,'Viagem passada','2026-12-14','2026-12-16'),
    timed(12,'Congresso','2026-12-15T09:00:00','2026-12-17T18:00:00'),
  ])!;
  assert.equal(AGENDA_CARD_LIMIT,4);
  assert.deepEqual(result.events.map(e=>e.title),['Em andamento','Almoço','Reunião','Café']);
  assert.deepEqual(result.allDay.map(e=>e.title),['Aniversário da Ana','Congresso','Feriado']);
  // Lunch is two hours away: no highlight yet.
  assert.equal(result.next,null);
});

test('the next event within one hour is highlighted with the whole minutes left',()=>{
  const events=[timed(1,'Daily','2026-12-16T10:30:00','2026-12-16T11:00:00'),timed(2,'Almoço','2026-12-16T12:00:00','2026-12-16T13:00:00')];
  assert.deepEqual(card(events)!.next,{eventId:id(1),minutes:30});
  assert.deepEqual(card(events,NOW+29*MINUTE+1)!.next,{eventId:id(1),minutes:1});
  // Started: it stays in the list until it ends, and the highlight moves to the next one within the hour.
  assert.equal(card(events,at('2026-12-16T10:45:00'))!.next,null);
  assert.deepEqual(card(events,at('2026-12-16T11:10:00'))!.next,{eventId:id(2),minutes:50});
  assert.deepEqual(card(events,at('2026-12-16T11:10:00'))!.events.map(e=>e.title),['Almoço']);
});

test('nothing today, a disconnection or no selected calendar leaves no card (§8.11)',()=>{
  assert.equal(card([timed(1,'Amanhã','2026-12-17T09:00:00','2026-12-17T10:00:00')]),null);
  assert.equal(card([timed(1,'Já foi','2026-12-16T08:00:00','2026-12-16T09:00:00')]),null);
  assert.equal(agendaCard(agendaEntries([timed(1,'Daily','2026-12-16T10:30:00','2026-12-16T11:00:00')],[],NOW,ZONE),NOW,ZONE),null);
  // Without an end, the event lasts one hour (§8.12).
  assert.deepEqual(card([timed(1,'Sem fim','2026-12-16T09:30:00',null)])!.events.map(e=>e.title),['Sem fim']);
});

test('the card changes when an event nears, starts or ends, and each minute of a countdown; never on a timer of its own',()=>{
  const entries=agendaEntries([timed(1,'Daily','2026-12-16T10:30:00','2026-12-16T11:00:00'),timed(2,'Almoço','2026-12-16T12:00:00','2026-12-16T13:00:00')],calendars,NOW,ZONE);
  // Countdown of 30 minutes: it becomes 29 one minute later.
  assert.equal(agendaCardChange(entries,NOW,ZONE),NOW+MINUTE);
  assert.equal(agendaCardChange(entries,NOW+29*MINUTE+1,ZONE),at('2026-12-16T10:30:00'));
  // During the daily, the next change is lunch entering its hour.
  assert.equal(agendaCardChange(entries,at('2026-12-16T10:40:00'),ZONE),at('2026-12-16T11:00:00'));
  assert.equal(agendaCardChange(entries,at('2026-12-16T13:30:00'),ZONE),Infinity);
  assert.equal(agendaCardChange(agendaEntries([timed(1,'Tarde','2026-12-16T16:00:00','2026-12-16T17:00:00')],calendars,NOW,ZONE),NOW,ZONE),at('2026-12-16T16:00:00')-HOUR);
});
