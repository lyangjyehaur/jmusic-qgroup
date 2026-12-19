import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import Database from 'better-sqlite3';
import {assertGroupSchema,openDatabase,REBUILD_SCHEMA_VERSION,type DB} from '@qgroup/database';
import {groupOwnedTables} from '../../packages/database/src/group-tables';
import {readVerifiedGroupErasureJournal,type GroupErasureJournal,type GroupStoredIntent} from '../../apps/api/src/group-erasure-journal';
import {createOriginalBackupImage,nativeOriginalBackupIntents} from '../../apps/api/src/group-original-backup-image';
import {originalGroupSource} from '../../apps/api/src/group-original-source';
import {erasureRequestId,readVerifiedErasureJournal,type StoredIntent} from '../../apps/api/src/erasure-journal';

export type GroupRollbackCheckpoint={image:Buffer;journal:GroupStoredIntent[];native:{image:Buffer;journal:StoredIntent[]}};
const quote=(name:string)=>'"'+name.replaceAll('"','""')+'"';
const sha=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
const objects=(db:DB)=>db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name').all();
const nativeObjects=(()=>{const db=openDatabase(':memory:');try{return objects(db);}finally{db.close();}})();
const reject=():never=>{throw Error('Group rollback checkpoint reconciliation failed; retain the latest complete source');};
function same(a:unknown,b:unknown,table?:string){if(!isDeepStrictEqual(a,b)){if(table)throw Error('Group rollback checkpoint reconciliation failed for '+table+'; retain the latest complete source');reject();}}
function standalone(image:Buffer){
 if(!Buffer.isBuffer(image)||image.length<100||image.subarray(0,16).toString('binary')!=='SQLite format 3\0'||image[18]!==1||image[19]!==1)reject();
 return new Database(image,{readonly:true});
}
function valid(db:DB){if(db.pragma('integrity_check',{simple:true})!=='ok'||(db.pragma('foreign_key_check') as unknown[]).length)reject();}
function rows(db:DB,name:string,columns:string[],where='',parameters:unknown[]=[]){
 if(columns.includes('__group_rollback_rowid')||columns.some(name=>name.startsWith('__group_rollback_storage_')))reject();
 const selected=columns.map(quote).join(','),types=columns.map((name,i)=>'typeof('+quote(name)+') AS '+quote('__group_rollback_storage_'+i)).join(',');
 return db.prepare('SELECT rowid AS __group_rollback_rowid,'+selected+','+types+' FROM '+quote(name)+where+' ORDER BY rowid').safeIntegers(true).all(...parameters);
}
function columns(db:DB,name:string){return (db.prepare('PRAGMA table_xinfo('+quote(name)+')').all() as {name:string;hidden:number}[]).map(row=>{if(row.hidden)reject();return row.name;});}

/** Independent full-table comparison against one held source. The native image
 * serves the original group only; the complete image retains every other group,
 * signed erasure and delivery for a later forward recovery. Nothing is activated. */
export function verifyGroupRollbackCheckpoint(source:DB,result:GroupRollbackCheckpoint){
 if(!source.inTransaction)throw Error('Group rollback verification requires a held source transaction');
 assertGroupSchema(source);valid(source);
 const original=originalGroupSource(source);if(!original)throw Error('Original group rollback provenance unavailable');
 const entries=readVerifiedGroupErasureJournal(source,{read:()=>result.journal});
 same(entries,result.journal);
 const complete=standalone(result.image);let native:DB|undefined;
 try{
  native=standalone(result.native.image);valid(complete);valid(native);assertGroupSchema(complete);
  same(objects(source),objects(complete));same(objects(native),nativeObjects);
  readVerifiedGroupErasureJournal(complete,{read:()=>result.journal});
  const nativeEntries=nativeOriginalBackupIntents(entries,original.groupId);same(result.native.journal,nativeEntries);
  readVerifiedErasureJournal(native,{read:()=>result.native.journal,append(){throw Error('Read-only rollback journal');}});
  const tables=(source.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as {name:string}[]).map(row=>row.name);
  const counts:Record<string,number>={};
  for(const name of tables){
   same(source.prepare('PRAGMA table_xinfo('+quote(name)+')').all(),complete.prepare('PRAGMA table_xinfo('+quote(name)+')').all());
   const names=columns(source,name),expected=rows(source,name,names);same(expected,rows(complete,name,names));counts[name]=expected.length;
  }
  for(const name of ['user_version','application_id','encoding'])same(source.pragma(name,{simple:true}),complete.pragma(name,{simple:true}));
  const owned=new Set<string>(groupOwnedTables),markers=new Set(nativeEntries.map(erasureRequestId));
  const nativeTables=(native.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as {name:string}[]).map(row=>row.name);
  for(const name of nativeTables){
   const names=columns(native,name);
   let expected=rows(source,name,names,owned.has(name)?' WHERE group_id=?':'',owned.has(name)?[original.groupId]:[]) as Record<string,unknown>[];
   if(name==='erasure_applied')expected=expected.filter(row=>markers.has(row.request_id as string));
   // version is the native INTEGER PRIMARY KEY and therefore its rowid too.
   if(name==='rebuild_schema')expected=expected.map(row=>({...row,version:BigInt(REBUILD_SCHEMA_VERSION),__group_rollback_rowid:BigInt(REBUILD_SCHEMA_VERSION)}));
   // The projection intentionally reconstructs sqlite_sequence rows. Its
   // rowids are internal bookkeeping; names and exact counters remain fixed.
   if(name==='sqlite_sequence'){
    const wanted=new Set(nativeTables);
    same(source.prepare('SELECT name,seq,typeof(seq) AS storage FROM sqlite_sequence ORDER BY name').safeIntegers(true).all().filter(row=>wanted.has((row as {name:string}).name)),native.prepare('SELECT name,seq,typeof(seq) AS storage FROM sqlite_sequence ORDER BY name').safeIntegers(true).all());
   }else same(expected,rows(native,name,names),'native '+name);
  }
  return {version:1 as const,groupId:original.groupId,sourceId:original.sourceId,sourceDigest:original.sourceDigest,
   tables:counts,tableCount:tables.length,nativeTableCount:nativeTables.length,
   checkpointSha256:sha(result.image),journalSha256:sha(JSON.stringify(result.journal)),nativeCheckpointSha256:sha(result.native.image),nativeJournalSha256:sha(JSON.stringify(result.native.journal)),
   allGroupsRetained:true as const,originalGroupProjectedFromLatestWrites:true as const,rollbackEligible:false as const,
   remaining:['fixed_original_services_rehearsal','media_and_browser_inflight_state','retained_authority_and_single_sender_handoff','explicit_forward_recovery_of_other_groups']};
 }finally{native?.close();complete.close();}
}

/** Captures the latest committed state in one IMMEDIATE transaction; never
 * restores a pre-switch database over newer writes or changes a live service. */
export function captureGroupRollbackCheckpoint(source:DB,journal:GroupErasureJournal){
 if(source.inTransaction)throw Error('Group rollback checkpoint requires a standalone source transaction');
 return source.transaction(()=>{
  assertGroupSchema(source);valid(source);
  const entries=structuredClone(readVerifiedGroupErasureJournal(source,journal));
  const image=source.serialize();image[18]=1;image[19]=1;
  const native=createOriginalBackupImage(source,entries);if(!native)throw Error('Original group rollback provenance unavailable');
  const result:GroupRollbackCheckpoint={image,journal:entries,native:{image:native.image,journal:native.entries}};
  return {...result,report:verifyGroupRollbackCheckpoint(source,result)};
 }).immediate();
}
