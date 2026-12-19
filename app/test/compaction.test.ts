import SQLite from 'better-sqlite3';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cpSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openTestStore} from './support/store.ts';
import {operationHash} from '../src/core/sync/operation-hash.ts';
import {CONFIRMED_RETENTION_MS} from '../src/core/db/account-store.ts';
import type {Operation,Receipt} from '../src/core/sync/protocol.ts';
import {id,command,at} from './support/scheduler.ts';
// G267/Q347 (audit of 18/12/2026): operations confirmed more than 90 days ago become a minimal record (id + hash).

const later=(days:number)=>Date.now()+days*24*60*60*1000;
const accepted=(op:Operation,revision:string):Receipt=>({operationId:op.operationId,operationHash:operationHash(op),status:'accepted',acceptedRevision:revision});
const habit=(n:number)=>({...command,habitId:id(100+n),title:'Hábito '+n});
function withDatabase(name:string,work:(path:string)=>void) {
  const directory=mkdtempSync(join(tmpdir(),'ritmo-'+name+'-'));
  try {work(join(directory,'account.db'));} finally {rmSync(directory,{recursive:true,force:true});}
}
const rows=(path:string,query:string)=>{const raw=new SQLite(path,{readonly:true});try {return raw.prepare(query).all();} finally {raw.close();}};

test('a confirmation older than 90 days keeps only its id and hash; rejected and pending intents stay whole',()=>withDatabase('compaction',path=>{
  const store=openTestStore(path,id(1),id(2));
  try {
    const confirmed=store.enqueue(habit(1),id(10),at),refused=store.enqueue(habit(2),id(11),at),waiting=store.enqueue(habit(3),id(12),at);
    store.applyAck([{receipt:accepted(confirmed,'1'),replayed:false},
      {receipt:{operationId:refused.operationId,operationHash:operationHash(refused),status:'rejected',error:{code:'validation_failed',fields:[],dependencyIds:[]}},replayed:false}]);
    assert.equal(store.compactConfirmed(later(89)),0,'nothing is compacted before 90 days');
    assert.equal(store.compactConfirmed(later(91)),1);
    assert.deepEqual(store.operationStates().map(row=>[row.operation.operationId,row.status]),[[refused.operationId,'rejected'],[waiting.operationId,'pending']]);
    assert.deepEqual(rows(path,'select operation_id,operation_hash from sync_compacted_operations'),[{operation_id:confirmed.operationId,operation_hash:operationHash(confirmed)}]);
    assert.equal(store.recovery().length,1);
    // A repeated receipt of the compacted operation is recognized as already confirmed: nothing changes.
    store.applyPull({changes:[{revision:'2',operationResults:[accepted(confirmed,'1')],entities:[]}],nextCursor:'cursor-2',highWaterRevision:'2',hasMore:false,serverTime:at});
    assert.deepEqual(store.operationStates().map(row=>row.operation.operationId),[refused.operationId,waiting.operationId]);
    assert.deepEqual(store.recovery().map(item=>item.operation.operationId),[refused.operationId]);
    assert.deepEqual(store.readyOperations(Date.parse(at)).map(op=>op.operationId),[waiting.operationId]);
    // The id of a compacted operation is never reused for another intent.
    assert.throws(()=>store.enqueue(habit(4),confirmed.operationId,at),(error:Error)=>(error.cause as {code?:string}|undefined)?.code==='SQLITE_CONSTRAINT_TRIGGER');
    assert.throws(()=>store.correct([{operationId:refused.operationId,replacementId:confirmed.operationId}]),/replacement_id_in_use/);
    assert.equal(store.compactConfirmed(later(400)),0,'rejected and pending intents are never compacted');
  } finally {store.close();}
}));

test('compaction runs in bounded batches, on opening, and keeps a confirmation a blocked identity still refers to',()=>withDatabase('compaction-batches',path=>{
  let store=openTestStore(path,id(1),id(2));
  try {
    const operations=[1,2,3,4].map(n=>store.enqueue(habit(n),id(10+n),at));
    store.applyAck(operations.map((op,index)=>({receipt:accepted(op,String(index+1)),replayed:false})));
    assert.equal(store.compactConfirmed(later(91),2),2);
    store.close();
    const old=new Date(Date.now()-CONFIRMED_RETENTION_MS-1000).toISOString();
    const raw=new SQLite(path);
    try {
      raw.prepare("update sync_mutations set acknowledged_at=? where status='acknowledged'").run(old);
      // A blocked identity whose original receipt is the confirmation of the third operation.
      raw.prepare("insert into sync_mutations(account_id,operation_id,device_id,client_sequence,envelope,dependencies,status,error) values(?,?,?,?,?,?,?,?)").run(
        id(1),id(50),id(2),50,JSON.stringify({...operations[0]!,operationId:id(50),clientSequence:50}),'[]','blocked_local',
        JSON.stringify({code:'id_content_conflict',fields:[],dependencyIds:[],identity:{reason:'operation',localOperationHash:'0'.repeat(64),
          originalOperationId:operations[2]!.operationId,originalOperationHash:operationHash(operations[2]!)}}));
    } finally {raw.close();}
    store=openTestStore(path,id(1),id(2));
    assert.deepEqual(store.operationStates().map(row=>row.operation.operationId),[operations[2]!.operationId,id(50)]);
    // Reopening applied the kept receipt to the identity evidence, as before compaction.
    assert.deepEqual(store.recovery()[0]?.error.identity?.originalReceipt,accepted(operations[2]!,'3'));
    assert.equal(store.initialCopyRequired(),false);
  } finally {store.close();}
}));

test('migration 0012 dates existing confirmations and the next opening stores their proven hash once',()=>withDatabase('compaction-migration',path=>{
  const folder=join(path,'..','migrations');
  cpSync(fileURLToPath(new URL('../drizzle',import.meta.url)),folder,{recursive:true});
  const journalPath=join(folder,'meta/_journal.json'),latest=readFileSync(journalPath,'utf8');
  const journal=JSON.parse(latest) as {entries:{tag:string}[]};
  const index=journal.entries.findIndex(entry=>entry.tag==='0012_confirmed_compaction');
  assert.ok(index>0);
  writeFileSync(journalPath,JSON.stringify({...journal,entries:journal.entries.slice(0,index)}));
  const old=openTestStore(path,id(1),id(2),()=>{},folder);
  let confirmed:Operation;
  try {
    confirmed=old.enqueue(habit(1),id(10),at);
    old.applyAck([{receipt:accepted(confirmed,'1'),replayed:false}]);
    assert.equal(old.compactConfirmed(later(400)),0,'an older schema has nothing to compact into');
  } finally {old.close();}
  writeFileSync(journalPath,latest);
  const upgraded=openTestStore(path,id(1),id(2),()=>{},folder);
  try {
    const [row]=rows(path,'select status,operation_hash,acknowledged_at from sync_mutations') as {status:string;operation_hash:string;acknowledged_at:string}[];
    assert.equal(row?.status,'acknowledged');
    assert.equal(row?.operation_hash,operationHash(confirmed));
    assert.ok(Date.parse(row?.acknowledged_at??'')>Date.now()-60_000,'the 90 days start at the update');
    assert.equal(upgraded.compactConfirmed(later(91)),1);
  } finally {upgraded.close();}
}));
