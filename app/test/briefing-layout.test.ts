import test from 'node:test';
import assert from 'node:assert/strict';
import {BRIEFING_LAYOUT_LIMIT,arrangeCards,configurableEntries,editableLayout,moveCard,setCardHidden,validLayout} from '../src/features/briefing/domain/layout.ts';

// REQ-BRF-004 (Q146, Q361): order and hiding of the Briefing cards.
const card=(id:string,priority:number|null)=>({id,priority});
const ids=(cards:readonly {id:string}[])=>cards.map(item=>item.id);
const cards=[card('agenda.today',100),card('habits.today',100),card('tasks.today',10),card('day.closing',null),card('day.off',null)];

test('without a layout the order is automatic, by priority, and ties keep the registration order',()=>{
 assert.deepEqual(ids(arrangeCards(cards,null)),['agenda.today','habits.today','tasks.today']);
 assert.deepEqual(ids(arrangeCards([card('tasks.today',10),card('habits.today',100)],null)),['habits.today','tasks.today']);
});

test('with a layout its order is fixed and the priority only decides whether a card shows',()=>{
 const layout=[{card:'tasks.today',hidden:false},{card:'day.closing',hidden:false},{card:'habits.today',hidden:false},{card:'agenda.today',hidden:false}];
 assert.deepEqual(ids(arrangeCards(cards,layout)),['tasks.today','habits.today','agenda.today'],'a null priority hides day.closing');
 assert.deepEqual(ids(arrangeCards(cards.map(item=>item.id==='day.closing'?card('day.closing',50):item),layout)),
  ['tasks.today','day.closing','habits.today','agenda.today']);
});

test('a hidden card never shows, whatever its priority',()=>{
 assert.deepEqual(ids(arrangeCards(cards,[{card:'agenda.today',hidden:true},{card:'habits.today',hidden:false},{card:'tasks.today',hidden:false}])),
  ['habits.today','tasks.today']);
});

test('a card missing from the layout goes to the end of the visible part, by priority',()=>{
 const later=[...cards,card('news.headlines',300),card('sports.match',200)];
 assert.deepEqual(ids(arrangeCards(later,[{card:'tasks.today',hidden:false},{card:'habits.today',hidden:true}])),
  ['tasks.today','news.headlines','sports.match','agenda.today']);
});

test('an unknown id is ignored and the first entry of a repeated card wins',()=>{
 const layout=[{card:'weather.today',hidden:false},{card:'habits.today',hidden:false},{card:'tasks.today',hidden:false},
  {card:'habits.today',hidden:true},{card:'agenda.today',hidden:false},{card:'tasks.today',hidden:true}];
 assert.deepEqual(ids(arrangeCards(cards,layout)),['habits.today','tasks.today','agenda.today']);
 assert.deepEqual(ids(arrangeCards(cards,[{card:'not a card',hidden:true},{card:'habits.today',hidden:false}])),['habits.today','agenda.today','tasks.today']);
});

test('the settings start from the registration order, all visible, and keep unknown ids in place',()=>{
 assert.deepEqual(configurableEntries(null).map(item=>item.card),['agenda.today','habits.today','tasks.today','day.closing','day.off']);
 assert.ok(configurableEntries(null).every(item=>!item.hidden));
 const layout=[{card:'weather.today',hidden:false},{card:'tasks.today',hidden:true},{card:'tasks.today',hidden:false}];
 assert.deepEqual(editableLayout(layout),[{card:'weather.today',hidden:false},{card:'tasks.today',hidden:true},{card:'agenda.today',hidden:false},
  {card:'habits.today',hidden:false},{card:'day.closing',hidden:false},{card:'day.off',hidden:false}]);
});

test('moving swaps a card with its configurable neighbour and stops at the ends',()=>{
 const first=moveCard(null,'habits.today',-1);
 assert.deepEqual(first.map(item=>item.card),['habits.today','agenda.today','tasks.today','day.closing','day.off']);
 assert.deepEqual(moveCard(first,'habits.today',-1),first,'the first card cannot go up');
 assert.deepEqual(moveCard(first,'day.off',1).map(item=>item.card),first.map(item=>item.card));
 const withUnknown=[{card:'tasks.today',hidden:false},{card:'weather.today',hidden:false},{card:'habits.today',hidden:false}];
 assert.deepEqual(moveCard(withUnknown,'habits.today',-1).slice(0,3).map(item=>item.card),['habits.today','weather.today','tasks.today']);
});

test('hiding keeps the order, and the written layout stays within the contract',()=>{
 const hidden=setCardHidden(null,'agenda.today',true);
 assert.deepEqual(hidden[0],{card:'agenda.today',hidden:true});
 assert.ok(validLayout(hidden));
 const crowded=Array.from({length:BRIEFING_LAYOUT_LIMIT},(_,index)=>({card:`module${index}.card`,hidden:false}));
 const written=setCardHidden(crowded,'day.off',true);
 assert.equal(written.length,BRIEFING_LAYOUT_LIMIT);
 assert.equal(configurableEntries(written).length,5,'every configurable card keeps its entry');
 assert.ok(validLayout(written));
 assert.equal(validLayout([]),false);
 assert.equal(validLayout([{card:'today',hidden:false}]),false);
 assert.equal(validLayout([{card:'tasks.today',hidden:false},{card:'tasks.today',hidden:true}]),false);
});
