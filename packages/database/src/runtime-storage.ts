import Database from 'better-sqlite3';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {assertDatabaseUsable,migrateDatabase,REBUILD_SCHEMA_VERSION,type DB} from './index';
import {assertGroupSchema} from './groups';
import {GROUP_SCHEMA_VERSION} from './group-schema';

export class RuntimeStorageSchemaError extends Error {
 constructor(){super('Storage requires explicit offline migration before service startup');}
}
export type RuntimeStorage={kind:'single';db:DB}|{kind:'group';db:DB};

/** Select the application from owned storage, never an environment group hint.
 * Services require an existing, prepared database. Only local development may
 * initialize/upgrade single-group storage; group migrations are always offline. */
export function openRuntimeStorage(path:string,options:{initialize?:boolean}={}):RuntimeStorage {
 if(options.initialize&&path!==':memory:')mkdirSync(dirname(path),{recursive:true});
 const db=new Database(path,{fileMustExist:!options.initialize});
 try{
  const hasSchema=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rebuild_schema'").get();
  const hasGroups=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='groups'").get();
  const versions=hasSchema?db.prepare('SELECT version,baseline FROM rebuild_schema').all() as {version:number;baseline:string}[]:[];
  const grouped=hasGroups||versions.some(row=>row.version===GROUP_SCHEMA_VERSION);
  if(grouped){
   if(!hasGroups||versions.length!==1||versions[0]?.version!==GROUP_SCHEMA_VERSION||versions[0].baseline!=='8da877857f163853c449474e168534e2e493121b')throw new RuntimeStorageSchemaError();
   assertGroupSchema(db);
  }else if(options.initialize){
   migrateDatabase(db);
   return {kind:'single',db};
  }else{
   if(versions.length!==1||versions[0]?.version!==REBUILD_SCHEMA_VERSION||versions[0].baseline!=='8da877857f163853c449474e168534e2e493121b')throw new RuntimeStorageSchemaError();
   assertDatabaseUsable(db);
  }
  db.pragma('foreign_keys=ON');db.pragma('busy_timeout=5000');db.pragma('journal_mode=WAL');
  return grouped?{kind:'group',db}:{kind:'single',db};
 }catch(error){db.close();throw error;}
}
