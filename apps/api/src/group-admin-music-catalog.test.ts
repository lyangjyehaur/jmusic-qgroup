import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requirePublicMusicCatalogGroup,changeGroupMemberships,musicCreatedIds,type DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {adminCatalogFixture,catalogProfiles} from '../testsupport/admin-catalog-fixture';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {createSecurity,accountScope,hash} from './security';
import {createAdminSecurity} from './admin-security';
import {groupAuthorityScope} from './group-security';
import {registerHttpResponseValidation} from './http-responses';
import {registerGroupAdminMusicCatalog,adminGroupMusicCatalog} from './group-admin-music-catalog';
import {registerAdminMusicCatalog,adminMusicCatalog} from './admin-music-catalog';
import {groupMusicCreatedIds} from './group-music-catalog-data';
import {groupMusicEntryNames,lockedGroupMusicEntries,lockGroupMusicEntry} from './group-music-entry-documents';
import {getGroupProfile,saveGroupProfile} from './group-music-repository';

const groupA='g_'+'a'.repeat(32),origin='https://admin-catalog.invalid',time=new Date('2026-12-06T08:00:00Z'),cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const snapshot=(db:DB,g:string)=>groupOwnedTables.map(t=>db.prepare('SELECT * FROM '+t+' WHERE group_id=?').all(g));
async function setup(){
 const db=openDatabase(':memory:'),old=openDatabase(':memory:');for(const d of [db,old]){fixture(d);adminCatalogFixture(d);d.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'unit')").run();d.prepare("INSERT INTO migration_map VALUES('music','entry','source-0','sub-0','','','preserved')").run();d.prepare("INSERT INTO migration_map VALUES('music','entry','source-1','sub-1','','','preserved')").run();}
 migrateGroupIsolation(db,{sourceId:'unit-catalog',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time);changeGroupMemberships(db,requireGroupMember(db,b.id,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:0}]},time);
 const app=Fastify(),oldApp=Fastify(),security=createSecurity(db,origin,()=>time,'unit'),oldSecurity=createSecurity(old,origin,()=>time,'unit'),oldAdmin=createAdminSecurity(old,oldSecurity,origin,()=>time);
 for(const a of [app,oldApp]){await a.register(cookie);registerHttpResponseValidation(a);a.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});}
 registerGroupAdminMusicCatalog(app,db,security,()=>time);registerAdminMusicCatalog(oldApp,old,oldAdmin,()=>time);await app.ready();await oldApp.ready();cleanup.push(async()=>{await app.close();await oldApp.close();db.close();old.close();});
 const headers=(id='alice')=>({cookie:'kanban_session=fixture-'+id,'x-account-scope':accountScope(id)}),device=(id='alice')=>({kind:'member' as const,id,nickname:id,tokenHash:hash('fixture-'+id),scope:accountScope(id)});
 const writeHeaders=(g=b.id,id='alice')=>({...headers(id),origin,'x-csrf-token':security.csrf(device(id)),'x-group-scope':groupAuthorityScope(device(id).scope,requireGroupMember(db,g,id))});
 const get=(path='admin/music-entries',g=b.id,id='alice')=>app.inject({url:'/api/v2/groups/'+g+'/'+path,headers:headers(id)});
 const send=(input:object,g=b.id,id='alice',key=randomUUID(),patch:object={})=>app.inject({method:'POST',url:'/api/v2/groups/'+g+'/admin/music-entries',headers:{...writeHeaders(g,id),'idempotency-key':key,...patch},payload:input});
 const command=async(command:string,patch:object={},g=b.id)=>({command,revision:(await get('admin/music-entries',g)).json().revision,confirm:true,...patch});
 const create=async(name='B 詞條',g=b.id)=>{const response=await send(await command('create',{name,kind:'sub',category:'歌手'},g),g);expect(response.statusCode,response.body).toBe(200);return response.json().id as string;};
 const select=(id:string,selections:{entryId:string;level:number}[],g=b.id)=>{const context=requireGroupMember(db,g,id),profile=getGroupProfile(db,context);return saveGroupProfile(db,context,{profileId:profile?.id??null,musicEpoch:0,revision:profile?.revision??0,selections},time);};
 const role=(id:string,role:'admin'|'member',status:'active'|'left',g=b.id)=>{const row=db.prepare('SELECT revision FROM group_memberships WHERE group_id=? AND user_id=?').get(g,id) as {revision:number};changeGroupMemberships(db,requireGroupMember(db,g,'alice'),{members:[{userId:id,role,status,revision:row.revision}]},time);};
 return {db,old,app,oldApp,groupB:b.id,headers,writeHeaders,get,send,command,create,select,role,oldSecurity};
}
it('preserves the source catalog metadata, categories and affected creation counts without exposing private fields',async()=>{
 const s=await setup(),{revision:_a,...a}=adminGroupMusicCatalog(s.db,requireGroupMember(s.db,groupA,'alice'),time),{revision:_b,...b}=adminMusicCatalog(s.old,time);expect(a).toEqual(b);expect(a.entries.find(e=>e.id==='sub-0')).toMatchObject({creationCount:3,count:3});expect(JSON.stringify(a)).not.toMatch(/pin_hash|private|10002|user_id|created_by/);expect((await s.get()).json().entries).toEqual([]);expect((await s.get()).headers['cache-control']).toBe('no-store');
 for(const query of ['?qq=10002','?revision=1'])expect((await s.get('admin/music-entries'+query)).statusCode).toBe(400);
});
it.each(['merge','delete'] as const)('preserves original %s effects, familiarity order, creation lists and source map transitions',async command=>{
 const s=await setup(),before=snapshot(s.db,s.groupB),body=await s.command(command,{id:'sub-0',...(command==='merge'?{toId:'sub-1'}:{})},groupA),source=adminMusicCatalog(s.old,time),oldDevice={kind:'member' as const,id:'alice',nickname:'小青',tokenHash:hash('fixture-alice'),scope:accountScope('alice')},csrf=s.oldSecurity.csrf(oldDevice);
 const old=await s.oldApp.inject({method:'POST',url:'/api/v2/admin/music-entries',headers:{...s.headers(),origin,'x-csrf-token':csrf,'x-admin-csrf':hash('qgroup-v2-admin:'+csrf+':1'),'idempotency-key':randomUUID()},payload:{...body,revision:source.revision}}),next=await s.send(body,groupA);expect(next.statusCode,next.body).toBe(200);expect(next.json()).toEqual(old.json());expect(next.json().affectedProfiles).toBe(3);
 for(const id of Object.values(catalogProfiles)){expect(s.db.prepare('SELECT entry_id,level,position FROM music_selections WHERE group_id=? AND profile_id=? ORDER BY position').all(groupA,id)).toEqual(s.old.prepare('SELECT entry_id,level,position FROM music_selections WHERE profile_id=? ORDER BY position').all(id));expect(groupMusicCreatedIds(s.db,requireGroupMember(s.db,groupA,'alice'),id)).toEqual(musicCreatedIds(s.old,id));expect(s.db.prepare('SELECT revision FROM music_profiles WHERE group_id=? AND id=?').get(groupA,id)).toEqual(s.old.prepare('SELECT revision FROM music_profiles WHERE id=?').get(id));}
 const {revision:_a,...a}=(await s.get('admin/music-entries',groupA)).json(),{revision:_b,...b}=adminMusicCatalog(s.old,time);expect(a).toEqual(b);expect(s.db.prepare('SELECT * FROM migration_map').all()).toEqual(s.old.prepare('SELECT * FROM migration_map').all());expect(snapshot(s.db,s.groupB)).toEqual(before);expect(()=>s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'sub-0','reused source','sub')").run(s.groupB)).toThrow('Group ownership');expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('creates and corrects independently without an administrator profile or member quota, retaining source names and ownership',async()=>{
 const s=await setup(),before=snapshot(s.db,groupA),maps=s.db.prepare('SELECT * FROM migration_map').all(),ids=[];for(let i=0;i<4;i++)ids.push(await s.create(i===0?'YOASOBI':'B '+i));
 expect(s.db.prepare('SELECT * FROM music_profiles WHERE group_id=?').all(s.groupB)).toEqual([]);const id=ids[0]!,base={zhHant:'夜遊樂團',zhHans:'',english:'Night Music',reading:'よあそび',romaji:'YOASOBI',aliases:['NightBand']};
 expect((await s.send(await s.command('update',{id,name:'B 夜遊',kind:'main',category:'领域',names:base}))).statusCode).toBe(200);const first=(await s.get()).json().entries.find((e:{id:string})=>e.id===id);expect(first.names).toMatchObject(base);expect(first.aliases).toContain('YOASOBI');
 expect((await s.send(await s.command('update',{id,name:'B 修正',kind:'main',category:'领域'}))).statusCode).toBe(200);const entry=(await s.get()).json().entries.find((e:{id:string})=>e.id===id);expect(entry.names.english).toBe('Night Music');expect(entry.aliases).toContain('B 夜遊');expect(s.db.prepare('SELECT created_by FROM music_entry_details WHERE group_id=? AND entry_id=?').get(s.groupB,id)).toEqual({created_by:'admin'});
 expect(snapshot(s.db,groupA)).toEqual(before);expect(s.db.prepare('SELECT * FROM migration_map').all()).toEqual(maps);
});
it('merges only this group profiles and creator locks, then retains the original result after target deletion',async()=>{
 const s=await setup(),before=snapshot(s.db,groupA),source=await s.create('B source'),target=await s.create('B target'),alice=s.select('alice',[{entryId:source,level:1},{entryId:target,level:4}]),bob=s.select('bob',[{entryId:target,level:2},{entryId:source,level:3}]);
 s.db.prepare('UPDATE music_entry_details SET created_by=? WHERE group_id=? AND entry_id=?').run(alice.id,s.groupB,source);s.db.prepare('UPDATE music_entry_details SET created_by=? WHERE group_id=? AND entry_id=?').run(alice.id,s.groupB,target);lockGroupMusicEntry(s.db,requireGroupMember(s.db,s.groupB,'alice'),source);
 const body=await s.command('merge',{id:source,toId:target}),key=randomUUID(),merged=await s.send(body,s.groupB,'alice',key);expect(merged.statusCode,merged.body).toBe(200);expect(merged.json()).toMatchObject({affectedProfiles:2,targetId:target});
 expect(s.db.prepare('SELECT entry_id,level,position FROM music_selections WHERE group_id=? AND profile_id=?').all(s.groupB,alice.id)).toEqual([{entry_id:target,level:1,position:0}]);expect(s.db.prepare('SELECT entry_id,level,position FROM music_selections WHERE group_id=? AND profile_id=?').all(s.groupB,bob.id)).toEqual([{entry_id:target,level:2,position:0}]);expect(lockedGroupMusicEntries(s.db,requireGroupMember(s.db,s.groupB,'alice')).has(target)).toBe(true);
 expect((await s.send(await s.command('delete',{id:target}))).statusCode).toBe(200);expect((await s.send(body,s.groupB,'alice',key)).json()).toEqual(merged.json());expect((await s.get('admin/music-entry-operation-results/'+key)).json()).toEqual({state:'completed',result:merged.json()});expect((await s.get('admin/music-entry-operation-results/'+key,groupA)).json()).toEqual({state:'not_found'});expect(groupMusicEntryNames(s.db,requireGroupMember(s.db,s.groupB,'alice')).size).toBe(0);expect(snapshot(s.db,groupA)).toEqual(before);
});
it('inherits target protection only from selecting members who are not its creator',async()=>{
 for(const owner of ['alice','bob']){const s=await setup(),source=await s.create('source'),target=await s.create('target'),alice=s.select('alice',[{entryId:source,level:3}]);if(owner==='bob')s.select('bob',[{entryId:source,level:3}]);s.db.prepare('UPDATE music_entry_details SET created_by=? WHERE group_id=? AND entry_id=?').run(alice.id,s.groupB,target);
  expect((await s.send(await s.command('merge',{id:source,toId:target}))).statusCode).toBe(200);s.db.prepare('DELETE FROM music_selections WHERE group_id=?').run(s.groupB);expect(lockedGroupMusicEntries(s.db,requireGroupMember(s.db,s.groupB,'alice')).has(target)).toBe(owner==='bob');
 }
});
it('keeps target translations and all aliases, and rolls back over-limit merges without losing selections',async()=>{
 const s=await setup(),source=await s.create('source'),target=await s.create('target'),base={zhHant:'',zhHans:'',english:'',reading:'',romaji:'',aliases:[] as string[]};
 for(const [id,name,prefix] of [[source,'source','s'],[target,'target','t']] as const)expect((await s.send(await s.command('update',{id,name,kind:'sub',category:'歌手',names:{...base,english:prefix+' music',aliases:Array.from({length:32},(_,i)=>prefix+i)}}))).statusCode).toBe(200);
 s.select('alice',[{entryId:source,level:3}]);const before=snapshot(s.db,s.groupB);const failed=await s.send(await s.command('merge',{id:source,toId:target}));expect(failed.statusCode,failed.body).toBe(400);expect(failed.json().code).toBe('ENTRY_ALIAS_LIMIT');expect(snapshot(s.db,s.groupB)).toEqual(before);
 expect((await s.send(await s.command('update',{id:source,name:'source',kind:'sub',category:'歌手',names:{...base,english:'Source Music'}}))).statusCode).toBe(200);expect((await s.send(await s.command('update',{id:target,name:'target',kind:'sub',category:'歌手',names:{...base,english:'Target Music'}}))).statusCode).toBe(200);expect((await s.send(await s.command('merge',{id:source,toId:target}))).statusCode).toBe(200);const entry=(await s.get()).json().entries[0];expect(entry.names.english).toBe('Target Music');expect(entry.names.aliases).toContain('Source Music');
});
it('invalidates same-group changes but accepts a review after another group changes',async()=>{
 const s=await setup(),id=await s.create('B'),stale=await s.command('update',{id,name:'B corrected',kind:'sub',category:'歌手'});s.select('bob',[{entryId:id,level:3}]);expect((await s.send(stale)).json().code).toBe('CATALOG_CHANGED');
 const fresh=await s.command('update',{id,name:'B corrected',kind:'sub',category:'歌手'});expect((await s.send(await s.command('update',{id:'sub-0',name:'A corrected',kind:'sub',category:'歌手'},groupA),groupA)).statusCode).toBe(200);expect((await s.send(fresh)).statusCode).toBe(200);
});
it('does not use another group role, global administrator or public authority for catalog management and recovery',async()=>{
 const s=await setup(),body=await s.command('create',{name:'B',kind:'sub',category:'歌手'}),key=randomUUID();expect((await s.send(body,s.groupB,'bob')).statusCode).toBe(403);expect(()=>adminGroupMusicCatalog(s.db,requirePublicMusicCatalogGroup(s.db,groupA),time)).toThrow();expect((await s.send(body,s.groupB,'alice',key)).statusCode).toBe(200);
 for(const patch of [{origin:'https://evil.invalid'},{'x-csrf-token':'bad'},{'x-account-scope':'bad'},{'x-group-scope':s.writeHeaders(groupA)['x-group-scope']}])expect((await s.send(body,s.groupB,'alice',key,patch)).statusCode).toBeGreaterThanOrEqual(400);
 s.role('alice','member','active');expect((await s.get()).statusCode).toBe(403);expect((await s.get('admin/music-entry-operation-results/'+key)).statusCode).toBe(403);expect((await s.send(body,s.groupB,'alice',key)).statusCode).toBe(403);expect(s.db.prepare("SELECT is_admin FROM user_admin_roles WHERE user_id='alice'").get()).toEqual({is_admin:1});
});
it('refuses wrong-group resource IDs, aliases and request reuse before modifying either group',async()=>{
 const s=await setup(),id=await s.create('B'),before=snapshot(s.db,groupA);for(const [command,patch] of [['merge',{id,toId:'sub-0'}],['merge',{id:'sub-0',toId:id}],['delete',{id:'sub-0'}],['update',{id:'sub-0',name:'changed',kind:'sub',category:'歌手'}]])expect((await s.send(await s.command(command as string,patch as object))).statusCode).toBe(404);
 const body=await s.command('update',{id,name:'B corrected',kind:'sub',category:'歌手'}),key=randomUUID();expect((await s.send(body,s.groupB,'alice',key)).statusCode).toBe(200);expect((await s.send({...body,name:'other'},s.groupB,'alice',key)).statusCode).toBe(409);expect(snapshot(s.db,groupA)).toEqual(before);
});
it('retains root group ownership after deletion and rolls it back with failed catalog transactions',async()=>{
 const s=await setup(),source=await s.create('source'),target=await s.create('target');s.select('alice',[{entryId:source,level:3}]);const ready=snapshot(s.db,s.groupB),key=randomUUID(),owners=s.db.prepare('SELECT * FROM group_resource_ownership ORDER BY table_name,resource_id').all();
 s.db.exec("CREATE TRIGGER fail_catalog_operation BEFORE INSERT ON group_catalog_operations BEGIN SELECT RAISE(ABORT,'unit'); END");expect((await s.send(await s.command('merge',{id:source,toId:target}),s.groupB,'alice',key)).statusCode).toBe(500);expect(snapshot(s.db,s.groupB)).toEqual(ready);expect(s.db.prepare('SELECT * FROM group_resource_ownership ORDER BY table_name,resource_id').all()).toEqual(owners);expect(s.db.prepare('SELECT * FROM group_request_results WHERE request_key=?').get(key)).toBeUndefined();s.db.exec('DROP TRIGGER fail_catalog_operation');expect((await s.send(await s.command('delete',{id:source}))).statusCode).toBe(200);
 expect(()=>s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,?,'forged','sub')").run(groupA,source)).toThrow('Group ownership');expect(()=>s.db.prepare('UPDATE music_entries SET id=? WHERE group_id=? AND id=?').run('new-id',s.groupB,target)).toThrow('Resource identity');expect(()=>s.db.prepare("DELETE FROM group_resource_ownership WHERE table_name='music_entries' AND resource_id=?").run(source)).toThrow();expect(()=>s.db.prepare("INSERT OR REPLACE INTO group_resource_ownership VALUES('music_entries',?,?)").run(source,groupA)).toThrow();expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
