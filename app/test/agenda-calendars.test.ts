import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendarChoices} from '../src/features/agenda/domain/calendars.ts';
import {openTestStore} from './support/store.ts';
import {operationHash} from '../src/core/sync/operation-hash.ts';
import type {Calendar,CalendarAccount,Entity} from '../src/core/sync/protocol.ts';

// Spec/12 issue 02 (REQ-AGD-006/007; Q138, Q143, Q337): the calendars of the connection and the selection.
const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const calendar=(n:number,name:string,extra:Partial<Calendar>={}):Calendar=>({calendarId:id(n),calendarAccountId:id(70),name,color:'#16a765',
  isPrimary:false,isSelected:false,deletedAt:null,revision:'8',...extra});

test('primary first, then by name; selected ones take the palette in order, ignoring the color of Google',()=>{
  const choices=calendarChoices([calendar(3,'Trabalho',{isSelected:true}),calendar(2,'Aniversários'),calendar(1,'pessoa@example.test',{isPrimary:true,isSelected:true}),
    calendar(4,'Feriados',{isSelected:true}),calendar(5,'Removido',{isSelected:true,deletedAt:'2026-12-16T12:00:00Z'}),
    calendar(6,'De outra conexão',{calendarAccountId:id(99),isSelected:true})],id(70),[]);
  assert.deepEqual(choices.map(c=>[c.name,c.isSelected,c.color]),[
    ['pessoa@example.test',true,'accent'],['Aniversários',false,null],['Feriados',true,'blue'],['Trabalho',true,'magenta']]);
});

test('the pending selections of this device are applied in order, the last one winning',()=>{
  const base=[calendar(1,'pessoa@example.test',{isPrimary:true,isSelected:true}),calendar(2,'Feriados')];
  const choices=calendarChoices(base,id(70),[{type:'calendar.select',calendarId:id(2),selected:true},{type:'calendar.select',calendarId:id(1),selected:false},
    {type:'calendar.select',calendarId:id(2),selected:false},{type:'calendar.select',calendarId:id(2),selected:true}]);
  assert.deepEqual(choices.map(c=>[c.name,c.isSelected,c.color]),[['pessoa@example.test',false,null],['Feriados',true,'accent']]);
  assert.deepEqual(calendarChoices(base,null,[]),[]);
});

test('offline, the selection is a queued intent shown at once; the confirmed calendar replaces it',()=>{
  const store=openTestStore(':memory:',id(1),id(2));
  try {
    const account:CalendarAccount={calendarAccountId:id(70),provider:'google',status:'active',email:'pessoa@example.test',scopes:[],deletedAt:null,revision:'8'};
    const entities:Entity[]=[{kind:'calendarAccount',value:account},{kind:'calendar',value:calendar(1,'pessoa@example.test',{isPrimary:true,isSelected:true})},
      {kind:'calendar',value:calendar(2,'Feriados')}];
    store.applyPull({changes:[{revision:'8',operationResults:[],entities}],nextCursor:'cursor-8',hasMore:false,highWaterRevision:'8',serverTime:'2026-12-16T12:00:00Z'});
    assert.deepEqual(store.calendarChoices().map(c=>c.isSelected),[true,false]);
    const operation=store.enqueue({type:'calendar.select',calendarId:id(2),selected:true},id(10),'2026-12-16T12:01:00Z');
    assert.deepEqual(store.calendarChoices().map(c=>[c.name,c.isSelected]),[['pessoa@example.test',true],['Feriados',true]]);
    assert.equal(operation.command.type,'calendar.select');
    store.applyAck([{receipt:{operationId:id(10),operationHash:operationHash(operation),status:'accepted',acceptedRevision:'9'},replayed:false,
      projections:[{kind:'calendar',value:calendar(2,'Feriados',{isSelected:true,revision:'9'})}]}]);
    assert.deepEqual(store.operationStates().map(state=>state.status),['acknowledged']);
    assert.deepEqual(store.calendarChoices().map(c=>c.isSelected),[true,true]);
    // Q334: after a disconnection no calendar of the old connection is listed.
    store.applyPull({changes:[{revision:'10',operationResults:[],entities:[{kind:'calendarAccount',value:{...account,deletedAt:'2026-12-16T12:05:00Z',revision:'10'}}]}],
      nextCursor:'cursor-10',hasMore:false,highWaterRevision:'10',serverTime:'2026-12-16T12:05:00Z'});
    assert.deepEqual(store.calendarChoices(),[]);
  } finally {store.close();}
});
