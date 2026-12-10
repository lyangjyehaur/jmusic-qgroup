import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it,vi} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requirePublicMusicCatalogGroup,requireActivityGrantGroup,requirePublicActivityGroup,updateGroupPolicy,withGroupTransaction,type DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {adminCatalogFixture} from '../testsupport/admin-catalog-fixture';
import {createSecurity,accountScope,hash} from './security';
import {groupAuthorityScope} from './group-security';
import {registerHttpResponseValidation} from './http-responses';
import {registerGroupMusicCatalog} from './group-music-catalog';
import {groupMusicCatalog,myGroupMusicEntries,groupMusicEntryMembers} from './group-music-catalog-data';
import {registerMusicCatalog,musicCatalog,myMusicEntries} from './music-catalog';
import {registerGroupMusicFields} from './group-music-fields';
import {registerGroupBusiness} from './group-business';
import {getGroupProfile,saveGroupProfile} from './group-music-repository';
import {getGroupActivity} from './group-activities-repository';
import {lockedGroupMusicEntries} from './group-music-entry-documents';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
const groupA='g_'+'a'.repeat(32),origin='https://catalog.invalid',time=new Date('2026-12-06T08:00:00Z');
const cleanups:(()=>Promise<void>)[]=[];afterEach(async()=>{for(const close of cleanups.splice(0).reverse())await close();});
const snapshot=(db:DB,g:string)=>groupOwnedTables.map(t=>db.prepare('SELECT * FROM '+t+' WHERE group_id=?').all(g));
async function setup(){
 const db=openDatabase(':memory:'),old=openDatabase(':memory:');for(const d of [db,old]){fixture(d);adminCatalogFixture(d);d.prepare('INSERT INTO user_admin_roles VALUES(?,1,1,?)').run('alice',time.toISOString());}
 migrateGroupIsolation(db,{sourceId:'catalog',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);const b=provisionGroup(db,{name:'B',adminUserIds:['alice','bob']},'offline:unit',time);
 const app=Fastify(),oldApp=Fastify(),security=createSecurity(db,origin,()=>time,'unit'),oldSecurity=createSecurity(old,origin,()=>time,'unit');
 for(const a of [app,oldApp]){await a.register(cookie);registerHttpResponseValidation(a);a.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});}
 registerGroupMusicCatalog(app,db,security,()=>time);registerGroupMusicFields(app,db,security,()=>time);registerGroupBusiness(app,db,security,()=>time);registerMusicCatalog(oldApp,old,oldSecurity,()=>time);await app.ready();await oldApp.ready();cleanups.push(async()=>{await app.close();await oldApp.close();db.close();old.close();});
 const headers=(id='alice')=>({cookie:'kanban_session=fixture-'+id,'x-account-scope':accountScope(id)});
 const writeHeaders=(g=b.id,id='alice')=>{const user={kind:'member' as const,id,nickname:id,tokenHash:hash('fixture-'+id),scope:accountScope(id)};return {...headers(id),origin,'x-csrf-token':security.csrf(user),'x-group-scope':groupAuthorityScope(user.scope,requireGroupMember(db,g,id))};};
 const get=(path='me/music/entries',g=b.id,id='alice')=>app.inject({url:'/api/v2/groups/'+g+'/'+path,headers:headers(id)});
 const send=(input:object,g=b.id,id='alice',key=randomUUID())=>app.inject({method:'POST',url:'/api/v2/groups/'+g+'/me/music/entries',headers:{...writeHeaders(g,id),'idempotency-key':key},payload:input});
 const create=async(name='B 自建',kind:'main'|'sub'='sub',g=b.id,id='alice',key=randomUUID())=>{const mine=(await get('me/music/entries',g,id)).json();return send({command:'create',profileId:mine.profileId,musicEpoch:mine.musicEpoch,name,kind,category:'乐队',confirm:true},g,id,key);};
 const edit=async(id:string,patch:object={},command='update',g=b.id,user='alice',key=randomUUID())=>{const mine=(await get('me/music/entries',g,user)).json(),entry=mine.entries.find((e:{id:string})=>e.id===id);return send({command,profileId:mine.profileId,musicEpoch:mine.musicEpoch,id,revision:entry?.revision,...(command==='update'?{name:entry.name,kind:entry.kind,category:entry.category}:{}),...patch,confirm:true},g,user,key);};
 const select=(id:string,selections:{entryId:string;level:number}[])=>{const context=requireGroupMember(db,b.id,id),profile=getGroupProfile(db,context);return saveGroupProfile(db,context,{profileId:profile?.id??null,musicEpoch:0,revision:profile?.revision??0,selections},time);};
 return {db,old,app,oldApp,groupB:b.id,headers,writeHeaders,get,send,create,edit,select};
}
it('preserves source catalog projections, creator labels, quotas and selected-member ordering',async()=>{
 const s=await setup(),context=requireGroupMember(s.db,groupA,'alice');expect(groupMusicCatalog(s.db,context,time)).toEqual(musicCatalog(s.old,time));expect(myGroupMusicEntries(s.db,context)).toEqual(myMusicEntries(s.old,'alice'));
 for(const id of ['sub-0','main-0']){const before=await s.oldApp.inject({url:'/api/v2/music/entries/'+id+'/members',headers:s.headers()});expect(groupMusicEntryMembers(s.db,context,id)).toEqual(before.json());}
 const before=snapshot(s.db,groupA);expect((await s.get('music/catalog',s.groupB)).json().stats.members).toBe(0);expect(snapshot(s.db,groupA)).toEqual(before);
});
it('preserves the original public creator labels while exposing only catalog fields from the named group',async()=>{
 const s=await setup(),memberCatalog=groupMusicCatalog(s.db,requireGroupMember(s.db,groupA,'alice'),time),before=snapshot(s.db,groupA);
 expect(memberCatalog.entries.some(entry=>entry.creatorName!=='')).toBe(true);
 const reads=vi.spyOn(s.db,'prepare');
 try{
  const publicCatalog=groupMusicCatalog(s.db,requirePublicMusicCatalogGroup(s.db,groupA),time);
  expect(publicCatalog).toEqual(musicCatalog(s.old,time));
  expect(reads.mock.calls.some(([sql])=>/SELECT l\.fields_json\s*(?:,|FROM)/.test(sql))).toBe(false);
 }finally{reads.mockRestore();}
 const response=await s.app.inject({url:'/api/v2/groups/'+groupA+'/music/catalog'});expect(response.statusCode).toBe(200);expect(response.json()).toEqual(musicCatalog(s.old,time));
 for(const entry of response.json().entries){
  expect(Object.keys(entry).every(key=>['aliases','category','count','createdAt','creatorName','id','kind','name','names','translations'].includes(key))).toBe(true);
  expect(entry).toHaveProperty('creatorName');
 }
 const created=await s.create('B 私有詞條');expect(created.statusCode).toBe(200);
 expect((await s.app.inject({url:'/api/v2/groups/'+groupA+'/music/catalog'})).json()).toEqual(response.json());
 expect((await s.app.inject({url:'/api/v2/groups/'+s.groupB+'/music/catalog'})).statusCode).toBe(404);
 expect(snapshot(s.db,groupA)).toEqual(before);
});
it.each([true,null,'١_٨٠٠_٠٠٠_٠٠٠',{value:1800000000}])('preserves legacy timestamp aggregation with scalar projection: %j',async value=>{
 const s=await setup(),row=s.old.prepare('SELECT profile_id,fields_json FROM music_legacy_profiles ORDER BY rowid LIMIT 1').get() as {profile_id:string;fields_json:string};
 const raw=JSON.stringify({...JSON.parse(row.fields_json),createdAt:value});
 for(const db of [s.old,s.db])db.prepare('UPDATE music_legacy_profiles SET fields_json=? WHERE profile_id=?').run(raw,row.profile_id);
 expect(groupMusicCatalog(s.db,requirePublicMusicCatalogGroup(s.db,groupA),time).stats).toEqual(musicCatalog(s.old,time).stats);
});
it('creates a blank group profile once, leaves selection drafts empty and recovers original create and update results',async()=>{
 const s=await setup(),before=snapshot(s.db,groupA),key=randomUUID(),input={command:'create',profileId:null,musicEpoch:0,name:'YOASOBI',kind:'sub',category:'乐队',confirm:true};
 const created=await s.send(input,s.groupB,'alice',key);expect(created.statusCode,created.body).toBe(200);const id=created.json().id;expect((await s.send(input,s.groupB,'alice',key)).json()).toEqual(created.json());
 const mine=(await s.get()).json();expect(mine.entries[0]).toMatchObject({id,name:'YOASOBI',creatorName:'小青',count:0});expect((await s.get('me/music')).json()).toMatchObject({id:mine.profileId,revision:0,selections:[]});
 expect((await s.get('me/music/operation-results/'+key)).json()).toEqual({state:'completed',operation:'entries',result:created.json()});
 const updateKey=randomUUID(),updated=await s.edit(id,{name:'B 後續名字'},'update',s.groupB,'alice',updateKey);expect(updated.statusCode,updated.body).toBe(200);expect((await s.get('me/music/operation-results/'+updateKey)).json().result).toEqual(updated.json());
 expect((await s.send(input,s.groupB,'alice',key)).json()).toEqual(created.json());expect((await s.get()).json().entries[0].name).toBe('B 後續名字');expect(snapshot(s.db,groupA)).toEqual(before);expect((await s.send({...input,name:'不同內容'},s.groupB,'alice',key)).json().code).toBe('REQUEST_CONFLICT');
});
it('enforces group quotas and source-compatible type edits while freeing only local deleted slots',async()=>{
 const s=await setup(),before=snapshot(s.db,groupA);for(let n=0;n<2;n++)expect((await s.create('B 領域 '+n,'main')).statusCode).toBe(200);expect((await s.create('B 超額','main')).json().code).toBe('ENTRY_LIMIT');
 for(let n=0;n<8;n++)expect((await s.create('B 細分 '+n)).statusCode).toBe(200);expect((await s.create('B 超額')).json().code).toBe('ENTRY_LIMIT');const mine=(await s.get()).json(),sub=mine.entries.find((e:{kind:string})=>e.kind==='sub'),main=mine.entries.find((e:{kind:string})=>e.kind==='main');
 expect((await s.edit(sub.id,{kind:'main'})).statusCode).toBe(200);expect((await s.get()).json().createdCounts).toEqual({main:3,sub:7});expect((await s.edit(main.id,{},'delete')).statusCode).toBe(200);expect((await s.create('B 補細分')).statusCode).toBe(200);expect((await s.get()).json().createdCounts).toEqual({main:2,sub:8});expect(snapshot(s.db,groupA)).toEqual(before);
});
it('retains anonymous locks after another member withdraws and permits committed replay after locking',async()=>{
 const s=await setup(),created=await s.create(),id=created.json().id,mine=(await s.get()).json(),key=randomUUID(),input={command:'update',profileId:mine.profileId,musicEpoch:0,id,revision:mine.entries[0].revision,name:'B 已保存',kind:'sub',category:'乐队',confirm:true};
 s.select('alice',[{entryId:id,level:4}]);expect((await s.get()).json().entries[0].creatorLocked).toBe(false);expect((await s.edit(id,{},'delete')).json().code).toBe('ENTRY_SELECTED');
 const saved=await s.send(input,s.groupB,'alice',key);expect(saved.statusCode,saved.body).toBe(200);s.select('bob',[{entryId:id,level:3}]);expect((await s.send(input,s.groupB,'alice',key)).json()).toEqual(saved.json());
 s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'b-spare','B 另一詞條','sub')").run(s.groupB);s.select('bob',[{entryId:'b-spare',level:3}]);s.select('alice',[{entryId:'b-spare',level:3}]);
 expect((await s.get()).json().entries[0]).toMatchObject({count:0,creatorLocked:true});expect((await s.edit(id,{name:'B 不可修改'})).json().code).toBe('ENTRY_CREATOR_LOCKED');expect((await s.edit(id,{},'delete')).json().code).toBe('ENTRY_CREATOR_LOCKED');
 const lock=s.db.prepare("SELECT payload_json FROM music_documents WHERE group_id=? AND kind='entry_lock'").all(s.groupB) as {payload_json:string}[];expect(lock.map(row=>JSON.parse(row.payload_json))).toEqual([{entryId:id}]);
});
it('normalizes names and aliases in this group without importing another group collisions',async()=>{
 const s=await setup(),a=(await s.create('Straße')).json().id;expect((await s.create('ＳＴＲＡＳＳＥ')).json().code).toBe('ENTRY_EXISTS');s.db.prepare('UPDATE music_entry_details SET aliases_json=? WHERE group_id=? AND entry_id=?').run('["Ａ　Ｂ"]',s.groupB,a);expect((await s.create('a b')).json().code).toBe('ENTRY_EXISTS');expect((await s.create('YOASOBI')).statusCode).toBe(200);
 for(const name of ['', '🟢'.repeat(25),'bad\u0000name'])expect((await s.create(name)).statusCode).toBe(400);
});
it('rolls back blank profiles, terms, locks and metadata when required result persistence fails',async()=>{
 const s=await setup(),before=snapshot(s.db,s.groupB);s.db.exec("CREATE TRIGGER fail_group_catalog_receipt BEFORE INSERT ON group_request_results BEGIN SELECT RAISE(ABORT,'synthetic'); END");expect((await s.create()).statusCode).toBe(500);expect(snapshot(s.db,s.groupB)).toEqual(before);s.db.exec('DROP TRIGGER fail_group_catalog_receipt');
 const created=await s.create(),id=created.json().id,beforeSelections=snapshot(s.db,s.groupB);s.db.exec("CREATE TRIGGER fail_group_catalog_operation BEFORE INSERT ON group_music_operations BEGIN SELECT RAISE(ABORT,'synthetic'); END");expect((await s.edit(id,{name:'B 回滾'})).statusCode).toBe(500);expect(snapshot(s.db,s.groupB)).toEqual(beforeSelections);s.db.exec('DROP TRIGGER fail_group_catalog_operation');expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('rejects foreign entry IDs and stale account/group scopes and does not grant member access to public catalog readers',async()=>{
 const s=await setup(),created=await s.create(),mine=(await s.get()).json(),base='/api/v2/groups/'+s.groupB;
 expect((await s.send({command:'delete',profileId:mine.profileId,musicEpoch:0,id:'sub-0',revision:'a'.repeat(64),confirm:true})).statusCode).toBe(404);
 const data={command:'create',profileId:mine.profileId,musicEpoch:0,name:'B 驗證',kind:'sub',category:'歌手',confirm:true};for(const [override,status] of [[{cookie:''},401],[{'x-account-scope':'wrong'},409],[{origin:'https://evil.invalid'},403],[{'x-csrf-token':'wrong'},403],[{'x-group-scope':s.writeHeaders(groupA)['x-group-scope']},409]] as const)expect((await s.app.inject({method:'POST',url:base+'/me/music/entries',headers:{...s.writeHeaders(),'idempotency-key':randomUUID(),...override},payload:data})).statusCode).toBe(status);
 expect((await s.app.inject({url:base+'/music/catalog'})).statusCode).toBe(404);expect((await s.app.inject({url:'/api/v2/groups/'+groupA+'/music/catalog'})).statusCode).toBe(200);const publicCatalog=requirePublicMusicCatalogGroup(s.db,groupA);expect(()=>groupMusicEntryMembers(s.db,publicCatalog,'sub-0')).toThrow();expect(()=>getGroupActivity(s.db,publicCatalog,'listen',time)).toThrow();expect(()=>groupMusicCatalog(s.db,requirePublicActivityGroup(s.db,groupA),time)).toThrow();
 const key=randomUUID(),update=await s.edit(created.json().id,{name:'B 保存'},'update',s.groupB,'alice',key);expect(update.statusCode).toBe(200);s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(s.groupB);expect((await s.get()).statusCode).toBe(404);expect((await s.get('me/music/operation-results/'+key)).statusCode).toBe(404);expect((await s.get('me/music/entries',groupA)).statusCode).toBe(200);
});
it('keeps catalog public policy independent of activities and invalidates retained public contexts',async()=>{
 const s=await setup(),context=requirePublicMusicCatalogGroup(s.db,groupA);updateGroupPolicy(s.db,requireGroupMember(s.db,groupA,'alice'),{revision:1,policy:{publicActivities:false,publicMusicCatalog:true}},time);expect(()=>withGroupTransaction(s.db,context,()=>{})).toThrow();expect((await s.app.inject({url:'/api/v2/groups/'+groupA+'/music/catalog'})).statusCode).toBe(200);
 const next=requirePublicMusicCatalogGroup(s.db,groupA);expect(()=>requirePublicActivityGroup(s.db,groupA)).toThrow();updateGroupPolicy(s.db,requireGroupMember(s.db,groupA,'alice'),{revision:2,policy:{publicMusicCatalog:false}},time);expect(()=>groupMusicCatalog(s.db,next,time)).toThrow();expect((await s.app.inject({url:'/api/v2/groups/'+groupA+'/music/catalog'})).statusCode).toBe(404);
});
it('does not recover results after profile reassignment and keeps activity grants limited to their activity',async()=>{
 const s=await setup(),key=randomUUID(),created=await s.create('B 一次建立','sub',s.groupB,'alice',key);expect(created.statusCode).toBe(200);const profile=(await s.get()).json().profileId;s.db.prepare('UPDATE music_profiles SET user_id=NULL WHERE group_id=? AND id=?').run(s.groupB,profile);expect((await s.get('me/music/operation-results/'+key)).statusCode).toBe(410);
 s.db.prepare("INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,'invite','bob',?)").run(groupA,time.toISOString());const guest=requireActivityGrantGroup(s.db,groupA,'invite','bob');expect(()=>myGroupMusicEntries(s.db,guest)).toThrow();expect(()=>groupMusicCatalog(s.db,guest,time)).toThrow();expect(()=>groupMusicEntryMembers(s.db,guest,'sub-0')).toThrow();
});
it('preserves immutable root IDs and keeps another group selection history out of local creator locks',async()=>{
 const s=await setup(),before=snapshot(s.db,groupA);expect(()=>s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'sub-0','B 相同識別','sub')").run(s.groupB)).toThrow('Group ownership is immutable');
 s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'b-independent','YOASOBI','sub')").run(s.groupB);const context=requireGroupMember(s.db,s.groupB,'alice');expect(lockedGroupMusicEntries(s.db,context).size).toBe(0);expect((await s.get('music/catalog')).json().entries).toMatchObject([{id:'b-independent',count:0,name:'YOASOBI'}]);expect(snapshot(s.db,groupA)).toEqual(before);
});
it('retains creator locks proven by same-group audit after the selecting member has already withdrawn',async()=>{
 const s=await setup(),id=(await s.create()).json().id,beforeA=snapshot(s.db,groupA);s.db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'b-spare','B 歷史核對','sub')").run(s.groupB);
 const bob=s.select('bob',[{entryId:'b-spare',level:4}]);s.db.prepare('INSERT INTO music_profile_audit(group_id,profile_id,revision,actor_id,before_json,after_json,created_at) VALUES(?,?,?,?,?,?,?)').run(s.groupB,bob.id,100,'bob',JSON.stringify({selections:[{entryId:id,level:3}]}),JSON.stringify({selections:[{entryId:'b-spare',level:4}]}),time.toISOString());
 const context=requireGroupMember(s.db,s.groupB,'alice'),changes=s.db.prepare('SELECT total_changes() n').get();expect(lockedGroupMusicEntries(s.db,context).has(id)).toBe(true);expect(s.db.prepare('SELECT total_changes() n').get()).toEqual(changes);expect((await s.edit(id,{name:'B 歷史禁止'})).json().code).toBe('ENTRY_CREATOR_LOCKED');expect(snapshot(s.db,groupA)).toEqual(beforeA);
});
