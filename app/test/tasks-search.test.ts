import SQLite from 'better-sqlite3';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cpSync,mkdtempSync,readdirSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openTestStore} from './support/store.ts';
import {searchQuery} from '../src/features/tasks/domain/search-index.ts';
import {evaluateTitleExpression} from '../src/features/tasks/domain/expression.ts';
import type {Entity,Task} from '../src/core/sync/protocol.ts';

const id=(n:number)=>'01996300-0000-7000-8000-'+String(n).padStart(12,'0');
const account=id(1),device=id(2);
const profile:Extract<Entity,{kind:'profile'}>['value']={accountId:account,displayName:'Pessoa',timeContext:{timezone:'America/Sao_Paulo',dayStartHour:4},plan:'free',
  onboardedAt:'2026-11-01T12:00:00.000Z',analyticsConsentAt:null,revision:'1'};
const task=(n:number,patch:Partial<Task>={}):Entity=>({kind:'task',value:{taskId:id(n),title:'Tarefa '+n,notes:null,status:'todo',priority:'none',dueDate:null,dueAt:null,
  parentId:null,seriesId:null,seriesPosition:null,generatedUntouched:false,reminderEnabled:true,tagIds:[],completedAt:null,sortOrder:0,createdAt:'2026-11-10T12:00:00.000Z',
  updatedAt:'2026-11-10T12:00:00.000Z',deletedAt:null,revision:'1',...patch} as Task});
const pull=(entities:Entity[])=>({changes:[{revision:'2',operationResults:[],entities}],nextCursor:'cursor',hasMore:false,highWaterRevision:'2',serverTime:'2026-11-16T15:00:00.000Z'});
function withStore(name:string,work:(path:string)=>void) {
  const directory=mkdtempSync(join(tmpdir(),'ritmo-search-'+name+'-'));
  try {work(join(directory,'account.db'));} finally {rmSync(directory,{recursive:true,force:true});}
}

test('search normalizes accents, case and spacing, keeps emoji and escapes LIKE wildcards (REQ-TAR-009, edge case 8)',()=>{
  assert.deepEqual(searchQuery('  REUNIAO  '),{kind:'match',value:'"reuniao"'});
  assert.deepEqual(searchQuery('Reunião 🎉'),{kind:'match',value:'"reuniao 🎉"'});
  assert.deepEqual(searchQuery('aspas "x"'),{kind:'match',value:'"aspas ""x"""'});
  assert.deepEqual(searchQuery('é'),{kind:'like',value:'%e%'});
  assert.deepEqual(searchQuery('%_'),{kind:'like',value:'%\\%\\_%'});
  assert.equal(searchQuery(' \n '),null);
});

test('the index covers every non-deleted task, statuses, notes, tags and subtasks with the parent (Q204)',()=>withStore('index',path=>{
  const store=openTestStore(path,account,device);
  try {
    store.seedProfile(profile);
    store.applyPull(pull([
      {kind:'tag',value:{tagId:id(90),name:'Escritório',colorToken:null,createdAt:'2026-11-10T12:00:00.000Z',updatedAt:'2026-11-10T12:00:00.000Z',deletedAt:null,revision:'1'}},
      task(1,{title:'Reunião de equipe'}),task(2,{title:'Antiga reunião',status:'done',completedAt:'2025-01-02T12:00:00.000Z'}),
      task(3,{title:'Reunião cancelada',status:'canceled'}),task(4,{title:'Reunião pulada',status:'skipped'}),
      task(5,{title:'Comprar café',notes:'Levar para a REUNIÃO'}),task(6,{title:'Pai'}),task(7,{title:'Pauta da reunião',parentId:id(6)}),
      task(8,{title:'Excluída reunião',deletedAt:'2026-11-12T12:00:00.000Z'}),task(9,{title:'Reunião com tombstone'}),
      {kind:'tombstone',value:{entityKind:'task',entityId:id(9),deletedAt:'2026-11-12T12:00:00.000Z',revision:'2'}},
      task(10,{title:'Arquivo',tagIds:[id(90)]}),task(11,{title:'Festa 🎉 hoje'})]));
    const hits=store.searchTasks('reuniao');
    assert.deepEqual(hits.map(hit=>[hit.title,hit.status,hit.subtasks.map(sub=>sub.title)]),[
      ['Comprar café','todo',[]],['Pai','todo',['Pauta da reunião']],['Reunião de equipe','todo',[]],
      ['Antiga reunião','done',[]],['Reunião cancelada','canceled',[]],['Reunião pulada','skipped',[]]]);
    assert.deepEqual(store.searchTasks('escritorio').map(hit=>hit.title),['Arquivo']);
    assert.deepEqual(store.searchTasks('🎉').map(hit=>hit.title),['Festa 🎉 hoje']);
    assert.deepEqual(store.searchTasks('ca').map(hit=>hit.title),['Comprar café','Reunião cancelada']);
    assert.deepEqual(store.searchTasks(''),[]);
  } finally {store.close();}
}));

test('Q231: open tasks first (todo and doing), then done, canceled and skipped; alphabetical inside each block',()=>withStore('q231',path=>{
  const store=openTestStore(path,account,device);
  try {
    store.seedProfile(profile);
    store.applyPull(pull([task(1,{title:'Conta zeta',status:'done',completedAt:'2026-11-15T12:00:00.000Z'}),task(2,{title:'Conta beta',status:'doing'}),
      task(3,{title:'Conta alfa',status:'skipped'}),task(4,{title:'Conta gama'}),task(5,{title:'Conta delta',status:'canceled'}),task(6,{title:'Conta Ágata'})]));
    assert.deepEqual(store.searchTasks('conta').map(hit=>hit.title),['Conta Ágata','Conta beta','Conta gama','Conta alfa','Conta delta','Conta zeta']);
  } finally {store.close();}
}));

test('the index follows local intents and survives reopening; a later delete leaves it',()=>withStore('follow',path=>{
  let store=openTestStore(path,account,device);
  try {
    store.seedProfile(profile);
    store.applyPull(pull([task(1,{title:'Pagar luz'})]));
    store.enqueue({type:'task.create',taskId:id(2),title:'Ligar para a reunião',notes:null,priority:'none',dueDate:null,dueAt:null,parentId:null,tagIds:[],
      reminderEnabled:true,sortOrder:0,createdAt:'2026-11-16T15:00:00.000Z'},id(20),'2026-11-16T15:00:00.000Z');
    store.enqueue({type:'task.patch',taskId:id(1),patch:{title:'Pagar reunião'}},id(21),'2026-11-16T15:01:00.000Z');
    store.close();store=openTestStore(path,account,device);
    assert.deepEqual(store.searchTasks('REUNIÃO').map(hit=>hit.title),['Ligar para a reunião','Pagar reunião']);
    assert.deepEqual(store.searchTasks('luz'),[]);
    // Issue 04 intents feed the same index: a new tag on a task, then a pending deletion of that task.
    store.enqueue({type:'tag.create',tagId:id(90),name:'Financeiro',colorToken:null},id(22),'2026-11-16T15:02:00.000Z');
    store.enqueue({type:'task.patch',taskId:id(2),patch:{tagIds:[id(90)]}},id(23),'2026-11-16T15:03:00.000Z');
    assert.deepEqual(store.searchTasks('financeiro').map(hit=>hit.title),['Ligar para a reunião']);
    assert.deepEqual(store.searchTasks('financeiro',new Set([id(2)])),[]);
    store.enqueue({type:'task.delete',taskId:id(2)},id(24),'2026-11-16T15:04:00.000Z');
    assert.deepEqual(store.searchTasks('financeiro'),[]);
    assert.deepEqual(store.searchTasks('reuniao').map(hit=>hit.title),['Pagar reunião']);
    store.applyPull({...pull([{kind:'tombstone',value:{entityKind:'task',entityId:id(1),deletedAt:'2026-11-16T16:00:00.000Z',revision:'3'}}]),highWaterRevision:'3'});
    assert.deepEqual(store.searchTasks('reuniao'),[]);
    const raw=new SQLite(path,{readonly:true});
    try {assert.equal(raw.prepare('select count(*) from task_search_documents').pluck().get(),0);} finally {raw.close();}
  } finally {store.close();}
}));

test('REQ-TAR-008a: the title expression shows its pt-BR result and the bundle has no eval or Function',()=>{
  assert.deepEqual(evaluateTitleExpression('comprar tinta =3*89,90'),{expression:'3*89,90',result:'269,70'});
  assert.equal(evaluateTitleExpression('comprar tinta =3*'),null);
  const root=fileURLToPath(new URL('../src',import.meta.url)),offenders:string[]=[];
  const visit=(directory:string)=>{for(const name of readdirSync(directory)) {
    const file=join(directory,name);
    if(statSync(file).isDirectory()) {if(name!=='generated') visit(file);continue;}
    if(/\.(ts|tsx)$/.test(name)&&/\beval\s*\(|\bnew\s+Function\s*\(|(?<![.\w])Function\s*\(/.test(readFileSync(file,'utf8'))) offenders.push(file);
  }};
  visit(root);
  assert.deepEqual(offenders,[]);
});

test('migration 0002 adds the FTS5 index and the store fills it from the existing tasks on opening',()=>withStore('migration',path=>{
  const folder=join(path,'..','migrations');
  cpSync(fileURLToPath(new URL('../drizzle',import.meta.url)),folder,{recursive:true});
  const journalPath=join(folder,'meta/_journal.json'),latest=readFileSync(journalPath,'utf8');
  const journal=JSON.parse(latest) as {entries:{tag:string}[]};
  const searchMigration=journal.entries.findIndex(entry=>entry.tag==='0002_task_search');
  assert.ok(searchMigration>0);
  writeFileSync(journalPath,JSON.stringify({...journal,entries:journal.entries.slice(0,searchMigration)}));
  const old=openTestStore(path,account,device,()=>{},folder);
  try {old.seedProfile(profile);old.applyPull(pull([task(1,{title:'Reunião antiga'})]));assert.deepEqual(old.searchTasks('reuniao'),[]);}
  finally {old.close();}
  writeFileSync(journalPath,latest);
  const upgraded=openTestStore(path,account,device,()=>{},folder);
  try {assert.deepEqual(upgraded.searchTasks('reuniao').map(hit=>hit.title),['Reunião antiga']);}
  finally {upgraded.close();}
  const raw=new SQLite(path,{readonly:true});
  try {assert.equal(raw.prepare("select count(*) from sqlite_master where name='task_search' and sql like '%fts5%trigram%'").pluck().get(),1);}
  finally {raw.close();}
}));
