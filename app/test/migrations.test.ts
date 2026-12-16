import {test} from 'node:test';
import assert from 'node:assert/strict';
import SQLite from 'better-sqlite3';
import {drizzle} from 'drizzle-orm/better-sqlite3';
import {migrate} from 'drizzle-orm/better-sqlite3/migrator';
import {migrateLocalDatabase,LocalRecoveryRequired} from '../src/core/db/local-migrations.ts';
import {InstallationStore} from '../src/core/identity/installation-store.ts';
import {mkdtempSync,rmSync,cpSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {openTestStore} from './support/store.ts';
import {id,day,at,command} from './support/scheduler.ts';

test('an older app refuses an unknown database version without touching offline work',()=>{
  const directory=mkdtempSync(join(tmpdir(),'ritmo-migration-')),path=join(directory,'account.db');
  const original=openTestStore(path,id(1),id(2));const pending=original.enqueue(command,id(4),at);original.close();
  const fault=new SQLite(path);
  try {
    fault.prepare('insert into __drizzle_migrations(hash,created_at) values (?,?)').run('future-fixture',9999999999999);
    assert.throws(()=>{const outdated=openTestStore(path,id(1),id(2));outdated.close();},/local_schema_not_supported/);
    fault.prepare('delete from __drizzle_migrations where created_at=?').run(9999999999999);
    const restored=openTestStore(path,id(1),id(2));
    try {assert.deepEqual(restored.operations(),[pending]);assert.equal(restored.view(day).habits[0]?.title,'Caminhar');}
    finally {restored.close();}
  } finally {fault.close();rmSync(directory,{recursive:true,force:true});}
});

test('both preview migration histories reopen in the combined app with pending work and account data intact',()=>{
  const directory=mkdtempSync(join(tmpdir(),'ritmo-merge-migration-')),folder=join(directory,'migrations');
  cpSync(fileURLToPath(new URL('../drizzle',import.meta.url)),folder,{recursive:true});
  const journalPath=join(folder,'meta/_journal.json');
  const journal=JSON.parse(readFileSync(journalPath,'utf8')) as {entries:{idx:number;when:number;tag:string}[]};
  const notification={kind:'habitGroup',key:'habit-group:'+day,at,channel:'habits',dayKey:day,count:3,quickAction:false} as const;
  try {
    for(const notices of [false,true]) {
      const path=join(directory,notices?'notifications.db':'gamification.db');
      const entries=journal.entries.filter(entry=>notices?entry.idx<=3:entry.idx!==3&&entry.idx<=5)
        .map((entry,idx)=>({...entry,idx}));
      writeFileSync(journalPath,JSON.stringify({...journal,entries}));
      const old=openTestStore(path,id(1),id(2),()=>{},folder),pending=old.enqueue(command,id(4),at);
      if(notices) old.notificationSchedule.record({accountId:id(1),notificationId:'fixture-notice',timezone:'UTC',notification});
      else old.applyPull({changes:[{revision:'1',operationResults:[],entities:[{kind:'achievement',value:{
        achievementId:id(42),code:'perfect_day',dayKey:day,unlockedAt:at,revision:'1',
      }}]}],nextCursor:'fixture-achievement',hasMore:false,highWaterRevision:'1',serverTime:at});
      old.close();
      const upgraded=openTestStore(path,id(1),id(2));
      try {
        assert.deepEqual(upgraded.operations(),[pending]);
        if(notices) assert.deepEqual(upgraded.notificationSchedule.entries()[0]?.notification,notification);
        else {
          upgraded.seedProfile({accountId:id(1),displayName:'Pessoa',timeContext:command.timeContext,
            plan:'free',onboardedAt:at,analyticsConsentAt:null,revision:'1'});
          assert.equal(upgraded.presentation(day).achievements[0]?.code,'perfect_day');
          assert.deepEqual(upgraded.notificationSchedule.entries(),[]);
        }
      } finally {upgraded.close();}
    }
  } finally {rmSync(directory,{recursive:true,force:true});}
});

test('a failed sequential migration preserves both an inactive account and the active account, then retries safely',()=>{
  const directory=mkdtempSync(join(tmpdir(),'ritmo-migration-fault-')),aPath=join(directory,'a.db'),bPath=join(directory,'b.db');
  const folder=join(directory,'migrations');
  cpSync(fileURLToPath(new URL('../drizzle',import.meta.url)),folder,{recursive:true});
  const journalPath=join(folder,'meta/_journal.json');
  const journal=JSON.parse(readFileSync(journalPath,'utf8')) as {entries:{idx:number;version:string;when:number;tag:string;breakpoints:boolean}[]};
  const tag=String(journal.entries.length).padStart(4,'0')+'_fault_fixture';
  journal.entries.push({idx:journal.entries.length,version:'6',when:Math.max(...journal.entries.map(entry=>entry.when))+1,tag,breakpoints:true});
  writeFileSync(journalPath,JSON.stringify(journal));
  const fixturePath=join(folder,tag+'.sql');
  const valid='CREATE INDEX fixture_pending_sequence ON sync_mutations(account_id,client_sequence)';
  // This disposable migration changes an intent before failing: reopening must reveal the original bytes.
  writeFileSync(fixturePath,valid+";\n--> statement-breakpoint\nUPDATE sync_mutations SET envelope='{}' WHERE account_id='"+id(1)+"';\n--> statement-breakpoint\nSELECT * FROM missing_fixture_table;");
  const oldA=openTestStore(aPath,id(1),id(2)),b=openTestStore(bPath,id(99),id(2));
  const pendingA=oldA.enqueue(command,id(4),at),pendingB=b.enqueue({...command,title:'Outra conta'},id(5),at);oldA.close();
  try {
    assert.throws(()=>openTestStore(aPath,id(1),id(2),()=>{},folder),(error:unknown)=>{
      assert.ok(error instanceof Error&&'code' in error&&error.code==='local_migration_failed');
      assert.ok('database' in error&&error.database===aPath);return true;
    });
    assert.deepEqual(b.operations(),[pendingB]);
    const preserved=openTestStore(aPath,id(1),id(2));
    try {assert.deepEqual(preserved.operations(),[pendingA]);assert.equal(preserved.view(day).habits[0]?.title,'Caminhar');}
    finally {preserved.close();}
    writeFileSync(fixturePath,valid+';');
    const upgraded=openTestStore(aPath,id(1),id(2),()=>{},folder);
    try {
      assert.deepEqual(upgraded.operations(),[pendingA]);
      const next=upgraded.enqueue({type:'habit.patchMetadata',habitId:command.habitId,patch:{title:'Depois'}},id(6),at);
      assert.equal(next.clientSequence,2);assert.deepEqual(next.dependsOn,[id(4)]);
    } finally {upgraded.close();}
    const reopened=openTestStore(aPath,id(1),id(2),()=>{},folder);
    try {assert.equal(reopened.view(day).habits[0]?.title,'Depois');assert.equal(reopened.view(day).pendingCount,2);}
    finally {reopened.close();}
    b.close();const reopenedB=openTestStore(bPath,id(99),id(2),()=>{},folder);
    try {assert.deepEqual(reopenedB.operations(),[pendingB]);assert.equal(reopenedB.view(day).habits[0]?.title,'Outra conta');}
    finally {reopenedB.close();}
  } finally {b.close();rmSync(directory,{recursive:true,force:true});}
});

test('an asynchronous installation migration failure preserves the logout fence and protected key references',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'ritmo-installation-migration-')),folder=join(directory,'migrations'),path=join(directory,'installation.db');
  cpSync(fileURLToPath(new URL('../drizzle-control',import.meta.url)),folder,{recursive:true});
  const journalPath=join(folder,'meta/_journal.json');
  const journal=JSON.parse(readFileSync(journalPath,'utf8')) as {entries:{idx:number;version:string;when:number;tag:string;breakpoints:boolean}[]};
  let sqlite=new SQLite(path),db=drizzle(sqlite);
  await migrateLocalDatabase(db,journal,path,async()=>{migrate(db,{migrationsFolder:folder});});
  const control=new InstallationStore(db,id(2));
  control.remember('fixture.credentials','credentials',id(1),id(6));control.remember('fixture.revoke','revocation',id(1),id(6));
  control.activate(id(1),'fixture.credentials','fixture.revoke');control.fence();
  const state=control.state(),keys=control.keys();
  const tag=String(journal.entries.length).padStart(4,'0')+'_fault_fixture';
  journal.entries.push({idx:journal.entries.length,version:'6',when:Math.max(...journal.entries.map(entry=>entry.when))+1,tag,breakpoints:true});
  writeFileSync(journalPath,JSON.stringify(journal));
  const fixturePath=join(folder,tag+'.sql');
  writeFileSync(fixturePath,"UPDATE installation_control SET session_state='active' WHERE singleton=1;\n--> statement-breakpoint\nSELECT * FROM missing_fixture_table;");
  try {
    await assert.rejects(migrateLocalDatabase(db,journal,path,async()=>{migrate(db,{migrationsFolder:folder});}),
      (error:unknown)=>error instanceof LocalRecoveryRequired&&error.code==='local_migration_failed'&&error.database===path);
    sqlite.close();sqlite=new SQLite(path);db=drizzle(sqlite);
    writeFileSync(fixturePath,'CREATE INDEX fixture_key_purpose ON protected_keys(purpose);');
    await migrateLocalDatabase(db,journal,path,async()=>{migrate(db,{migrationsFolder:folder});});
    const restored=new InstallationStore(db,id(2));assert.deepEqual(restored.state(),state);assert.deepEqual(restored.keys(),keys);
  } finally {sqlite.close();rmSync(directory,{recursive:true,force:true});}
});


test('the compatibility migration preserves the previous installation state and account work',()=>{
  const directory=mkdtempSync(join(tmpdir(),'ritmo-compatibility-migration-')),folder=join(directory,'migrations'),path=join(directory,'installation.db');
  cpSync(fileURLToPath(new URL('../drizzle-control',import.meta.url)),folder,{recursive:true});
  const journalPath=join(folder,'meta/_journal.json'),latest=readFileSync(journalPath,'utf8');
  const journal=JSON.parse(latest) as {entries:{idx:number;version:string;when:number;tag:string;breakpoints:boolean}[]};
  journal.entries=journal.entries.slice(0,1);writeFileSync(journalPath,JSON.stringify(journal));
  const sqlite=new SQLite(path),db=drizzle(sqlite),account=openTestStore(join(directory,'account.db'),id(1),id(2));
  try {
    migrate(db,{migrationsFolder:folder});
    const control=new InstallationStore(db,id(2)),pending=account.enqueue(command,id(10),at);
    control.remember('fixture.credentials','credentials',id(1),id(6));control.remember('fixture.revoke','revocation',id(1),id(6));
    control.activate(id(1),'fixture.credentials','fixture.revoke');control.fence();
    const state=control.state(),keys=control.keys();writeFileSync(journalPath,latest);
    migrate(db,{migrationsFolder:folder});
    const restored=new InstallationStore(db,id(2));
    assert.deepEqual(restored.state(),{...state,blocked_client:null});assert.deepEqual(restored.keys(),keys);
    assert.equal(restored.blockedClient(),null);restored.blockClient('0.1.0|m1.1');
    assert.equal(new InstallationStore(db,id(2)).blockedClient(),'0.1.0|m1.1');
    assert.deepEqual(account.operations(),[pending]);assert.equal(account.view(day).habits[0]?.title,'Caminhar');
  } finally {sqlite.close();account.close();rmSync(directory,{recursive:true,force:true});}
});

test('migration 0001 keeps habits, XP and the queue, splits budgets by module and accepts the task kinds',()=>{
  const directory=mkdtempSync(join(tmpdir(),'ritmo-tasks-migration-')),folder=join(directory,'migrations'),path=join(directory,'account.db');
  cpSync(fileURLToPath(new URL('../drizzle',import.meta.url)),folder,{recursive:true});
  const journalPath=join(folder,'meta/_journal.json'),latest=readFileSync(journalPath,'utf8');
  const journal=JSON.parse(latest) as {entries:{idx:number;version:string;when:number;tag:string;breakpoints:boolean}[]};
  assert.ok(journal.entries.some(entry=>entry.tag==='0001_tasks'));
  writeFileSync(journalPath,JSON.stringify({...journal,entries:journal.entries.slice(0,1)}));
  const old=openTestStore(path,id(1),id(2),()=>{},folder);
  const grant={grantId:id(5),habitDayId:id(4),amount:10,dayKey:day,module:'habits',budgetCost:10,active:true,revision:'3'} as const;
  try {
    old.applyPull({changes:[{revision:'3',operationResults:[],entities:[
      {kind:'habit',value:{habitId:id(3),title:'Caminhar',habitType:'binary',scheduleKind:'daily',startDayKey:day,creationTimeContext:command.timeContext,
        iconKey:null,colorToken:null,sortOrder:0,createdAt:at,updatedAt:at,deletedAt:null,revision:'3'}},
      {kind:'habitDay',value:{habitDayId:id(4),habitId:id(3),dayKey:day,done:true,knownUndoIds:[],revision:'3'}},
      {kind:'xpGrant',value:grant},
      {kind:'xpDecision',value:{habitDayId:id(4),outcome:'granted',grantId:id(5),revision:'3'}},
      {kind:'xpBudget',value:{dayKey:day,module:'habits',consumed:10,dueHabitCount:1,limit:150,revision:'3'}}]}],
      nextCursor:'fixture_cursor_after_3',hasMore:false,highWaterRevision:'3',serverTime:at});
  } finally {old.close();}
  const raw=new SQLite(path);
  try {
    // The M1 build stored the budget under its day only; the current key function already adds the module.
    raw.prepare("update canonical_entities set entity_key=? where kind='xpBudget'").run(day);
    raw.prepare("insert into snapshot_staging values (?,?,?,?,?,?)").run(id(1),id(20),'xpBudget',day,'3',JSON.stringify({kind:'xpBudget',value:{dayKey:day,module:'habits',consumed:10,dueHabitCount:1,limit:150,revision:'3'}}));
  } finally {raw.close();}
  const before=openTestStore(path,id(1),id(2),()=>{},folder);
  const pending=before.enqueue({type:'habit.patchMetadata',habitId:id(3),patch:{title:'Andar'}},id(10),at);
  const view=before.view(day);before.close();
  writeFileSync(journalPath,latest);
  const upgraded=openTestStore(path,id(1),id(2),()=>{},folder);
  try {
    assert.deepEqual(upgraded.operations(),[pending]);
    assert.deepEqual(upgraded.view(day),view);
    const budget={kind:'xpBudget',value:{dayKey:day,module:'tasks',consumed:24,dueHabitCount:0,limit:150,revision:'5'}} as const;
    upgraded.applyPull({changes:[{revision:'5',operationResults:[],entities:[
      budget,
      {kind:'task',value:{taskId:id(40),title:'Pagar conta',notes:null,status:'todo',priority:'high',dueDate:day,dueAt:null,parentId:null,seriesId:null,seriesPosition:null,
        generatedUntouched:false,reminderEnabled:true,tagIds:[id(41)],completedAt:null,sortOrder:0,createdAt:at,updatedAt:at,deletedAt:null,revision:'5'}},
      {kind:'tag',value:{tagId:id(41),name:'Casa',colorToken:null,createdAt:at,updatedAt:at,deletedAt:null,revision:'5'}},
      {kind:'tombstone',value:{entityKind:'task',entityId:id(45),deletedAt:at,revision:'5'}}]}],
      nextCursor:'fixture_cursor_after_5',hasMore:false,highWaterRevision:'5',serverTime:at});
  } finally {upgraded.close();}
  const check=new SQLite(path);
  try {
    const budgets=check.prepare("select entity_key,revision from canonical_entities where kind='xpBudget' order by entity_key").all();
    assert.deepEqual(budgets,[{entity_key:day+':habits',revision:'3'},{entity_key:day+':tasks',revision:'5'}]);
    assert.equal(check.prepare("select entity_key from snapshot_staging where kind='xpBudget'").pluck().get(),day+':habits');
    assert.equal(check.prepare("select count(*) from canonical_entities where kind in ('task','tag')").pluck().get(),2);
    assert.equal(check.prepare("select count(*) from canonical_entities where kind in ('habit','habitDay','xpGrant','xpDecision')").pluck().get(),4);
    check.prepare("insert into projected_views values (?,?,?,?)").run(id(1),'task',id(40),'{}');
    check.prepare("insert into canonical_entities values (?,?,?,?,?)").run(id(1),'taskSeries',id(43),'5','{}');
    assert.throws(()=>check.prepare("insert into canonical_entities values (?,?,?,?,?)").run(id(1),'unknownKind',id(43),'5','{}'),/CHECK/);
    assert.throws(()=>check.prepare("insert into canonical_entities values (?,?,?,?,?)").run('other','task',id(44),'5','{}'),/FOREIGN KEY/);
    assert.equal(check.prepare("select count(*) from pragma_foreign_key_check").pluck().get(),0);
  } finally {check.close();rmSync(directory,{recursive:true,force:true});}
});
