import Database from 'better-sqlite3';
import {randomUUID,createHash} from 'node:crypto';
import {existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync,statSync,symlinkSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {createPairedBackups,createGroupPairedBackups,openPairedBackup,openGroupPairedBackup} from './paired-backups';
import {erasureJournal,erasureJournalPath} from './erasure-journal';
import {groupErasureJournal,sealGroupErasureIntent,readVerifiedGroupErasureJournal,accountMusicRequestId,type GroupCurrentIntent,type GroupMusicIntent} from './group-erasure-journal';
import {createGroupMusicPrivacy,groupErasureLineage} from './group-music-erasure';
import {putPaymentImage} from './payment-media';
import {putStoredPoster} from './anime-poster-storage';
import {hash} from './security';

const a='g_'+'a'.repeat(32),pa='m_'+'a'.repeat(24),pb='m_'+'b'.repeat(24),stamp='2026-12-06T08:00:00.000Z',cleanup:(()=>void)[]=[];
afterEach(()=>{for(const close of cleanup.splice(0).reverse())close();});
function source(){
 const root=mkdtempSync(join(tmpdir(),'qgroup-group-backups-'));cleanup.push(()=>rmSync(root,{recursive:true,force:true}));
 const db=openDatabase(join(root,'state.sqlite3'));cleanup.push(()=>db.close());fixture(db);
 db.prepare('INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES(?,?,1,?)').run(pa,'bob',stamp);
 const legacy=createPairedBackups(db,erasureJournal(db),()=>new Date(stamp))!,old=legacy.capture();
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',new Date(stamp)).id;
 db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,1,?)').run(b,pb,'bob',stamp);
 const journal=groupErasureJournal(db),privacy=createGroupMusicPrivacy(db,journal);let clock=new Date(stamp);
 const backups=createGroupPairedBackups(db,journal,()=>clock)!;
 const intent=(g=b,id=pb):GroupMusicIntent=>({version:4,kind:'group_music',lineageId:groupErasureLineage(db),groupId:g,actorRef:'account:bob',audience:'owner',command:'delete_profile',profiles:[{id,userId:'bob'}],entries:[],shouts:[],authors:[],documents:[],requestId:randomUUID(),createdAt:stamp,secretHash:hash('private-secret'),signature:hash(randomUUID())});
 const erase=(entry:GroupCurrentIntent=intent())=>{db.transaction(()=>privacy.submit(entry)).immediate();privacy.guard();};
 return {root,db,b,old,journal,privacy,backups,intent,erase,clock:(value:string)=>{clock=new Date(value);},base:(id:string)=>join(root,'paired-backups',id),path:erasureJournalPath(db.name)};
}
it('captures schema21 WAL, all bot states, shared bytes and private files without changing live rows',()=>{
 const s=source(),raw=Buffer.from('shared-private-bytes'),digest=s.db.transaction(()=>putPaymentImage(s.db,raw,new Date(stamp))).immediate();
 s.db.prepare("INSERT INTO user_payment_codes VALUES('unit','alice','wechat','unit',?,?,NULL)").run(digest,stamp);
 const wall=Buffer.from('shared-wallpaper'),wallHash=hash(wall.toString());s.db.prepare("INSERT INTO wallpaper_assets VALUES(?,'image/png',?,?)").run(wallHash,wall,wall.length);
 s.db.prepare("INSERT INTO anime_entries(group_id,id,identity_key,title,original_title,aliases_json,air_date,format,summary,poster_url,created_at) VALUES(?,'anime','unit-anime','unit','','[]','','','','https://lain.bgm.tv/pic/cover/unit.jpg','unit')").run(a);
 const poster=putStoredPoster(s.db,'https://lain.bgm.tv/pic/cover/unit.jpg',Buffer.from('shared-poster'),'image/jpeg')!;
 for(const [index,status] of ['pending','sending','sent','failed','skipped'].entries())s.db.prepare("INSERT INTO bot_outbox(group_id,event_id,kind,dedupe_key,target,payload_json,status,attempts,last_error,claim_token,retry_at,simulated_at,created_at) VALUES(?,'listen','unit',?,'fixed-target','{}',?,2,'unit','fixed-claim','retry',?,'before')").run(a,'job-'+index,status,index===0?'simulation':null);
 const before=s.db.serialize(),record=s.backups.capture(),base=s.base(record.id),opened=openGroupPairedBackup(base);
 try{expect(opened.manifest).toMatchObject({version:3,schema:22,lineageId:groupErasureLineage(s.db),restoreEligible:false});expect(opened.db.prepare('SELECT * FROM bot_outbox').all()).toEqual(s.db.prepare('SELECT * FROM bot_outbox').all());expect(opened.readImage(digest)).toEqual(raw);expect(opened.readPoster(poster.digest)).toEqual(Buffer.from('shared-poster'));expect(opened.db.prepare('SELECT data FROM wallpaper_assets').get()).toEqual({data:wall});opened.assertUnchanged();}finally{opened.db.close();}
 expect(s.db.serialize()).toEqual(before);expect(statSync(base).mode&0o777).toBe(0o700);const m=JSON.parse(readFileSync(join(base,'manifest.json'),'utf8'));for(const file of m.files)expect(statSync(join(base,file.path)).mode&0o777).toBe(0o600);
});
it('uses matching schema readers and preserves schema19 archives during group retention',()=>{
 const s=source(),record=s.backups.capture();expect(()=>openPairedBackup(s.base(record.id))).toThrow('matching scoped');expect(()=>openGroupPairedBackup(s.base(s.old.id))).toThrow('matching scoped');expect(()=>createPairedBackups(s.db,erasureJournal(s.db),()=>new Date(stamp))).toThrow('unscoped');
 expect(s.backups.list().map(x=>x.id)).toEqual([record.id]);s.clock('2027-01-01T08:00:00.000Z');s.backups.prune();expect(s.backups.list()).toEqual([]);expect(existsSync(s.base(s.old.id))).toBe(true);
});
it('backs up completed group and account intents, including all nested markers',()=>{
 const s=source();s.erase(s.intent(a,pa));s.erase({version:5,kind:'account',lineageId:groupErasureLineage(s.db),userId:'bob',target:'account',music:[],requestId:randomUUID(),createdAt:stamp,secretHash:hash('secret'),signature:hash('account')});
 const record=s.backups.capture(),opened=openGroupPairedBackup(s.base(record.id),s.journal.read());try{expect(opened.entries).toHaveLength(2);expect(opened.db.prepare('SELECT count(*) n FROM erasure_applied').get()).toEqual({n:2});}finally{opened.db.close();}
});
it('pairs a global both closure with its two group children and verifies all three markers',()=>{
 const s=source(),requestId=randomUUID(),secretHash=hash('shared-secret');s.erase({version:5,kind:'account',lineageId:groupErasureLineage(s.db),userId:'bob',target:'both',music:[s.intent(a,pa),s.intent()].map(entry=>({...entry,requestId:accountMusicRequestId(requestId,entry.groupId),secretHash})),requestId,createdAt:stamp,secretHash,signature:hash('both')});
 const record=s.backups.capture(),opened=openGroupPairedBackup(s.base(record.id));try{expect(opened.entries).toHaveLength(1);expect(opened.db.prepare('SELECT count(*) n FROM erasure_applied').get()).toEqual({n:3});}finally{opened.db.close();}
});
it('blocks pending intents without replay or new archive, then permits capture after explicit recovery',()=>{
 const s=source(),record=s.backups.capture(),before=s.db.serialize();s.journal.append(sealGroupErasureIntent(s.db,s.intent()));expect(()=>s.backups.capture()).toThrow('authority differs');expect(s.db.serialize()).toEqual(before);expect(s.backups.list().map(x=>x.id)).toEqual([record.id]);expect(readdirSync(join(s.root,'paired-backups')).some(name=>name.endsWith('.tmp'))).toBe(false);
 s.privacy.guard();expect(s.backups.capture().schema).toBe(22);
});
it('refuses lost or modified latest intents and never removes the prior archive',()=>{
 const s=source();s.erase();const record=s.backups.capture(),raw=readFileSync(s.path);rmSync(s.path);expect(()=>s.backups.capture()).toThrow('markers differ');
 const entry=JSON.parse(raw.toString());entry.profiles[0].id=pa;writeFileSync(s.path,JSON.stringify(entry)+'\n');expect(()=>s.backups.capture()).toThrow('signature differs');writeFileSync(s.path,raw);expect(s.backups.list().map(x=>x.id)).toEqual([record.id]);
});
it.each(['group_erasure_authorities','group_erasure_resources','group_erasure_results','erasure_applied'])('rejects missing %s evidence even with valid archive checksums',table=>{
 const s=source();s.erase();const record=s.backups.capture(),base=s.base(record.id),db=new Database(readFileSync(join(base,'state.sqlite3')));
 try{for(const trigger of db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name=?").all(table) as {name:string}[])db.exec('DROP TRIGGER '+trigger.name);db.pragma('foreign_keys=OFF');db.exec('DELETE FROM '+table);const bytes=db.serialize();bytes[18]=1;bytes[19]=1;writeFileSync(join(base,'state.sqlite3'),bytes);const m=JSON.parse(readFileSync(join(base,'manifest.json'),'utf8')),file=m.files.find((x:{path:string})=>x.path==='state.sqlite3');file.size=bytes.length;file.sha256=createHash('sha256').update(bytes).digest('hex');writeFileSync(join(base,'manifest.json'),JSON.stringify(m)+'\n');}finally{db.close();}
 expect(()=>openGroupPairedBackup(base)).toThrow();
});
it('rejects foreign lineage, altered source mapping and a latest ledger missing historical intents',()=>{
 const s=source();s.erase();const record=s.backups.capture(),base=s.base(record.id),original=readFileSync(join(base,'manifest.json')),m=JSON.parse(original.toString());
 m.lineageId='f'.repeat(32);writeFileSync(join(base,'manifest.json'),JSON.stringify(m));expect(()=>openGroupPairedBackup(base)).toThrow('lineage mismatch');m.lineageId=groupErasureLineage(s.db);m.isolationSourceDigest='f'.repeat(64);writeFileSync(join(base,'manifest.json'),JSON.stringify(m));expect(()=>openGroupPairedBackup(base)).toThrow('source differs');writeFileSync(join(base,'manifest.json'),original);expect(()=>openGroupPairedBackup(base,[])).toThrow('lost a historical');
 const foreign={...s.intent(),lineageId:'f'.repeat(32)},sealed=sealGroupErasureIntent(s.db,foreign);expect(()=>openGroupPairedBackup(base,[...s.journal.read(),sealed])).toThrow('lineage differs');
});
it('replays newer group deletion onto disposable history without affecting the other group or source',()=>{
 const s=source(),record=s.backups.capture(),base=s.base(record.id),bytes=readFileSync(join(base,'state.sqlite3'));s.erase();const live=s.db.serialize(),opened=openGroupPairedBackup(base,s.journal.read());
 try{createGroupMusicPrivacy(opened.db,{read:()=>s.journal.read(),append(){throw Error('Read-only');}});readVerifiedGroupErasureJournal(opened.db,{read:()=>s.journal.read()});expect(opened.db.prepare('SELECT erased_at FROM music_profiles WHERE group_id=?').get(s.b)).toEqual({erased_at:stamp});expect(opened.db.prepare('SELECT erased_at FROM music_profiles WHERE group_id=?').get(a)).toEqual({erased_at:null});}finally{opened.db.close();}expect(readFileSync(join(base,'state.sqlite3'))).toEqual(bytes);expect(s.db.serialize()).toEqual(live);
});
it('fails closed for symlinked archive roots and changed files after opening',()=>{
 const s=source(),record=s.backups.capture(),opened=openGroupPairedBackup(s.base(record.id));try{writeFileSync(join(s.base(record.id),'state.erasures.jsonl'),'{}\n');expect(()=>opened.assertUnchanged()).toThrow('Invalid backup file');}finally{opened.db.close();}
 const t=source();rmSync(join(t.root,'paired-backups'),{recursive:true});symlinkSync(join(s.root,'paired-backups'),join(t.root,'paired-backups'));expect(()=>t.backups.capture()).toThrow('Unsafe');
});
