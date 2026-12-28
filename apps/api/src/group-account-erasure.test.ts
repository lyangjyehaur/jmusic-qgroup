import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {copyFileSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requireAccountClosureGroup,changeGroupMemberships,installActivityPlans,type DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {saveGroupOnboarding} from './group-onboarding';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {accountScope,createSecurity,hash} from './security';
import {groupAuthorityScope} from './group-security';
import {createGroupMusicPrivacy} from './group-music-erasure';
import {registerGroupMusicErasure} from './group-music-erasure-routes';
import {accountPrivacyScope} from './group-account-erasure';
import {groupErasureJournal,accountErasureMarker,accountMusicRequestId,decodeGroupErasureJournal,type GroupErasureJournal,type GroupStoredIntent,type GroupCurrentIntent,type AccountIntent} from './group-erasure-journal';
import {getGroupProfile} from './group-music-repository';
import {registerHttpResponseValidation} from './http-responses';

const a='g_'+'a'.repeat(32),pa='m_'+'a'.repeat(24),pb='m_'+'b'.repeat(24),other='m_'+'c'.repeat(24),stamp='2026-12-07T00:00:00.000Z',time=new Date(stamp),origin='https://account-erasure.invalid',secret='ab'.repeat(32),cleanup:(()=>Promise<unknown>|void)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const snapshot=(db:DB,g:string)=>[...groupOwnedTables,'group_onboarding_sequence','group_request_results','group_resource_ownership'].map(t=>db.prepare('SELECT * FROM '+t+' WHERE group_id=? ORDER BY rowid').all(g));
async function setup(options:{path?:string;journal?:GroupErasureJournal}={}){
 const db=openDatabase(options.path??':memory:');fixture(db);db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'unit')").run();
 db.prepare('INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES(?,?,1,?)').run(pa,'bob',stamp);
 db.prepare("INSERT INTO music_legacy_profiles VALUES(?,'10001','A成分',1,?,'','{}','[]','prelinked')").run(pa,hash('jpm-pin|123456'));
 db.prepare("INSERT INTO music_selections VALUES(?,'sub-0',3,0)").run(pa);
 for(const [table,raw] of [['links',{qq:'10001',user_id:'bob'}],['sessions',{qq:'10001',token_hash:'synthetic'}],['native_profiles',{payload:JSON.stringify({boardUserId:'bob',selections:['retained']})}]] as const){const body=JSON.stringify(raw);db.prepare('INSERT INTO music_legacy_identity VALUES(?,0,?)').run(table,body);db.prepare("INSERT INTO migration_map VALUES('music-identity',?,'0',?,'',?,'preserved')").run(table,table+':0',hash(body));}
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time).id,c=provisionGroup(db,{name:'C',adminUserIds:['alice']},'offline:unit',time).id;
 changeGroupMemberships(db,requireGroupMember(db,b,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:0}]},time);
 db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,1,?)').run(b,pb,'bob',stamp);db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,1,?)').run(b,other,'alice',stamp);
 db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'term-b','B詞條','sub')").run(b);
 for(const profile of [pb,other])db.prepare("INSERT INTO music_selections(group_id,profile_id,entry_id,level,position) VALUES(?,?,'term-b',3,0)").run(b,profile);
 db.prepare("INSERT INTO music_legacy_profiles(group_id,profile_id,legacy_key,name,consent,pin_hash,contact_qq,fields_json,created_entries_json,ownership_source) VALUES(?,?,'10001','B成分',1,'','','{}','[]','prelinked')").run(b,pb);
 db.prepare("INSERT INTO music_legacy_identity(group_id,table_name,row_number,payload_json) VALUES(?,'links',0,?)").run(b,JSON.stringify({qq:'10001',user_id:'bob'}));
 db.prepare("INSERT INTO external_identities VALUES('qq','unit','private-subject','bob','private-name','unit')").run();db.prepare("INSERT INTO external_unionids VALUES('qq','unit','private-subject','private-union','unit')").run();
 db.prepare("INSERT INTO browser_sessions VALUES(?,'bob',?)").run(hash('another-device'),stamp);db.prepare("INSERT INTO platform_roles VALUES('bob','group_operations',1,1,?)").run(stamp);
 db.prepare("INSERT INTO personal_song_libraries VALUES('bob',1)").run();db.prepare("INSERT INTO personal_songs VALUES('song-private','bob','Title','Artist','',NULL,NULL,'key','yes',?,?)").run(stamp,stamp);
 for(const g of [a,b])saveGroupOnboarding(db,requireGroupMember(db,g,'bob'),{command:'start',revision:0,musicEpoch:0},time);
 db.prepare("INSERT INTO group_onboarding_progress VALUES(?,'bob',1,NULL,0,'{\"version\":1,\"profileId\":null,\"musicEpoch\":0,\"basicsDone\":false,\"status\":\"new\",\"step\":\"identity\",\"reminder\":\"enabled\",\"reminderAfter\":null}',?,NULL,NULL)").run(c,stamp);
 const entries:GroupStoredIntent[]=[],journal=options.journal??(options.path?groupErasureJournal(db):{read:()=>structuredClone(entries),append:(e:GroupCurrentIntent)=>entries.push(structuredClone(e))}),privacy=createGroupMusicPrivacy(db,journal),app=Fastify(),security=createSecurity(db,origin,()=>time,'unit');await app.register(cookie);registerHttpResponseValidation(app);
 app.setErrorHandler((e,_req,reply)=>{if(e instanceof DomainError)return reply.code(e.status).send({code:e.code,message:e.message});if(e instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});registerGroupMusicErasure(app,db,security,()=>time,privacy);await app.ready();cleanup.push(async()=>{await app.close();db.close();});
 const headers=(user='bob')=>({cookie:'kanban_session=fixture-'+user,origin,'x-account-scope':accountScope(user),'x-csrf-token':security.csrf({kind:'member',id:user,nickname:user,tokenHash:hash('fixture-'+user),scope:accountScope(user)})});
 const get=(path='account/privacy',user='bob',patch:object={})=>app.inject({url:'/api/v2/'+path,headers:{...headers(user),...patch}});
 const post=(path:string,body:object,user='bob',patch:object={})=>app.inject({method:'POST',url:'/api/v2/'+path,headers:{...headers(user),...patch},payload:body});
 const input=(target:'account'|'both'='account')=>({requestId:randomUUID(),secret,confirm:true,target,revision:accountPrivacyScope(db,'bob').revision});
 return {db,b,c,app,privacy,journal,entries,headers,get,post,input};
}
it('lists only own profile identifiers and aggregate active work, including retired or revoked/disabled groups',async()=>{
 const s=await setup();s.db.prepare("UPDATE group_memberships SET status='left',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(s.b);s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(s.b);s.db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'profile_retirement',0,?)").run(a,JSON.stringify({profileId:pa}));
 const r=await s.get();expect(r.statusCode,r.body).toBe(200);expect(r.json().musicProfiles.map((p:{profileId:string})=>p.profileId).sort()).toEqual([pa,pb].sort());expect(r.body).not.toMatch(/A成分|B成分|private-|10001|sub-0|term-b/);expect(r.body).not.toContain(s.c);expect(r.headers['cache-control']).toBe('no-store');expect((await s.get('account/privacy','alice')).json().activeEvents).toBeGreaterThan(0);
});
it('closes the account in all groups while retaining music and shared records, with a minimal public secret receipt',async()=>{
 const s=await setup(),untouched=snapshot(s.db,s.c),events=s.db.prepare('SELECT * FROM events ORDER BY id').all(),alice=s.db.prepare('SELECT * FROM music_selections WHERE profile_id=?').all(other),input=s.input();
 const r=await s.post('account/privacy/erase',input);expect(r.statusCode,r.body).toBe(200);expect(r.json()).toEqual({requestId:input.requestId,target:'account',status:'completed'});expect(r.body).not.toMatch(/bob|private-|10001|成分|secret|shared_records/);expect(r.headers['cache-control']).toBe('no-store');
 expect(s.db.prepare('SELECT id,user_id,erased_at FROM music_profiles WHERE id IN (?,?) ORDER BY id').all(pa,pb)).toEqual([{id:pa,user_id:null,erased_at:null},{id:pb,user_id:null,erased_at:null}]);expect(s.db.prepare('SELECT * FROM music_selections WHERE profile_id=?').all(other)).toEqual(alice);expect(s.db.prepare('SELECT count(*) n FROM music_selections WHERE profile_id IN (?,?)').get(pa,pb)).toEqual({n:2});
 for(const table of ['group_onboarding_progress','external_identities','external_unionids','browser_sessions','personal_song_libraries','personal_songs','group_member_profiles','group_member_profile_history'])expect(s.db.prepare('SELECT count(*) n FROM '+table+(table==='external_unionids'?'':' WHERE user_id=?')).get(...table==='external_unionids'?[]:['bob'])).toEqual({n:0});
 expect(s.db.prepare("SELECT status FROM group_memberships WHERE user_id='bob'").all()).toEqual([{status:'left'},{status:'left'}]);expect(s.db.prepare("SELECT active FROM platform_roles WHERE user_id='bob'").get()).toEqual({active:0});expect((await s.get()).statusCode).toBe(401);expect(snapshot(s.db,s.c)).toEqual(untouched);expect(s.db.prepare('SELECT * FROM events ORDER BY id').all()).toEqual(events);
 expect((await s.post('account/privacy/receipt',{requestId:input.requestId,secret},'bob',{cookie:''})).json()).toEqual(r.json());expect((await s.post('account/privacy/receipt',{requestId:input.requestId,secret:'cd'.repeat(32)})).statusCode).toBe(404);expect(s.db.pragma('foreign_key_check')).toEqual([]);
 const identity=s.db.prepare("SELECT payload_json FROM music_legacy_identity WHERE group_id=? AND table_name='native_profiles'").get(a) as {payload_json:string};expect(JSON.parse(JSON.parse(identity.payload_json).payload)).toEqual({boardUserId:'',selections:['retained']});
});
it('both atomically erases every captured own profile, keeps other people and global/shared music terms',async()=>{
 const s=await setup(),untouched=snapshot(s.db,s.c),alice=s.db.prepare('SELECT * FROM music_profiles WHERE id=?').get(other),input=s.input('both'),r=await s.post('account/privacy/erase',input);expect(r.statusCode,r.body).toBe(200);expect(r.json()).toMatchObject({target:'both',status:'completed'});
 expect(s.db.prepare('SELECT id,user_id,erased_at FROM music_profiles WHERE id IN (?,?) ORDER BY id').all(pa,pb)).toEqual([{id:pa,user_id:null,erased_at:stamp},{id:pb,user_id:null,erased_at:stamp}]);expect(s.db.prepare('SELECT * FROM music_profiles WHERE id=?').get(other)).toEqual(alice);expect(s.db.prepare('SELECT count(*) n FROM music_entries WHERE group_id=?').get(s.b)).toEqual({n:1});expect(snapshot(s.db,s.c)).toEqual(untouched);expect(s.entries).toHaveLength(1);const intent=s.entries[0] as AccountIntent;expect(intent.music.map(m=>m.requestId)).toEqual(intent.music.map(m=>accountMusicRequestId(input.requestId,m.groupId)));expect(s.db.prepare('SELECT count(*) n FROM erasure_applied').get()).toEqual({n:3});
 expect((await s.post('account/privacy/receipt',{requestId:input.requestId,secret})).json()).toEqual(r.json());expect((await s.post('account/privacy/receipt',{requestId:intent.music[0]!.requestId,secret})).statusCode).toBe(404);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('blocks owned active events/polls across groups and rejects CAS/confirmation/session/origin before durability',async()=>{
 const s=await setup(),input=s.input(),before=snapshot(s.db,a);
 for(const patch of [{confirm:false},{revision:'f'.repeat(64)},{target:'music'},{userId:'alice'}])expect((await s.post('account/privacy/erase',{...input,...patch})).statusCode).toBeGreaterThanOrEqual(400);
 for(const patch of [{origin:'https://evil.invalid'},{'x-csrf-token':'bad'},{'x-account-scope':'bad'},{cookie:''}])expect((await s.post('account/privacy/erase',input,'bob',patch)).statusCode).toBeGreaterThanOrEqual(400);
 expect(s.entries).toEqual([]);expect(snapshot(s.db,a)).toEqual(before);s.db.prepare("UPDATE events SET owner_id='bob' WHERE group_id=? AND id='karaoke'").run(a);expect((await s.post('account/privacy/erase',s.input())).json().code).toBe('ACTIVE_EVENTS');
 s.db.prepare("UPDATE events SET owner_id='alice' WHERE group_id=? AND id='karaoke'").run(a);s.db.prepare("INSERT INTO time_polls(group_id,id,owner_id,title,category,location,description,timezone,duration_hours,capacity,minimum_participants,fee_policy,deadline,status,created_at) VALUES(?,'poll-b','bob','Poll','其他','','','Asia/Taipei',2,0,0,'','2099-01-01','open',?)").run(s.b,stamp);expect((await s.post('account/privacy/erase',s.input())).json().code).toBe('ACTIVE_POLLS');expect(s.entries).toEqual([]);
});
it('changes summary on own membership/profile data while unrelated accounts and groups remain independent',async()=>{
 const s=await setup(),input=s.input('both');changeGroupMemberships(s.db,requireGroupMember(s.db,s.b,'alice'),{members:[{userId:'bob',role:'member',status:'left',revision:1}]},time);expect((await s.post('account/privacy/erase',input)).statusCode).toBe(409);const fresh=s.input('both');s.db.prepare('UPDATE music_profiles SET revision=revision+1 WHERE id=?').run(other);s.db.prepare('UPDATE groups SET revision=revision+1 WHERE id=?').run(s.c);expect((await s.post('account/privacy/erase',fresh)).statusCode).toBe(200);
});
it.each(['account_erasure_authorities','group_erasure_results','privacy_requests','privacy_receipts','erasure_applied'])('rolls back account and all child erasures when %s fails, then completes without membership',async table=>{
 const s=await setup(),input=s.input('both'),beforeA=snapshot(s.db,a),beforeB=snapshot(s.db,s.b),users=s.db.prepare('SELECT * FROM users').all();s.db.exec('CREATE TRIGGER fail_closure BEFORE INSERT ON '+table+" BEGIN SELECT RAISE(ABORT,'unit'); END");expect((await s.post('account/privacy/erase',input)).statusCode).toBe(500);expect(snapshot(s.db,a)).toEqual(beforeA);expect(snapshot(s.db,s.b)).toEqual(beforeB);expect(s.db.prepare('SELECT * FROM users').all()).toEqual(users);expect(s.entries).toHaveLength(1);expect((await s.get()).statusCode).toBe(503);
 s.db.exec('DROP TRIGGER fail_closure');s.db.prepare("UPDATE group_memberships SET status='left',revision=revision+1 WHERE user_id='bob'").run();s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(s.b);expect((await s.post('account/privacy/receipt',{requestId:input.requestId,secret})).statusCode).toBe(200);expect(s.db.prepare('SELECT count(*) n FROM erasure_applied').get()).toEqual({n:3});expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('keeps shared content and immutable bot work, removes own ballots and returns shared_review',async()=>{
 const s=await setup();s.db.prepare("INSERT INTO music_profile_audit(group_id,profile_id,revision,actor_id,before_json,after_json,created_at) VALUES(?,?,1,'bob','null','{\"selections\":[]}',?)").run(a,pa,stamp);
 for(const [id,status] of [['open','open'],['decided','decided']]){s.db.prepare("INSERT INTO time_polls(group_id,id,owner_id,title,category,location,description,timezone,duration_hours,capacity,minimum_participants,fee_policy,deadline,status,created_at) VALUES(?,?,'alice','Poll','其他','','','Asia/Taipei',2,0,0,'','2099-01-01',?,?)").run(s.b,id,status,stamp);s.db.prepare("INSERT INTO time_poll_ballots(group_id,poll_id,user_id,updated_at) VALUES(?,?,'bob',?)").run(s.b,id,stamp);}
 const audit=s.db.prepare('SELECT * FROM music_profile_audit WHERE profile_id=?').all(pa),outbox=s.db.prepare('SELECT * FROM bot_outbox').all();const r=await s.post('account/privacy/erase',s.input());expect(r.statusCode,r.body).toBe(200);expect(r.json().status).toBe('shared_review');expect(s.db.prepare('SELECT * FROM music_profile_audit WHERE profile_id=?').all(pa)).toEqual(audit);expect(s.db.prepare('SELECT * FROM bot_outbox').all()).toEqual(outbox);expect(s.db.prepare('SELECT id,vote_revision FROM time_polls WHERE group_id=? ORDER BY id').all(s.b)).toEqual([{id:'decided',vote_revision:0},{id:'open',vote_revision:1}]);
});
it('invalidates private receipts without removing referenced operation evidence and prevents account revival',async()=>{
 const s=await setup(),key=randomUUID();s.db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,200,?)').run(s.b,'bob',key,'unit','{"private":"old content"}',stamp);s.db.prepare("INSERT INTO group_music_operations VALUES(?,?,?,?,'selection',0)").run(s.b,'bob',key,pb);
 const input=s.input(),r=await s.post('account/privacy/erase',input);expect(r.statusCode,r.body).toBe(200);expect(s.db.prepare('SELECT response_status,response_json FROM group_request_results WHERE group_id=? AND user_id=?').get(s.b,'bob')).toMatchObject({response_status:410});expect(s.db.prepare('SELECT response_json FROM group_request_results WHERE group_id=? AND user_id=?').get(s.b,'bob')).not.toMatchObject({response_json:'{"private":"old content"}'});
 expect(()=>s.db.prepare("UPDATE users SET nickname='restored name' WHERE id='bob'").run()).toThrow('cannot be restored');expect(()=>s.db.prepare("DELETE FROM users WHERE id='bob'").run()).toThrow('tombstone');expect(()=>s.db.prepare("DELETE FROM privacy_requests WHERE user_id='bob'").run()).toThrow('immutable');expect(()=>s.db.prepare('DELETE FROM privacy_receipts WHERE request_id=?').run(accountErasureMarker({requestId:input.requestId}))).toThrow('immutable');expect(()=>s.db.prepare("UPDATE group_memberships SET status='active',revision=revision+1 WHERE user_id='bob'").run()).toThrow('closed');expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('rejects forged/wrong-lineage/nested group intent and conflicts before restarting recovery',async()=>{
 const s=await setup(),input=s.input('both');expect((await s.post('account/privacy/erase',input)).statusCode).toBe(200);const intent=s.entries[0] as AccountIntent;
 expect(()=>decodeGroupErasureJournal(JSON.stringify({...intent,music:[{...intent.music[0]!,actorRef:'account:alice'}]})+'\n')).toThrow();expect(()=>createGroupMusicPrivacy(s.db,{read:()=>[{...intent,lineageId:'f'.repeat(32),music:intent.music.map(m=>({...m,lineageId:'f'.repeat(32)}))}],append:()=>{}})).toThrow('lineage');expect(()=>requireAccountClosureGroup(s.db,s.c,input.requestId,hash('forged'))).toThrow();expect(()=>getGroupProfile(s.db,requireAccountClosureGroup(s.db,s.c,input.requestId,intent.signature))).toThrow('沒有存取');
 s.entries.push({...intent,signature:hash('different')});expect(()=>s.privacy.guard()).toThrow('暫停');
});
it('fails closed on uncertain account ledger append without affecting profiles or sessions',async()=>{
 const s=await setup({journal:{read:()=>[],append:()=>{throw Error('fsync');}}}),before=snapshot(s.db,a);expect((await s.post('account/privacy/erase',s.input('both'))).statusCode).toBe(500);expect(snapshot(s.db,a)).toEqual(before);expect((await s.get()).statusCode).toBe(503);
});
it('reapplies account privacy to restored private records even with a completed marker, preserving other owners',async()=>{
 const s=await setup(),input=s.input(),r=await s.post('account/privacy/erase',input);expect(r.statusCode,r.body).toBe(200);const otherUser=s.db.prepare("SELECT * FROM users WHERE id='alice'").get(),groupC=snapshot(s.db,s.c);
 s.db.prepare("INSERT INTO personal_song_libraries VALUES('bob',1)").run();s.db.prepare("INSERT INTO external_identities VALUES('qq','unit','restored-subject','bob','restored','old')").run();s.db.prepare("INSERT INTO browser_sessions VALUES(?,'bob','old')").run(hash('restored-device'));s.db.prepare('UPDATE music_profiles SET user_id=? WHERE group_id=? AND id=?').run('bob',s.b,pb);
 const restarted=createGroupMusicPrivacy(s.db,s.journal);expect(restarted.accountReceipt(input.requestId,secret)).toEqual(r.json());expect(s.db.prepare("SELECT count(*) n FROM personal_song_libraries WHERE user_id='bob'").get()).toEqual({n:0});expect(s.db.prepare("SELECT count(*) n FROM external_identities WHERE user_id='bob'").get()).toEqual({n:0});expect(s.db.prepare("SELECT count(*) n FROM browser_sessions WHERE user_id='bob'").get()).toEqual({n:0});expect(s.db.prepare('SELECT user_id FROM music_profiles WHERE id=?').get(pb)).toEqual({user_id:null});expect(s.db.prepare("SELECT * FROM users WHERE id='alice'").get()).toEqual(otherUser);expect(snapshot(s.db,s.c)).toEqual(groupC);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('authenticates the complete captured scope before restoring against a backup without database proofs',async()=>{
 const s=await setup(),before=s.db.serialize(),input=s.input('both');expect((await s.post('account/privacy/erase',input)).statusCode).toBe(200);const intent=s.entries[0] as AccountIntent;
 const copy=new Database(before);copy.pragma('foreign_keys=ON');cleanup.push(()=>{copy.close();});const bIndex=intent.music.findIndex(m=>m.groupId===s.b),tampered=structuredClone(intent);tampered.music[bIndex]!.profiles[0]!.id=other;
 expect(()=>createGroupMusicPrivacy(copy,{read:()=>[tampered],append:()=>{}})).toThrow('signature');expect(copy.serialize()).toEqual(before);expect(copy.prepare('SELECT * FROM account_erasure_authorities').all()).toEqual([]);
 const changedSecret={...intent,secretHash:hash('different')};expect(()=>createGroupMusicPrivacy(copy,{read:()=>[changedSecret],append:()=>{}})).toThrow();expect(copy.serialize()).toEqual(before);
});
it('rejects a child request-key collision before journal acceptance without blocking later account operations',async()=>{
 const s=await setup(),input=s.input('both'),key=accountMusicRequestId(input.requestId,s.b),preview=await s.get('groups/'+s.b+'/admin/music/'+other+'/erase','alice');expect(preview.statusCode,preview.body).toBe(200);
 const adminHeaders={...s.headers('alice'),'x-group-scope':groupAuthorityScope(accountScope('alice'),requireGroupMember(s.db,s.b,'alice'))};const deleted=await s.app.inject({method:'POST',url:'/api/v2/groups/'+s.b+'/admin/music/'+other+'/erase',headers:adminHeaders,payload:{requestId:key,secret:'cd'.repeat(32),confirm:'DELETE',revision:preview.json().revision}});expect(deleted.statusCode,deleted.body).toBe(200);
 expect((await s.post('account/privacy/erase',input)).statusCode).toBe(409);expect(s.entries).toHaveLength(1);expect((await s.get()).statusCode).toBe(200);expect((await s.post('account/privacy/erase',s.input('both'))).statusCode).toBe(200);
});
it('restores older backups with the latest single ledger and remains idempotent across restart',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'account-erasure-'));cleanup.push(()=>rmSync(directory,{recursive:true,force:true}));const path=join(directory,'state.sqlite3'),s=await setup({path}),backup=join(directory,'backup.sqlite3');await s.db.backup(backup);const input=s.input('both');expect((await s.post('account/privacy/erase',input)).statusCode).toBe(200);const ledger=readFileSync(join(directory,'state.erasures.jsonl'),'utf8');expect(ledger).not.toContain(secret);expect(ledger).not.toMatch(/private-subject|private-name|成分|10001/);const restoredPath=join(directory,'restored.sqlite3');copyFileSync(backup,restoredPath);const restored=new Database(restoredPath);restored.pragma('foreign_keys=ON');cleanup.push(()=>{restored.close();});
 const entries=decodeGroupErasureJournal(ledger),journal={read:()=>entries,append:()=>{throw Error('read-only');}};createGroupMusicPrivacy(restored,journal).guard();const once=restored.serialize();createGroupMusicPrivacy(restored,journal).guard();expect(restored.serialize()).toEqual(once);expect(restored.prepare("SELECT count(*) n FROM group_onboarding_progress WHERE user_id='bob'").get()).toEqual({n:0});expect(restored.prepare('SELECT count(*) n FROM music_selections WHERE profile_id IN (?,?)').get(pa,pb)).toEqual({n:0});expect(restored.prepare("SELECT status FROM group_memberships WHERE user_id='bob'").all()).toEqual([{status:'left'},{status:'left'}]);expect(restored.pragma('foreign_key_check')).toEqual([]);
});

it('closes owned surveys across groups, removes private replies and keeps shared content under review',async()=>{
 const s=await setup();installActivityPlans(s.db);const before=accountPrivacyScope(s.db,'bob');
 for(const [i,g] of [a,s.b].entries()){
  s.db.prepare("INSERT INTO activity_plans(group_id,id,owner_id,current_json,created_at) VALUES(?,?,'bob','{}',?)").run(g,'owned-'+i,stamp);
  s.db.prepare("INSERT INTO activity_plans(group_id,id,owner_id,current_json,created_at) VALUES(?,?,'alice','{}',?)").run(g,'other-'+i,stamp);
  s.db.prepare("INSERT INTO activity_plan_answers VALUES(?,?,'poll','bob',1,'[0]',?)").run(g,'other-'+i,stamp);
  s.db.prepare("INSERT INTO activity_plan_notices(group_id,plan_id,user_id,id,message,created_at) VALUES(?,?,'bob',?,'private',?)").run(g,'other-'+i,900+i,stamp);
 }
 const summary=accountPrivacyScope(s.db,'bob');expect(summary.activePolls).toBe(before.activePolls);expect(summary.revision).not.toBe(before.revision);
 const outbox=s.db.prepare('SELECT * FROM bot_outbox').all(),input=s.input();const r=await s.post('account/privacy/erase',input);
 expect(r.statusCode,r.body).toBe(200);expect(r.json().status).toBe('shared_review');
 expect(s.db.prepare('SELECT * FROM activity_plan_answers').all()).toEqual([]);expect(s.db.prepare('SELECT * FROM activity_plan_notices').all()).toEqual([]);
 expect(s.db.prepare("SELECT id,closed_at,revision FROM activity_plans WHERE owner_id='bob' ORDER BY id").all()).toEqual([{id:'owned-0',closed_at:stamp,revision:2},{id:'owned-1',closed_at:stamp,revision:2}]);
 expect(s.db.prepare("SELECT id,closed_at FROM activity_plans WHERE owner_id='alice' ORDER BY id").all()).toEqual([{id:'other-0',closed_at:null},{id:'other-1',closed_at:null}]);
 expect(s.db.prepare('SELECT * FROM bot_outbox').all()).toEqual(outbox);s.privacy.guard();expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
