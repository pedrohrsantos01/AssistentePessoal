import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openTestStore} from './support/store.ts';
import type {Entity} from '../src/core/sync/protocol.ts';

// REQ-TAR-009: search over title and notes answers in ≤ 200 ms with 5,000 tasks in the local SQLite.
const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const account=id(1),device=id(2),LIMIT_MS=200;
const words=['reunião','relatório','café','orçamento','ligação','mercado','pagamento','revisão','apresentação','viagem'];

test('search over 5,000 local tasks answers within 200 ms, including subtasks and accents (REQ-TAR-009)',()=>{
  const directory=mkdtempSync(join(tmpdir(),'ritmo-search-performance-'));
  const store=openTestStore(join(directory,'account.db'),account,device);
  try {
    store.seedProfile({accountId:account,displayName:'Pessoa',timeContext:{timezone:'America/Sao_Paulo',dayStartHour:4},plan:'free',onboardedAt:'2026-11-01T12:00:00.000Z',analyticsConsentAt:null,revision:'1'});
    const entities:Entity[]=Array.from({length:5000},(_,index)=>({kind:'task',value:{taskId:id(10000+index),
      title:`${words[index%words.length]} ${index} do projeto ${words[(index*7)%words.length]}`,notes:index%3?`Anotação ${index}: levar ${words[(index*3)%words.length]} e confirmar`:null,
      status:index%5===0?'done':'todo',priority:'none',dueDate:null,dueAt:null,parentId:index%10===9?id(10000+index-1):null,seriesId:null,seriesPosition:null,generatedUntouched:false,
      reminderEnabled:true,tagIds:[],completedAt:index%5===0?'2026-01-01T12:00:00.000Z':null,sortOrder:0,createdAt:'2026-11-10T12:00:00.000Z',updatedAt:'2026-11-10T12:00:00.000Z',
      deletedAt:null,revision:'1'}} as Entity));
    let started=performance.now();
    store.applyPull({changes:[{revision:'1',operationResults:[],entities}],nextCursor:'cursor',hasMore:false,highWaterRevision:'1',serverTime:'2026-11-16T15:00:00.000Z'});
    const indexing=performance.now()-started;
    const timings:Record<string,number>={};
    for(const query of ['reuniao','REUNIÃO 4','orcamento','anotacao 4999','re','é','nada encontrado aqui']) {
      let worst=0,count=0;
      for(let run=0;run<5;run++) {started=performance.now();count=store.searchTasks(query).length;worst=Math.max(worst,performance.now()-started);}
      timings[query+` (${count})`]=Math.round(worst);
      assert.ok(worst<=LIMIT_MS,`"${query}" took ${worst} ms`);
    }
    assert.ok(store.searchTasks('reuniao').length>0&&store.searchTasks('anotacao 4999').length===1);
    // Keeping the index in step with one more intent stays cheap: only the changed task is normalized again.
    started=performance.now();
    store.enqueue({type:'task.patch',taskId:id(10001),patch:{title:'Reunião nova'}},id(20),'2026-11-16T15:00:00.000Z');
    const update=performance.now()-started;
    assert.ok(update<2000,`update ${update} ms`);
    console.log(JSON.stringify({indexing:Math.round(indexing),update:Math.round(update),worstQueryMs:timings}));
  } finally {store.close();rmSync(directory,{recursive:true,force:true});}
});
