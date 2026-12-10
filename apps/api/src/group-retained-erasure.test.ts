import Database from 'better-sqlite3';
import {randomUUID,createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {adminCatalogFixture,catalogProfiles} from '../testsupport/admin-catalog-fixture';
import {createPrivacy} from './privacy';
import {erasureJournal,erasureJournalPath} from './erasure-journal';
import {groupErasureJournal,sealGroupErasureIntent,accountMusicRequestId,type GroupMusicIntent,type GroupCurrentIntent} from './group-erasure-journal';
import {createGroupMusicPrivacy,groupErasureLineage} from './group-music-erasure';
import {createGroupRetainedErasureJournal,createRetainedErasureJournal} from './retained-erasure-journal';
import {acquireInheritedAuthorityLock} from './erasure-authority-lock';
import {encode,ErasureAuthorityManifest,ErasureAuthorityHead,ErasureAuthorityRecord,readRollbackErasureAuthority,validateAuthorityLedger} from './erasure-authority-protocol';
import {hash} from './security';
import {originalGroupSource} from './group-original-source';
import {readVerifiedGroupErasureJournal} from './group-erasure-journal';
import type {OriginalAdminMusicIntent} from './group-original-admin-erasure-intent';
import type {OriginalPersonalIntent} from './group-original-personal-erasure-intent';
const a='g_'+'a'.repeat(32),pb='m_'+'d'.repeat(32),stamp='2026-12-06T08:00:00.000Z',cleanup:(()=>void|Promise<unknown>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const acquireLock=(path:string)=>acquireInheritedAuthorityLock(path,'python3',['-c',"import fcntl,sys\nfcntl.flock(3,fcntl.LOCK_EX|fcntl.LOCK_NB)\nprint('locked',flush=True)\nsys.stdin.read()"]);
async function setup(){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'qgroup-group-retained-')));cleanup.push(()=>rmSync(root,{recursive:true,force:true}));const storage=join(root,'storage'),authority=join(root,'authority'),checkpointRoot=join(root,'checkpoint');for(const folder of [storage,authority,checkpointRoot,join(authority,'baseline'),join(authority,'records')])mkdirSync(folder,{mode:0o700});
 let db=openDatabase(join(storage,'state.sqlite3'));cleanup.push(()=>{db.close();});fixture(db);adminCatalogFixture(db);db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'unit')").run();const journal=erasureJournal(db),privacy=createPrivacy(db,journal);db.transaction(()=>privacy.submit({version:1,kind:'music',userId:'bob',profileId:catalogProfiles.orphan,requestId:randomUUID(),createdAt:stamp,secretHash:hash('old-secret'),signature:hash('old-command')})).immediate();privacy.guard();
 const baseline=readFileSync(erasureJournalPath(db.name)),checkpoint=db.serialize();checkpoint[18]=1;checkpoint[19]=1;const sourceCheckpoint=join(checkpointRoot,'state.sqlite3');writeFileSync(sourceCheckpoint,checkpoint,{mode:0o600});
 const files=(['board','music','unified'] as const).map(domain=>{const bytes=domain==='unified'?baseline:Buffer.alloc(0);writeFileSync(join(authority,'baseline',domain+'.erasures.jsonl'),bytes,{mode:0o600});return {domain,path:'baseline/'+domain+'.erasures.jsonl',size:bytes.length,sha256:hash(bytes.toString())};});
 const manifest=ErasureAuthorityManifest.parse({version:1,kind:'qgroup-private-erasure-authority',authorityId:'a'.repeat(32),createdAt:stamp,sourcePackageSha256:'b'.repeat(64),checkpointSha256:hash(checkpoint.toString('base64')),journalSha256:hash('unit'),baseline:files,rollbackEligible:false});
 // Pin the actual binary checkpoint; hash() is the site's UTF-8 string helper.
 const {createHash}=await import('node:crypto');manifest.checkpointSha256=createHash('sha256').update(checkpoint).digest('hex');const bytes=encode(manifest),manifestSha256=createHash('sha256').update(bytes).digest('hex');
 writeFileSync(join(authority,'authority-manifest.json'),bytes,{mode:0o600});writeFileSync(join(authority,'.authority.lock'),'',{mode:0o600});writeFileSync(join(authority,'authority-head.json'),encode(ErasureAuthorityHead.parse({version:1,authoritySha256:manifestSha256,sequence:0,recordSha256:null,ledgers:Object.fromEntries(files.map(f=>[f.domain,{size:f.size,sha256:f.sha256}]))})),{mode:0o600});
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',new Date(stamp)).id;db.prepare("INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,'bob',0,'unit')").run(b,pb);
 const config={root:authority,manifestSha256,sourceCheckpoint},path=erasureJournalPath(db.name);
 const intent=(g=b,id=pb):GroupMusicIntent=>({version:4,kind:'group_music',lineageId:groupErasureLineage(db),groupId:g,actorRef:'account:bob',audience:'owner',command:'delete_profile',profiles:[{id,userId:'bob'}],entries:[],shouts:[],authors:[],documents:[],requestId:randomUUID(),createdAt:stamp,secretHash:hash('secret'),signature:hash('command')});
 const open=async(fault?:(stage:string)=>void)=>{const journal=await createGroupRetainedErasureJournal(db,config,{acquireLock,fault});cleanup.push(()=>journal.close());return journal;};
 const restoreImage=(image:Buffer)=>{const name=db.name;db.close();writeFileSync(name,image);rmSync(name+'-wal',{force:true});rmSync(name+'-shm',{force:true});db=new Database(name);db.pragma('foreign_keys=ON');};
 return {get db(){return db;},b,authority,config,path,baseline,intent,open,restoreImage};
}
it('continues the exact schema19 baseline with signed group intents on the same retained chain',async()=>{
 const s=await setup(),journal=await s.open(),privacy=createGroupMusicPrivacy(s.db,journal),entry=s.intent();s.db.transaction(()=>privacy.submit(entry)).immediate();privacy.guard();const saved=readRollbackErasureAuthority(s.authority,s.config.manifestSha256);expect(saved.head.sequence).toBe(1);expect(saved.ledgers.unified.subarray(0,s.baseline.length)).toEqual(s.baseline);expect(saved.ledgers.unified).toEqual(readFileSync(s.path));expect(journal.read().at(-1)).toMatchObject({version:4,groupId:s.b});expect(privacy.receipt(s.b,entry.requestId,'secret','owner')).toMatchObject({status:'completed'});saved.assertUnchanged();await expect(createRetainedErasureJournal(s.db,s.config,{acquireLock})).rejects.toThrow('unscoped');
});
it('retains one global both intent with two independently scoped child markers',async()=>{
 const s=await setup(),journal=await s.open(),privacy=createGroupMusicPrivacy(s.db,journal),requestId=randomUUID(),entry:GroupCurrentIntent={version:5,kind:'account',lineageId:groupErasureLineage(s.db),userId:'bob',target:'both',music:[s.intent(a,catalogProfiles.bob),s.intent()].map(m=>({...m,requestId:accountMusicRequestId(requestId,m.groupId)})),requestId,createdAt:stamp,secretHash:hash('secret'),signature:hash('account')};s.db.transaction(()=>privacy.submit(entry)).immediate();privacy.guard();expect(readRollbackErasureAuthority(s.authority,s.config.manifestSha256).head.sequence).toBe(1);expect(privacy.accountReceipt(requestId,'secret')).toMatchObject({target:'both'});expect(s.db.prepare('SELECT count(*) n FROM erasure_applied').get()).toEqual({n:4});
});
function originalIntent(s:Awaited<ReturnType<typeof setup>>):OriginalAdminMusicIntent{
 const source=originalGroupSource(s.db)!;
 return {...s.intent(a,catalogProfiles.bob),version:6,kind:'original_admin_music',sourceId:source.sourceId,sourceDigest:source.sourceDigest,actorRef:'account:alice',audience:'admin'};
}
function personalIntent(s:Awaited<ReturnType<typeof setup>>,target:OriginalPersonalIntent['target']='both'):OriginalPersonalIntent{
 const source=originalGroupSource(s.db)!;
 return {version:7,kind:'original_personal',lineageId:groupErasureLineage(s.db),groupId:a,sourceId:source.sourceId,sourceDigest:source.sourceDigest,userId:'bob',target,profileId:catalogProfiles.bob,requestId:randomUUID(),createdAt:stamp,secretHash:hash('secret'),signature:hash('original-personal')};
}
it.each(['music','account','both'] as const)('retains original V1 %s UUID and result on the signed chain',async target=>{
 const s=await setup(),journal=await s.open(),privacy=createGroupMusicPrivacy(s.db,journal),entry=personalIntent(s,target);
 s.db.transaction(()=>privacy.submit(entry)).immediate();privacy.guard();readVerifiedGroupErasureJournal(s.db,journal);
 const saved=readRollbackErasureAuthority(s.authority,s.config.manifestSha256);expect(saved.head.sequence).toBe(1);expect(saved.ledgers.unified).toEqual(readFileSync(s.path));expect(journal.read().at(-1)).toMatchObject({version:7,requestId:entry.requestId,target});
 const receipt=s.db.prepare('SELECT result_json FROM privacy_receipts WHERE request_id=?').get(entry.requestId) as {result_json:string};expect(JSON.parse(receipt.result_json)).toMatchObject({requestId:entry.requestId,target});
 expect(s.db.prepare('SELECT count(*) n FROM erasure_applied').get()).toEqual({n:2});
});
it.each(['record_fsynced','head_published','before_source','source_fsynced'])('recovers original V1 both publication after %s',async stage=>{
 const s=await setup(),journal=await s.open(reached=>{if(reached===stage)throw Error('unit personal interruption');}),privacy=createGroupMusicPrivacy(s.db,journal),entry=personalIntent(s),before=s.db.serialize();
 expect(()=>s.db.transaction(()=>privacy.submit(entry)).immediate()).toThrow('unit personal interruption');expect(s.db.serialize()).toEqual(before);await journal.close();
 const next=await s.open(),recovered=createGroupMusicPrivacy(s.db,next);recovered.guard();readVerifiedGroupErasureJournal(s.db,next);expect(readRollbackErasureAuthority(s.authority,s.config.manifestSha256).head.sequence).toBe(1);
 expect(s.db.prepare('SELECT user_id FROM music_profiles WHERE group_id=? AND id=?').get(s.b,pb)).toEqual({user_id:null});expect(s.db.prepare('SELECT id FROM privacy_requests WHERE user_id=?').get('bob')).toEqual({id:entry.requestId});
});
it('retains original V2 UUID receipts on the independent signed chain',async()=>{
 const s=await setup(),journal=await s.open(),privacy=createGroupMusicPrivacy(s.db,journal),entry=originalIntent(s);
 s.db.transaction(()=>privacy.submit(entry)).immediate();privacy.guard();readVerifiedGroupErasureJournal(s.db,journal);
 const saved=readRollbackErasureAuthority(s.authority,s.config.manifestSha256);expect(saved.head.sequence).toBe(1);expect(saved.ledgers.unified).toEqual(readFileSync(s.path));expect(journal.read().at(-1)).toMatchObject({version:6,requestId:entry.requestId});
 expect(s.db.prepare('SELECT result_json FROM privacy_receipts WHERE request_id=?').get(entry.requestId)).toEqual({result_json:JSON.stringify({requestId:entry.requestId,target:'admin_music',command:'delete_profile',status:'completed',profiles:1,entries:0})});
});
it.each(['record_fsynced','head_published','before_source','source_fsynced'])('recovers original V2 retained publication after %s',async stage=>{
 const s=await setup(),journal=await s.open(reached=>{if(reached===stage)throw Error('unit original interruption');}),privacy=createGroupMusicPrivacy(s.db,journal),entry=originalIntent(s),before=s.db.serialize();
 expect(()=>s.db.transaction(()=>privacy.submit(entry)).immediate()).toThrow('unit original interruption');expect(s.db.serialize()).toEqual(before);await journal.close();
 const next=await s.open(),recovered=createGroupMusicPrivacy(s.db,next);recovered.guard();readVerifiedGroupErasureJournal(s.db,next);expect(readRollbackErasureAuthority(s.authority,s.config.manifestSha256).head.sequence).toBe(1);
 expect(s.db.prepare('SELECT erased_at FROM music_profiles WHERE group_id=? AND id=?').get(s.b,pb)).toEqual({erased_at:null});
});
it.each(['record_fsynced','head_published','before_source','source_fsynced'])('recovers an interrupted group publication after %s before applying accepted scope',async stage=>{
 const s=await setup(),journal=await s.open(reached=>{if(reached===stage)throw Error('unit interruption');}),privacy=createGroupMusicPrivacy(s.db,journal),entry=s.intent(),before=s.db.serialize();expect(()=>s.db.transaction(()=>privacy.submit(entry)).immediate()).toThrow('unit interruption');expect(s.db.serialize()).toEqual(before);await journal.close();const next=await s.open(),recovered=createGroupMusicPrivacy(s.db,next);recovered.guard();expect(recovered.receipt(s.b,entry.requestId,'secret','owner')).toMatchObject({status:'completed'});expect(readRollbackErasureAuthority(s.authority,s.config.manifestSha256).head.sequence).toBe(1);expect(s.db.prepare('SELECT erased_at FROM music_profiles WHERE group_id=? AND id=?').get(a,catalogProfiles.bob)).toEqual({erased_at:null});
});
it('restores missing local suffix from independent retention and rejects a lifetime external rewind',async()=>{
 const s=await setup(),journal=await s.open(),privacy=createGroupMusicPrivacy(s.db,journal),entry=s.intent(),before=s.db.serialize(),head=readFileSync(join(s.authority,'authority-head.json'));s.db.transaction(()=>privacy.submit(entry)).immediate();privacy.guard();await journal.close();s.restoreImage(before);writeFileSync(s.path,s.baseline);const next=await s.open(),recovered=createGroupMusicPrivacy(s.db,next);recovered.guard();expect(recovered.receipt(s.b,entry.requestId,'secret','owner').status).toBe('completed');
 writeFileSync(join(s.authority,'authority-head.json'),head);rmSync(join(s.authority,'records','000000000001.json'));writeFileSync(s.path,s.baseline);expect(()=>next.assertReadable!()).toThrow('rewound');
});
it('rejects changed captured scope or foreign lineage before recording a durable suffix',async()=>{
 for(const change of ['scope','lineage']){const s=await setup(),journal=await s.open(),entry=sealGroupErasureIntent(s.db,change==='lineage'?{...s.intent(),lineageId:'f'.repeat(32)}:s.intent()) as GroupMusicIntent;if(change==='scope')entry.profiles[0]!.id=catalogProfiles.bob;expect(()=>journal.append(entry)).toThrow(change==='scope'?'signature differs':'lineage differs');expect(readFileSync(s.path)).toEqual(s.baseline);expect(readRollbackErasureAuthority(s.authority,s.config.manifestSha256).head.sequence).toBe(0);}
});
it('keeps same UUIDs independent across groups and rejects conflicting nested scopes in the authority codec',async()=>{
 const s=await setup(),requestId=randomUUID(),first=sealGroupErasureIntent(s.db,{...s.intent(a,catalogProfiles.bob),requestId}),second=sealGroupErasureIntent(s.db,{...s.intent(),requestId});expect(validateAuthorityLedger('unified',Buffer.concat([encode(first),encode(second)]))).toBe(2);expect(()=>validateAuthorityLedger('unified',Buffer.concat([encode(first),encode({...first,signature:hash('other')})]))).toThrow('Conflicting');expect(groupErasureJournal(s.db).read()).toHaveLength(1);
});
it.each([false,true])('rejects an unauthenticated retained suffix before repairing local bytes or publishing a pending head (%s)',async published=>{
 const s=await setup(),entry=sealGroupErasureIntent(s.db,s.intent()) as GroupMusicIntent;
 entry.profiles[0]!.id=catalogProfiles.bob;
 const sha=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex'),suffix=encode(entry),combined=Buffer.concat([s.baseline,suffix]);
 const headPath=join(s.authority,'authority-head.json'),originalHead=readFileSync(headPath),head=ErasureAuthorityHead.parse(JSON.parse(originalHead.toString()));
 const record=encode(ErasureAuthorityRecord.parse({version:1,authoritySha256:s.config.manifestSha256,sequence:1,previousRecordSha256:s.config.manifestSha256,domain:'unified',suffixBase64:suffix.toString('base64'),ledgerSize:combined.length,ledgerSha256:sha(combined)}));
 writeFileSync(join(s.authority,'records','000000000001.json'),record,{mode:0o600});
 if(published)writeFileSync(headPath,encode({...head,sequence:1,recordSha256:sha(record),ledgers:{...head.ledgers,unified:{size:combined.length,sha256:sha(combined)}}}),{mode:0o600});
 const pinnedHead=readFileSync(headPath);
 await expect(s.open()).rejects.toThrow('signature differs');
 expect(readFileSync(s.path)).toEqual(s.baseline);
 expect(readFileSync(headPath)).toEqual(pinnedHead);
 expect(readFileSync(join(s.authority,'records','000000000001.json'))).toEqual(record);
});
it('rejects a new unscoped old-service intent before publishing its pending head or repairing the group ledger',async()=>{
 const s=await setup(),originalHead=readFileSync(join(s.authority,'authority-head.json')),previous=JSON.parse(s.baseline.toString().trim()),suffix=encode({...previous,requestId:randomUUID()}),combined=Buffer.concat([s.baseline,suffix]),sha=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
 writeFileSync(join(s.authority,'records','000000000001.json'),encode(ErasureAuthorityRecord.parse({version:1,authoritySha256:s.config.manifestSha256,sequence:1,previousRecordSha256:s.config.manifestSha256,domain:'unified',suffixBase64:suffix.toString('base64'),ledgerSize:combined.length,ledgerSha256:sha(combined)})),{mode:0o600});
 await expect(s.open()).rejects.toThrow('Unscoped retained intent requires reviewed source migration');expect(readFileSync(s.path)).toEqual(s.baseline);expect(readFileSync(join(s.authority,'authority-head.json'))).toEqual(originalHead);
});
