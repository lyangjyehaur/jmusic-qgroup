import Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync,readdirSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,assertGroupSchema,installActivityPlans} from '@qgroup/database';
import {saveGroupOnboarding} from './group-onboarding';
import {requireGroupMember} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {createGroupPairedBackups} from './paired-backups';
import {groupErasureJournal,sealGroupErasureIntent,type GroupMusicIntent} from './group-erasure-journal';
import {groupErasureLineage} from './group-music-erasure';
import {restoreGroupPairedBackup,restorePairedBackup} from './offline-restore';
import {hash} from './security';
const a='g_'+'a'.repeat(32),pa='m_'+'a'.repeat(24),pb='m_'+'b'.repeat(24),stamp='2026-12-06T08:00:00.000Z',cleanup:(()=>void)[]=[];
afterEach(()=>{for(const close of cleanup.splice(0).reverse())close();});
function setup(){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'qgroup-group-restore-')));cleanup.push(()=>rmSync(root,{recursive:true,force:true}));const db=openDatabase(join(root,'state.sqlite3'));cleanup.push(()=>db.close());fixture(db);db.prepare('INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES(?,?,1,?)').run(pa,'bob',stamp);
 db.prepare("INSERT INTO account_audit(id,user_id,action,details_json,created_at) VALUES(55,'bob','music_onboarding',?,?)").run(JSON.stringify({version:1,profileId:pa,musicEpoch:0,basicsDone:false,status:'in_progress',step:'main',reminder:'enabled',reminderAfter:null}),stamp);
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',new Date(stamp)).id;db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,1,?)').run(b,pb,'bob',stamp);
 saveGroupOnboarding(db,requireGroupMember(db,b,'alice'),{command:'start',revision:0,musicEpoch:0},new Date(stamp));db.prepare('DELETE FROM group_onboarding_progress WHERE group_id=?').run(b);
 const journal=groupErasureJournal(db);writeFileSync(join(root,'state.erasures.jsonl'),'');const backups=createGroupPairedBackups(db,journal,()=>new Date(stamp))!,capture=()=>join(root,'paired-backups',backups.capture().id),backup=capture(),evidence=join(root,'evidence');mkdirSync(evidence);writeFileSync(join(evidence,'bot-group-state.json'),'{"push_authorized":false}');
 const input={backup,checkpoint:backup,latestLedger:join(root,'state.erasures.jsonl'),botEvidence:evidence,destination:join(root,'candidate'),quiescent:true as const};
 const intent:GroupMusicIntent={version:4,kind:'group_music',lineageId:groupErasureLineage(db),groupId:b,actorRef:'account:bob',audience:'owner',command:'delete_profile',profiles:[{id:pb,userId:'bob'}],entries:[],shouts:[],authors:[],documents:[],requestId:randomUUID(),createdAt:stamp,secretHash:hash('secret'),signature:hash('erase')};
 return {root,db,b,journal,backups,capture,input,intent};
}
it('restores a private schema22 candidate, keeps scopes and authority key, revokes login and preserves sources',()=>{
 const s=setup(),before=s.db.serialize(),archive=readFileSync(join(s.input.backup,'state.sqlite3'));expect(restoreGroupPairedBackup(s.input)).toEqual({status:'candidate_created',schema:22,recoveryRequired:true,releaseEligible:false});
 const db=new Database(join(s.input.destination,'unified.sqlite3'));try{expect(db.prepare('SELECT id FROM groups').all()).toEqual(s.db.prepare('SELECT id FROM groups').all());expect(db.prepare('SELECT * FROM group_memberships').all()).toEqual(s.db.prepare('SELECT * FROM group_memberships').all());expect(db.prepare('SELECT * FROM group_onboarding_progress').all()).toEqual(s.db.prepare('SELECT * FROM group_onboarding_progress').all());expect(db.prepare('SELECT * FROM group_onboarding_sequence').all()).toEqual(s.db.prepare('SELECT * FROM group_onboarding_sequence').all());expect(db.prepare('SELECT * FROM group_onboarding_progress WHERE group_id=?').get(a)).toMatchObject({id:55,source_id:'unit',source_audit_id:55});expect(db.prepare('SELECT * FROM group_operation_security').get()).toEqual(s.db.prepare('SELECT * FROM group_operation_security').get());expect(db.prepare('SELECT * FROM browser_sessions').all()).toEqual([]);expect(()=>assertGroupSchema(db)).toThrow('offline review');expect(()=>db.exec('UPDATE rebuild_storage SET recovery_required=0')).toThrow('immutable');expect(db.pragma('foreign_key_check')).toEqual([]);}finally{db.close();}
 expect(s.db.serialize()).toEqual(before);expect(readFileSync(join(s.input.backup,'state.sqlite3'))).toEqual(archive);expect(readFileSync(join(s.input.destination,'bot-logs','bot-group-state.json'),'utf8')).toBe('{"push_authorized":false}');
});
it('recovers a newer pending signed group deletion only on disposable images and retains the other group',()=>{
 const s=setup();s.journal.append(sealGroupErasureIntent(s.db,s.intent));const before=s.db.serialize();restoreGroupPairedBackup(s.input);const db=new Database(join(s.input.destination,'unified.sqlite3'));
 try{expect(db.prepare('SELECT group_id,erased_at FROM music_profiles ORDER BY id').all()).toEqual([{group_id:a,erased_at:null},{group_id:s.b,erased_at:stamp}]);expect(db.prepare('SELECT count(*) n FROM group_erasure_resources').get()).toEqual({n:1});expect(db.prepare('SELECT count(*) n FROM erasure_applied').get()).toEqual({n:1});}finally{db.close();}expect(s.db.serialize()).toEqual(before);
});
it('keeps newer terminal, retry, simulated and uncertain delivery rows and fixed destinations',()=>{
 const s=setup();for(const [i,status] of ['pending','sending','sent','failed','skipped'].entries())s.db.prepare("INSERT INTO bot_outbox(group_id,event_id,kind,dedupe_key,target,payload_json,status,attempts,simulated_at,created_at) VALUES(?,'listen','unit',?,'destination-A','{}',?,2,?,'before')").run(a,'unit-'+i,status,i===4?stamp:null);
 s.input.backup=s.capture();s.db.exec("UPDATE bot_outbox SET status='sent',attempts=3,sent_at='now',delivered_payload_json='{}' WHERE dedupe_key='unit-0'");s.input.checkpoint=s.capture();restoreGroupPairedBackup(s.input);const db=new Database(join(s.input.destination,'unified.sqlite3'));try{expect(db.prepare('SELECT * FROM bot_outbox').all()).toEqual(s.db.prepare('SELECT * FROM bot_outbox').all());}finally{db.close();}
});
it.each(['business','policy','rate-limit','schema','uncertain','onboarding','onboarding-sequence'])('rejects %s loss or regression and preserves all source files',kind=>{
 const s=setup();if(kind==='uncertain'){s.db.prepare("INSERT INTO bot_outbox(group_id,event_id,kind,dedupe_key,target,payload_json,status,attempts,created_at) VALUES(?,'listen','unit','unit','A','{}','sending',2,'before')").run(a);s.input.backup=s.capture();s.db.exec("UPDATE bot_outbox SET status='pending'");}
 if(kind==='onboarding')dbProgress(s.db,a);if(kind==='onboarding-sequence')s.db.prepare('UPDATE group_onboarding_sequence SET last_id=last_id+1 WHERE group_id=?').run(s.b);
 if(kind==='business')s.db.prepare("UPDATE events SET title='new' WHERE group_id=?").run(a);
 if(kind==='policy')s.db.prepare('UPDATE group_settings SET revision=revision+1 WHERE group_id=?').run(s.b);
 if(kind==='rate-limit')s.db.prepare("INSERT INTO group_music_claim_attempts VALUES(?,?,'1')").run(s.b,'qq:'+'a'.repeat(64));
 if(kind==='schema')s.db.exec('DROP TRIGGER group_membership_no_delete');
 s.input.checkpoint=s.capture();const archive=readFileSync(join(s.input.checkpoint,'state.sqlite3'));expect(()=>restoreGroupPairedBackup(s.input)).toThrow(kind==='schema'?'schema requires explicit review':kind==='uncertain'?'uncertain bot delivery':'newer business data');expect(existsSync(s.input.destination)).toBe(false);expect(readFileSync(join(s.input.checkpoint,'state.sqlite3'))).toEqual(archive);expect(readdirSync(s.root).some(x=>x.startsWith('.qgroup-recovery-'))).toBe(false);
});
it('uses the original restore entry point for the complete group archive and pending scoped erasures',()=>{
 const s=setup(),archive=readFileSync(join(s.input.backup,'state.sqlite3'));s.journal.append(sealGroupErasureIntent(s.db,s.intent));const source=s.db.serialize(),ledger=readFileSync(s.input.latestLedger);
 expect(restorePairedBackup(s.input)).toEqual({status:'candidate_created',schema:22,recoveryRequired:true,releaseEligible:false});
 const db=new Database(join(s.input.destination,'unified.sqlite3'));try{
  expect(db.prepare('SELECT * FROM groups ORDER BY id').all()).toEqual(s.db.prepare('SELECT * FROM groups ORDER BY id').all());
  expect(db.prepare('SELECT * FROM group_memberships ORDER BY rowid').all()).toEqual(s.db.prepare('SELECT * FROM group_memberships ORDER BY rowid').all());
  expect(db.prepare('SELECT group_id,erased_at FROM music_profiles ORDER BY id').all()).toEqual([{group_id:a,erased_at:null},{group_id:s.b,erased_at:stamp}]);
  expect(db.prepare('SELECT * FROM group_operation_security').all()).toEqual(s.db.prepare('SELECT * FROM group_operation_security').all());
  expect(db.prepare('SELECT * FROM browser_sessions').all()).toEqual([]);expect(db.prepare('SELECT recovery_required FROM rebuild_storage').get()).toEqual({recovery_required:1});
  expect(db.pragma('integrity_check',{simple:true})).toBe('ok');expect(db.pragma('foreign_key_check')).toEqual([]);
 }finally{db.close();}
 expect(s.db.serialize()).toEqual(source);expect(readFileSync(join(s.input.backup,'state.sqlite3'))).toEqual(archive);expect(readFileSync(s.input.latestLedger)).toEqual(ledger);
 expect(readFileSync(join(s.input.destination,'unified.erasures.jsonl'))).toEqual(ledger);
 const report=JSON.parse(readFileSync(join(s.input.destination,'recovery-manifest.json'),'utf8'));expect(report).toMatchObject({version:2,schema:22,authenticationRevoked:true,recoveryRequired:true,releaseEligible:false});
});
it.each(['original','group'])('refuses a foreign journal signature through the %s entry point without publishing',entryPoint=>{
 const s=setup(),entry=sealGroupErasureIntent(s.db,s.intent);entry.signature=hash('changed');s.journal.append(entry);expect(()=>(entryPoint==='original'?restorePairedBackup:restoreGroupPairedBackup)(s.input)).toThrow('signature differs');expect(existsSync(s.input.destination)).toBe(false);
});
it.each(['native-backup','native-checkpoint'])('refuses mixed native and group archives through the original entry point: %s',kind=>{
 const s=setup(),native=join(s.input.backup,'original',s.backups.list()[0]!.id);expect(existsSync(native)).toBe(true);
 if(kind==='native-backup')s.input.backup=native;else s.input.checkpoint=native;
 expect(()=>restorePairedBackup(s.input)).toThrow('matching scoped');expect(existsSync(s.input.destination)).toBe(false);expect(readdirSync(s.root).some(x=>x.startsWith('.qgroup-recovery-'))).toBe(false);
});

function dbProgress(db:ReturnType<typeof openDatabase>,groupId:string){saveGroupOnboarding(db,requireGroupMember(db,groupId,'bob'),{command:'reminder',revision:55,musicEpoch:0,reminder:'dismissed'},new Date(stamp));}

function survey(s:ReturnType<typeof setup>){
 installActivityPlans(s.db);
 s.db.prepare("INSERT INTO activity_plans(group_id,id,owner_id,current_json,created_at) VALUES(?,'survey','alice','{}',?)").run(a,stamp);
 s.db.prepare("INSERT INTO activity_plan_answers VALUES(?,'survey','poll','bob',1,'\"interested\"',?)").run(a,stamp);
 s.db.prepare("INSERT INTO activity_plan_notices(group_id,plan_id,user_id,id,message,created_at) VALUES(?,'survey','bob',900,'notice',?)").run(a,stamp);
}
it('preserves the enabled survey extension, answers and notices in the complete recovery image',()=>{
 const s=setup();survey(s);s.input.backup=s.capture();s.input.checkpoint=s.input.backup;
 restoreGroupPairedBackup(s.input);const db=new Database(join(s.input.destination,'unified.sqlite3'));
 try{for(const table of ['activity_plans','activity_plan_answers','activity_plan_notices'])expect(db.prepare('SELECT * FROM '+table).all()).toEqual(s.db.prepare('SELECT * FROM '+table).all());expect(db.pragma('foreign_key_check')).toEqual([]);}finally{db.close();}
});
it('rejects a pre-activation backup that would lose newer survey business data',()=>{
 const s=setup();survey(s);s.input.checkpoint=s.capture();expect(()=>restoreGroupPairedBackup(s.input)).toThrow('newer business data');expect(existsSync(s.input.destination)).toBe(false);
});
it('rejects altered survey protection triggers in a recovery image',()=>{
 const s=setup();survey(s);s.db.exec('DROP TRIGGER activity_plan_account_erasure');s.input.backup=s.capture();s.input.checkpoint=s.input.backup;
 expect(()=>restoreGroupPairedBackup(s.input)).toThrow('schema requires explicit review');
});
