import Fastify from 'fastify';
import Database from 'better-sqlite3';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {copyFileSync,mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requireGroupErasure,changeGroupMemberships,type DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {saveGroupOnboarding} from './group-onboarding';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {accountScope,createSecurity,hash} from './security';
import {groupAuthorityScope} from './group-security';
import {createGroupMusicPrivacy,groupErasureLineage} from './group-music-erasure';
import {registerGroupMusicErasure,groupMusicErasureScope} from './group-music-erasure-routes';
import {groupErasureJournal,groupErasureMarker,decodeGroupErasureJournal,sealGroupErasureIntent,type GroupErasureJournal,type GroupStoredIntent,type GroupMusicIntent} from './group-erasure-journal';
import {getGroupProfile,saveGroupProfile} from './group-music-repository';
import {lockedGroupMusicEntries} from './group-music-entry-documents';
import {musicErasureScope} from './admin-music-erasure';
import {createPrivacy} from './privacy';
import {registerHttpResponseValidation} from './http-responses';

const a='g_'+'a'.repeat(32),pa='m_'+'a'.repeat(24),pb='m_'+'b'.repeat(24),retired='m_'+'c'.repeat(24),origin='https://erasure.invalid',time=new Date('2026-12-06T08:00:00Z'),stamp=time.toISOString(),secret='ab'.repeat(32),cleanup:(()=>Promise<unknown>|void)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const snapshot=(db:DB,g:string)=>[...groupOwnedTables,'group_onboarding_progress','group_onboarding_sequence','group_request_results','group_resource_ownership','group_erasure_authorities','group_erasure_resources','group_erasure_results'].map(t=>db.prepare('SELECT * FROM '+t+' WHERE group_id=? ORDER BY rowid').all(g));
function seed(db:DB){fixture(db);db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'unit')").run();
 db.prepare('INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES(?,?,1,?)').run(pa,'bob',stamp);
 db.prepare("INSERT INTO music_legacy_profiles VALUES(?,?,'A成分',1,?,'','{}','[]','prelinked')").run(pa,'10001',hash('jpm-pin|123456'));
 db.prepare("INSERT INTO migration_map VALUES('music','profile','10001',?,'',?,'preserved')").run(pa,hash('original-profile'));
 db.prepare("INSERT INTO music_selections VALUES(?,'sub-0',3,0)").run(pa);
 const body=JSON.stringify({qq:'10001',user_id:'bob',token_hash:'synthetic'});db.prepare("INSERT INTO music_legacy_identity VALUES('links',0,?)").run(body);db.prepare("INSERT INTO migration_map VALUES('music-identity','links','0','links:0','',?,'preserved')").run(hash(body));
 db.prepare("INSERT INTO music_shouts VALUES('shout-a',?,'10001','A成分','A內容',1,NULL,0)").run(pa);
}
async function setup(options:{journal?:GroupErasureJournal;path?:string}={}){
 const db=openDatabase(options.path??':memory:'),old=openDatabase(':memory:');seed(db);seed(old);
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time).id;changeGroupMemberships(db,requireGroupMember(db,b,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:0}]},time);
 db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,1,?)').run(b,pb,'bob',stamp);
 db.prepare("INSERT INTO music_legacy_profiles(group_id,profile_id,legacy_key,name,consent,pin_hash,contact_qq,fields_json,created_entries_json,ownership_source) VALUES(?,?,?,'B成分',1,?,'','{}','[]','prelinked')").run(b,pb,'10001',hash('jpm-pin|123456'));
 db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'entry-b','B詞條','sub')").run(b);
 db.prepare("INSERT INTO music_entry_details(group_id,entry_id,category,aliases_json,created_by,created_at_json,updated_at_json) VALUES(?,'entry-b','歌手','[]',?,'1','1')").run(b,'admin');
 db.prepare("INSERT INTO music_selections(group_id,profile_id,entry_id,level,position) VALUES(?,?,'entry-b',3,0)").run(b,pb);
 db.prepare("INSERT INTO music_shouts(group_id,id,profile_id,legacy_key,name,body,created_at,ordinal) VALUES(?,'shout-b',?,'10001','B成分','B內容',1,0)").run(b,pb);
 db.prepare('INSERT INTO music_shout_authors(group_id,profile_id,last_post_at) VALUES(?,?,1)').run(b,pb);
 db.prepare("INSERT INTO music_legacy_identity(group_id,table_name,row_number,payload_json) VALUES(?,'links',0,?)").run(b,JSON.stringify({qq:'10001',user_id:'bob',token_hash:'B proof'}));
 for(const g of [a,b])saveGroupOnboarding(db,requireGroupMember(db,g,'bob'),{command:'start',revision:0,musicEpoch:0},time);
 const entries:GroupStoredIntent[]=[],journal=options.journal??(options.path?groupErasureJournal(db):{read:()=>structuredClone(entries),append:(e:GroupMusicIntent)=>entries.push(structuredClone(e))}),privacy=createGroupMusicPrivacy(db,journal);
 const app=Fastify(),security=createSecurity(db,origin,()=>time,'unit');await app.register(cookie);registerHttpResponseValidation(app);
 app.setErrorHandler((e,_req,reply)=>{if(e instanceof DomainError)return reply.code(e.status).send({code:e.code,message:e.message});if(e instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});registerGroupMusicErasure(app,db,security,()=>time,privacy);await app.ready();cleanup.push(async()=>{await app.close();db.close();old.close();});
 const headers=(g=b,user='bob')=>({cookie:'kanban_session=fixture-'+user,origin,'x-account-scope':accountScope(user),'x-csrf-token':security.csrf({kind:'member',id:user,nickname:user,tokenHash:hash('fixture-'+user),scope:accountScope(user)}),'x-group-scope':groupAuthorityScope(accountScope(user),requireGroupMember(db,g,user))});
 const post=(path:string,input:object,g=b,user='bob',patch:object={})=>app.inject({method:'POST',url:'/api/v2/groups/'+g+'/'+path,headers:{...headers(g,user),...patch},payload:input});
 const get=(path:string,g=b,user='bob')=>app.inject({url:'/api/v2/groups/'+g+'/'+path,headers:headers(g,user)});
 const input=(g=b,id=pb)=>{const c=requireGroupMember(db,g,'bob'),p=getGroupProfile(db,c)!;return {requestId:randomUUID(),secret,confirm:true,profileId:id,profileRevision:p.revision,musicEpoch:0};};
 const adminInput=async(reset=true,g=b,id=pb)=>{const p=await get(reset?'admin/music-reset':'admin/music/'+id+'/erase',g,'alice');expect(p.statusCode,p.body).toBe(200);return {requestId:randomUUID(),secret,confirm:reset?'RESET':'DELETE',revision:p.json().revision};};
 const intent=(g=b,id=pb):GroupMusicIntent=>({version:4,kind:'group_music',lineageId:groupErasureLineage(db),groupId:g,actorRef:'account:bob',audience:'owner',command:'delete_profile',profiles:[{id,userId:'bob'}],entries:[],shouts:[],authors:[],documents:[],requestId:randomUUID(),createdAt:stamp,secretHash:hash(secret),signature:hash(randomUUID())});
 return {db,old,b,app,privacy,journal,entries,get,post,headers,input,adminInput,intent};
}
it('preserves original admin preview fields, includes retired data for erasure and rejects unscoped schema20 adapters',async()=>{
 const s=await setup(),old=musicErasureScope(s.old,pa).preview,current=groupMusicErasureScope(s.db,requireGroupMember(s.db,a,'alice'),pa).preview;expect({...current,revision:old.revision}).toEqual(old);expect(()=>musicErasureScope(s.db,pa)).toThrow('unscoped');expect(()=>createPrivacy(s.db)).toThrow('unscoped');
 s.db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'profile_retirement',0,?)").run(s.b,JSON.stringify({profileId:pb}));expect(getGroupProfile(s.db,requireGroupMember(s.db,s.b,'bob'))).toBeNull();expect((await s.get('admin/music/'+pb+'/erase',s.b,'alice')).json().profiles).toBe(1);
});
it('erases only this group music and proofs, retains the account and other group, and rejects stale drafts',async()=>{
 const s=await setup(),before=snapshot(s.db,a),maps=s.db.prepare('SELECT * FROM migration_map').all(),users=s.db.prepare('SELECT * FROM users').all(),input=s.input();
 const r=await s.post('me/privacy/erase',input);expect(r.statusCode,r.body).toBe(200);expect(r.json()).toEqual({groupId:s.b,requestId:input.requestId,target:'music',command:'delete_profile',status:'completed',profiles:1,entries:0});expect(r.headers['cache-control']).toBe('no-store');expect(r.body).not.toMatch(/bob|B成分|10001|secret|entry-b/);
 expect(snapshot(s.db,a)).toEqual(before);expect(s.db.prepare('SELECT * FROM migration_map').all()).toEqual(maps);expect(s.db.prepare('SELECT * FROM users').all()).toEqual(users);expect((await s.get('me/privacy')).json()).toEqual({groupId:s.b,profile:null,musicEpoch:1});
 for(const t of ['group_onboarding_progress','music_legacy_profiles','music_legacy_identity','music_selections','music_shouts','music_shout_authors','music_profile_creation'])expect(s.db.prepare('SELECT * FROM '+t+' WHERE group_id=?').all(s.b)).toEqual([]);
 expect(s.db.prepare('SELECT id,user_id,erased_at FROM music_profiles WHERE group_id=?').get(s.b)).toEqual({id:pb,user_id:null,erased_at:stamp});expect(s.db.prepare('SELECT count(*) n FROM music_entries WHERE group_id=?').get(s.b)).toEqual({n:1});expect(()=>saveGroupProfile(s.db,requireGroupMember(s.db,s.b,'bob'),{profileId:pb,musicEpoch:0,revision:1,selections:[{entryId:'entry-b',level:3}]},time)).toThrow();expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('retrieves minimal secret proof after membership revocation and never replays against a later profile',async()=>{
 const s=await setup(),input=s.input(),r=await s.post('me/privacy/erase',input);const next=saveGroupProfile(s.db,requireGroupMember(s.db,s.b,'bob'),{profileId:null,musicEpoch:1,revision:0,selections:[{entryId:'entry-b',level:3}]},time);expect(next.id).not.toBe(pb);
 expect((await s.post('me/privacy/erase',input)).json()).toEqual(r.json());expect(getGroupProfile(s.db,requireGroupMember(s.db,s.b,'bob'))?.id).toBe(next.id);saveGroupOnboarding(s.db,requireGroupMember(s.db,s.b,'bob'),{command:'start',revision:0,musicEpoch:1},time);const progress=s.db.prepare('SELECT * FROM group_onboarding_progress WHERE group_id=?').all(s.b);s.privacy.guard();expect(s.db.prepare('SELECT * FROM group_onboarding_progress WHERE group_id=?').all(s.b)).toEqual(progress);expect((await s.post('me/privacy/erase',{...input,secret:'cd'.repeat(32)})).statusCode).toBe(409);
 changeGroupMemberships(s.db,requireGroupMember(s.db,s.b,'alice'),{members:[{userId:'bob',role:'member',status:'left',revision:1}]},time);
 const proof=await s.app.inject({method:'POST',url:'/api/v2/groups/'+s.b+'/privacy/receipt',payload:{requestId:input.requestId,secret}});expect(proof.json()).toEqual(r.json());expect(proof.headers['cache-control']).toBe('no-store');
 for(const [g,key,token] of [[a,input.requestId,secret],[s.b,input.requestId,'cd'.repeat(32)],[s.b,randomUUID(),secret]])expect((await s.app.inject({method:'POST',url:'/api/v2/groups/'+g+'/privacy/receipt',payload:{requestId:key,secret:token}})).statusCode).toBe(404);
});
it('rejects wrong owner/group/scope/confirmation/CAS before appending a durable intent',async()=>{
 const s=await setup(),input=s.input(),before=snapshot(s.db,s.b);
 for(const patch of [{confirm:false},{profileId:pa},{profileRevision:0},{musicEpoch:1},{groupId:a}])expect((await s.post('me/privacy/erase',{...input,...patch})).statusCode).toBeGreaterThanOrEqual(400);
 for(const patch of [{origin:'https://evil.invalid'},{'x-csrf-token':'bad'},{'x-account-scope':'bad'},{'x-group-scope':s.headers(a)['x-group-scope']}])expect((await s.post('me/privacy/erase',input,s.b,'bob',patch)).statusCode).toBeGreaterThanOrEqual(400);
 expect((await s.post('me/privacy/erase',input,s.b,'alice')).statusCode).toBe(409);expect(s.entries).toEqual([]);expect(snapshot(s.db,s.b)).toEqual(before);
});
it('clears frozen source identity even after its legacy projection is absent, without touching same QQ in another group',async()=>{
 const s=await setup(),before=snapshot(s.db,s.b);s.db.prepare('DELETE FROM music_legacy_profiles WHERE group_id=? AND profile_id=?').run(a,pa);const input=s.input(a,pa);expect((await s.post('me/privacy/erase',input,a)).statusCode).toBe(200);
 expect(s.db.prepare("SELECT status FROM migration_map WHERE source='music' AND entity_type='profile'").get()).toEqual({status:'erased'});expect(s.db.prepare("SELECT status FROM migration_map WHERE source='music-identity'").get()).toEqual({status:'erased'});expect(s.db.prepare('SELECT * FROM music_legacy_identity WHERE group_id=?').all(a)).toEqual([]);expect(snapshot(s.db,s.b)).toEqual(before);
});
it('does not treat changed source mappings or recycled QQ identity as frozen deletion proof',async()=>{
 const s=await setup();s.db.prepare("UPDATE migration_map SET payload_digest=? WHERE source='music' AND entity_type='profile'").run(hash('replaced-map'));s.db.prepare('DELETE FROM music_legacy_profiles WHERE group_id=? AND profile_id=?').run(a,pa);
 s.db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,NULL,1,?)').run(a,retired,stamp);s.db.prepare("INSERT INTO music_legacy_profiles(group_id,profile_id,legacy_key,name,consent,pin_hash,contact_qq,fields_json,created_entries_json,ownership_source) VALUES(?,?,'10001','later profile',1,'','','{}','[]','unlinked')").run(a,retired);
 const payload=JSON.stringify({qq:'10001',user_id:'later-account',token_hash:'later-proof'});s.db.prepare("UPDATE music_legacy_identity SET payload_json=? WHERE group_id=? AND table_name='links'").run(payload,a);expect((await s.post('me/privacy/erase',s.input(a,pa),a)).statusCode).toBe(200);
 expect(s.db.prepare("SELECT status FROM migration_map WHERE source='music' AND entity_type='profile'").get()).toEqual({status:'preserved'});expect(s.db.prepare('SELECT payload_json FROM music_legacy_identity WHERE group_id=?').get(a)).toEqual({payload_json:payload});expect(s.db.prepare('SELECT 1 FROM music_legacy_erasures WHERE group_id=? AND legacy_key=?').get(a,'10001')).toBeUndefined();expect(s.db.prepare('SELECT erased_at FROM music_profiles WHERE group_id=? AND id=?').get(a,retired)).toEqual({erased_at:null});
});
it('retains anonymous selection locks and redacts creators while keeping public terms and other selections',async()=>{
 const s=await setup();s.db.prepare('UPDATE music_entry_details SET created_by=? WHERE group_id=?').run('someone-else',s.b);const input=s.input();expect((await s.post('me/privacy/erase',input)).statusCode).toBe(200);expect(lockedGroupMusicEntries(s.db,requireGroupMember(s.db,s.b,'alice')).has('entry-b')).toBe(true);
 const t=await setup();t.db.prepare('UPDATE music_entry_details SET created_by=? WHERE group_id=?').run(pb,t.b);expect((await t.post('me/privacy/erase',t.input())).statusCode).toBe(200);expect(t.db.prepare('SELECT created_by FROM music_entry_details WHERE group_id=?').get(t.b)).toEqual({created_by:''});
});
it('resets only the captured group roots, including retired profiles, history and anime links',async()=>{
 const s=await setup(),before=snapshot(s.db,a),maps=s.db.prepare('SELECT * FROM migration_map').all();s.db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,NULL,1,?)').run(s.b,retired,stamp);
 for(const [kind,payload] of [['profile_retirement',{profileId:retired}],['trend',{private:'B trend'}],['shoutHistory',{qq:'10001',id:'shout-b'}]] as const)s.db.prepare('INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,?,0,?)').run(s.b,kind,JSON.stringify(payload));
 s.db.prepare("INSERT INTO anime_songs(group_id,id,identity_key,title,artist,version,music_entry_id) VALUES(?,'song-b','song-b','Song','Artist','','entry-b')").run(s.b);
 const input=await s.adminInput(),r=await s.post('admin/music-reset',input,s.b,'alice');expect(r.statusCode,r.body).toBe(200);expect(r.json()).toMatchObject({profiles:2,entries:1,target:'admin_music',command:'reset_music'});expect(s.db.prepare('SELECT music_entry_id FROM anime_songs WHERE group_id=?').get(s.b)).toEqual({music_entry_id:null});
 for(const table of ['music_entries','music_entry_details','music_documents','music_selections','music_shouts','music_shout_authors'])expect(s.db.prepare('SELECT * FROM '+table+' WHERE group_id=?').all(s.b)).toEqual([]);expect(s.db.prepare('SELECT erased_at FROM music_profiles WHERE group_id=?').all(s.b)).toEqual([{erased_at:stamp},{erased_at:stamp}]);expect((await s.post('admin/music-reset',input,s.b,'alice')).json()).toEqual(r.json());expect(snapshot(s.db,a)).toEqual(before);expect(s.db.prepare('SELECT * FROM migration_map').all()).toEqual(maps);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('requires current local admin for admin replay/results, validates revision and keeps audience boundaries',async()=>{
 const s=await setup(),input=await s.adminInput(false);expect((await s.post('admin/music/'+pb+'/erase',input)).statusCode).toBe(403);expect((await s.get('admin/music/'+pa+'/erase',s.b,'alice')).statusCode).toBe(404);expect((await s.post('admin/music/'+pb+'/erase',{...input,confirm:'RESET'},s.b,'alice')).statusCode).toBe(400);
 s.db.prepare('UPDATE music_shouts SET body=? WHERE group_id=?').run('late edit',s.b);expect((await s.post('admin/music/'+pb+'/erase',input,s.b,'alice')).statusCode).toBe(409);const fresh=await s.adminInput(false),r=await s.post('admin/music/'+pb+'/erase',fresh,s.b,'alice');expect(r.statusCode,r.body).toBe(200);
 expect((await s.post('privacy/receipt',{requestId:fresh.requestId,secret})).statusCode).toBe(404);expect((await s.post('admin/music-erasure/receipt',{requestId:fresh.requestId,secret},s.b,'alice')).json()).toEqual(r.json());
 changeGroupMemberships(s.db,requireGroupMember(s.db,s.b,'alice'),{members:[{userId:'alice',role:'member',status:'active',revision:1}]},time);expect((await s.post('admin/music-erasure/receipt',{requestId:fresh.requestId,secret},s.b,'alice')).statusCode).toBe(403);expect((await s.post('admin/music/'+pb+'/erase',fresh,s.b,'alice')).statusCode).toBe(403);
});
it.each(['group_erasure_authorities','group_erasure_resources','group_erasure_results','erasure_applied','music_catalog_actions'])('rolls back all database effects when %s cannot commit, and recovers before the next request',async table=>{
 const s=await setup(),input=await s.adminInput(false),before=snapshot(s.db,s.b);s.db.exec('CREATE TRIGGER reject_erasure BEFORE INSERT ON '+table+" BEGIN SELECT RAISE(ABORT,'unit'); END");expect((await s.post('admin/music/'+pb+'/erase',input,s.b,'alice')).statusCode).toBe(500);expect(snapshot(s.db,s.b)).toEqual(before);expect(s.entries).toHaveLength(1);expect((await s.get('me/privacy')).statusCode).toBe(503);
 s.db.exec('DROP TRIGGER reject_erasure');expect((await s.get('me/privacy')).json().profile).toBeNull();expect((await s.post('admin/music-erasure/receipt',{requestId:input.requestId,secret},s.b,'alice')).statusCode).toBe(200);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('permanently fails closed after append/fsync failure without applying database deletion',async()=>{
 const s=await setup({journal:{read:()=>[],append:()=>{throw Error('fsync unavailable');}}}),before=snapshot(s.db,s.b);expect((await s.post('me/privacy/erase',s.input())).statusCode).toBe(500);expect(snapshot(s.db,s.b)).toEqual(before);expect((await s.get('me/privacy')).statusCode).toBe(503);expect(()=>s.privacy.guard()).toThrow('暫停');
});
it('recovers accepted scope after group disable/revocation while preserving newer roots and replaced documents',async()=>{
 const s=await setup(),scope=groupMusicErasureScope(s.db,requireGroupMember(s.db,s.b,'alice')),intent:GroupMusicIntent={...s.intent(),audience:'admin',actorRef:'account:alice',command:'reset_music',profiles:scope.profiles,entries:scope.entries,shouts:scope.shouts,authors:scope.authors,documents:scope.documents};
 s.db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'trend',0,?)").run(s.b,'{"before":true}');intent.documents.push({kind:'trend',position:0,digest:hash('{"before":true}')});s.journal.append(sealGroupErasureIntent(s.db,intent));
 s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(s.b);s.db.prepare("UPDATE group_memberships SET status='left',revision=revision+1 WHERE group_id=?").run(s.b);s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'later-entry','Later','sub')").run(s.b);s.db.prepare("UPDATE music_documents SET payload_json=? WHERE group_id=? AND kind='trend'").run('{"later":true}',s.b);
 s.privacy.guard();expect(s.privacy.receipt(s.b,intent.requestId,secret,'admin').status).toBe('completed');expect(s.db.prepare('SELECT id FROM music_entries WHERE group_id=?').all(s.b)).toEqual([{id:'later-entry'}]);expect(s.db.prepare("SELECT payload_json FROM music_documents WHERE group_id=? AND kind='trend'").get(s.b)).toEqual({payload_json:'{"later":true}'});
});
it('never revives a tombstone through UPDATE, REPLACE or deletion then reinsert',async()=>{
 const s=await setup();expect((await s.post('me/privacy/erase',s.input())).statusCode).toBe(200);expect(()=>s.db.prepare('UPDATE music_profiles SET erased_at=NULL WHERE group_id=? AND id=?').run(s.b,pb)).toThrow('cannot be restored');expect(()=>s.db.prepare("INSERT OR REPLACE INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,'bob',1,?)").run(s.b,pb,stamp)).toThrow('cannot be restored');
 s.db.prepare('DELETE FROM music_profile_receipts WHERE group_id=? AND profile_id=?').run(s.b,pb);s.db.prepare('DELETE FROM music_profiles WHERE group_id=? AND id=?').run(s.b,pb);expect(()=>s.db.prepare("INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,'bob',1,?)").run(s.b,pb,stamp)).toThrow('cannot be restored');
});
it('separates identical request UUIDs by group and rejects foreign roots, lineage and authority forgery',async()=>{
 const s=await setup(),first=s.intent(),second={...s.intent(a,pa),requestId:first.requestId};s.privacy.submit(first);s.privacy.guard();s.privacy.submit(second);s.privacy.guard();expect(s.db.prepare('SELECT request_id FROM erasure_applied').all()).toEqual([{request_id:groupErasureMarker(first)},{request_id:groupErasureMarker(second)}]);expect(()=>requireGroupErasure(s.db,a,first.requestId,first.signature)).toThrow();
 const t=await setup(),before=snapshot(t.db,a),foreign={...t.intent(),profiles:[{id:pa,userId:'bob'}]};expect(()=>t.privacy.submit(foreign)).toThrow('another group');expect(snapshot(t.db,a)).toEqual(before);expect(t.entries).toEqual([]);t.journal.append(sealGroupErasureIntent(t.db,foreign));expect(()=>createGroupMusicPrivacy(t.db,t.journal)).toThrow('another group');const other=await setup();expect(()=>other.privacy.submit({...other.intent(),lineageId:'f'.repeat(32)})).toThrow('操作編號');expect(other.entries).toEqual([]);
});
it('detects incomplete/conflicting/missing journals and refuses unapplied legacy unscoped intents',async()=>{
 const s=await setup(),intent=s.intent();s.privacy.submit(intent);s.privacy.guard();s.entries.push({...intent,signature:hash('different')});expect(()=>s.privacy.guard()).toThrow('暫停');s.entries.length=0;expect(()=>createGroupMusicPrivacy(s.db,s.journal)).toThrow('markers differ');
 expect(()=>decodeGroupErasureJournal(JSON.stringify(intent))).toThrow('Incomplete');expect(()=>decodeGroupErasureJournal(JSON.stringify({...intent,profiles:[]})+'\n')).toThrow();
 const t=await setup(),old={version:1 as const,kind:'music' as const,userId:'bob',profileId:pa,requestId:randomUUID(),createdAt:stamp,secretHash:hash(secret),signature:hash('old')};expect(()=>createGroupMusicPrivacy(t.db,{read:()=>[old],append:()=>{}})).toThrow('offline source reconciliation');
});
it('replays a private durable ledger against an older backup, idempotently and without exposing content',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'group-erasure-'));cleanup.push(()=>rmSync(directory,{recursive:true,force:true}));const path=join(directory,'state.sqlite3'),s=await setup({path}),backup=join(directory,'backup.sqlite3');await s.db.backup(backup);const input=s.input();expect((await s.post('me/privacy/erase',input)).statusCode).toBe(200);
 const ledger=join(directory,'state.erasures.jsonl'),body=readFileSync(ledger,'utf8');expect(statSync(ledger).mode&0o777).toBe(0o600);expect(body).not.toMatch(/B成分|B內容|10001|fixture-bob/);expect(body).not.toContain(secret);const restore=join(directory,'restored.sqlite3');copyFileSync(backup,restore);copyFileSync(ledger,join(directory,'restored.erasures.jsonl'));const db=new Database(restore);db.pragma('foreign_keys=ON');cleanup.push(()=>{db.close();});
 for(let i=0;i<2;i++){createGroupMusicPrivacy(db).guard();expect(db.prepare('SELECT * FROM group_onboarding_progress WHERE group_id=?').all(s.b)).toEqual([]);expect(db.prepare('SELECT count(*) n FROM group_onboarding_progress WHERE group_id=?').get(a)).toEqual({n:1});expect(db.prepare('SELECT last_id FROM group_onboarding_sequence WHERE group_id=?').get(s.b)).toEqual({last_id:1});expect(db.prepare('SELECT user_id,erased_at FROM music_profiles WHERE group_id=? AND id=?').get(s.b,pb)).toEqual({user_id:null,erased_at:stamp});expect(db.prepare('SELECT epoch FROM music_account_epochs WHERE group_id=?').get(s.b)).toEqual({epoch:1});expect(db.pragma('foreign_key_check')).toEqual([]);}
 writeFileSync(join(directory,'restored.erasures.jsonl'),body.trimEnd());expect(()=>createGroupMusicPrivacy(db)).toThrow('Incomplete');
});
