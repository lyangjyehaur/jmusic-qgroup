import Database from 'better-sqlite3';
import {createHash} from 'node:crypto';
import {closeSync,constants,fsyncSync,mkdirSync,openSync,unlinkSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {z} from 'zod';
import {assertDatabaseUsable,GroupMigrationInput,migrateGroupIsolation,GROUP_SCHEMA_VERSION} from '@qgroup/database';
import {decodeErasureJournal,readVerifiedErasureJournal} from '../../apps/api/src/erasure-journal';
import {readVerifiedGroupErasureJournal} from '../../apps/api/src/group-erasure-journal';
import {privateFile} from '../../apps/api/src/erasure-authority-protocol';
import {sourceDirectory,sourceStat} from '../../packages/runtime/src/private-source-files';
import {digest,parseJson} from '../../packages/runtime/src/strict-json';

const sha=z.string().regex(/^[a-f0-9]{64}$/),absolute=z.string().refine(path=>resolve(path)===path);
const document=z.object({path:absolute,sha256:sha}).strict();
const fileSource=z.object({root:absolute,manifest:document}).strict();
export const OriginalGroupCandidateInput=z.object({source:document,journal:document,mapping:document,review:document,files:z.object({images:fileSource,animePosters:fileSource}).strict(),destination:absolute}).strict();
export const OriginalGroupCandidateReview=z.object({version:z.literal(2),kind:z.literal('qgroup-original-group-candidate-review'),sourceCommit:z.string().regex(/^[a-f0-9]{40}$/),
 sourceSha256:sha,journalSha256:sha,mappingSha256:sha,filesManifests:z.object({images:sha,animePosters:sha}).strict(),lineageId:z.string().regex(/^[a-f0-9]{32}$/),evaluatedAt:z.iso.datetime(),
 actorRef:z.string().min(1).max(256),preserveAuthorization:z.literal(true),preserveOutbox:z.literal(true),deploymentPerformed:z.literal(false),releaseEligible:z.literal(false)}).strict();
const decode=(bytes:Buffer)=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
const identifier=(name:string)=>'"'+name.replaceAll('"','""')+'"';
const sidecars=['-wal','-shm','-journal'];
const overlaps=(a:string,b:string)=>a===b||a.startsWith(b+'/')||b.startsWith(a+'/');
function write(path:string,bytes:Buffer|string){const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}}
function sync(path:string){const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}}
type Projection={table:string;columns:string[];rowids:boolean;rows:number;sha256:string};
function value(raw:unknown):unknown{
 if(raw===null)return ['null'];if(typeof raw==='bigint')return ['integer',String(raw)];
 if(typeof raw==='string')return ['text',raw];if(Buffer.isBuffer(raw))return ['blob',raw.toString('base64')];
 if(typeof raw==='number'&&Number.isFinite(raw))return ['real',Object.is(raw,-0)?'-0':String(raw)];
 throw Error('Unsupported source storage value');
}
function projection(db:Database.Database,table:string,columns:string[],rowids:boolean,restoreSchemaVersion?:number):Projection{
 const order=rowids?'_rowid_':columns.map(identifier).join(','),select=[...(rowids?['_rowid_']:[]),...columns.map(identifier)].join(',');
 const hash=createHash('sha256');let count=0;
 for(const raw of db.prepare('SELECT '+select+' FROM '+identifier(table)+' ORDER BY '+order).safeIntegers().raw().iterate() as Iterable<unknown[]>){
  const row=[...raw];if(restoreSchemaVersion!==undefined){const offset=columns.indexOf('version')+(rowids?1:0);if(row[offset]!==BigInt(GROUP_SCHEMA_VERSION)||rowids&&row[0]!==BigInt(GROUP_SCHEMA_VERSION))throw Error('Candidate schema version or its primary-key rowid differs');row[offset]=BigInt(restoreSchemaVersion);if(rowids)row[0]=BigInt(restoreSchemaVersion);}
  hash.update(JSON.stringify(row.map(value))+'\n');count++;
 }
 return {table,columns,rowids,rows:count,sha256:hash.digest('hex')};
}
function sourceProjections(db:Database.Database){
 const tables=db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as {name:string;sql:string}[];
 return tables.map(({name,sql})=>projection(db,name,(db.prepare('PRAGMA table_info('+identifier(name)+')').all() as {name:string}[]).map(row=>row.name),!/\bWITHOUT\s+ROWID\b/i.test(sql)));
}
function sequence(db:Database.Database,tables:readonly string[]){
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sqlite_sequence'").get())return [];
 const original=new Set(tables);return (db.prepare('SELECT name,seq FROM sqlite_sequence ORDER BY name').safeIntegers().all() as {name:string;seq:bigint}[]).filter(row=>original.has(row.name)).map(row=>[row.name,String(row.seq)]);
}

/** Offline, independently writable candidate from a pinned standalone image.
 * This preserves active authorization and uncertain work; it never captures a
 * live database, acquires delivery ownership, starts services or authorizes a
 * release. The sanitized rehearsal entry point retains its existing guards. */
export function createOriginalGroupCandidate(raw:z.infer<typeof OriginalGroupCandidateInput>,now=new Date()){
 const input=OriginalGroupCandidateInput.parse(raw),parent=sourceDirectory(dirname(input.destination));
 if(sourceStat(input.destination)!==null)throw Error('A new candidate destination is required');
 const media=([['images',input.files.images],['anime-posters',input.files.animePosters]] as const);
 const specs=[input.source,input.journal,input.mapping,input.review,...media.map(([,spec])=>spec.manifest)];
 if(overlaps(input.files.images.root,input.files.animePosters.root)||media.some(([,spec])=>overlaps(spec.root,input.destination)||specs.some(file=>overlaps(spec.root,file.path))))throw Error('Offline media, image and review sources must be distinct');
 if(new Set(specs.map(row=>row.path)).size!==specs.length||specs.some(row=>overlaps(row.path,input.destination)))throw Error('Candidate sources and destination must be distinct');
 const source=privateFile(input.source.path,128*1024*1024),journal=privateFile(input.journal.path,16*1024*1024),mapping=privateFile(input.mapping.path,64*1024),reviewFile=privateFile(input.review.path,64*1024);
 const held=[source,journal,mapping,reviewFile,...media.map(([,spec])=>privateFile(spec.manifest.path,16*1024*1024))];for(let i=0;i<held.length;i++)if(!held[i]!.bytes||held[i]!.sha256!==specs[i]!.sha256)throw Error('Candidate source or review pin differs');
 const image=source.bytes!,ledger=journal.bytes!,mappingBytes=mapping.bytes!,review=OriginalGroupCandidateReview.parse(parseJson(decode(reviewFile.bytes!))),group=GroupMigrationInput.parse(parseJson(decode(mappingBytes)));
 if(review.sourceSha256!==input.source.sha256||review.journalSha256!==input.journal.sha256||review.mappingSha256!==input.mapping.sha256||review.filesManifests.images!==input.files.images.manifest.sha256||review.filesManifests.animePosters!==input.files.animePosters.manifest.sha256||review.actorRef!==group.actorRef||review.evaluatedAt!==now.toISOString())throw Error('Candidate review does not bind the exact source, mapping and evaluation time');
 if(image.subarray(0,16).toString()!=='SQLite format 3\0'||image[18]!==1||image[19]!==1||sidecars.some(suffix=>sourceStat(input.source.path+suffix)!==null))throw Error('A standalone checkpointed source image is required');
 const fileHelper=fileURLToPath(new URL('./preserve-original-files.py',import.meta.url));
 function mediaOperation(action:'verify'|'copy'){
  return media.map(([name,spec])=>{
   const args=['-B',fileHelper,action,spec.root,spec.manifest.path,spec.manifest.sha256,...action==='copy'?[join(input.destination,name)]:[]];
   const raw=execFileSync('python3',args,{encoding:'utf8',maxBuffer:64*1024,stdio:['ignore','pipe','pipe']});
   const result=parseJson(raw);
   if(result===null||typeof result!=='object'||Array.isArray(result)||result.passed!==true||result.manifestSha256!==spec.manifest.sha256)throw Error('Offline original files verification failed');
   return {path:name,manifestSha256:spec.manifest.sha256,result};
  });
 }
 mediaOperation('verify');
 const entries=decodeErasureJournal(decode(ledger)),original=new Database(image,{readonly:true});
 let projections:Projection[],originalSequence:unknown,originalSchema:number;
 try{
  const versions=original.prepare('SELECT version,baseline FROM rebuild_schema').all() as {version:number;baseline:string}[];
  if(versions.length!==1||![19,20,21].includes(versions[0]!.version)||versions[0]!.baseline!=='8da877857f163853c449474e168534e2e493121b'||original.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='groups'").get())throw Error('The reviewed single-group source schema is required');
  originalSchema=versions[0]!.version;
  assertDatabaseUsable(original);
  if((original.prepare('SELECT lineage_id FROM rebuild_storage WHERE id=1').get() as {lineage_id:string}).lineage_id!==review.lineageId)throw Error('Candidate source lineage differs');
  if(original.pragma('integrity_check',{simple:true})!=='ok'||(original.pragma('foreign_key_check') as unknown[]).length)throw Error('Source integrity verification failed');
  readVerifiedErasureJournal(original,{read:()=>entries,append(){throw Error('Source deletion evidence is read-only');}});
  projections=sourceProjections(original);originalSequence=sequence(original,projections.map(row=>row.table));
 }finally{original.close();}
 let destinationIdentity:ReturnType<typeof sourceDirectory>|undefined;
 function assertSources(){for(const file of held)file.assertUnchanged();mediaOperation('verify');if(sidecars.some(suffix=>sourceStat(input.source.path+suffix)!==null))throw Error('Source image acquired SQLite sidecars');const current=sourceDirectory(dirname(input.destination));if(current.dev!==parent.dev||current.ino!==parent.ino)throw Error('Candidate parent was replaced');if(destinationIdentity){const actual=sourceDirectory(input.destination);if(actual.dev!==destinationIdentity.dev||actual.ino!==destinationIdentity.ino||actual.uid!==destinationIdentity.uid||(actual.mode&0o7777n)!==0o700n)throw Error('Candidate destination was replaced');}}
 assertSources();mkdirSync(input.destination,{mode:0o700});destinationIdentity=sourceDirectory(input.destination);assertSources();write(join(input.destination,'.incomplete'),'Original group candidate incomplete; no activation or delivery.\n');sync(input.destination);sync(dirname(input.destination));
 write(join(input.destination,'candidate-source.json'),JSON.stringify({version:1,kind:'qgroup-private-original-group-candidate-source',sourceCommit:review.sourceCommit,source:input.source,journal:input.journal,mapping:input.mapping,review:input.review,files:input.files,lineageId:review.lineageId,evaluatedAt:review.evaluatedAt,deploymentPerformed:false,releaseEligible:false},null,2)+'\n');
 const path=join(input.destination,'candidate.sqlite3');write(path,image);let candidate:Database.Database|undefined;
 try{
  candidate=new Database(path,{fileMustExist:true});candidate.pragma('foreign_keys=ON');
  const report=migrateGroupIsolation(candidate,group,now);
  for(const before of projections){const after=projection(candidate,before.table,before.columns,before.rowids,before.table==='rebuild_schema'?originalSchema:undefined);if(before.rows!==after.rows||before.sha256!==after.sha256)throw Error('Original source projection changed: '+before.table);}
  const originalSequenceNames=new Set((originalSequence as string[][]).map(row=>row[0]!));
  const emptySequenceRestorations:string[]=[];
  // Rebuilding a table can create a sequence row even when the original row
  // was absent. Restore that absence only after every original row matched,
  // and after proving its new value is precisely the copied rowid maximum.
  candidate.transaction(()=>{for(const [table,seq] of sequence(candidate!,projections.map(row=>row.table))){
   if(originalSequenceNames.has(table!))continue;
   const maximum=candidate!.prepare('SELECT MAX(_rowid_) AS maximum FROM '+identifier(table!)).safeIntegers().get() as {maximum:bigint|null};
   const expected=maximum.maximum!==null&&maximum.maximum>0n?maximum.maximum:0n;
   if(seq!==String(expected))throw Error('Unexpected newly generated original sequence');
   candidate!.prepare('DELETE FROM sqlite_sequence WHERE name=?').run(table!);emptySequenceRestorations.push(table!);
  }})();
  if(JSON.stringify(sequence(candidate,projections.map(row=>row.table)))!==JSON.stringify(originalSequence))throw Error('Original sequence changed');
  readVerifiedGroupErasureJournal(candidate,{read:()=>entries});assertSources();
  write(join(input.destination,'candidate.erasures.jsonl'),ledger);
  candidate.pragma('wal_checkpoint(TRUNCATE)');candidate.pragma('journal_mode=DELETE');candidate.close();candidate=undefined;sync(path);
  const externalFiles=mediaOperation('copy');
  const result={...report,externalFiles,allExternalFilesPreserved:true,sourceCommit:review.sourceCommit,sourceImageSha256:input.source.sha256,sourceLedgerSha256:input.journal.sha256,mappingSha256:input.mapping.sha256,reviewSha256:input.review.sha256,
   evaluatedAt:review.evaluatedAt,authorizationPreserved:true,outboxPreserved:true,originalTablesVerified:projections.length,originalProjections:projections,originalSequenceVerified:true,originalAbsentSequencesRestored:emptySequenceRestorations,
   candidateSha256:digest(privateFile(path,256*1024*1024).bytes!),erasureJournalSha256:digest(ledger),deploymentPerformed:false,releaseEligible:false,
   remaining:['native_capture_and_ownership_handover','all_original_operations_and_browser_parity','actual_version_combination','rollback_with_new_writes','explicit_release_authorization']};
  assertSources();write(join(input.destination,'migration-report.json'),JSON.stringify(result,null,2)+'\n');sync(input.destination);assertSources();unlinkSync(join(input.destination,'.incomplete'));sync(input.destination);sync(dirname(input.destination));
  return {schema:GROUP_SCHEMA_VERSION,allExternalFilesPreserved:true as const,externalFiles,originalTablesVerified:projections.length,authorizationPreserved:true as const,outboxPreserved:true as const,deploymentPerformed:false as const,releaseEligible:false as const};
 }catch(error){
  if(candidate?.open)candidate.close();
  write(join(input.destination,'migration-failure.json'),JSON.stringify({version:1,kind:'qgroup-private-original-group-candidate-failure',sourceSha256:input.source.sha256,reviewSha256:input.review.sha256,incomplete:true,deploymentPerformed:false,releaseEligible:false,reason:'Candidate preservation or migration verification failed; retain this unique candidate and its source evidence.'},null,2)+'\n');
  sync(input.destination);throw error;
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [path,pin,...extra]=process.argv.slice(2);
 if(!path||!pin||extra.length){process.stderr.write('Usage: tsx tools/migration/migrate-original-group.ts <private-input.json> <external-input-sha256>\n');process.exitCode=1;}
 else try{const input=privateFile(path,64*1024);if(!input.bytes||input.sha256!==pin)throw Error('Candidate input pin differs');const spec=OriginalGroupCandidateInput.parse(parseJson(decode(input.bytes)));const review=privateFile(spec.review.path,64*1024);if(!review.bytes||review.sha256!==spec.review.sha256)throw Error('Candidate review pin differs');const evaluatedAt=OriginalGroupCandidateReview.parse(parseJson(decode(review.bytes))).evaluatedAt;input.assertUnchanged();const result=createOriginalGroupCandidate(spec,new Date(evaluatedAt));input.assertUnchanged();process.stdout.write(JSON.stringify(result)+'\n');}
 catch{process.stderr.write('Original group candidate rejected. Preserve source and incomplete evidence; no service or message was started.\n');process.exitCode=1;}
}
