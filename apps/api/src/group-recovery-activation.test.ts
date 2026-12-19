import Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync,realpathSync,existsSync,readdirSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,assertGroupSchema} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {createGroupPairedBackups} from './paired-backups';
import {groupErasureJournal,readVerifiedGroupErasureJournal,readVerifiedGroupRecoveryErasureJournal} from './group-erasure-journal';
import {createGroupMusicPrivacy,groupErasureLineage} from './group-music-erasure';
import {restoreGroupPairedBackup} from './offline-restore';
import {RecoveryActivationReview,createActivatedRecoveryImage,verifyRecoveryActivationImage,recoveryDeliveryReview,type RecoveryReview} from './recovery-activation-protocol';
import {createGroupRetainedErasureJournal} from './retained-erasure-journal';
import {acquireInheritedAuthorityLock} from './erasure-authority-lock';
import {ErasureAuthorityManifest,ErasureAuthorityHead,ErasureAuthorityRecord,encode,readRollbackErasureAuthority} from './erasure-authority-protocol';
import {activateGroupRecoveryCopy,type GroupRecoveryActivationInputValue} from '../../../tools/migration/activate-group-recovery-copy';
import {digest} from '../../../packages/runtime/src/strict-json';
const a='g_'+'a'.repeat(32),profile='m_'+'b'.repeat(24),stamp=new Date('2026-12-06T08:00:00.000Z'),cleanup:(()=>void|Promise<unknown>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const acquireLock=(path:string)=>acquireInheritedAuthorityLock(path,'python3',['-c',"import fcntl,sys\nfcntl.flock(3,fcntl.LOCK_EX|fcntl.LOCK_NB)\nprint('locked',flush=True)\nsys.stdin.read()"]);
let processBundle:Promise<string>|undefined;
/** The Linux runner supplies the separately pinned production bundle in memory. */
export function setActivationProcessBundle(module:string){processBundle=Promise.resolve(module);}
function activationProcessBundle(){
 return processBundle??=(async()=>{
  const require=createRequire(import.meta.url),entry=require.resolve('../../../tools/migration/activate-group-recovery-copy.ts');
  const compiled=await build({stdin:{contents:'export {activateGroupRecoveryCopy} from '+JSON.stringify(entry),resolveDir:join(entry,'..'),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent',plugins:[{name:'native-sqlite',setup(b){b.onResolve({filter:/^better-sqlite3$/},()=>({path:pathToFileURL(require.resolve('better-sqlite3')).href,external:true}));}}]});
  return Buffer.from(compiled.outputFiles![0]!.contents).toString('base64');
 })();
}
async function interruptedProcess(s:ReturnType<typeof setup>,boundary:number|'published'){
 const script=`import {readFileSync} from 'node:fs';import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';
 const input=JSON.parse(readFileSync(0,'utf8'));const pause=()=>{process.send('boundary');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0);};
 if(input.boundary==='published'){const rename=fs.renameSync;fs.renameSync=(a,b)=>{rename(a,b);if(b===input.input.destination)pause();};syncBuiltinESMExports();}
 const {activateGroupRecoveryCopy}=await import('data:text/javascript;base64,'+input.module);let calls=0;
 activateGroupRecoveryCopy(input.input,new Date(input.now),()=>{if(++calls===input.boundary)pause();});`;
 const child=spawn(process.execPath,['--input-type=module','-e',script],{stdio:['pipe','pipe','pipe','ipc']});
 let error='';child.stderr!.on('data',raw=>error+=raw);const exit=once(child,'exit');
 cleanup.push(async()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');await exit;});
 const boundaryReached=new Promise<void>((resolve,reject)=>{child.once('message',()=>resolve());child.once('exit',()=>reject(Error('Activation child exited before boundary: '+error)));});
 child.stdin!.end(JSON.stringify({module:await activationProcessBundle(),input:s.input,now:stamp.toISOString(),boundary}));
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{await Promise.race([boundaryReached,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Activation process boundary timeout: '+error)),10000);})]);}finally{clearTimeout(timer);}
 return {child,exit};
}
function setup(lightweight=false){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'qgroup-group-activation-')));cleanup.push(()=>rmSync(root,{recursive:true,force:true}));const storage=join(root,'storage');mkdirSync(storage,{mode:0o700});const db=openDatabase(lightweight?':memory:':join(storage,'state.sqlite3'));cleanup.push(()=>{db.close();});fixture(db);
 const baselineImage=db.serialize();baselineImage[18]=1;baselineImage[19]=1;const authorityCheckpoint=join(root,'authority-checkpoint.sqlite3');writeFileSync(authorityCheckpoint,baselineImage,{mode:0o600});
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},stamp);const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',stamp).id;db.prepare("INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,'bob',0,'unit')").run(b,profile);
 for(const [i,status] of ['pending','sending','sent','failed','skipped','skipped'].entries())db.prepare("INSERT INTO bot_outbox(group_id,event_id,kind,dedupe_key,target,payload_json,status,attempts,retry_at,simulated_at,delivered_payload_json,created_at) VALUES(?,'listen','unit',?,'fixed-destination','{}',?,2,?,?,?,'unit')").run(a,'unit-'+i,status,status==='failed'?'retry':null,i===4?'simulation':null,status==='sent'?'sent':null);
 const journal=groupErasureJournal(db),backups=lightweight?undefined:createGroupPairedBackups(db,journal,()=>stamp)!,backup=backups?join(storage,'paired-backups',backups.capture().id):undefined,privacy=createGroupMusicPrivacy(db,journal);db.transaction(()=>privacy.submit({version:4,kind:'group_music',lineageId:groupErasureLineage(db),groupId:b,actorRef:'account:bob',audience:'owner',command:'delete_profile',profiles:[{id:profile,userId:'bob'}],entries:[],shouts:[],authors:[],documents:[],requestId:randomUUID(),createdAt:stamp.toISOString(),secretHash:digest('secret'),signature:digest('command')})).immediate();privacy.guard();
 const candidate=join(root,'candidate');
 if(backups){const latest=join(storage,'paired-backups',backups.capture().id),bot=join(root,'bot-evidence');mkdirSync(bot,{mode:0o700});writeFileSync(join(bot,'bot-group-state.json'),'{"push_authorized":false}',{mode:0o600});restoreGroupPairedBackup({backup:backup!,checkpoint:latest,latestLedger:join(storage,'state.erasures.jsonl'),botEvidence:bot,destination:candidate,quiescent:true},stamp);}
 else{
  // Only new boundary interruption cases use this small protocol fixture.
  // Existing restore/activation cases retain their original setup unchanged.
  mkdirSync(candidate,{mode:0o700});const blocked=new Database(db.serialize());let image:Buffer;try{
   for(const table of ['browser_accounts','browser_sessions','visitor_sessions','admin_sessions','auth_requests','login_attempts','qq_attempts','device_links','music_claim_intents'])blocked.exec('DELETE FROM '+table);
   blocked.exec("DELETE FROM music_legacy_identity WHERE table_name IN ('sessions','entry_intents')");
   blocked.exec("UPDATE migration_map SET status='erased' WHERE source='music-identity' AND entity_type IN ('sessions','entry_intents') AND EXISTS(SELECT 1 FROM group_music_identity_sources x WHERE x.table_name=migration_map.entity_type AND CAST(x.row_number AS TEXT)=migration_map.source_id AND x.map_target_id=migration_map.target_id AND x.map_payload_digest=migration_map.payload_digest)");
   for(const {id} of blocked.prepare('SELECT id FROM users').all() as {id:string}[])blocked.prepare('UPDATE users SET token_hash=? WHERE id=?').run(digest('revoked-local-fixture:'+id),id);
   blocked.prepare('UPDATE rebuild_storage SET recovery_required=1').run();image=blocked.serialize();image[18]=1;image[19]=1;}finally{blocked.close();}
  const ledger=Buffer.from(journal.read().map(row=>JSON.stringify(row)+'\n').join(''));writeFileSync(join(candidate,'unified.sqlite3'),image,{mode:0o600});writeFileSync(join(candidate,'unified.erasures.jsonl'),ledger,{mode:0o600});
  const files=[{path:'unified.sqlite3',size:image.length,sha256:digest(image)},{path:'unified.erasures.jsonl',size:ledger.length,sha256:digest(ledger)}];
  writeFileSync(join(candidate,'recovery-manifest.json'),encode({version:2,schema:22,createdAt:stamp.toISOString(),lineageId:groupErasureLineage(db),isolationSourceDigest:(db.prepare('SELECT source_digest FROM group_isolation_migration').get() as {source_digest:string}).source_digest,backup:digest('synthetic-boundary-backup'),checkpoint:digest(image),ledger:digest(ledger),domain:{},files,authenticationRevoked:true,recoveryRequired:true,releaseEligible:false,botDeliveryReview:[],remaining:['synthetic_boundary_fixture']}),{mode:0o600});
  if(process.platform==='darwin')for(const path of [authorityCheckpoint,join(candidate,'unified.sqlite3')]){const raw=readFileSync(path),target=path+'.compressed';execFileSync('/usr/bin/ditto',['--noclone','--hfsCompression',path,target]);expect(readFileSync(target)).toEqual(raw);renameSync(target,path);}
 }
 const authorityRoot=join(root,'authority');for(const folder of [authorityRoot,join(authorityRoot,'baseline'),join(authorityRoot,'records')])mkdirSync(folder,{mode:0o700});const baseline=(['board','music','unified'] as const).map(domain=>{const path='baseline/'+domain+'.erasures.jsonl';writeFileSync(join(authorityRoot,path),'',{mode:0o600});return {domain,path,size:0,sha256:digest('')};});
 const manifest=ErasureAuthorityManifest.parse({version:1,kind:'qgroup-private-erasure-authority',authorityId:'c'.repeat(32),createdAt:stamp.toISOString(),sourcePackageSha256:'d'.repeat(64),checkpointSha256:digest(baselineImage),journalSha256:digest(''),baseline,rollbackEligible:false}),raw=encode(manifest),authorityPin=digest(raw);writeFileSync(join(authorityRoot,'authority-manifest.json'),raw,{mode:0o600});writeFileSync(join(authorityRoot,'.authority.lock'),'',{mode:0o600});
 const ledger=readFileSync(join(candidate,'unified.erasures.jsonl')),record=encode(ErasureAuthorityRecord.parse({version:1,authoritySha256:authorityPin,sequence:1,previousRecordSha256:authorityPin,domain:'unified',suffixBase64:ledger.toString('base64'),ledgerSize:ledger.length,ledgerSha256:digest(ledger)}));writeFileSync(join(authorityRoot,'records','000000000001.json'),record,{mode:0o600});const head=ErasureAuthorityHead.parse({version:1,authoritySha256:authorityPin,sequence:1,recordSha256:digest(record),ledgers:Object.fromEntries(baseline.map(row=>[row.domain,row.domain==='unified'?{size:ledger.length,sha256:digest(ledger)}:{size:0,sha256:digest('')}]))});writeFileSync(join(authorityRoot,'authority-head.json'),encode(head),{mode:0o600});
 const evidence=Object.fromEntries((['source','capture','versions','bot'] as const).map(name=>{const bytes=encode({kind:'synthetic-'+name+'-review',accepted:true}),path=join(root,name+'-review.json');writeFileSync(path,bytes,{mode:0o600});return [name,{path,sha256:digest(bytes)}];})) as GroupRecoveryActivationInputValue['evidence'];
 const image=readFileSync(join(candidate,'unified.sqlite3')),copy=new Database(image);let deliveries;try{deliveries=recoveryDeliveryReview(copy);}finally{copy.close();}const service={runtime:'typescript' as const,manager:'systemd' as const,commit:'a'.repeat(40),tree:'b'.repeat(40),manifestSha256:'1'.repeat(64),nodeSha256:'2'.repeat(64)};
 const review=RecoveryActivationReview.parse({version:2,kind:'qgroup-private-recovery-review',schema:22,isolationSourceDigest:(db.prepare('SELECT source_digest FROM group_isolation_migration').get() as {source_digest:string}).source_digest,authorityCheckpointSha256:digest(baselineImage),reviewedAt:stamp.toISOString(),checkpointSha256:digest(image),journalSha256:digest(ledger),authorityManifestSha256:authorityPin,authorityHeadSha256:digest(encode(head)),lineageId:groupErasureLineage(db),botStateSha256:digest('synthetic-full-bot-review'),services:{web:service,bot:service},evidence:Object.fromEntries(Object.entries(evidence).map(([name,file])=>[name,file.sha256])),deliveries});
 const reviewPath=join(root,'review.json');writeFileSync(reviewPath,encode(review),{mode:0o600});const input:GroupRecoveryActivationInputValue={candidateRoot:candidate,candidateManifestSha256:digest(readFileSync(join(candidate,'recovery-manifest.json'))),authorityRoot,authoritySha256:authorityPin,authorityCheckpoint:{path:authorityCheckpoint,sha256:digest(baselineImage)},review:{path:reviewPath,sha256:digest(encode(review))},evidence,destination:join(root,'activated')};
 function replaceReview(value:RecoveryReview){const bytes=encode(value);writeFileSync(reviewPath,bytes,{mode:0o600});input.review.sha256=digest(bytes);}
 return {root,db,review,input,image,ledger,baselineImage,replaceReview,authority:()=>readRollbackErasureAuthority(authorityRoot,authorityPin)};
}
it.each([1,2,3,'published'] as const)('recovers a real SIGKILL at activation boundary %s without losing rows or permitting a concurrent activation',async boundary=>{
 const s=setup(true),image=readFileSync(join(s.input.candidateRoot,'unified.sqlite3')),head=readFileSync(join(s.input.authorityRoot,'authority-head.json'));
 const {child,exit}=await interruptedProcess(s,boundary);
 expect(()=>activateGroupRecoveryCopy(s.input,stamp)).toThrow(/locked|held/);
 child.kill('SIGKILL');expect((await exit)[1]).toBe('SIGKILL');
 const result=activateGroupRecoveryCopy(s.input,new Date(stamp.getTime()+1000));
 expect(result.recoveredInterruption).toBe(boundary!==1);expect(result.status).toBe('activated_private_group_recovery_copy');
 expect(existsSync(s.input.destination+'.recovery-lock')).toBe(false);expect(readdirSync(s.root).some(name=>name.startsWith('.group-activation-'))).toBe(false);
 expect(readFileSync(join(s.input.candidateRoot,'unified.sqlite3'))).toEqual(image);expect(readFileSync(join(s.input.authorityRoot,'authority-head.json'))).toEqual(head);
 const original=new Database(image),restored=new Database(join(s.input.destination,'data/unified.sqlite3'));
 try{for(const {name}of original.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as {name:string}[]){if(name==='rebuild_storage')continue;expect(restored.prepare('SELECT rowid,* FROM "'+name+'" ORDER BY rowid').safeIntegers(true).all(),name).toEqual(original.prepare('SELECT rowid,* FROM "'+name+'" ORDER BY rowid').safeIntegers(true).all());}
  expect(restored.pragma('integrity_check',{simple:true})).toBe('ok');expect(restored.pragma('foreign_key_check')).toEqual([]);expect(restored.prepare('SELECT recovery_required FROM rebuild_storage').get()).toEqual({recovery_required:0});
 }finally{restored.close();original.close();}
},30000);
it.each(['legacy','unknown','altered','different-input'] as const)('preserves unreviewed interrupted activation evidence for %s',async kind=>{
 const s=setup(true);let stage:string|undefined;
 if(kind==='legacy')writeFileSync(s.input.destination+'.recovery-lock','',{mode:0o600});
 else{const {child,exit}=await interruptedProcess(s,2);child.kill('SIGKILL');expect((await exit)[1]).toBe('SIGKILL');stage=join(s.root,readdirSync(s.root).find(name=>name.startsWith('.group-activation-'))!);
  if(kind==='unknown')writeFileSync(join(stage,'unreviewed.txt'),'unique failure evidence',{mode:0o600});
  if(kind==='altered')writeFileSync(join(stage,'data/unified.sqlite3'),'altered evidence',{mode:0o600});
  if(kind==='different-input')s.input.candidateManifestSha256='0'.repeat(64);
 }
 const marker=readFileSync(s.input.destination+'.recovery-lock');
 expect(()=>activateGroupRecoveryCopy(s.input,new Date(stamp.getTime()+1000))).toThrow();expect(readFileSync(s.input.destination+'.recovery-lock')).toEqual(marker);
 if(stage)expect(existsSync(stage)).toBe(true);expect(existsSync(s.input.destination)).toBe(false);
},30000);
it('rejects an asynchronous interruption guard before reserving or publishing a copy',()=>{
 const s=setup(true),image=readFileSync(join(s.input.candidateRoot,'unified.sqlite3')),head=readFileSync(join(s.input.authorityRoot,'authority-head.json'));
 expect(()=>activateGroupRecoveryCopy(s.input,stamp,(()=>Promise.resolve()) as unknown as ()=>void)).toThrow('synchronous');
 expect(existsSync(s.input.destination)).toBe(false);expect(existsSync(s.input.destination+'.recovery-lock')).toBe(false);expect(readdirSync(s.root).some(name=>name.startsWith('.group-activation-'))).toBe(false);
 expect(readFileSync(join(s.input.candidateRoot,'unified.sqlite3'))).toEqual(image);expect(readFileSync(join(s.input.authorityRoot,'authority-head.json'))).toEqual(head);
});
it('activates a separate schema21 image and preserves all group rows, signed erasures and every uncertain, retry and terminal delivery',()=>{
 const s=setup(),source=readFileSync(join(s.input.candidateRoot,'unified.sqlite3')),head=readFileSync(join(s.input.authorityRoot,'authority-head.json')),result=activateGroupRecoveryCopy(s.input,stamp),after=readFileSync(join(s.input.destination,'data/unified.sqlite3'));
 expect(result).toMatchObject({status:'activated_private_group_recovery_copy',schema:22,uncertainDeliveriesPreserved:2,deploymentPerformed:false,releaseEligible:false});const db=new Database(after),original=new Database(source);try{assertGroupSchema(db);expect(db.prepare('SELECT * FROM bot_outbox ORDER BY id').all()).toEqual(s.db.prepare('SELECT * FROM bot_outbox ORDER BY id').all());readVerifiedGroupErasureJournal(db,{read:()=>groupErasureJournal(s.db).read()});expect(()=>readVerifiedGroupRecoveryErasureJournal(db,{read:()=>[]})).toThrow('Blocked group');
  expect(db.prepare('SELECT * FROM sqlite_master ORDER BY type,name').all()).toEqual(original.prepare('SELECT * FROM sqlite_master ORDER BY type,name').all());
  for(const {name} of original.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as {name:string}[]){if(name==='rebuild_storage')continue;expect(db.prepare('SELECT rowid,* FROM "'+name+'" ORDER BY rowid').safeIntegers(true).all(),name).toEqual(original.prepare('SELECT rowid,* FROM "'+name+'" ORDER BY rowid').safeIntegers(true).all());}
  expect(original.prepare('SELECT recovery_required FROM rebuild_storage').get()).toEqual({recovery_required:1});expect(db.prepare('SELECT recovery_required FROM rebuild_storage').get()).toEqual({recovery_required:0});
 }finally{db.close();original.close();}
 expect(readFileSync(join(s.input.candidateRoot,'unified.sqlite3'))).toEqual(source);expect(readFileSync(join(s.input.authorityRoot,'authority-head.json'))).toEqual(head);
});
it('continues the original independently retained schema19 authority after group recovery, without replacing its baseline or replaying sent work',async()=>{
 const s=setup(),result=activateGroupRecoveryCopy(s.input,stamp),db=new Database(join(s.input.destination,'data/unified.sqlite3'));cleanup.push(()=>{db.close();});db.pragma('foreign_keys=ON');const config={root:s.input.authorityRoot,manifestSha256:s.input.authoritySha256,sourceCheckpoint:s.input.authorityCheckpoint.path,recoveryActivation:{root:join(s.input.destination,'activation'),manifestSha256:result.activationManifestSha256}};
 // Retained activation evidence is outside service storage, as in deployment.
 const evidenceRoot=join(s.root,'activation-evidence');renameSync(join(s.input.destination,'activation'),evidenceRoot);config.recoveryActivation.root=evidenceRoot;
 const journal=await createGroupRetainedErasureJournal(db,config,{acquireLock});cleanup.push(()=>journal.close());expect(journal.read()).toHaveLength(1);const before=db.prepare('SELECT * FROM bot_outbox ORDER BY id').all();const groupId=(db.prepare('SELECT id FROM groups WHERE id!=?').get(a) as {id:string}).id,id='new-'+randomUUID();db.prepare("INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,'alice',0,'unit')").run(groupId,id);
 const privacy=createGroupMusicPrivacy(db,journal);db.transaction(()=>privacy.submit({version:4,kind:'group_music',lineageId:groupErasureLineage(db),groupId,actorRef:'account:alice',audience:'owner',command:'delete_profile',profiles:[{id,userId:'alice'}],entries:[],shouts:[],authors:[],documents:[],requestId:randomUUID(),createdAt:stamp.toISOString(),secretHash:digest('new-secret'),signature:digest('new-command')})).immediate();privacy.guard();expect(journal.read()).toHaveLength(2);expect(s.authority().head.sequence).toBe(2);expect(db.prepare('SELECT * FROM bot_outbox ORDER BY id').all()).toEqual(before);expect(readFileSync(join(s.input.authorityRoot,'baseline/unified.erasures.jsonl'))).toEqual(Buffer.alloc(0));
});
it.each(['delivery','isolation','lineage','authority-checkpoint','stale-head','future-review','evidence','extra-file','async-guard'])('rejects %s before publishing and preserves the authority and candidate',change=>{
 const s=setup(),review=structuredClone(s.review);if(change==='delivery')review.deliveries.pop();if(change==='isolation'&&review.version===2)review.isolationSourceDigest='0'.repeat(64);if(change==='lineage')review.lineageId='0'.repeat(32);if(change==='authority-checkpoint'&&review.version===2)review.authorityCheckpointSha256='0'.repeat(64);if(change==='stale-head')review.authorityHeadSha256='0'.repeat(64);if(change==='future-review')review.reviewedAt='2027-01-01T00:00:00.000Z';s.replaceReview(review);if(change==='evidence')writeFileSync(s.input.evidence.bot.path,'{}',{mode:0o600});if(change==='extra-file')writeFileSync(join(s.input.candidateRoot,'unreviewed.txt'),'unreviewed',{mode:0o600});const image=readFileSync(join(s.input.candidateRoot,'unified.sqlite3')),head=readFileSync(join(s.input.authorityRoot,'authority-head.json'));
 expect(()=>activateGroupRecoveryCopy(s.input,stamp,change==='async-guard'?(()=>Promise.resolve()) as unknown as ()=>void:undefined)).toThrow();expect(existsSync(s.input.destination)).toBe(false);expect(readdirSync(s.root).some(name=>name.startsWith('.group-activation-'))).toBe(false);expect(readFileSync(join(s.input.candidateRoot,'unified.sqlite3'))).toEqual(image);expect(readFileSync(join(s.input.authorityRoot,'authority-head.json'))).toEqual(head);
});
it('rejects legacy or Python runtime reviews and changed group signing keys or business rows in independently checked activated images',()=>{
 const s=setup();expect(()=>RecoveryActivationReview.parse({...s.review,services:{web:{runtime:'typescript',commit:'a'.repeat(40),imageId:'sha256:'+'1'.repeat(64)},bot:{runtime:'python',commit:'a'.repeat(40),imageId:'sha256:'+'1'.repeat(64)}}})).toThrow();const activated=createActivatedRecoveryImage(s.image,s.ledger,s.review),db=new Database(activated.image);try{db.exec("UPDATE events SET title='changed'");const bytes=db.serialize();bytes[18]=1;bytes[19]=1;expect(()=>verifyRecoveryActivationImage(s.image,bytes,s.ledger,s.review)).toThrow('changed a data table');}finally{db.close();}
});

it.each([1,2,3])('cleans an interrupted activation at boundary %s and permits a fresh retry with unchanged sources',boundary=>{
 const s=setup(true),image=readFileSync(join(s.input.candidateRoot,'unified.sqlite3')),head=readFileSync(join(s.input.authorityRoot,'authority-head.json'));let calls=0;
 expect(()=>activateGroupRecoveryCopy(s.input,stamp,()=>{if(++calls===boundary)throw Error('isolated-cutover-interruption');})).toThrow('isolated-cutover-interruption');
 expect(calls).toBe(boundary);expect(existsSync(s.input.destination)).toBe(false);expect(existsSync(s.input.destination+'.recovery-lock')).toBe(false);
 expect(readdirSync(s.root).some(name=>name.startsWith('.group-activation-'))).toBe(false);
 expect(readFileSync(join(s.input.candidateRoot,'unified.sqlite3'))).toEqual(image);expect(readFileSync(join(s.input.authorityRoot,'authority-head.json'))).toEqual(head);
 const result=activateGroupRecoveryCopy(s.input,stamp);expect(result.deploymentPerformed).toBe(false);expect(result.releaseEligible).toBe(false);
 const db=new Database(join(s.input.destination,'data/unified.sqlite3')),source=new Database(image);try{
  expect(db.prepare('SELECT * FROM bot_outbox ORDER BY id').all()).toEqual(s.db.prepare('SELECT * FROM bot_outbox ORDER BY id').all());
  for(const {name} of source.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as {name:string}[]){
   if(name==='rebuild_storage')continue;
   expect(db.prepare('SELECT rowid,* FROM "'+name+'" ORDER BY rowid').safeIntegers(true).all(),name).toEqual(source.prepare('SELECT rowid,* FROM "'+name+'" ORDER BY rowid').safeIntegers(true).all());
  }
  expect(source.prepare('SELECT recovery_required FROM rebuild_storage').get()).toEqual({recovery_required:1});expect(db.prepare('SELECT recovery_required FROM rebuild_storage').get()).toEqual({recovery_required:0});
  expect(db.prepare('SELECT count(*) AS n FROM browser_sessions').get()).toEqual({n:0});
  for(const {id,token_hash} of db.prepare('SELECT id,token_hash FROM users').all() as {id:string;token_hash:string}[])expect(token_hash).not.toBe((s.db.prepare('SELECT token_hash FROM users WHERE id=?').get(id) as {token_hash:string}).token_hash);
 }finally{source.close();db.close();}
});
