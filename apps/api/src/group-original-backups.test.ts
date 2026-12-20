import Database from 'better-sqlite3';
import type {FastifyInstance} from 'fastify';
import type {DB} from '@qgroup/database';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,changeGroupMemberships} from '@qgroup/database';
import {randomUUID,createHash} from 'node:crypto';
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {inflateRawSync} from 'node:zlib';
import {afterEach,expect,it} from 'vitest';
import {fixture} from '../testsupport/fixture';
import {adminCatalogFixture,catalogProfiles} from '../testsupport/admin-catalog-fixture';
import {legacyHistoryFixture} from '../testsupport/legacy-history-fixture';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {createApp} from './app';
import {hash,accountScope} from './security';
import {createPairedBackups,openPairedBackup,openGroupPairedBackup} from './paired-backups';
import {erasureJournal} from './erasure-journal';
import {createPrivacy} from './privacy';
import {groupErasureLineage,replayGroupBackupPrivacy} from './group-music-erasure';
import {accountMusicRequestId,sealGroupErasureIntent,readVerifiedGroupErasureJournal,readVerifiedGroupBackupErasureJournal} from './group-erasure-journal';
import {groupMusicErasureScope} from './group-music-erasure-routes';
import {originalBackupStorage} from './group-original-backups';
import {createOriginalAdministrationBinding} from './group-original-admin-binding';
import {putPaymentImage} from './payment-media';
import {captureOriginalAdminMusicErasure} from './group-original-admin-erasure-intent';
import {captureOriginalPersonalErasure} from './group-original-personal-erasure-intent';

const origin='https://original-backups.invalid',groupId='g_'+'a'.repeat(32),time=new Date('2026-12-10T03:37:10.000Z'),key='offline-rescue-'+'x'.repeat(40);
const closes:(()=>void|Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
const sha=(raw:Buffer)=>createHash('sha256').update(raw).digest('hex');
function inventory(root:string):Record<string,string>{
 const result:Record<string,string>={};
 function walk(path:string,prefix=''){for(const item of readdirSync(path,{withFileTypes:true})){const relative=prefix+item.name;if(item.isDirectory())walk(join(path,item.name),relative+'/');else result[relative]=sha(readFileSync(join(path,item.name)));}}
 if(existsSync(root))walk(root);return result;
}
async function setup(legacy=false,before?:(db:DB)=>void){
 const root=mkdtempSync(join(tmpdir(),'qgroup-original-backups-'));closes.push(()=>rmSync(root,{recursive:true,force:true}));
 const imported=legacy?await legacyHistoryFixture():undefined;if(imported)closes.push(()=>imported.close());
 const old=imported?.db??openDatabase(join(root,'reference','state.sqlite3'));
 if(!imported){fixture(old);adminCatalogFixture(old);closes.push(()=>{old.close();});}
 old.prepare("INSERT INTO user_admin_roles VALUES('alice',1,7,'unit')").run();
 old.prepare('INSERT INTO visitor_sessions VALUES(?,?,?)').run(hash('local-visitor'),new Date(time.getTime()+86400000).toISOString(),time.toISOString());
 old.prepare('INSERT INTO admin_sessions VALUES(?,?,?,?)').run(hash('retained-rescue'),hash(key),new Date(time.getTime()+3600000).toISOString(),time.toISOString());
 before?.(old);
 const oldJournal=erasureJournal(old),oldBackups=createPairedBackups(old,oldJournal,()=>time)!,record=oldBackups.capture();
 const candidateRoot=join(root,'candidate');mkdirSync(candidateRoot,{mode:0o700});
 const bytes=old.serialize();bytes[18]=1;bytes[19]=1;writeFileSync(join(candidateRoot,'state.sqlite3'),bytes,{mode:0o600});
 cpSync(join(dirname(old.name),'paired-backups'),join(candidateRoot,'paired-backups'),{recursive:true});
 const oldLedger=join(dirname(old.name),old.name.endsWith('unified.sqlite3')?'unified.erasures.jsonl':'state.erasures.jsonl');
 if(existsSync(oldLedger))cpSync(oldLedger,join(candidateRoot,'state.erasures.jsonl'));
 const db=new Database(join(candidateRoot,'state.sqlite3'));db.pragma('foreign_keys=ON');closes.push(()=>{db.close();});
 migrateGroupIsolation(db,{sourceId:'original-backups-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const options={origin,now:()=>time,csrfSecret:'original-backups-unit',adminCredentialHash:()=>hash(key),activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:false,legacyHistory:imported?.config};
 const reference=createApp({...options,db:old}),candidate=createGroupRehearsalApp({...options,db}),app=candidate.app;
 await reference.ready();await app.ready();closes.push(async()=>{await app.close();await reference.close();});
 const headers=(user:string|null='alice',rescue=false)=>({cookie:'kanban_session='+(user?'fixture-'+user:'local-visitor')+(rescue?'; kanban_admin=retained-rescue':''),'x-account-scope':user?accountScope(user):hash('kanban-visitor-v1:'+hash('local-visitor'))});
 const get=(path:string,h:Record<string,string>=headers(),target:FastifyInstance=app,method:'GET'|'HEAD'='GET',remoteAddress='127.0.0.1')=>target.inject({url:'/api/v2'+path,headers:h,method,remoteAddress});
 const read=(backup?:string,h:Record<string,string>=headers(),target:FastifyInstance=app)=>get('/admin/music-export'+(backup?'?backup='+backup:''),h,target);
 const paired=async(path:string,h:Record<string,string>=headers(),method:'GET'|'HEAD'='GET')=>{
  const expected=await get(path,h,reference,method),actual=await get(path,h,app,method);
  expect(actual.statusCode,actual.body).toBe(expected.statusCode);expect(actual.rawPayload).toEqual(expected.rawPayload);
  for(const name of ['content-type','content-disposition','cache-control','allow'])expect(actual.headers[name]).toEqual(expected.headers[name]);
  return actual;
 };
 function erase(reset=false,original=false){
  const requestId=randomUUID(),bob=(old.prepare("SELECT profile_id FROM music_legacy_profiles WHERE legacy_key='10002'").get() as {profile_id:string}).profile_id;
  const profiles=(old.prepare('SELECT id,user_id AS userId FROM music_profiles WHERE erased_at IS NULL'+(reset?'':' AND id=?')+' ORDER BY id').all(...reset?[]:[bob]) as {id:string;userId:string|null}[]);
  const privacy=createPrivacy(old,oldJournal);
  old.transaction(()=>privacy.submit({version:2,kind:'admin_music',command:reset?'reset_music':'delete_profile',actorRef:'account:alice',profiles,entries:reset?(old.prepare('SELECT id FROM music_entries').all() as {id:string}[]).map(r=>r.id):[],requestId,createdAt:time.toISOString(),secretHash:hash('receipt'),signature:hash('erase')})).immediate();privacy.guard();
  const scope=groupMusicErasureScope(db,requireGroupMember(db,groupId,'alice'),reset?undefined:bob);
  db.transaction(()=>candidate.services.privacy.submit(original?captureOriginalAdminMusicErasure(db,createOriginalAdministrationBinding(db,()=>{}),{version:2,kind:'admin_music',command:reset?'reset_music':'delete_profile',actorRef:'account:alice',profiles:scope.profiles,entries:scope.entries,requestId,createdAt:time.toISOString(),secretHash:hash('receipt'),signature:hash('erase')}):{version:4,kind:'group_music',lineageId:groupErasureLineage(db),groupId,actorRef:'account:alice',audience:'admin',command:reset?'reset_music':'delete_profile',profiles:scope.profiles,entries:scope.entries,shouts:scope.shouts,authors:scope.authors,documents:scope.documents,requestId,createdAt:time.toISOString(),secretHash:hash('receipt'),signature:hash('erase')})).immediate();candidate.services.privacy.guard();
 }
 return {root,old,db,record,reference,app,oldJournal,oldBackups,services:candidate.services,headers,get,read,paired,erase,imported};
}

it.each(['music','account','both'] as const)('preserves original V1 %s history projection and UUID without modifying archives',async target=>{
 const s=await setup(),archives=inventory(join(dirname(s.db.name),'paired-backups')),requestId=randomUUID();
 const entry={version:1 as const,kind:target,userId:'bob',profileId:catalogProfiles.bob,requestId,createdAt:time.toISOString(),secretHash:hash('personal-receipt'),signature:hash('original-personal')};
 const privacy=createPrivacy(s.old,s.oldJournal);s.old.transaction(()=>privacy.submit(entry)).immediate();privacy.guard();
 s.db.transaction(()=>s.services.privacy.submit(captureOriginalPersonalErasure(s.db,createOriginalAdministrationBinding(s.db,()=>{}),entry))).immediate();s.services.privacy.guard();
 readVerifiedGroupErasureJournal(s.db,s.services.journal);
 const before=s.db.serialize();
 for(const backup of [undefined,s.record.id])expect((await s.paired('/admin/music-export'+(backup?'?backup='+backup:''))).statusCode).toBe(200);
 expect(s.db.serialize()).toEqual(before);expect(inventory(join(dirname(s.db.name),'paired-backups'))).toEqual(archives);
 expect(s.db.prepare('SELECT request_id FROM privacy_receipts WHERE request_id=?').get(requestId)).toEqual({request_id:requestId});
});

it('preserves original URLs, live bytes, retained rescue authority, denial order and HEAD behavior',async()=>{
 const s=await setup(),before=s.db.serialize(),archives=inventory(join(dirname(s.db.name),'paired-backups'));
 for(const h of [s.headers(),s.headers(null,true),s.headers('bob'),s.headers(null),{cookie:''},{...s.headers(),'x-account-scope':'wrong'}])
  for(const path of ['/admin/backups','/admin/music-export','/admin/backups?extra=1','/admin/music-export?extra=1','/admin/music-export?backup=../state.sqlite3'])await s.paired(path,h);
 for(const path of ['/admin/backups','/admin/music-export'])await s.paired(path,s.headers(),'HEAD');
 expect(s.db.serialize()).toEqual(before);expect(inventory(join(dirname(s.db.name),'paired-backups'))).toEqual(archives);
 expect((await s.get('/groups/'+groupId+'/admin/music-export',s.headers(null,true))).statusCode).toBe(401);
});

it('retains original native IDs and metadata and uses current ownership, cleared contact and PIN with historical fields',async()=>{
 const s=await setup(),archives=inventory(join(dirname(s.db.name),'paired-backups'));
 await s.paired('/admin/backups');
 s.old.prepare("UPDATE music_profile_fields SET name='目前稱呼' WHERE profile_id=?").run(catalogProfiles.bob);
 s.db.prepare("UPDATE music_profile_fields SET name='目前稱呼' WHERE group_id=? AND profile_id=?").run(groupId,catalogProfiles.bob);
 s.old.prepare("INSERT INTO music_profile_contacts VALUES(?,'','legacy',1,'now')").run(catalogProfiles.bob);
 s.db.prepare("INSERT INTO music_profile_contacts VALUES(?,?,'','legacy',1,'now')").run(groupId,catalogProfiles.bob);
 s.old.prepare('UPDATE music_profiles SET user_id=NULL WHERE id=?').run(catalogProfiles.bob);
 s.db.prepare('UPDATE music_profiles SET user_id=NULL WHERE group_id=? AND id=?').run(groupId,catalogProfiles.bob);
 s.old.prepare("UPDATE music_legacy_profiles SET pin_hash='latest-pin' WHERE profile_id=?").run(catalogProfiles.bob);
 s.db.prepare("UPDATE music_legacy_profiles SET pin_hash='latest-pin' WHERE group_id=? AND profile_id=?").run(groupId,catalogProfiles.bob);
 const response=await s.paired('/admin/music-export?backup='+s.record.id);
 expect(response.json().members['10002']).toMatchObject({name:'詞庫bob',boardUserId:'',contactQQ:'',pinHash:'latest-pin'});
 await s.paired('/admin/music-export');expect(inventory(join(dirname(s.db.name),'paired-backups'))).toEqual(archives);
});

it.each([false,true])('replays newer scoped deletion/RESET on native 19 history with raw parity (RESET=%s)',async reset=>{
 const s=await setup(false,db=>{
  db.prepare("INSERT INTO music_shouts VALUES('old',?,'10002','稱呼','PRIVATE-ERASED',123,NULL,0)").run(catalogProfiles.bob);
  db.prepare("INSERT INTO music_shouts VALUES('orphan',NULL,'99999','稱呼','ORPHAN-RESET',123,NULL,1)").run();
  db.prepare("INSERT INTO music_documents VALUES('trend',0,'{\"t\":123,\"counts\":{}}')").run();
 }),archives=inventory(join(dirname(s.db.name),'paired-backups'));
 s.erase(reset);const before=s.db.serialize(),bot=s.db.prepare('SELECT * FROM bot_outbox').all();
 const response=await s.paired('/admin/music-export?backup='+s.record.id);
 expect(response.json().members['10002']).toBeUndefined();expect(response.body).not.toContain('PRIVATE-ERASED');
 if(reset)expect(response.json()).toEqual({entries:{},members:{},settings:{},shouts:[],shoutHistory:[],trend:[]});
 expect(s.db.serialize()).toEqual(before);expect(s.db.prepare('SELECT * FROM bot_outbox').all()).toEqual(bot);expect(inventory(join(dirname(s.db.name),'paired-backups'))).toEqual(archives);
});
it.each([false,true])('retains original V2 deletion in native 19 and native 20 history (RESET=%s)',async reset=>{
 const s=await setup(),archives=inventory(join(dirname(s.db.name),'paired-backups'));s.erase(reset,true);
 readVerifiedGroupErasureJournal(s.db,s.services.journal);await s.paired('/admin/music-export?backup='+s.record.id);expect(inventory(join(dirname(s.db.name),'paired-backups'))).toEqual(archives);
 const old=s.oldBackups.capture(),current=s.services.backups!.capture();
 const expected=await s.read(old.id,s.headers(),s.reference),actual=await s.read(current.id);expect(actual.statusCode,actual.body).toBe(200);expect(actual.rawPayload).toEqual(expected.rawPayload);
});

it('exports newly captured native 21 history and preserves post-RESET data with actual metadata',async()=>{
 const s=await setup();s.erase(true,true);
 s.old.prepare("INSERT INTO music_entries VALUES('after-reset','新詞條','sub')").run();
 s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'after-reset','新詞條','sub')").run(groupId);
 const old=s.oldBackups.capture(),current=s.services.backups!.capture(),archives=inventory(join(dirname(s.db.name),'paired-backups')),before=s.db.serialize();
 const expected=await s.read(old.id,s.headers(),s.reference),actual=await s.read(current.id);
 expect(actual.statusCode,actual.body).toBe(200);expect(actual.rawPayload).toEqual(expected.rawPayload);expect(actual.json().entries['after-reset'].text).toBe('新詞條');
 const list=(await s.get('/admin/backups')).json();expect(list.backups.find((r:{id:string})=>r.id===current.id)).toMatchObject({schema:21,size:old.size});
 const base=join(dirname(s.db.name),'paired-backups',current.id),native=openPairedBackup(join(base,'original',current.id)),complete=openGroupPairedBackup(base);
 try{
  expect(native.manifest.schema).toBe(21);expect(native.manifest.files.reduce((size,f)=>size+f.size,0)).toBe(old.size);
  expect(native.db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({version:21});
  expect(native.db.prepare("SELECT name FROM sqlite_master WHERE name='groups'").get()).toBeUndefined();
  expect(native.db.prepare('PRAGMA table_info(music_profiles)').all().some((c:unknown)=>(c as {name:string}).name==='group_id')).toBe(false);
  expect(native.entries).toEqual(s.oldJournal.read());
  expect(complete.manifest.schema).toBe(22);expect(complete.db.prepare('SELECT * FROM group_memberships').all()).toEqual(s.db.prepare('SELECT * FROM group_memberships').all());
  native.assertUnchanged();complete.assertUnchanged();
 }finally{native.db.close();complete.db.close();}
 expect(s.db.serialize()).toEqual(before);expect(inventory(join(dirname(s.db.name),'paired-backups'))).toEqual(archives);
});

it('retains only a native schema template and its original allocation, with no old account or credential payload',async()=>{
 const s=await setup(),report=JSON.parse((s.db.prepare('SELECT report_json FROM group_isolation_migration').get() as {report_json:string}).report_json),source=report.originalBackupSource;
 const raw=inflateRawSync(Buffer.from(source.data,'base64'));expect(sha(raw)).toBe(source.sha256);expect(raw.length).toBe(source.bytes);
 const template=new Database(raw);
 try{
  expect(template.pragma('integrity_check',{simple:true})).toBe('ok');expect(template.prepare('SELECT version FROM rebuild_schema').get()).toEqual({version:21});
  for(const table of template.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as {name:string}[])
   if(!['rebuild_schema','rebuild_storage'].includes(table.name))expect(template.prepare('SELECT count(*) n FROM "'+table.name+'"').get()).toEqual({n:0});
  expect(raw.includes(Buffer.from('fixture-alice'))).toBe(false);expect(raw.includes(Buffer.from('retained-rescue'))).toBe(false);
 }finally{template.close();}
});

it.each(['manifest','database','journal','symlink'])('rejects an altered original companion %s without changing either source',async kind=>{
 const s=await setup(),current=s.services.backups!.capture(),base=join(dirname(s.db.name),'paired-backups',current.id),native=join(base,'original',current.id),before=s.db.serialize();
 const path=join(native,kind==='manifest'?'manifest.json':kind==='database'?'state.sqlite3':'state.erasures.jsonl');
 if(kind==='symlink'){rmSync(path);symlinkSync(join(base,'state.erasures.jsonl'),path);}else writeFileSync(path,Buffer.from('corrupt-native-companion'));
 expect(()=>openGroupPairedBackup(base)).toThrow();
 const response=await s.get('/admin/music-export?backup='+current.id);expect(response.statusCode).toBe(503);expect(s.db.serialize()).toEqual(before);
});

it('retains account-only closure on native history without deleting its music',async()=>{
 const s=await setup(),requestId=randomUUID(),privacy=createPrivacy(s.old,s.oldJournal),fields={userId:'bob',requestId,createdAt:time.toISOString(),secretHash:hash('receipt'),signature:hash('close')};
 s.old.transaction(()=>privacy.submit({version:1,kind:'account',profileId:catalogProfiles.bob,...fields})).immediate();privacy.guard();
 s.db.transaction(()=>s.services.privacy.submit({version:5,kind:'account',lineageId:groupErasureLineage(s.db),target:'account',music:[],...fields})).immediate();s.services.privacy.guard();
 const response=await s.paired('/admin/music-export?backup='+s.record.id);expect(response.json().members['10002']).toMatchObject({name:'詞庫bob',boardUserId:''});
});

it('retains both imported history formats and their immutable original source proof',async()=>{
 const s=await setup(true),archives=inventory(s.imported!.capture),before=s.db.serialize();
 await s.paired('/admin/backups');
 for(const kind of ['pair','json']){const response=await s.paired('/admin/music-export?backup=legacy-'+kind+'-'+s.imported!.stamp);expect(response.json().members['10001'].pinHash).toBe('CURRENT-PIN');expect(response.json().members['10004'].pinHash).toBe('');}
 expect(s.db.prepare('SELECT count(*) n FROM group_original_import_sources').get()).toEqual({n:1});
 expect(()=>s.db.prepare('UPDATE group_original_import_sources SET manifest_json=?').run('[]')).toThrow();
 expect(()=>s.db.prepare('DELETE FROM group_original_import_sources').run()).toThrow();
 expect(s.db.serialize()).toEqual(before);expect(inventory(s.imported!.capture)).toEqual(archives);
});

it.each([false,true])('applies newer scoped deletion/RESET to both imported history formats (RESET=%s)',async reset=>{
 const s=await setup(true),archives=inventory(s.imported!.capture);s.erase(reset);const before=s.db.serialize();
 for(const kind of ['pair','json']){
  const response=await s.paired('/admin/music-export?backup=legacy-'+kind+'-'+s.imported!.stamp);
  expect(response.json().members['10002']).toBeUndefined();expect(response.json().members['10004']).toBeDefined();expect(response.body).not.toContain('歷史私人喊話');
  if(reset){expect(response.json().entries).toEqual({});expect(response.json().shoutHistory).toEqual([]);expect(response.json().trend).toEqual([]);}
 }
 expect(s.db.serialize()).toEqual(before);expect(inventory(s.imported!.capture)).toEqual(archives);
});

it('preserves both-scope closure in native and imported history with current signed account erasure',async()=>{
 const s=await setup(true),bob=(s.old.prepare("SELECT profile_id FROM music_legacy_profiles WHERE legacy_key='10002'").get() as {profile_id:string}).profile_id;
 const requestId=randomUUID(),fields={userId:'bob',requestId,createdAt:time.toISOString(),secretHash:hash('receipt'),signature:hash('close')},privacy=createPrivacy(s.old,s.oldJournal);
 s.old.transaction(()=>privacy.submit({version:1,kind:'both',profileId:bob,...fields})).immediate();privacy.guard();
 const child={version:4 as const,kind:'group_music' as const,lineageId:groupErasureLineage(s.db),groupId,actorRef:'account:bob',audience:'owner' as const,command:'delete_profile' as const,profiles:[{id:bob,userId:'bob'}],entries:[],shouts:[],authors:[],documents:[],requestId:accountMusicRequestId(requestId,groupId),createdAt:fields.createdAt,secretHash:fields.secretHash,signature:hash('child')};
 s.db.transaction(()=>s.services.privacy.submit({version:5,kind:'account',lineageId:groupErasureLineage(s.db),target:'both',music:[child],...fields})).immediate();s.services.privacy.guard();
 for(const id of [s.record.id,'legacy-pair-'+s.imported!.stamp,'legacy-json-'+s.imported!.stamp]){const response=await s.paired('/admin/music-export?backup='+id);expect(response.json().members['10002']).toBeUndefined();}
});

it('does not let later global import records authorize a foreign legacy capture for the original namespace',async()=>{
 const s=await setup(true),foreign=await legacyHistoryFixture({unlinkedAlice:true});closes.push(()=>foreign.close());
 const run=foreign.db.prepare('SELECT * FROM migration_runs').get() as Record<string,unknown>;
 const columns=s.db.prepare('PRAGMA table_info(migration_runs)').all() as {name:string}[];
 s.db.prepare('INSERT INTO migration_runs('+columns.map(c=>c.name).join(',')+') VALUES('+columns.map(()=>'?').join(',')+')').run(...columns.map(c=>run[c.name]));
 const binding=createOriginalAdministrationBinding(s.db,()=>{}),request={} as Parameters<typeof originalBackupStorage>[2];await binding.onRequest(request);
 const storage=originalBackupStorage(s.db,binding,request,s.services.journal,()=>time,foreign.config);
 expect(()=>storage.list()).toThrow('this imported source');
});

it.each(['lost ledger','pending intent','changed signature'])('blocks history and live export on %s without modifying source data',async kind=>{
 const s=await setup();
 if(kind==='lost ledger'){s.erase();rmSync(join(dirname(s.db.name),'state.erasures.jsonl'));}
 else{
  const intent=sealGroupErasureIntent(s.db,{version:4,kind:'group_music',lineageId:groupErasureLineage(s.db),groupId,actorRef:'account:alice',audience:'admin',command:'delete_profile',profiles:[{id:catalogProfiles.bob,userId:'bob'}],entries:[],shouts:[],authors:[],documents:[],requestId:randomUUID(),createdAt:time.toISOString(),secretHash:hash('receipt'),signature:hash('erase')});
  s.services.journal.append(kind==='changed signature'?{...intent,signature:hash('different')}:intent);
 }
 // Call the bound storage to verify exports fail before any disposable replay;
 // the application guard owns recovery of a valid, pending erasure separately.
 const binding=createOriginalAdministrationBinding(s.db,()=>{}),request={} as Parameters<typeof originalBackupStorage>[2];await binding.onRequest(request);
 const storage=originalBackupStorage(s.db,binding,request,s.services.journal,()=>time),before=s.db.serialize();
 for(const id of [undefined,s.record.id])expect(()=>storage.export(id)).toThrow('刪除紀錄與資料庫無法核對');
 expect(s.db.serialize()).toEqual(before);
});

it.each(['extra inventory','broken identity','missing wall','symlink file'])('retains redacted imported-history failures for %s',async kind=>{
 const s=await setup(true),base=join(s.imported!.capture,s.imported!.pair);
 if(kind==='extra inventory')writeFileSync(join(base,'unknown.env'),'PRIVATE-CORRUPT');
 if(kind==='broken identity')writeFileSync(join(base,'identity.sqlite3'),'PRIVATE-CORRUPT');
 if(kind==='missing wall')rmSync(join(base,'walls','old.png'));
 if(kind==='symlink file'){rmSync(join(base,'data.json'));symlinkSync(join(s.imported!.capture,'current/music/data.json'),join(base,'data.json'));}
 const before=s.db.serialize(),response=await s.paired('/admin/music-export?backup=legacy-pair-'+s.imported!.stamp);
 expect(response.statusCode).toBe(503);expect(response.body).not.toMatch(/PRIVATE-CORRUPT|\/Users|\/tmp/);expect(s.db.serialize()).toEqual(before);
});

it('confines original exports and current PIN/ownership projections while another group has the same legacy key',async()=>{
 const s=await setup(),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:unit',time).id,p='m_'+'d'.repeat(32);
 s.db.prepare("INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,'bob',0,'unit')").run(other,p);
 s.db.prepare("INSERT INTO music_legacy_profiles VALUES(?,?,'10002','PRIVATE-B',1,'B-PIN','','{}','[]','oauth')").run(other,p);
 s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'b-entry','PRIVATE-B-ENTRY','sub')").run(other);
 for(const suffix of ['', '?backup='+s.record.id]){const response=await s.paired('/admin/music-export'+suffix);expect(response.body).not.toMatch(/PRIVATE-B|B-PIN|b-entry/);}
 changeGroupMemberships(s.db,requireGroupMember(s.db,groupId,'alice'),{members:[{userId:'alice',role:'member',status:'active',revision:1}]},time);
 expect((await s.read()).statusCode).toBe(403);expect((await s.read(s.record.id,s.headers(null,true))).statusCode).toBe(200);
 const binding=createOriginalAdministrationBinding(s.db,()=>{}),request={} as Parameters<typeof originalBackupStorage>[2];
 expect(()=>originalBackupStorage(s.db,binding,request,s.services.journal,()=>time)).toThrow('bound request');
 expect(()=>originalBackupStorage(s.old,binding,request,s.services.journal,()=>time)).toThrow('binding');
});

it('keeps older original and explicit-group downloads after both-scope account closure in a later group',async()=>{
 const s=await setup(),record=s.services.backups!.capture(),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:history-unit',time).id,p='m_'+'d'.repeat(32);
 s.db.prepare("INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,'bob',0,'unit')").run(other,p);
 const h=s.headers('bob'),summary=(await s.get('/account/privacy',h)).json(),session=(await s.get('/session',h)).json();
 expect(summary.musicProfiles).toHaveLength(2);
 const accepted=await s.app.inject({method:'POST',url:'/api/v2/account/privacy/erase',headers:{...h,origin,'x-csrf-token':session.csrf},payload:{requestId:randomUUID(),secret:'a'.repeat(64),target:'both',revision:summary.revision,confirm:true}});
 expect(accepted.statusCode,accepted.body).toBe(200);
 const original=readFileSync(join(dirname(s.db.name),'paired-backups',record.id,'state.sqlite3')),before=s.db.serialize();
 for(const path of ['/admin/music-export?backup='+record.id,'/groups/'+groupId+'/admin/music-export?backup='+record.id]){
  const response=await s.get(path);expect(response.statusCode,response.body).toBe(200);expect(response.json().members['10002']).toBeUndefined();expect(response.body).not.toContain(p);
 }
 const entries=readVerifiedGroupErasureJournal(s.db,s.services.journal),copy=s.services.backups!.open(record.id,entries);
 try{
  replayGroupBackupPrivacy(copy,entries);const applied=copy.serialize();replayGroupBackupPrivacy(copy,entries);expect(copy.serialize()).toEqual(applied);
  expect(readVerifiedGroupBackupErasureJournal(copy,{read:()=>entries})).toEqual(entries);
  expect(()=>readVerifiedGroupErasureJournal(copy,{read:()=>entries})).toThrow();
  expect(copy.prepare('SELECT id FROM groups').all()).toEqual([{id:groupId}]);
  expect(copy.prepare('SELECT 1 FROM group_erasure_authorities WHERE group_id=?').get(other)).toBeUndefined();
  expect(copy.prepare('SELECT 1 FROM group_resource_ownership WHERE resource_id=?').get(p)).toBeUndefined();
 }finally{copy.close();}
 expect(s.db.serialize()).toEqual(before);expect(readFileSync(join(dirname(s.db.name),'paired-backups',record.id,'state.sqlite3'))).toEqual(original);
});

it('skips only a verified absent foreign music scope, rejects forged history and never uses a live or unverified image',async()=>{
 const s=await setup(),record=s.services.backups!.capture(),other=provisionGroup(s.db,{name:'其他群',adminUserIds:['bob']},'offline:history-unit',time).id,p='m_'+'d'.repeat(32);
 s.db.prepare("INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,'bob',0,'unit')").run(other,p);
 s.db.transaction(()=>s.services.privacy.submit({version:4,kind:'group_music',lineageId:groupErasureLineage(s.db),groupId:other,actorRef:'account:bob',audience:'admin',command:'delete_profile',profiles:[{id:p,userId:'bob'}],entries:[],shouts:[],authors:[],documents:[],requestId:randomUUID(),createdAt:time.toISOString(),secretHash:hash('receipt'),signature:hash('foreign-delete')})).immediate();s.services.privacy.guard();
 const entries=readVerifiedGroupErasureJournal(s.db,s.services.journal),copy=s.services.backups!.open(record.id,entries),plain=new Database(s.db.serialize()),before=s.db.serialize();
 try{
  expect(()=>replayGroupBackupPrivacy(s.db,entries)).toThrow('Verified disposable');
  expect(()=>replayGroupBackupPrivacy(plain,entries)).toThrow('Verified disposable');
  expect(()=>readVerifiedGroupBackupErasureJournal(plain,{read:()=>entries})).toThrow('Verified disposable');
  const forged=structuredClone(entries);const intent=forged[0]!;if('version'in intent&&intent.version===4)intent.signature=hash('forged');
  expect(()=>replayGroupBackupPrivacy(copy,forged)).toThrow('signature');
  replayGroupBackupPrivacy(copy,entries);expect(copy.prepare('SELECT * FROM erasure_applied').all()).toEqual([]);
  expect(copy.prepare('SELECT id FROM groups').all()).toEqual([{id:groupId}]);expect(copy.prepare('SELECT 1 FROM music_profiles WHERE group_id=? AND id=?').get(groupId,catalogProfiles.bob)).toBeDefined();
 }finally{copy.close();plain.close();}
 const response=await s.get('/admin/music-export?backup='+record.id);expect(response.statusCode,response.body).toBe(200);expect(response.json().members['10002']).toBeDefined();expect(s.db.serialize()).toEqual(before);
});

it.each(['corrupt','symlink','extra','omitted'])('keeps native archive verification and source bytes on %s failure',async kind=>{
 const s=await setup(false,db=>{db.transaction(()=>putPaymentImage(db,Buffer.from('synthetic-image'),time)).immediate();}),base=join(dirname(s.db.name),'paired-backups',s.record.id);
 if(kind==='corrupt')writeFileSync(join(base,'state.sqlite3'),'corrupt');
 if(kind==='symlink'){rmSync(join(base,'state.sqlite3'));symlinkSync(join(dirname(s.old.name),'paired-backups',s.record.id,'state.sqlite3'),join(base,'state.sqlite3'));}
 if(kind==='extra')writeFileSync(join(base,'extra.txt'),'unclassified');
 if(kind==='omitted'){const path=join(base,'manifest.json'),manifest=JSON.parse(readFileSync(path,'utf8'));manifest.files=manifest.files.filter((f:{path:string})=>!f.path.startsWith('images/'));writeFileSync(path,JSON.stringify(manifest));}
 const before=s.db.serialize(),response=await s.read(s.record.id);
 expect(response.statusCode,response.body).toBe(503);expect(response.json().code).toBe('BACKUP_UNAVAILABLE');expect(s.db.serialize()).toEqual(before);
});

it('retains missing backup errors and the original 12 downloads per minute limit',async()=>{
 const s=await setup();
 await s.paired('/admin/music-export?backup=20261210-033710-'+'f'.repeat(32));
 await s.paired('/admin/music-export?backup=legacy-pair-20261210-033710');
 for(let i=0;i<13;i++){const old=await s.get('/admin/music-export',s.headers(),s.reference,'GET','127.0.0.2'),actual=await s.get('/admin/music-export',s.headers(),s.app,'GET','127.0.0.2');expect(actual.statusCode).toBe(old.statusCode);expect(actual.rawPayload).toEqual(old.rawPayload);if(i===12)expect(actual.statusCode).toBe(429);}
});

it('continues the native backup sequence after isolation and retains original list order',async()=>{
 const s=await setup(),source=inventory(join(dirname(s.db.name),'paired-backups',s.record.id));
 const first=s.services.backups!.capture(),second=s.services.backups!.capture();
 const manifest=(id:string)=>JSON.parse(readFileSync(join(dirname(s.db.name),'paired-backups',id,'manifest.json'),'utf8')) as {sequence:number};
 expect(manifest(s.record.id).sequence).toBe(1);expect(manifest(first.id).sequence).toBe(2);expect(manifest(second.id).sequence).toBe(3);
 const response=await s.get('/admin/backups');expect(response.statusCode,response.body).toBe(200);
 expect(response.json().backups.map((r:{id:string})=>r.id)).toEqual([second.id,first.id,s.record.id]);
 expect(inventory(join(dirname(s.db.name),'paired-backups',s.record.id))).toEqual(source);
});

it('allocates after every retained native archive in the shared backup store',async()=>{
 const s=await setup(),native=s.oldBackups.capture();
 cpSync(join(dirname(s.old.name),'paired-backups',native.id),join(dirname(s.db.name),'paired-backups',native.id),{recursive:true});
 const current=s.services.backups!.capture(),path=join(dirname(s.db.name),'paired-backups',current.id,'manifest.json');
 expect(JSON.parse(readFileSync(path,'utf8')).sequence).toBe(3);
 const response=await s.get('/admin/backups');expect(response.statusCode,response.body).toBe(200);
 expect(response.json().backups.map((r:{id:string})=>r.id)).toEqual([current.id,native.id,s.record.id]);
});
