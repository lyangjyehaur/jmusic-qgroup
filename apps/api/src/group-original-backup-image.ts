import Database from 'better-sqlite3';
import {createHash} from 'node:crypto';
import {inflateRawSync} from 'node:zlib';
import {migrateDatabase,REBUILD_SCHEMA_VERSION,type DB} from '@qgroup/database';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {withoutNativeBackupTriggers} from '../../../packages/database/src/native-backup-triggers';
import {originalGroupSource} from './group-original-source';
import {decodeErasureJournal,erasureRequestId,readVerifiedErasureJournal,type StoredIntent} from './erasure-journal';
import type {GroupStoredIntent} from './group-erasure-journal';

type SchemaObject={type:string;name:string;tbl_name:string;sql:string};
const ident=(value:string)=>'"'+value.replaceAll('"','""')+'"';

/** Original V1/V2 signatures and UUIDs survive the scoped envelope unchanged.
 * Scoped-only intents remain in the complete group archive, never fabricated
 * as signed native intents. The native image contains their resulting data. */
export function nativeOriginalBackupIntents(entries:GroupStoredIntent[],groupId:string):StoredIntent[]{
 const result:StoredIntent[]=[];
 for(const entry of entries){
  if(!('version'in entry)||entry.version<=3){result.push(entry as StoredIntent);continue;}
  if(entry.version===6&&entry.groupId===groupId)result.push({version:2,kind:'admin_music',command:entry.command,actorRef:entry.actorRef,
   profiles:entry.profiles,entries:entry.entries,requestId:entry.requestId,createdAt:entry.createdAt,secretHash:entry.secretHash,signature:entry.signature});
  if(entry.version===7&&entry.groupId===groupId)result.push({version:1,kind:entry.target,userId:entry.userId,profileId:entry.profileId,
   requestId:entry.requestId,createdAt:entry.createdAt,secretHash:entry.secretHash,signature:entry.signature});
 }
 return decodeErasureJournal(result.map(entry=>JSON.stringify(entry)+'\n').join(''));
}

/** A disposable, genuine native schema image; full group recovery remains in
 * the parent archive. No live source, authority, ledger or delivery is changed. */
export function createOriginalBackupImage(db:DB,entries:GroupStoredIntent[]){
 const source=originalGroupSource(db);if(!source)return;
 const row=db.prepare('SELECT report_json FROM group_isolation_migration WHERE id=1').get() as {report_json:string};
 const report=JSON.parse(row.report_json) as {sourceDigest:string;groupId:string;originalBackupSource?:{encoding:string;sourceDigest:string;sha256:string;bytes:number;data:string}};
 const original=report.originalBackupSource;
 if(report.sourceDigest!==source.sourceDigest||report.groupId!==source.groupId||!original||original.encoding!=='deflate-raw'||original.sourceDigest!==source.sourceDigest||
  !Number.isSafeInteger(original.bytes)||original.bytes<=0||typeof original.data!=='string')throw Error('Original backup source provenance unavailable');
 const bytes=inflateRawSync(Buffer.from(original.data,'base64'),{maxOutputLength:original.bytes});
 if(bytes.length!==original.bytes||createHash('sha256').update(bytes).digest('hex')!==original.sha256)throw Error('Original backup source checksum differs');
 // Retain actual native page allocation from the verified pre-migration image.
 // Rebuilding from the larger group image would change the backup's real size.
 bytes[18]=1;bytes[19]=1;
 const copy=new Database(bytes),native=nativeOriginalBackupIntents(entries,source.groupId);
 try{
  migrateDatabase(copy);
  const storage=db.prepare('SELECT * FROM rebuild_storage').get() as Record<string,unknown>;
  const objects=copy.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY type,name").all() as SchemaObject[];
  const tables=objects.filter(o=>o.type==='table'),owned=new Set<string>(groupOwnedTables),markers=new Set(native.map(erasureRequestId));
  const columnsByTable=new Map(tables.map(table=>[table.name,(copy.prepare('PRAGMA table_info('+ident(table.name)+')').all() as {name:string}[]).map(c=>c.name)]));
  copy.pragma('foreign_keys=OFF');copy.pragma('secure_delete=ON');
  copy.transaction(()=>withoutNativeBackupTriggers(copy,()=>{
   for(const table of tables)copy.exec('DELETE FROM '+ident(table.name));
   for(const table of tables){
    const names=columnsByTable.get(table.name)!,columns=names.map(ident).join(',');
    const select=db.prepare('SELECT rowid AS __native_rowid,'+columns+' FROM '+ident(table.name)+(owned.has(table.name)?' WHERE group_id=?':'')+' ORDER BY rowid').safeIntegers(true);
    const insert=copy.prepare('INSERT INTO '+ident(table.name)+'(rowid,'+columns+') VALUES('+Array.from({length:names.length+1},()=>'?').join(',')+')');
    for(const value of select.iterate(...owned.has(table.name)?[source.groupId]:[]) as Iterable<Record<string,unknown>>){
     if(table.name==='erasure_applied'&&!markers.has(value.request_id as string))continue;
     insert.run(value.__native_rowid,...names.map(name=>table.name==='rebuild_schema'&&name==='version'?REBUILD_SCHEMA_VERSION:value[name]));
    }
   }
   // Native receipts still reference request_results. New original-group music
   // writes store their parent in group_request_results; retain that exact row.
   // Other groups and unreferenced scoped operations remain in the group archive.
   const resultColumns=['user_id','request_key','signature','response_json','response_status','created_at'];
   const parent=copy.prepare('SELECT '+resultColumns.map(ident).join(',')+' FROM request_results WHERE user_id=? AND request_key=?').safeIntegers(true);
   const append=copy.prepare('INSERT INTO request_results('+resultColumns.map(ident).join(',')+') VALUES(?,?,?,?,?,?)');
   for(const receipt of db.prepare(`SELECT r.user_id,r.request_key,r.signature,r.response_json,r.response_status,r.created_at
    FROM music_profile_receipts p JOIN group_request_results r
    ON r.group_id=p.group_id AND r.user_id=p.user_id AND r.request_key=p.request_key
    WHERE p.group_id=? ORDER BY p.user_id,p.request_key`).safeIntegers(true).iterate(source.groupId) as Iterable<Record<string,unknown>>){
    const previous=parent.get(receipt.user_id,receipt.request_key) as Record<string,unknown>|undefined;
    if(previous){
     if(resultColumns.some(name=>previous[name]!==receipt[name]))throw Error('Original backup receipt parent conflicts with retained native result');
    }else append.run(...resultColumns.map(name=>receipt[name]));
   }
   // Restore counters without float conversion, including absent counters and
   // unused AUTOINCREMENT tables. Never activate native insertion triggers.
   copy.exec('DELETE FROM sqlite_sequence');
   const tableNames=new Set(tables.map(t=>t.name)),counter=copy.prepare('INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)');
   for(const value of db.prepare('SELECT name,seq FROM sqlite_sequence').safeIntegers(true).all() as {name:string;seq:bigint}[])
    if(tableNames.has(value.name))counter.run(value.name,value.seq);
  })).immediate();
  copy.pragma('foreign_keys=ON');
  if(copy.pragma('integrity_check',{simple:true})!=='ok'||(copy.pragma('foreign_key_check') as unknown[]).length)throw Error('Original backup projection integrity failure');
  readVerifiedErasureJournal(copy,{read:()=>native,append(){throw Error('Read-only original backup journal');}});
  const image=copy.serialize();image[18]=1;image[19]=1;
  return {image,entries:native,lineageId:storage.lineage_id as string};
 }finally{copy.close();}
}
