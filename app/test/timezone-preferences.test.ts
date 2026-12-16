import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import SQLite from 'better-sqlite3';
import {drizzle} from 'drizzle-orm/better-sqlite3';
import {migrate} from 'drizzle-orm/better-sqlite3/migrator';
import {SqliteTimezonePreferences,createDeviceTimezone} from '../src/core/preferences/timezone.ts';

// Q179: the zone refused with "Manter" is stored by the installation, in its own database, and survives a restart.
test('the refused zone survives reopening the installation database and can be cleared',()=>{
 const directory=mkdtempSync(join(tmpdir(),'ritmo-timezone-')),file=join(directory,'installation.db');
 const open=()=>{const sqlite=new SQLite(file),db=drizzle(sqlite);migrate(db,{migrationsFolder:fileURLToPath(new URL('../drizzle-control',import.meta.url))});return {sqlite,preferences:new SqliteTimezonePreferences(db)};};
 try {
  let opened=open();
  assert.equal(opened.preferences.kept(),null);
  opened.preferences.keep('Asia/Tokyo');opened.sqlite.close();
  opened=open();
  const device=createDeviceTimezone(()=>opened.preferences,()=>'Asia/Tokyo');
  assert.equal(device.kept(),'Asia/Tokyo');assert.equal(device.device(),'Asia/Tokyo');
  device.keep('Europe/Lisbon');assert.equal(opened.preferences.kept(),'Europe/Lisbon');
  device.keep(null);assert.equal(opened.preferences.kept(),null);
  opened.sqlite.close();
 } finally {rmSync(directory,{recursive:true,force:true});}
});
