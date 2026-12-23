import {createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,realpathSync,symlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {buildSync} from 'esbuild';
import {readdirSync,existsSync,utimesSync} from 'node:fs';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import { LiveStore } from './live-store';
import {groupErasureJournal} from './group-erasure-journal';
import {createGroupMusicPrivacy,groupErasureLineage} from './group-music-erasure';
import {verifyNativeBackup} from '../../../tools/migration/verify-native-backup';
import {ErasureAuthorityManifest,ErasureAuthorityHead,ErasureAuthorityRecord,encode} from './erasure-authority-protocol';

const a='g_'+'a'.repeat(32),pa='m_'+'a'.repeat(24),stamp='2026-12-21T03:00:00.000Z';
const sha=(raw:Buffer|string)=>createHash('sha256').update(raw).digest('hex'),cleanup:(()=>void)[]=[];
afterEach(()=>{for(const close of cleanup.splice(0).reverse())close();});
function setup(grouped:boolean,account=false){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'qgroup-native-backup-')));cleanup.push(()=>rmSync(root,{recursive:true,force:true}));
 const storage=join(root,'storage'),authority=join(root,'authority');for(const path of [storage,authority,join(authority,'baseline'),join(authority,'records')])mkdirSync(path,{mode:0o700});
 const write=(path:string,raw:Buffer|string)=>writeFileSync(path,raw,{mode:0o600});
 const db=openDatabase(join(storage,'live.sqlite3'));cleanup.push(()=>db.close());fixture(db);
 db.prepare('INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES(?,?,1,?)').run(pa,'bob',stamp);
 const checkpoint=db.serialize();checkpoint[18]=1;checkpoint[19]=1;const checkpointPath=join(root,'checkpoint.sqlite3');write(checkpointPath,checkpoint);
 let ledger=Buffer.alloc(0);write(join(storage,'live.erasures.jsonl'),ledger);
 if(grouped){
  migrateGroupIsolation(db,{sourceId:'unit-native-backup',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
  const journal=groupErasureJournal(db),privacy=createGroupMusicPrivacy(db,journal);
  const common={lineageId:groupErasureLineage(db),requestId:randomUUID(),createdAt:stamp,secretHash:sha('private-secret'),signature:sha('command')};
  const entry=account?{...common,version:5 as const,kind:'account' as const,userId:'bob',target:'account' as const,music:[]}:{...common,version:4 as const,kind:'group_music' as const,groupId:a,actorRef:'account:bob',audience:'owner' as const,command:'delete_profile' as const,profiles:[{id:pa,userId:'bob'}],entries:[],shouts:[],authors:[],documents:[]};
  db.transaction(()=>privacy.submit(entry)).immediate();privacy.guard();ledger=readFileSync(join(storage,'live.erasures.jsonl'));
 }
 const image=db.serialize();image[18]=1;image[19]=1;const database=join(root,'backup.sqlite3'),journalPath=join(root,'state.erasures.jsonl');write(database,image);write(journalPath,ledger);
 const baseline=(['board','music','unified'] as const).map(domain=>{write(join(authority,'baseline',domain+'.erasures.jsonl'),'');return {domain,path:'baseline/'+domain+'.erasures.jsonl',size:0,sha256:sha('')};});
 const manifest=encode(ErasureAuthorityManifest.parse({version:1,kind:'qgroup-private-erasure-authority',authorityId:'a'.repeat(32),createdAt:stamp,sourcePackageSha256:'b'.repeat(64),checkpointSha256:sha(checkpoint),journalSha256:sha(''),baseline,rollbackEligible:false}));
 write(join(authority,'authority-manifest.json'),manifest);write(join(authority,'.authority.lock'),'');const manifestSha256=sha(manifest);
 function setLedger(raw:Buffer){
  write(journalPath,raw);let recordSha256:string|null=null;
  if(raw.length){const record=encode(ErasureAuthorityRecord.parse({version:1,authoritySha256:manifestSha256,sequence:1,previousRecordSha256:manifestSha256,domain:'unified',suffixBase64:raw.toString('base64'),ledgerSize:raw.length,ledgerSha256:sha(raw)}));write(join(authority,'records','000000000001.json'),record);recordSha256=sha(record);}
  write(join(authority,'authority-head.json'),encode(ErasureAuthorityHead.parse({version:1,authoritySha256:manifestSha256,sequence:raw.length?1:0,recordSha256,ledgers:{board:{size:0,sha256:sha('')},music:{size:0,sha256:sha('')},unified:{size:raw.length,sha256:sha(raw)}}})));
 }
 setLedger(ledger);
 const input=()=>({database:{path:database,sha256:sha(readFileSync(database))},journal:{path:journalPath,sha256:sha(readFileSync(journalPath))},checkpoint:{path:checkpointPath,sha256:sha(checkpoint)},authority:{root:authority,manifestSha256}});
 return {db,image,ledger,root,database,journalPath,checkpointPath,authority,input,setLedger};
}
it('keeps schema 21 native backup verification compatible with the fixed checkpoint',()=>{
 const s=setup(false);expect(verifyNativeBackup(s.input())).toMatchObject({passed:true,schema:21,grouped:false,authoritySequence:0,ledgerEntries:0,sourceReadOnly:true});expect(readFileSync(s.database)).toEqual(s.image);
});
it.each([false,true])('verifies the complete signed scoped backup after group/account deletion (account=%s)',account=>{
 const s=setup(true,account),before=s.db.serialize();expect(verifyNativeBackup(s.input())).toMatchObject({passed:true,schema:22,grouped:true,authoritySequence:1,ledgerEntries:1,sourceReadOnly:true});expect(s.db.serialize()).toEqual(before);expect(readFileSync(s.database)).toEqual(s.image);
});
it('rejects a rehashed authority chain with a changed signed scope and keeps every input',()=>{
 const s=setup(true),entry=JSON.parse(s.ledger.toString());entry.signature=sha('forged-command');s.setLedger(encode(entry));const input=s.input(),ledger=readFileSync(s.journalPath);expect(()=>verifyNativeBackup(input)).toThrow('signature differs');expect(readFileSync(s.journalPath)).toEqual(ledger);expect(readFileSync(s.database)).toEqual(s.image);
});
it('rejects a backup whose local ledger trails the authority, without replaying the deletion',()=>{
 const s=setup(true),before=s.db.serialize();writeFileSync(s.journalPath,'',{mode:0o600});expect(()=>verifyNativeBackup(s.input())).toThrow('latest ledger differs');expect(s.db.serialize()).toEqual(before);expect(readFileSync(s.journalPath)).toHaveLength(0);
});
function scheduled(s:ReturnType<typeof setup>){
 const workspace=fileURLToPath(new URL('../../../',import.meta.url));
 const verifier=join(s.root,'verify-native-backup.mjs');
 // Workspace imports need bundling while native/runtime packages stay external.
 buildSync({absWorkingDir:workspace,entryPoints:['tools/migration/verify-native-backup.ts'],outfile:verifier,bundle:true,platform:'node',format:'esm',tsconfig:join(workspace,'tsconfig.rebuild.json'),external:['better-sqlite3','zod','opencc-js'],logLevel:'silent'});
 const release=join(s.root,'release.json');writeFileSync(release,JSON.stringify({services:{web:{sourceCommit:'a'.repeat(40)},bot:{sourceCommit:'b'.repeat(40)}}}),{mode:0o600});
 const config={database:s.db.name,folder:join(s.root,'backups'),authorityRoot:s.authority,authorityManifestSha256:s.input().authority.manifestSha256,checkpoint:s.checkpointPath,releaseManifest:release,node:realpathSync(process.execPath),nodeSha256:sha(readFileSync(process.execPath)),verifier,verifierSha256:sha(readFileSync(verifier))};
 const path=join(s.root,'config.json');writeFileSync(path,JSON.stringify(config),{mode:0o600});
 // The isolated bundle resolves the workspace's already installed native ABI.
 const moduleRoot=join(s.root,'node_modules');symlinkSync(join(workspace,'node_modules'),moduleRoot,'dir');
 const result=spawnSync('python3',['-B',join(workspace,'deploy/backup_unified.py'),'--config',path,'--config-sha256',sha(readFileSync(path))],{encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'},timeout:60000});
 return {result,folder:config.folder};
}
it.each([false,true])('publishes the scheduled database/media/authority pair only after verification (grouped=%s)',grouped=>{
 const s=setup(grouped),before=s.db.serialize(),run=scheduled(s);expect(run.result.status,run.result.stderr).toBe(0);expect(JSON.parse(run.result.stdout)).toMatchObject({passed:true,schema:grouped?22:21,authoritySequence:grouped?1:0});
 const markers=readdirSync(run.folder).filter(name=>name.endsWith('.complete.json'));expect(markers).toHaveLength(1);
 const marker=JSON.parse(readFileSync(join(run.folder,markers[0]!),'utf8'));expect(marker.verification).toMatchObject({passed:true,grouped,ledgerEntries:grouped?1:0});expect(existsSync(join(run.folder,marker.database))).toBe(true);expect(existsSync(join(run.folder,marker.images))).toBe(true);expect(s.db.serialize()).toEqual(before);
});
it('retains a rejected scheduled pair and never publishes a completion marker',()=>{
 const s=setup(true);writeFileSync(join(s.root,'storage/live.erasures.jsonl'),'',{mode:0o600});const before=s.db.serialize(),run=scheduled(s);expect(run.result.status).not.toBe(0);expect(readdirSync(run.folder).filter(name=>name.endsWith('.complete.json'))).toHaveLength(0);
 const failed=readdirSync(run.folder).find(name=>name.startsWith('.native-pair-'))!;expect(JSON.parse(readFileSync(join(run.folder,failed,'failure.json'),'utf8')).passed).toBe(false);expect(existsSync(join(run.folder,failed,'verify.stderr.log'))).toBe(true);expect(s.db.serialize()).toEqual(before);
});

it('captures WAL-backed live data in the verified pair and independently restores both copies',()=>{
 const s=setup(true),livePath=join(s.root,'storage/live-monitor.sqlite3'),live=new LiveStore(livePath),now=Date.now();
 cleanup.push(()=>live.close());
 live.add({roomId:5440,uid:1,name:'Streamer',title:'Live title',coverSource:'',liveStatus:1,checkedAt:new Date(now).toISOString()});
 const before=live.list(),run=scheduled(s);expect(run.result.status,run.result.stderr).toBe(0);
 const markerName=readdirSync(run.folder).find(name=>name.endsWith('.complete.json'))!,marker=JSON.parse(readFileSync(join(run.folder,markerName),'utf8'));
 expect(marker.liveMonitoring).toMatchObject({state:'captured',schema:2,counts:{live_rooms:1,live_bot_outbox:0}});
 const raw=readFileSync(join(run.folder,marker.liveMonitoring.file));expect(sha(raw)).toBe(marker.liveMonitoring.sha256);
 for(const name of ['restore-one.sqlite3','restore-two.sqlite3']){
  const path=join(s.root,name);writeFileSync(path,raw,{mode:0o600});const restored=new LiveStore(path,{existing:true});
  try{expect(restored.list()).toEqual(before);expect(restored.notifications()).toEqual(live.notifications());}finally{restored.close();}
 }
 expect(live.list()).toEqual(before);
});

it('retires only verified expired complete pairs and preserves failed or altered evidence',()=>{
 const s=setup(false),workspace=fileURLToPath(new URL('../../../',import.meta.url)),folder=join(s.root,'retention');mkdirSync(folder,{mode:0o700});
 const old=new Date('2026-11-01T00:00:00Z');
 for(let i=0;i<16;i++){
  const stem='kanban-'+String(i).padStart(2,'0'),database=stem+'.sqlite3',images=stem+'.images.tar.gz',retained=stem+'.retained';
  writeFileSync(join(folder,database),'db',{mode:0o600});writeFileSync(join(folder,images),'images',{mode:0o600});
  mkdirSync(join(folder,retained),{mode:0o700});mkdirSync(join(folder,retained,'authority'),{mode:0o700});
  writeFileSync(join(folder,retained,'checkpoint.sqlite3'),'checkpoint',{mode:0o600});writeFileSync(join(folder,retained,'authority/authority-manifest.json'),'authority',{mode:0o600});
  const marker=join(folder,stem+'.complete.json');writeFileSync(marker,JSON.stringify({database,images,retained,databaseSha256:sha('db'),imagesSha256:sha('images'),checkpointSha256:sha('checkpoint'),authorityManifestSha256:sha('authority')}),{mode:0o600});if(i===7)utimesSync(marker,old,old);
 }
 writeFileSync(join(folder,'kanban-00.sqlite3'),'changed',{mode:0o600});mkdirSync(join(folder,'.native-pair-failed'),{mode:0o700});writeFileSync(join(folder,'.native-pair-failed/failure.json'),'original failure',{mode:0o600});
 const code="import importlib.util,json,sys;from pathlib import Path;s=importlib.util.spec_from_file_location('backup',sys.argv[1]);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);print(json.dumps(m.prune_complete_pairs(Path(sys.argv[2]),'kanban-15.complete.json')))";
 const result=spawnSync('python3',['-B','-c',code,join(workspace,'deploy/backup_unified.py'),folder],{encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
 expect(result.status,result.stderr).toBe(0);expect(JSON.parse(result.stdout)).toEqual({retiredPairs:['kanban-07.complete.json','kanban-01.complete.json'],preservedUnverifiedPairs:['kanban-00.complete.json']});
 expect(readFileSync(join(folder,'.native-pair-failed/failure.json'),'utf8')).toBe('original failure');expect(readFileSync(join(folder,'kanban-00.sqlite3'),'utf8')).toBe('changed');
 const audit=readFileSync(join(folder,'retirement.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));expect(audit.filter(r=>r.state==='retired')).toHaveLength(2);expect(audit.filter(r=>r.state==='retired').every(r=>r.localPayloadRestorable===false)).toBe(true);
});
