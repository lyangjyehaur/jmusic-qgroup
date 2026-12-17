import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,assertGroupSchema,GROUP_SCHEMA_VERSION,REBUILD_SCHEMA_VERSION,openRuntimeStorage,RuntimeStorageSchemaError} from './index';
import {fixture} from '../../../apps/api/testsupport/fixture';
import {globalTables,groupOwnedTables} from './group-tables';

const groupId='g_'+ 'a'.repeat(32),stamp=new Date('2026-12-14T09:52:10.889Z');
const input={sourceId:'current-single-schema21',groupId,name:'原群',membershipBasis:'existing_site_accounts' as const,actorRef:'isolated-validation'};
function source(){const db=openDatabase(':memory:');fixture(db);db.exec(`INSERT INTO panel_blacklist VALUES('bob',1,4,'before');
 INSERT INTO panel_blocked_visits(id,user_id,minute,kind,method,path,address,first_at,last_at,count)
 VALUES(47,'bob','2026-12-14T09:50','denied','GET','/api/v2/me/music','198.51.100.4','before','after',1000000000);
 UPDATE sqlite_sequence SET seq=9007199254740993 WHERE name='panel_blocked_visits';`);return db;}

it('preserves all original schema21 tables, rowids and integer sequences when migrating into distinct group22',()=>{
 const db=source();try{
  expect(REBUILD_SCHEMA_VERSION).toBe(21);expect(GROUP_SCHEMA_VERSION).toBe(22);
  const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as {name:string}[];
  expect(tables).toHaveLength(113);
  expect(tables.map(row=>row.name)).toEqual([...globalTables,...groupOwnedTables].sort());
  const before=tables.map(({name})=>{const names=(db.prepare('PRAGMA table_info("'+name+'")').all()as{name:string}[]).map(row=>'"'+row.name+'"').join(',');const sql='SELECT rowid AS original_rowid,'+names+' FROM "'+name+'" ORDER BY rowid';return{name,sql,rows:db.prepare(sql).safeIntegers(true).all() as Record<string,unknown>[]};});
  const sequences=db.prepare('SELECT name,seq,typeof(seq) storage FROM sqlite_sequence ORDER BY name').safeIntegers(true).all() as {name:string;seq:bigint;storage:string}[];
  const schema=db.prepare("SELECT name,type,sql FROM sqlite_master WHERE name LIKE 'panel_blocked_visits%' ORDER BY name").all();
  expect(migrateGroupIsolation(db,input,stamp)).toMatchObject({schema:22,migratedTables:72,releaseEligible:false});
  for(const table of before){const after=db.prepare(table.sql).safeIntegers(true).all() as Record<string,unknown>[];if(table.name==='rebuild_schema')for(const row of after){expect(row.version).toBe(22n);expect(row.original_rowid).toBe(22n);row.version=21n;row.original_rowid=21n;}expect(after,table.name).toEqual(table.rows);}
  for(const row of sequences)expect(db.prepare('SELECT seq,typeof(seq) storage FROM sqlite_sequence WHERE name=?').safeIntegers(true).get(row.name)).toEqual({seq:row.seq,storage:row.storage});
  expect(db.prepare("SELECT name,type,sql FROM sqlite_master WHERE name LIKE 'panel_blocked_visits%' ORDER BY name").all()).toEqual(schema);
  expect(db.prepare('PRAGMA table_info(panel_blocked_visits)').all()).not.toContainEqual(expect.objectContaining({name:'group_id'}));
  assertGroupSchema(db);expect(db.pragma('foreign_key_check')).toEqual([]);
 }finally{db.close();}
});

it.each([19,20])('adds empty global visits to a reviewed historical single schema%i without replacing original data',version=>{
 const db=source();try{db.exec('DROP TRIGGER panel_blocked_visits_erasure;DROP TABLE panel_blocked_visits;UPDATE rebuild_schema SET version='+version);const users=db.prepare('SELECT rowid,* FROM users ORDER BY rowid').all();migrateGroupIsolation(db,input,stamp);expect(db.prepare('SELECT rowid,* FROM users ORDER BY rowid').all()).toEqual(users);expect(db.prepare('SELECT * FROM panel_blocked_visits').all()).toEqual([]);expect(db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({version:22});assertGroupSchema(db);}finally{db.close();}
});

it.each(['DROP TABLE panel_blocked_visits;','ALTER TABLE panel_blocked_visits ADD COLUMN unexpected TEXT;','DROP TRIGGER panel_blocked_visits_erasure;'])('refuses an incomplete current21 visits schema before source writes: %s',ddl=>{
 const db=source();try{db.exec(ddl);const before=db.serialize();expect(()=>migrateGroupIsolation(db,input,stamp)).toThrow();expect(db.serialize()).toEqual(before);expect(db.prepare("SELECT 1 FROM sqlite_master WHERE name='groups'").get()).toBeUndefined();}finally{db.close();}
});

it('selects the actual current single21 runtime and group22 runtime while rejecting a colliding old group21 or fake single22',()=>{
 const root=mkdtempSync(join(tmpdir(),'current-schema-')),db=source(),path=join(root,'state.sqlite3');try{
  writeFileSync(path,db.serialize(),{mode:0o600});const single=openRuntimeStorage(path);try{expect(single.kind).toBe('single');expect(single.db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({version:21});}finally{single.db.close();}
  migrateGroupIsolation(db,input,stamp);writeFileSync(path,db.serialize());const group=openRuntimeStorage(path);try{expect(group.kind).toBe('group');expect(group.db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({version:22});}finally{group.db.close();}
  db.exec('UPDATE rebuild_schema SET version=21');writeFileSync(path,db.serialize());expect(()=>openRuntimeStorage(path)).toThrow(RuntimeStorageSchemaError);
  const fake=openDatabase(':memory:');try{fake.exec('UPDATE rebuild_schema SET version=22');writeFileSync(path,fake.serialize());expect(()=>openRuntimeStorage(path)).toThrow(RuntimeStorageSchemaError);}finally{fake.close();}
 }finally{db.close();rmSync(root,{recursive:true,force:true});}
});
