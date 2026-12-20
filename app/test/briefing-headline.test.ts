import test from 'node:test';
import assert from 'node:assert/strict';
import {briefingHeadline,type HeadlineEvent} from '../src/features/briefing/domain/headline.ts';

// REQ-BRF-006 (Q148, Q364): the headline of the card of highest priority, event > tasks > habits.
const at=Date.parse('2026-12-21T10:00:00Z'),zone='America/Sao_Paulo';
const event=(title:string|null,start:number,extra:Partial<HeadlineEvent>={}):HeadlineEvent=>({title,start,allDay:false,cancelled:false,...extra});
const headline=(events:HeadlineEvent[],tasks=0,habits=0)=>briefingHeadline({at,events,eventTimezone:zone,tasks,habits});

test('the next event wins over tasks and habits',()=>{
 assert.deepEqual(headline([event('Dentista',at+3_600_000),event('Almoço',at+7_200_000)],3,4),
  {kind:'event',title:'Dentista',start:at+3_600_000,timezone:zone});
});

test('an event that already started or was cancelled is not news; an all-day event is',()=>{
 assert.deepEqual(headline([event('Cedo',at-60_000)],3,4),{kind:'tasks',count:3});
 assert.deepEqual(headline([event('Cancelado',at+60_000,{cancelled:true})],0,4),{kind:'habits',count:4});
 assert.deepEqual(headline([event('Feriado',Date.parse('2026-12-21T00:00:00Z'),{allDay:true})],3),{kind:'event',title:'Feriado',start:null,timezone:zone});
 assert.deepEqual(headline([event('Feriado',0,{allDay:true}),event('Reunião',at+60_000)]),{kind:'event',title:'Reunião',start:at+60_000,timezone:zone},
  'a timed event comes before the all-day one');
});

test('tasks come before habits, and a day with nothing due has no headline (Q364)',()=>{
 assert.deepEqual(headline([],1,4),{kind:'tasks',count:1});
 assert.deepEqual(headline([],0,4),{kind:'habits',count:4});
 assert.equal(headline([],0,0),null);
 assert.equal(headline([event('Cancelado',at+60_000,{cancelled:true})],0,0),null);
});
