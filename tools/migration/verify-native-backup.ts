import Database from 'better-sqlite3';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {z} from 'zod';
import {assertDatabaseUsable,assertGroupSchema} from '@qgroup/database';
import {privateFile,readRollbackErasureAuthority} from '../../apps/api/src/erasure-authority-protocol';
import {decodeErasureJournal,readVerifiedErasureJournal} from '../../apps/api/src/erasure-journal';
import {decodeGroupErasureJournal,readVerifiedGroupErasureJournal} from '../../apps/api/src/group-erasure-journal';
import {parseJson} from '../../packages/runtime/src/strict-json';

const absolute=z.string().refine(path=>resolve(path)===path),sha=z.string().regex(/^[a-f0-9]{64}$/);
const file=z.object({path:absolute,sha256:sha}).strict();
export const NativeBackupInput=z.object({database:file,journal:file,checkpoint:file,authority:z.object({root:absolute,manifestSha256:sha}).strict()}).strict();

/** Read-only verification of one independently copied database and authority.
 * No authority recovery, replay, application startup or delivery is performed. */
export function verifyNativeBackup(raw:z.infer<typeof NativeBackupInput>){
 const input=NativeBackupInput.parse(raw);
 const held=[privateFile(input.database.path,256*1024*1024),privateFile(input.journal.path,64*1024*1024),privateFile(input.checkpoint.path,256*1024*1024)];
 const specs=[input.database,input.journal,input.checkpoint];
 for(const [i,file] of held.entries())if(!file.bytes||file.sha256!==specs[i]!.sha256)throw Error('Native backup input pin differs');
 const [image,journal,checkpoint]=held.map(file=>file.bytes!);
 for(const bytes of [image!,checkpoint!])if(bytes.subarray(0,16).toString('binary')!=='SQLite format 3\0'||bytes[18]!==1||bytes[19]!==1)throw Error('Standalone backup images required');
 const authority=readRollbackErasureAuthority(input.authority.root,input.authority.manifestSha256);
 if(authority.manifest.checkpointSha256!==input.checkpoint.sha256||!authority.ledgers.unified.equals(journal!))throw Error('Backup authority, checkpoint or latest ledger differs');
 const db=new Database(image!,{readonly:true}),fixed=new Database(checkpoint!,{readonly:true});
 try{
  const schema=db.prepare('SELECT version FROM rebuild_schema').pluck().get() as number;
  const grouped=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='groups'").get();
  if(grouped)assertGroupSchema(db);else assertDatabaseUsable(db);
  if(db.pragma('integrity_check',{simple:true})!=='ok'||(db.pragma('foreign_key_check') as unknown[]).length||fixed.pragma('integrity_check',{simple:true})!=='ok'||(fixed.pragma('foreign_key_check') as unknown[]).length)throw Error('Backup integrity verification failed');
  const lineage=db.prepare('SELECT lineage_id FROM rebuild_storage WHERE id=1').pluck().get();
  if(lineage!==fixed.prepare('SELECT lineage_id FROM rebuild_storage WHERE id=1').pluck().get())throw Error('Backup checkpoint lineage differs');
  const entries=grouped?readVerifiedGroupErasureJournal(db,{read:()=>decodeGroupErasureJournal(journal!.toString('utf8'))}):readVerifiedErasureJournal(db,{read:()=>decodeErasureJournal(journal!.toString('utf8')),append(){throw Error('Backup journal is read-only');}});
  for(const file of held)file.assertUnchanged();authority.assertUnchanged();
  return {passed:true as const,schema,grouped,authoritySequence:authority.head.sequence,ledgerEntries:entries.length,checkpointSha256:input.checkpoint.sha256,authorityManifestSha256:input.authority.manifestSha256,databaseSha256:input.database.sha256,journalSha256:input.journal.sha256,sourceReadOnly:true as const,releaseEligible:false as const};
 }finally{fixed.close();db.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const [path,pin,...extra]=process.argv.slice(2);if(!path||!pin||extra.length)throw Error('Expected private backup input and external SHA');
  const input=privateFile(path,64*1024);if(!input.bytes||input.sha256!==pin)throw Error('Backup review pin differs');
  const result=verifyNativeBackup(NativeBackupInput.parse(parseJson(input.bytes.toString('utf8'))));input.assertUnchanged();process.stdout.write(JSON.stringify(result)+'\n');
 }catch{process.stderr.write('Native backup rejected; preserve incomplete backup and original evidence.\n');process.exitCode=1;}
}
