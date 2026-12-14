import Database from 'better-sqlite3';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {migrateGroupIsolation,openDatabase,openServiceDatabase,openRuntimeStorage,RuntimeStorageSchemaError,type DB} from './index';

const groupId='g_'+'a'.repeat(32);
async function withStorage(work:(root:string,db:DB)=>void|Promise<void>){
 const root=mkdtempSync(join(tmpdir(),'qgroup-runtime-storage-')),db=openDatabase(':memory:');let passed=false;
 try{await work(root,db);passed=true;}finally{db.close();if(passed)rmSync(root,{recursive:true,force:true});}
}
function save(db:DB,path:string){const bytes=db.serialize();bytes[18]=1;bytes[19]=1;writeFileSync(path,bytes,{mode:0o600});return bytes;}
function migrate(db:DB){migrateGroupIsolation(db,{sourceId:'runtime-unit',groupId,name:'Original',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'});}

it('selects prepared single/group storage while preserving existing account and browser authorization rows',()=>withStorage((root,source)=>{
 source.prepare("INSERT INTO users VALUES('alice','unit-token','Alice','unit')").run();
 source.prepare("INSERT INTO browser_sessions VALUES('unit-browser','alice','unit')").run();
 const rows=source.prepare('SELECT * FROM browser_sessions ORDER BY rowid').all(),single=join(root,'single.db');save(source,single);
 const old=openRuntimeStorage(single);try{expect(old.kind).toBe('single');expect(old.db.prepare('SELECT * FROM browser_sessions ORDER BY rowid').all()).toEqual(rows);}finally{old.db.close();}
 migrate(source);const grouped=join(root,'group.db');save(source,grouped);
 expect(()=>openServiceDatabase(grouped)).toThrow(/offline migration/);
 const next=openRuntimeStorage(grouped);try{
  expect(next.kind).toBe('group');expect(next.db.prepare('SELECT * FROM browser_sessions ORDER BY rowid').all()).toEqual(rows);
  expect(next.db.prepare('SELECT group_id FROM group_memberships WHERE user_id=?').get('alice')).toEqual({group_id:groupId});
  expect(next.db.pragma('foreign_keys',{simple:true})).toBe(1);expect(next.db.pragma('foreign_key_check')).toEqual([]);
 }finally{next.db.close();}
}));

it('does not create, initialize or migrate service storage when initialization was not requested',()=>withStorage((root,source)=>{
 const missing=join(root,'missing.db');expect(()=>openRuntimeStorage(missing)).toThrow();expect(existsSync(missing)).toBe(false);
 for(const shape of ['empty','legacy','old','future'] as const){
  const path=join(root,shape+'.db');
  if(shape==='empty'||shape==='legacy'){const raw=new Database(path);if(shape==='legacy')raw.exec("CREATE TABLE preserved(value TEXT);INSERT INTO preserved VALUES('original')");raw.close();}
  else{source.prepare('UPDATE rebuild_schema SET version=?').run(shape==='old'?18:99);save(source,path);}
  const bytes=readFileSync(path);expect(()=>openRuntimeStorage(path),shape).toThrow(RuntimeStorageSchemaError);expect(readFileSync(path)).toEqual(bytes);
 }
}));

it.each(['wrong baseline','duplicate schema','missing groups','wrong group version','single-group version with groups'] as const)('rejects %s without modifying its stored bytes',shape=>withStorage((root,source)=>{
 if(shape!=='missing groups')migrate(source);else source.prepare('UPDATE rebuild_schema SET version=21').run();
 if(shape==='wrong baseline')source.prepare('UPDATE rebuild_schema SET baseline=?').run('a'.repeat(40));
 if(shape==='duplicate schema')source.exec('ALTER TABLE rebuild_schema RENAME TO held_schema;CREATE TABLE rebuild_schema(version INTEGER,baseline TEXT);INSERT INTO rebuild_schema SELECT * FROM held_schema;INSERT INTO rebuild_schema SELECT * FROM held_schema');
 if(shape==='wrong group version')source.prepare('UPDATE rebuild_schema SET version=19').run();
 if(shape==='single-group version with groups')source.prepare('UPDATE rebuild_schema SET version=20').run();
 const path=join(root,'rejected.db'),bytes=save(source,path);
 expect(()=>openRuntimeStorage(path,{initialize:true})).toThrow(RuntimeStorageSchemaError);expect(readFileSync(path)).toEqual(bytes);
}));

it.each([false,true])('refuses recovery storage before starting either composition (grouped=%s)',grouped=>withStorage((root,source)=>{
 if(grouped)migrate(source);source.prepare('UPDATE rebuild_storage SET recovery_required=1').run();
 const path=join(root,'recovery.db'),bytes=save(source,path);
 expect(()=>openRuntimeStorage(path)).toThrow(/offline review/);expect(readFileSync(path)).toEqual(bytes);
}));

it('retains explicit local initialization without implicitly creating group storage',()=>withStorage((root,source)=>{
 const fresh=openRuntimeStorage(join(root,'new/local.db'),{initialize:true});try{expect(fresh.kind).toBe('single');expect(fresh.db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({version:20});}finally{fresh.db.close();}
 source.prepare('UPDATE rebuild_schema SET version=18').run();const path=join(root,'old.db');save(source,path);
 const upgraded=openRuntimeStorage(path,{initialize:true});try{expect(upgraded.kind).toBe('single');expect(upgraded.db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({version:20});expect(upgraded.db.prepare("SELECT 1 FROM sqlite_master WHERE name='groups'").get()).toBeUndefined();}finally{upgraded.db.close();}
}));
