import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requirePublicMusicCatalogGroup,changeGroupMemberships,updateGroupNickname,type DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {createSecurity,hash,accountScope} from './security';
import {groupAuthorityScope} from './group-security';
import {registerHttpResponseValidation} from './http-responses';
import {registerGroupAdminMusic,adminGroupMusicProfile,groupMusicOwnershipHistory,readGroupMusicAdminResult} from './group-admin-music';
import {adminMusicProfile} from './admin-music';
import {musicOwnershipHistory} from './music-admin-history';
import {invalidateMusicOwnership} from './music-ownership';
import {invalidateGroupMusicOwnership,removeGroupMusicIdentity} from './group-music-ownership';
import {getGroupProfile,saveGroupProfile} from './group-music-repository';
import {authorizeGroupMusicResult,recordGroupMusicOperation} from './group-music-results';

const groupA='g_'+'a'.repeat(32),profileA='m_'+'a'.repeat(24),profileB='m_'+'b'.repeat(24),unlinked='m_'+'c'.repeat(24),origin='https://admin-music.invalid',time=new Date('2026-12-06T08:00:00Z'),cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const snapshot=(db:DB,g:string)=>[...groupOwnedTables,'group_request_results','group_music_admin_operations','group_resource_ownership','group_music_identity_sources'].map(t=>db.prepare('SELECT * FROM '+t+' WHERE group_id=? ORDER BY rowid').all(g));
function seed(d:DB){fixture(d);d.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'unit')").run();
 for(const [id,qq,owner] of [[profileA,'10001','bob'],[unlinked,'10002',null]] as const){d.prepare('INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES(?,?,1,?)').run(id,owner,time.toISOString());d.prepare("INSERT INTO music_legacy_profiles VALUES(?,?,?,1,?,'','{}','[]','prelinked')").run(id,qq,'成分 '+qq,hash('jpm-pin|123456'));}
 d.prepare('INSERT INTO music_selections VALUES(?,?,?,?)').run(profileA,'sub-0',3,0);
 for(const [table,payload] of [['sessions',{qq:'10001',token_hash:'synthetic-proof'}],['links',{qq:'10001',user_id:'bob'}],['link_audit',{qq:'10001',id:7,actor:'account:alice',before_user_id:null,after_user_id:'bob',created:1796544000.25}]] as const){const body=JSON.stringify(payload);d.prepare('INSERT INTO music_legacy_identity VALUES(?,0,?)').run(table,body);d.prepare("INSERT INTO migration_map VALUES('music-identity',?,'0',?,'',?,'preserved')").run(table,table+':0',hash(body));}
}
async function setup(){const db=openDatabase(':memory:'),old=openDatabase(':memory:');for(const d of [db,old])seed(d);
 migrateGroupIsolation(db,{sourceId:'unit-music',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time);changeGroupMemberships(db,requireGroupMember(db,b.id,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:0}]},time);
 db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,1,?)').run(b.id,profileB,'bob',time.toISOString());db.prepare("INSERT INTO music_legacy_profiles(group_id,profile_id,legacy_key,name,consent,pin_hash,contact_qq,fields_json,created_entries_json,ownership_source) VALUES(?,?,?,'B成分',1,?,'','{}','[]','prelinked')").run(b.id,profileB,'10001',hash('jpm-pin|123456'));
 for(const table of ['sessions','links'])db.prepare('INSERT INTO music_legacy_identity(group_id,table_name,row_number,payload_json) VALUES(?,?,0,?)').run(b.id,table,JSON.stringify({qq:'10001',user_id:'bob',token_hash:'B proof'}));
 const app=Fastify(),security=createSecurity(db,origin,()=>time,'unit');await app.register(cookie);registerHttpResponseValidation(app);app.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});registerGroupAdminMusic(app,db,security,()=>time);await app.ready();cleanup.push(async()=>{await app.close();db.close();old.close();});
 const headers=(user='alice')=>({cookie:'kanban_session=fixture-'+user,'x-account-scope':accountScope(user)}),writeHeaders=(g=b.id,user='alice')=>({...headers(user),origin,'x-csrf-token':security.csrf({kind:'member',id:user,nickname:user,tokenHash:hash('fixture-'+user),scope:accountScope(user)}),'x-group-scope':groupAuthorityScope(accountScope(user),requireGroupMember(db,g,user))});
 const get=(path:string,g=b.id,user='alice',patch:object={})=>app.inject({url:'/api/v2/groups/'+g+'/'+path,headers:{...headers(user),...patch}});
 const post=(path:string,input:object,g=b.id,user='alice',key=randomUUID(),patch:object={})=>app.inject({method:'POST',url:'/api/v2/groups/'+g+'/'+path,headers:{...writeHeaders(g,user),'idempotency-key':key,...patch},payload:input});
 const link=async(id=profileB,targetUserId:string|null='alice',g=b.id)=>{const p=await post('admin/music/'+id+'/link-preview',{targetUserId},g);expect(p.statusCode,p.body).toBe(200);return {targetUserId,revision:p.json().revision,reason:'核對移交',confirm:true};};
 const role=(user:string,status:'active'|'left',g=b.id,role:'admin'|'member'='member')=>{const row=db.prepare('SELECT revision FROM group_memberships WHERE group_id=? AND user_id=?').get(g,user) as {revision:number};changeGroupMemberships(db,requireGroupMember(db,g,'alice'),{members:[{userId:user,role,status,revision:row.revision}]},time);};
 return {db,old,app,security,groupB:b.id,headers,writeHeaders,get,post,link,role};
}
it('preserves source profile and imported history while returning only this group names and selections',async()=>{
 const s=await setup();expect(adminGroupMusicProfile(s.db,requireGroupMember(s.db,groupA,'alice'),profileA)).toEqual(adminMusicProfile(s.old,profileA));expect(groupMusicOwnershipHistory(s.db,requireGroupMember(s.db,groupA,'alice'),profileA,Number.MAX_SAFE_INTEGER)).toEqual(musicOwnershipHistory(s.old,profileA,Number.MAX_SAFE_INTEGER));
 for(const search of ['','10001','小白',profileA]){const r=await s.post('admin/music/search',{search});expect(r.statusCode,r.body).toBe(200);expect(r.json().profiles.every((p:{id:string})=>p.id===profileB)).toBe(true);expect(r.headers['cache-control']).toBe('no-store');}
 expect((await s.get('admin/music/'+profileA)).statusCode).toBe(404);expect(()=>adminMusicProfile(s.db,profileA)).toThrow('unscoped');expect(()=>invalidateMusicOwnership(s.db,profileA,['bob'])).toThrow('unscoped');
});
it('requires existing group qualification for a target and binds preview to membership revisions',async()=>{
 const s=await setup();s.db.prepare("INSERT INTO users VALUES('outsider','unused','private platform name','unit')").run();const baseline=snapshot(s.db,s.groupB);
 for(const targetUserId of ['outsider','missing'])expect((await s.post('admin/music/'+profileB+'/link-preview',{targetUserId})).json().code).toBe('USER_NOT_FOUND');expect(snapshot(s.db,s.groupB)).toEqual(baseline);
 const input=await s.link();s.role('alice','left',s.groupB,'admin');s.db.prepare("UPDATE group_memberships SET status='active',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(s.groupB);expect((await s.post('admin/music/'+profileB+'/link',input)).json().code).toBe('MUSIC_LINK_CHANGED');
 const fresh=await s.link();s.role('bob','left',groupA);expect((await s.post('admin/music/'+profileB+'/link',fresh)).statusCode).toBe(200);expect(s.db.prepare("SELECT 1 FROM group_memberships WHERE group_id=? AND user_id='outsider'").get(s.groupB)).toBeUndefined();
});
it('moves only this group profile and epochs, retires local proofs and leaves the source map untouched',async()=>{
 const s=await setup(),before=snapshot(s.db,groupA),maps=s.db.prepare('SELECT * FROM migration_map').all(),input=await s.link(),key=randomUUID();
 const saved=await s.post('admin/music/'+profileB+'/link',input,s.groupB,'alice',key);expect(saved.statusCode,saved.body).toBe(200);expect(saved.json()).toEqual({ok:true});expect((await s.get('admin/music/'+profileB)).json().owner.id).toBe('alice');expect((await s.get('admin/music/'+profileB+'/history')).json().history).toMatchObject([{beforeUserId:'bob',afterUserId:'alice',actor:'小青'}]);
 expect(s.db.prepare('SELECT * FROM music_account_epochs WHERE group_id=? ORDER BY user_id').all(s.groupB)).toMatchObject([{user_id:'alice',epoch:1},{user_id:'bob',epoch:1}]);expect(s.db.prepare('SELECT * FROM music_legacy_identity WHERE group_id=?').all(s.groupB)).toEqual([]);expect(snapshot(s.db,groupA)).toEqual(before);expect(s.db.prepare('SELECT * FROM migration_map').all()).toEqual(maps);
 expect((await s.post('admin/music/'+profileB+'/link',input,s.groupB,'alice',key)).json()).toEqual(saved.json());expect((await s.get('admin/music-operation-results/'+key)).json()).toMatchObject({state:'completed',operation:'link',profileId:profileB,result:{ok:true}});expect((await s.get('admin/music-operation-results/'+key,groupA)).json()).toEqual({state:'not_found'});
});
it('recovery never overwrites later changes and same-group ABA invalidates old member receipts',async()=>{
 const s=await setup();s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'entry-b','B詞條','sub')").run(s.groupB);
 const context=requireGroupMember(s.db,s.groupB,'bob'),profile=getGroupProfile(s.db,context)!,saved=saveGroupProfile(s.db,context,{profileId:profile.id,musicEpoch:0,revision:profile.revision,selections:[{entryId:'entry-b',level:3}]},time),memberKey=randomUUID();
 s.db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,200,?)').run(s.groupB,'bob',memberKey,'unit',JSON.stringify(saved),time.toISOString());s.db.prepare('INSERT INTO music_profile_receipts(group_id,user_id,request_key,profile_id) VALUES(?,?,?,?)').run(s.groupB,'bob',memberKey,profileB);recordGroupMusicOperation(s.db,context,memberKey,profileB,'selection',0);
 const first=await s.link(),key=randomUUID();expect((await s.post('admin/music/'+profileB+'/link',first,s.groupB,'alice',key)).statusCode).toBe(200);expect((await s.post('admin/music/'+profileB+'/link',await s.link(profileB,'bob'))).statusCode).toBe(200);expect((await s.post('admin/music/'+profileB+'/link',first,s.groupB,'alice',key)).json()).toEqual({ok:true});expect((await s.get('admin/music/'+profileB)).json().owner.id).toBe('bob');expect(()=>authorizeGroupMusicResult(s.db,requireGroupMember(s.db,s.groupB,'bob'),profileB,0)).toThrow('成分關聯');expect(s.db.prepare('SELECT response_status FROM group_request_results WHERE group_id=? AND request_key=?').get(s.groupB,memberKey)).toEqual({response_status:410});
});
it('changes and acknowledges PIN without saving it or its digest in receipts, and keeps exact retry atomic',async()=>{
 const s=await setup(),before=snapshot(s.db,groupA),maps=s.db.prepare('SELECT * FROM migration_map').all(),input={pin:'654321',revision:1,reason:'核對口令',confirm:true},key=randomUUID();const r=await s.post('admin/music/'+profileB+'/pin',input,s.groupB,'alice',key);expect(r.statusCode,r.body).toBe(200);expect((await s.post('admin/music/'+profileB+'/pin',input,s.groupB,'alice',key)).json()).toEqual({ok:true});expect((await s.post('admin/music/'+profileB+'/pin',{...input,pin:'111111'},s.groupB,'alice',key)).statusCode).toBe(409);
 expect((await s.post('admin/music/'+profileB+'/pin-result',{requestId:key})).json()).toEqual({status:'completed'});expect((await s.post('admin/music/'+unlinked+'/pin-result',{requestId:key})).statusCode).toBe(409);expect((await s.get('admin/music/'+profileB+'/pin-history')).json().history).toMatchObject([{revision:2,actor:'小青',reason:'核對口令'}]);expect((await s.get('admin/music-operation-results/'+key)).json().operation).toBe('pin');
 const receipts=JSON.stringify(s.db.prepare('SELECT * FROM group_request_results WHERE group_id=?').all(s.groupB));expect(receipts).not.toContain(input.pin);expect(receipts).not.toContain(hash('jpm-pin|'+input.pin));expect(receipts).not.toContain(hash(input.pin));expect(snapshot(s.db,groupA)).toEqual(before);expect(s.db.prepare('SELECT * FROM migration_map').all()).toEqual(maps);
 const restarted=createSecurity(s.db,origin,()=>time,'new csrf secret');expect(restarted.privateSignature(JSON.stringify(input))).toBe(s.security.privateSignature(JSON.stringify(input)));expect(()=>s.db.prepare('DELETE FROM group_operation_security').run()).toThrow('append-only');
});
it('uses frozen source evidence, rejects replaced identity provenance, and cannot erase another group map',async()=>{
 const s=await setup(),a=requireGroupMember(s.db,groupA,'alice'),before=snapshot(s.db,s.groupB);invalidateGroupMusicOwnership(s.db,a,profileA,['bob']);expect(s.db.prepare("SELECT status FROM migration_map WHERE source='music-identity' AND entity_type='sessions'").get()).toEqual({status:'erased'});expect(snapshot(s.db,s.groupB)).toEqual(before);
 const identity=s.db.prepare("SELECT * FROM group_music_identity_sources WHERE table_name='links'").get() as Record<string,unknown>;expect(()=>s.db.prepare('UPDATE group_music_identity_sources SET group_id=?').run(s.groupB)).toThrow('append-only');expect(()=>s.db.prepare('INSERT OR REPLACE INTO group_music_identity_sources VALUES(?,?,?,?,?,?,?)').run(s.groupB,'links',0,'unit-music',identity.map_target_id,identity.map_payload_digest,identity.payload_digest)).toThrow('replacement');
 s.db.prepare("UPDATE music_legacy_identity SET payload_json=? WHERE group_id=? AND table_name='links'").run(JSON.stringify({qq:'10001',user_id:'other'}),groupA);removeGroupMusicIdentity(s.db,a,['links'],'10001','ownership_superseded');expect(s.db.prepare("SELECT status FROM migration_map WHERE source='music-identity' AND entity_type='links'").get()).toEqual({status:'preserved'});expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('requires profile ownership or this group administration even for internal proof retirement',async()=>{
 const s=await setup(),before=snapshot(s.db,s.groupB),member=requireGroupMember(s.db,s.groupB,'bob');
 expect(()=>invalidateGroupMusicOwnership(s.db,member,profileA,['bob'])).toThrow('成分不存在');expect(()=>invalidateGroupMusicOwnership(s.db,member,profileB,['alice'])).toThrow('成分不存在');expect(()=>removeGroupMusicIdentity(s.db,requireGroupMember(s.db,groupA,'bob'),['sessions'],'10002')).toThrow('成分不存在');expect(snapshot(s.db,s.groupB)).toEqual(before);
});
it('checks current group admin on reads, write replay and recovery without accepting global or public authority',async()=>{
 const s=await setup(),input=await s.link(),key=randomUUID();expect((await s.post('admin/music/'+profileB+'/link',input,s.groupB,'bob')).statusCode).toBe(403);expect(()=>readGroupMusicAdminResult(s.db,requirePublicMusicCatalogGroup(s.db,groupA),key)).toThrow('管理權限');expect((await s.post('admin/music/'+profileB+'/link',input,s.groupB,'alice',key)).statusCode).toBe(200);
 for(const patch of [{origin:'https://evil.invalid'},{'x-csrf-token':'bad'},{'x-account-scope':'bad'},{'x-group-scope':s.writeHeaders(groupA)['x-group-scope']}])expect((await s.post('admin/music/'+profileB+'/link',input,s.groupB,'alice',key,patch)).statusCode).toBeGreaterThanOrEqual(400);
 s.role('alice','active',s.groupB,'member');expect((await s.get('admin/music/'+profileB)).statusCode).toBe(403);expect((await s.get('admin/music-operation-results/'+key)).statusCode).toBe(403);expect((await s.post('admin/music/'+profileB+'/link',input,s.groupB,'alice',key)).statusCode).toBe(403);
});
it.each(['link','pin'] as const)('rolls back %s and all proof invalidation when result evidence cannot be committed',async operation=>{
 const s=await setup(),input=operation==='link'?await s.link():{pin:'654321',revision:1,reason:'核對口令',confirm:true},before=snapshot(s.db,s.groupB),key=randomUUID();s.db.exec("CREATE TRIGGER fail_admin_music BEFORE INSERT ON group_music_admin_operations BEGIN SELECT RAISE(ABORT,'unit'); END");expect((await s.post('admin/music/'+profileB+'/'+operation,input,s.groupB,'alice',key)).statusCode).toBe(500);expect(snapshot(s.db,s.groupB)).toEqual(before);expect(s.db.prepare('SELECT * FROM group_request_results WHERE request_key=?').get(key)).toBeUndefined();s.db.exec('DROP TRIGGER fail_admin_music');expect((await s.post('admin/music/'+profileB+'/'+operation,input,s.groupB,'alice',key)).statusCode).toBe(200);
});
it('invalidates target name changes only in this group and retains explicit unlink and no-op semantics',async()=>{
 const s=await setup(),first=await s.link();updateGroupNickname(s.db,requireGroupMember(s.db,s.groupB,'alice'),{nickname:'B稱呼',revision:1},time);expect((await s.post('admin/music/'+profileB+'/link',first)).statusCode).toBe(409);
 const next=await s.link();updateGroupNickname(s.db,requireGroupMember(s.db,groupA,'alice'),{nickname:'A稱呼',revision:1},time);expect((await s.post('admin/music/'+profileB+'/link',next)).statusCode).toBe(200);const noOp=await s.link();expect((await s.post('admin/music/'+profileB+'/link',noOp)).statusCode).toBe(200);expect((await s.get('admin/music/'+profileB+'/history')).json().history).toHaveLength(1);expect((await s.post('admin/music/'+profileB+'/link',await s.link(profileB,null))).statusCode).toBe(200);expect((await s.get('admin/music/'+profileB)).json()).toMatchObject({owner:null,status:'unlinked'});
});
