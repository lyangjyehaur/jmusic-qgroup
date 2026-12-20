import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requireActivityGrantGroup,requirePublicMusicCatalogGroup,changeGroupMemberships,updateGroupPolicy,type DB} from '@qgroup/database';
import {DomainError,shoutTTL} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {musicShoutFixture} from '../testsupport/music-shout-fixture';
import {createSecurity,accountScope,hash} from './security';
import {createAdminSecurity} from './admin-security';
import {groupAuthorityScope} from './group-security';
import {registerHttpResponseValidation} from './http-responses';
import {registerGroupMusicShouts} from './group-music-shouts';
import {groupMusicShouts,adminGroupMusicShouts} from './group-music-shouts-data';
import {registerGroupMusicFields} from './group-music-fields';
import {registerMusicShouts} from './music-shouts';
import {getGroupProfile,saveGroupProfile} from './group-music-repository';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';

const groupA='g_'+'a'.repeat(32),origin='https://shouts.invalid',initial=new Date('2026-12-06T08:00:00.125Z');
const cleanup:(()=>Promise<void>)[]=[];afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const snapshot=(db:DB,g:string)=>groupOwnedTables.map(t=>db.prepare('SELECT * FROM '+t+' WHERE group_id=?').all(g));
async function setup(){
 const db=openDatabase(':memory:'),old=openDatabase(':memory:');let time=initial;
 for(const d of [db,old]){fixture(d);musicShoutFixture(d,time);d.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'unit')").run();
  for(const doc of d.prepare("SELECT kind,position,payload_json FROM music_documents WHERE kind IN ('shouts','shoutHistory')").all() as {kind:string;position:number;payload_json:string}[])d.prepare("INSERT INTO migration_map VALUES('music',?,?,?,'',?,'preserved')").run(doc.kind,String(doc.position),doc.kind+':'+doc.position,hash(doc.payload_json));
 }
 migrateGroupIsolation(db,{sourceId:'unit-shouts',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time);
 changeGroupMemberships(db,requireGroupMember(db,b.id,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:0}]},time);
 const app=Fastify({routerOptions:{maxParamLength:256}}),oldApp=Fastify({routerOptions:{maxParamLength:256}}),security=createSecurity(db,origin,()=>time,'unit'),oldSecurity=createSecurity(old,origin,()=>time,'unit'),oldAdmin=createAdminSecurity(old,oldSecurity,origin,()=>time);
 for(const a of [app,oldApp]){await a.register(cookie);registerHttpResponseValidation(a);a.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});}
 registerGroupMusicShouts(app,db,security,()=>time);registerGroupMusicFields(app,db,security,()=>time);registerMusicShouts(oldApp,old,oldSecurity,oldAdmin,()=>time);await app.ready();await oldApp.ready();cleanup.push(async()=>{await app.close();await oldApp.close();db.close();old.close();});
 const headers=(id='alice')=>({cookie:'kanban_session=fixture-'+id,'x-account-scope':accountScope(id)});
 const writeHeaders=(g=b.id,id='alice')=>{const user={kind:'member' as const,id,nickname:id,tokenHash:hash('fixture-'+id),scope:accountScope(id)};return {...headers(id),origin,'x-csrf-token':security.csrf(user),'x-group-scope':groupAuthorityScope(user.scope,requireGroupMember(db,g,id))};};
 const get=(path='music/shouts',g=b.id,id='alice')=>app.inject({url:'/api/v2/groups/'+g+'/'+path,headers:headers(id)});
 const input=(text='一起聽音樂',g=b.id,id='alice')=>({profileId:getGroupProfile(db,requireGroupMember(db,g,id))!.id,musicEpoch:0,text,confirm:true});
 const post=(data:object,g=b.id,id='alice',key=randomUUID(),patch:object={})=>app.inject({method:'POST',url:'/api/v2/groups/'+g+'/me/music/shouts',headers:{...writeHeaders(g,id),'idempotency-key':key,...patch},payload:data});
 const select=(id='alice',g=b.id)=>{const context=requireGroupMember(db,g,id),profile=getGroupProfile(db,context);let entry=db.prepare('SELECT id FROM music_entries WHERE group_id=? LIMIT 1').get(g) as {id:string}|undefined;
  if(!entry){entry={id:'e_'+randomUUID().replaceAll('-','')};db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,?,'B 詞條','sub')").run(g,entry.id);}return saveGroupProfile(db,context,{profileId:profile?.id??null,musicEpoch:0,revision:profile?.revision??0,selections:[{entryId:entry.id,level:3}]},time);
 };
 const moderate=async(id:string,g=b.id,user='alice',key=randomUUID(),revision?:string)=>{const detail=(await get('admin/shouts/'+id,g,user)).json();return app.inject({method:'POST',url:'/api/v2/groups/'+g+'/admin/shouts/'+id+'/delete',headers:{...writeHeaders(g,user),'idempotency-key':key},payload:{revision:revision??detail.revision,confirm:true}});};
 const setMembership=(user:string,role:'member'|'admin',status:'active'|'left',g=b.id)=>{const prior=db.prepare('SELECT revision FROM group_memberships WHERE group_id=? AND user_id=?').get(g,user) as {revision:number};return changeGroupMemberships(db,requireGroupMember(db,g,'alice'),{members:[{userId:user,role,status,revision:prior.revision}]},time);};
 return {db,old,app,oldApp,groupB:b.id,headers,writeHeaders,get,input,post,select,moderate,setMembership,clock:(v:Date)=>{time=v;}};
}
it('preserves source archival, history pagination, names and contact provenance without changing another group',async()=>{
 const s=await setup();for(const suffix of ['?limit=50','/history?offset=20&limit=10','/shout-bob','/shout-orphan']){
  const old=await s.oldApp.inject({url:'/api/v2/music/shouts'+suffix,headers:s.headers()}),next=await s.get('music/shouts'+suffix,groupA);expect(next.statusCode,next.body).toBe(old.statusCode);expect(next.json()).toEqual(old.json());expect(next.headers['cache-control']).toBe('no-store');
 }
 expect((await s.get('music/shouts/history?limit=50',groupA)).json().items[0]).toMatchObject({id:'shout-expired',archivedAt:Math.trunc(initial.getTime()/1000)});
 expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('publishes and replaces in the explicit group, preserving exact retry and original recovery after moderation',async()=>{
 const s=await setup(),before=snapshot(s.db,groupA),maps=s.db.prepare('SELECT * FROM migration_map').all();s.select();s.select('bob');const key=randomUUID(),input=s.input('  第一則\n\u0085 一起 👩🏽‍🎤 '),created=await s.post(input,s.groupB,'alice',key);expect(created.statusCode,created.body).toBe(200);expect((await s.post(input,s.groupB,'alice',key)).json()).toEqual(created.json());expect((await s.post({...input,text:'另一份'},s.groupB,'alice',key)).statusCode).toBe(409);
 const active=(await s.get()).json();expect(active.mine).toMatchObject({id:created.json().id,text:'第一則 一起 👩🏽‍🎤',mine:true});expect(active.items).toHaveLength(1);expect(active.nextAllowedAt).toBe(Math.trunc(initial.getTime()/1000)+86400);
 expect((await s.post(s.input())).statusCode).toBe(429);s.clock(new Date(Math.trunc(initial.getTime()/1000)*1000+86400000-1));expect((await s.post(s.input())).statusCode).toBe(429);s.clock(new Date(Math.trunc(initial.getTime()/1000)*1000+86400000));const newer=await s.post(s.input('下一日'));expect(newer.statusCode,newer.body).toBe(200);expect((await s.get('music/shouts/history')).json().items[0].id).toBe(created.json().id);
 expect((await s.moderate(created.json().id)).statusCode).toBe(200);expect((await s.post(input,s.groupB,'alice',key)).json()).toEqual(created.json());expect((await s.get('me/music/operation-results/'+key)).json()).toEqual({state:'completed',operation:'shout',result:created.json()});
 expect((await s.get('music/shouts/'+created.json().id)).statusCode).toBe(404);expect((await s.get()).json().mine.id).toBe(newer.json().id);expect(snapshot(s.db,groupA)).toEqual(before);expect(s.db.prepare('SELECT * FROM migration_map').all()).toEqual(maps);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('rejects forged profiles, epochs, unsafe writes and wrong-group scopes before any archive or content change',async()=>{
 const s=await setup();s.select();const before=snapshot(s.db,s.groupB),input=s.input();for(const patch of [{profileId:'other'},{musicEpoch:1},{text:'\n\t'},{text:'𠀀'.repeat(141)},{qq:'bob'}])expect((await s.post({...input,...patch})).statusCode).toBeGreaterThanOrEqual(400);
 for(const patch of [{cookie:''},{origin:'https://evil.invalid'},{'x-csrf-token':'bad'},{'x-account-scope':'bad'},{'x-group-scope':s.writeHeaders(groupA)['x-group-scope']}])expect((await s.post(input,s.groupB,'alice',randomUUID(),patch)).statusCode).toBeGreaterThanOrEqual(400);
 expect(snapshot(s.db,s.groupB)).toEqual(before);for(const query of ['?qq=bob','?limit=51','?offset=-1','?limit=10&limit=20'])expect((await s.get('music/shouts'+query)).statusCode).toBe(400);
});
it('does not grant music or moderation access from public catalog, activity grants, a global admin or rescue cookie',async()=>{
 const s=await setup();expect((await s.get()).statusCode).toBe(403);expect((await s.get('admin/shouts')).statusCode).toBe(200);expect((await s.get('admin/shouts',s.groupB,'bob')).statusCode).toBe(403);
 s.db.prepare("INSERT INTO event_roles(group_id,id,event_id,user_id,permissions_json,created_at) VALUES(?,'unit-cohost','invite','bob','[\"schedule\"]','unit')").run(groupA);s.setMembership('bob','member','left',groupA);const before=snapshot(s.db,groupA);
 expect(()=>groupMusicShouts(s.db,requireActivityGrantGroup(s.db,groupA,'invite','bob'),false,0,10,initial)).toThrow();expect(()=>adminGroupMusicShouts(s.db,requirePublicMusicCatalogGroup(s.db,groupA),false,0,10,initial)).toThrow();
 expect((await s.get('music/shouts',groupA,'bob')).statusCode).toBe(404);expect((await s.app.inject({url:'/api/v2/groups/'+groupA+'/admin/shouts',headers:{...s.headers('bob'),cookie:'kanban_session=fixture-bob; kanban_admin=pretend-rescue'}})).statusCode).toBe(404);
 s.setMembership('alice','member','active');expect((await s.get('admin/shouts')).statusCode).toBe(403);expect(s.db.prepare("SELECT is_admin FROM user_admin_roles WHERE user_id='alice'").get()).toEqual({is_admin:1});expect(snapshot(s.db,groupA)).toEqual(before);
});
it('applies the group music gate to reads while preserving publication and administrator access without selections',async()=>{
 const s=await setup();s.select();s.db.prepare('DELETE FROM music_selections WHERE group_id=?').run(s.groupB);updateGroupPolicy(s.db,requireGroupMember(s.db,s.groupB,'alice'),{revision:1,policy:{musicAccessRequired:true}},initial);
 expect((await s.get()).json().code).toBe('MUSIC_ACCESS_REQUIRED');const created=await s.post(s.input());expect(created.statusCode,created.body).toBe(200);expect((await s.get('music/shouts/'+created.json().id)).statusCode).toBe(403);expect((await s.get('admin/shouts/'+created.json().id)).statusCode).toBe(200);
});
it('limits archival and history pruning to the current group and protects source maps against position collisions',async()=>{
 const s=await setup();s.select();const before=snapshot(s.db,groupA),maps=s.db.prepare('SELECT * FROM migration_map').all();for(let i=0;i<503;i++)s.db.prepare("INSERT INTO music_shouts(group_id,id,profile_id,legacy_key,name,body,created_at,archived_at,ordinal) VALUES(?,?,NULL,'','B','B 歷史',100,?,?)").run(s.groupB,'b-old-'+i,i===502?null:0,i);
 s.db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'shoutHistory',0,?)").run(s.groupB,JSON.stringify({id:'b-old-501',qq:'unknown',text:'B 副本'}));
 const list=(await s.get('music/shouts/history?limit=50')).json();expect(list.total).toBe(500);expect(list.items.map((x:{id:string})=>x.id)).toEqual(Array.from({length:50},(_,i)=>'b-old-'+i));expect(s.db.prepare("SELECT * FROM music_documents WHERE group_id=? AND kind='shoutHistory'").all(s.groupB)).toEqual([]);expect(snapshot(s.db,groupA)).toEqual(before);expect(s.db.prepare('SELECT * FROM migration_map').all()).toEqual(maps);
});
it('preserves untouched oversized imported history until an actual archive occurs and supports source IDs up to 128 characters',async()=>{
 const s=await setup();s.select();const id='x'.repeat(128);for(let i=0;i<501;i++)s.db.prepare("INSERT INTO music_shouts(group_id,id,legacy_key,name,body,created_at,archived_at,ordinal) VALUES(?,?,'','B','body',1,2,?)").run(s.groupB,i===0?id:'untouched-'+i,i);
 expect((await s.get('music/shouts/history')).json().total).toBe(501);expect((await s.get('music/shouts/'+id)).statusCode).toBe(200);expect((await s.get('admin/shouts/'+id)).statusCode).toBe(200);expect((await s.get('music/shouts/'+id+'x')).statusCode).toBe(400);
 s.clock(new Date(10000));s.db.prepare("INSERT INTO music_shouts(group_id,id,legacy_key,name,body,created_at,archived_at,ordinal) VALUES(?,'not-expired','','B','body',?,NULL,501)").run(s.groupB,10.0001-shoutTTL);expect((await s.get()).json().total).toBe(1);s.clock(new Date(10001));expect((await s.get('music/shouts/history')).json().total).toBe(500);
});
it('moderates once, recovers an acknowledgement after deletion and refuses stale roles and cross-group resources',async()=>{
 const s=await setup();s.select('bob');const created=await s.post(s.input('B 刪除內容',s.groupB,'bob'),s.groupB,'bob'),id=created.json().id,before=snapshot(s.db,groupA),detail=await s.get('admin/shouts/'+id),revision=detail.json().revision,key=randomUUID();
 expect((await s.moderate(id,s.groupB,'alice',randomUUID(),'0'.repeat(64))).statusCode).toBe(409);expect((await s.moderate(id,groupA)).statusCode).toBe(400);expect((await s.moderate(id,s.groupB,'alice',key,revision)).statusCode).toBe(200);expect((await s.moderate(id,s.groupB,'alice',key,revision)).statusCode).toBe(200);
 expect((await s.get('admin/shout-operation-results/'+key)).json()).toEqual({state:'completed',result:{ok:true}});expect((await s.get('admin/shout-operation-results/'+key,groupA)).json()).toEqual({state:'not_found'});expect((await s.get('admin/shout-operation-results/'+key,s.groupB,'bob')).statusCode).toBe(403);expect(s.db.prepare('SELECT count(*) AS n FROM music_shout_deletions WHERE group_id=?').get(s.groupB)).toEqual({n:1});
 expect(JSON.stringify(s.db.prepare('SELECT * FROM group_request_results WHERE group_id=?').all(s.groupB))).not.toContain('B 刪除內容');expect(JSON.stringify(s.db.prepare('SELECT * FROM music_shout_deletions WHERE group_id=?').all(s.groupB))).not.toContain('B 刪除內容');expect(snapshot(s.db,groupA)).toEqual(before);
 s.setMembership('alice','member','active');expect((await s.get('admin/shout-operation-results/'+key)).statusCode).toBe(403);expect((await s.moderate(id,s.groupB,'alice',key,revision)).statusCode).toBe(403);
});
it('updates only proven source-map rows and never reuses a deleted source position for a new shout',async()=>{
 const s=await setup();const bBefore=snapshot(s.db,s.groupB);expect((await s.moderate('shout-bob',groupA)).statusCode).toBe(200);expect(s.db.prepare("SELECT status FROM migration_map WHERE source='music' AND entity_type='shouts' AND source_id='0'").get()).toEqual({status:'deleted'});
 s.db.prepare("UPDATE migration_map SET status='erased' WHERE entity_type='shouts' AND source_id='0'").run();
 s.db.prepare("INSERT INTO music_shouts(group_id,id,legacy_key,name,body,created_at,archived_at,ordinal) VALUES(?,'replacement','','A','new',1,2,200)").run(groupA);s.db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'shouts',0,?)").run(groupA,JSON.stringify({id:'replacement',qq:'unknown',text:'new'}));expect((await s.moderate('replacement',groupA)).statusCode).toBe(200);expect(s.db.prepare("SELECT status FROM migration_map WHERE entity_type='shouts' AND source_id='0'").get()).toEqual({status:'erased'});expect(snapshot(s.db,s.groupB)).toEqual(bBefore);
 expect(()=>s.db.prepare("UPDATE group_music_document_sources SET group_id=? WHERE kind='shouts' AND position=0").run(s.groupB)).toThrow();expect(()=>s.db.prepare("INSERT OR REPLACE INTO group_music_document_sources SELECT * FROM group_music_document_sources WHERE kind='shouts' AND position=0").run()).toThrow();
});
it('rolls back publication and moderation if required result metadata cannot commit',async()=>{
 const s=await setup();s.select();const before=snapshot(s.db,s.groupB),key=randomUUID();s.db.exec("CREATE TRIGGER fail_shout_receipt BEFORE INSERT ON group_music_operations WHEN NEW.operation='shout' BEGIN SELECT RAISE(ABORT,'unit'); END");expect((await s.post(s.input(),s.groupB,'alice',key)).statusCode).toBe(500);expect(snapshot(s.db,s.groupB)).toEqual(before);expect(s.db.prepare('SELECT * FROM group_request_results WHERE group_id=? AND request_key=?').get(s.groupB,key)).toBeUndefined();s.db.exec('DROP TRIGGER fail_shout_receipt');
 const created=await s.post(s.input()),id=created.json().id,ready=snapshot(s.db,s.groupB);s.db.exec("CREATE TRIGGER fail_moderation BEFORE INSERT ON group_shout_moderation_operations BEGIN SELECT RAISE(ABORT,'unit'); END");expect((await s.moderate(id)).statusCode).toBe(500);expect(snapshot(s.db,s.groupB)).toEqual(ready);expect((await s.get('music/shouts/'+id)).statusCode).toBe(200);
});
it('rejects publication recovery after membership revocation, epoch advance, retirement or ownership transfer',async()=>{
 const s=await setup();s.select('bob');const key=randomUUID(),input=s.input('B 本人',s.groupB,'bob');expect((await s.post(input,s.groupB,'bob',key)).statusCode).toBe(200);s.setMembership('bob','member','left');expect((await s.get('me/music/operation-results/'+key,s.groupB,'bob')).statusCode).toBe(404);s.setMembership('bob','member','active');
 s.db.prepare('INSERT INTO music_account_epochs(group_id,user_id,epoch) VALUES(?,?,1)').run(s.groupB,'bob');expect((await s.get('me/music/operation-results/'+key,s.groupB,'bob')).statusCode).toBe(410);expect((await s.post(input,s.groupB,'bob',key)).statusCode).toBe(410);s.db.prepare('UPDATE music_account_epochs SET epoch=0 WHERE group_id=? AND user_id=?').run(s.groupB,'bob');
 s.db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'profile_retirement',0,?)").run(s.groupB,JSON.stringify({profileId:input.profileId}));expect((await s.get('me/music/operation-results/'+key,s.groupB,'bob')).statusCode).toBe(410);s.db.prepare("DELETE FROM music_documents WHERE group_id=? AND kind='profile_retirement'").run(s.groupB);s.db.prepare('UPDATE music_profiles SET user_id=NULL WHERE group_id=? AND id=?').run(s.groupB,input.profileId);expect((await s.get('me/music/operation-results/'+key,s.groupB,'bob')).statusCode).toBe(410);
});
it('erases only this group author, its copies and last-post metadata without modifying another source map',async()=>{
 const s=await setup();s.select();const input=s.input(),created=await s.post(input),id=created.json().id,before=snapshot(s.db,groupA),maps=s.db.prepare('SELECT * FROM migration_map').all();s.db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'shouts',0,?)").run(s.groupB,JSON.stringify({id,qq:input.profileId,text:'B private'}));
 s.db.prepare("UPDATE music_profiles SET user_id=NULL,erased_at='unit-erased' WHERE group_id=? AND id=?").run(s.groupB,input.profileId);expect(s.db.prepare('SELECT * FROM music_shouts WHERE group_id=?').all(s.groupB)).toEqual([]);expect(s.db.prepare('SELECT * FROM music_shout_authors WHERE group_id=?').all(s.groupB)).toEqual([]);expect(s.db.prepare("SELECT * FROM music_documents WHERE group_id=? AND kind='shouts'").all(s.groupB)).toEqual([]);expect(snapshot(s.db,groupA)).toEqual(before);expect(s.db.prepare('SELECT * FROM migration_map').all()).toEqual(maps);
 s.db.prepare("UPDATE music_profiles SET user_id=NULL,erased_at='unit-erased' WHERE group_id=? AND user_id='bob'").run(groupA);expect(s.db.prepare("SELECT status FROM migration_map WHERE source='music' AND entity_type='shouts' AND source_id='0'").get()).toEqual({status:'erased'});expect(s.db.prepare("SELECT * FROM music_shouts WHERE group_id=? AND id='shout-orphan'").get(groupA)).toBeDefined();expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
