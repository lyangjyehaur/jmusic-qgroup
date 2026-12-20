import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,changeGroupMemberships,requireGroupMember} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {adminCatalogFixture,catalogProfiles} from '../testsupport/admin-catalog-fixture';
import {createSecurity,accountScope,hash} from './security';
import {groupErasureJournal,sealGroupErasureIntent,type GroupMusicIntent} from './group-erasure-journal';
import {createGroupMusicPrivacy,groupErasureLineage} from './group-music-erasure';
import {createGroupPairedBackups} from './paired-backups';
import {exportMusic} from './music-export';
import {exportGroupMusic} from './group-music-export';
import {registerGroupBackups} from './group-backups';
import {registerGroupAdminMusic} from './group-admin-music';
import {groupAuthorityScope} from './group-security';
import {putPaymentImage} from './payment-media';
import {registerHttpResponseValidation} from './http-responses';
const a='g_'+'a'.repeat(32),pb='m_'+'d'.repeat(32),time=new Date('2026-12-06T08:00:00.000Z'),origin='https://backups.invalid',cleanup:(()=>Promise<unknown>|void)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function setup(){
 const root=mkdtempSync(join(tmpdir(),'qgroup-group-exports-'));cleanup.push(()=>rmSync(root,{recursive:true,force:true}));const db=openDatabase(join(root,'state.sqlite3')),old=openDatabase(':memory:');fixture(db);fixture(old);adminCatalogFixture(db);adminCatalogFixture(old);db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'unit')").run();
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);const journal=groupErasureJournal(db),backups=createGroupPairedBackups(db,journal,()=>time)!,beforeB=backups.capture();
 const b=provisionGroup(db,{name:'B',adminUserIds:['bob']},'offline:unit',time).id;changeGroupMemberships(db,requireGroupMember(db,b,'bob'),{members:[{userId:'alice',role:'member',status:'active',revision:0}]},time);
 db.prepare("INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,'bob',0,'unit')").run(b,pb);db.prepare("INSERT INTO music_legacy_profiles VALUES(?,?,'10002','PRIVATE-B',1,'B-PIN','','{}','[]','oauth')").run(b,pb);db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'b-entry','PRIVATE-B-ENTRY','sub')").run(b);db.prepare("INSERT INTO music_selections VALUES(?,?,'b-entry',3,0)").run(b,pb);
 const app=Fastify(),security=createSecurity(db,origin,()=>time,'unit');await app.register(cookie);registerHttpResponseValidation(app);app.setErrorHandler((error,_req,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});registerGroupBackups(app,db,security,()=>time,{journal,backups});registerGroupAdminMusic(app,db,security,()=>time);await app.ready();cleanup.push(async()=>{await app.close();db.close();old.close();});
 const headers=(user='alice')=>({cookie:'kanban_session=fixture-'+user,'x-account-scope':accountScope(user)}),read=(g=a,id?:string,user='alice')=>app.inject({url:'/api/v2/groups/'+g+'/admin/music-export'+(id?'?backup='+id:''),headers:headers(user)}),list=(g=a,user='alice')=>app.inject({url:'/api/v2/groups/'+g+'/admin/backups',headers:headers(user)});
 const erase=()=>{const entry:GroupMusicIntent={version:4,kind:'group_music',lineageId:groupErasureLineage(db),groupId:a,actorRef:'account:alice',audience:'admin',command:'delete_profile',profiles:[{id:catalogProfiles.bob,userId:'bob'}],entries:[],shouts:[],authors:[],documents:[],requestId:randomUUID(),createdAt:time.toISOString(),secretHash:hash('secret'),signature:hash('erase')};const privacy=createGroupMusicPrivacy(db,journal);db.transaction(()=>privacy.submit(entry)).immediate();privacy.guard();return entry;};
 return {root,db,old,b,app,security,journal,backups,beforeB,headers,read,list,erase};
}
it('keeps the original group export exactly equivalent, limits every projection to its group and never exports credentials',async()=>{
 const s=await setup(),before=s.db.serialize(),response=await s.read(),other=await s.read(s.b,undefined,'bob');expect(response.statusCode,response.body).toBe(200);expect(response.json()).toEqual(exportMusic(s.old));expect(response.body).not.toMatch(/PRIVATE-B|B-PIN|fixture-alice|token_hash/);expect(other.statusCode,other.body).toBe(200);expect(Object.keys(other.json().members)).toEqual(['10002']);expect(Object.keys(other.json().entries)).toEqual(['b-entry']);expect(response.headers['cache-control']).toBe('no-store');expect(s.db.serialize()).toEqual(before);expect(()=>exportMusic(s.db)).toThrow('unscoped');
});
it('requires active local administrator and account scope for both lists and downloads',async()=>{
 const s=await setup();
 expect((await s.list(s.b,'alice')).statusCode).toBe(403);expect((await s.read(s.b,undefined,'alice')).statusCode).toBe(403);expect((await s.read(a,undefined,'bob')).statusCode).toBe(403);
 expect((await s.app.inject({url:'/api/v2/groups/'+a+'/admin/music-export'})).statusCode).toBe(401);expect((await s.app.inject({url:'/api/v2/groups/'+a+'/admin/music-export',headers:{...s.headers(),'x-account-scope':'wrong'}})).statusCode).toBe(409);
 changeGroupMemberships(s.db,requireGroupMember(s.db,a,'alice'),{members:[{userId:'alice',role:'member',status:'active',revision:1}]},time);expect((await s.read()).statusCode).toBe(403);expect((await s.list()).statusCode).toBe(403);
});
it('lists only snapshots containing the group and reports its projected size, preserving historical order',async()=>{
 const s=await setup(),record=s.backups.capture(),list=(await s.list(s.b,'bob')).json();expect(list.backups.map((r:{id:string})=>r.id)).toEqual([record.id]);expect((await s.read(s.b,s.beforeB.id,'bob')).statusCode).toBe(404);
 const response=await s.read(s.b,record.id,'bob');expect(list.backups[0].size).toBe(Buffer.byteLength(response.body));expect(list.backups[0].size).toBeLessThan(record.size);expect((await s.read(a,s.beforeB.id)).json()).toEqual(exportMusic(s.old));
});
it('projects current ownership and explicit cleared contacts into history without replacing historical fields',async()=>{
 const s=await setup(),record=s.backups.capture();s.db.prepare("INSERT INTO music_profile_contacts VALUES(?,?,'','legacy',1,'now')").run(a,catalogProfiles.bob);s.db.prepare("UPDATE music_profiles SET user_id=NULL WHERE group_id=? AND id=?").run(a,catalogProfiles.bob);s.db.prepare("UPDATE music_profile_fields SET name='New name' WHERE group_id=? AND profile_id=?").run(a,catalogProfiles.bob);s.db.prepare("UPDATE music_legacy_profiles SET pin_hash='new-pin' WHERE group_id=? AND profile_id=?").run(a,catalogProfiles.bob);
 const response=await s.read(a,record.id);expect(response.statusCode,response.body).toBe(200);expect(response.json().members['10002']).toMatchObject({name:'詞庫bob',boardUserId:'',contactQQ:'',pinHash:'new-pin'});
});
it('projects later deletion onto old history while preserving the live other group and original snapshot',async()=>{
 const s=await setup(),record=s.backups.capture(),path=join(s.root,'paired-backups',record.id,'state.sqlite3'),original=readFileSync(path);s.erase();const live=s.db.serialize(),response=await s.read(a,record.id);expect(response.statusCode,response.body).toBe(200);expect(response.json().members['10002']).toBeUndefined();expect((await s.read(s.b,record.id,'bob')).json().members['10002']).toBeDefined();expect(readFileSync(path)).toEqual(original);expect(s.db.serialize()).toEqual(live);
});
it('blocks export on a lost, pending or conflicting journal without modifying live data',async()=>{
 const s=await setup(),record=s.backups.capture();const entry=sealGroupErasureIntent(s.db,{version:4,kind:'group_music',lineageId:groupErasureLineage(s.db),groupId:a,actorRef:'account:alice',audience:'admin',command:'delete_profile',profiles:[{id:catalogProfiles.bob,userId:'bob'}],entries:[],shouts:[],authors:[],documents:[],requestId:randomUUID(),createdAt:time.toISOString(),secretHash:hash('secret'),signature:hash('erase')});s.journal.append(entry);const before=s.db.serialize();expect((await s.read(a,record.id)).statusCode).toBe(503);expect((await s.list()).statusCode).toBe(503);expect(s.db.serialize()).toEqual(before);createGroupMusicPrivacy(s.db,s.journal);expect((await s.read()).statusCode).toBe(200);rmSync(join(s.root,'state.erasures.jsonl'));expect((await s.read()).statusCode).toBe(503);
 writeFileSync(join(s.root,'state.erasures.jsonl'),JSON.stringify({...entry,signature:hash('changed')})+'\n');expect((await s.read(a,record.id)).statusCode).toBe(503);
});
it('rejects malformed names, extra queries and contexts from another connection',async()=>{
 const s=await setup();for(const query of ['?backup=../state.sqlite3','?unknown=yes'])expect((await s.app.inject({url:'/api/v2/groups/'+a+'/admin/music-export'+query,headers:s.headers()})).statusCode).toBe(400);
 const foreign=openDatabase(':memory:');try{expect(()=>exportGroupMusic(foreign,requireGroupMember(s.db,a,'alice'))).toThrow();}finally{foreign.close();}
});
it('requires a paired checkpoint before a new admin mutation, preserves original state and replays without another capture',async()=>{
 const s=await setup(),key=randomUUID(),before=exportGroupMusic(s.db,requireGroupMember(s.db,a,'alice')),user={kind:'member' as const,id:'alice',nickname:'小青',tokenHash:hash('fixture-alice'),scope:accountScope('alice')};
 const headers={...s.headers(),origin,'x-csrf-token':s.security.csrf(user),'x-group-scope':groupAuthorityScope(user.scope,requireGroupMember(s.db,a,'alice')),'idempotency-key':key};
 const request={method:'POST' as const,url:'/api/v2/groups/'+a+'/admin/music/'+catalogProfiles.bob+'/pin',headers,payload:{revision:0,pin:'123456',reason:'unit',confirm:true}};
 expect((await s.app.inject(request)).statusCode).toBe(200);const records=s.backups.list();expect(records).toHaveLength(2);const copy=s.backups.open(records[0]!.id);try{expect(exportGroupMusic(s.db,requireGroupMember(s.db,a,'alice'),copy).members['10002']).toMatchObject({name:before.members['10002']!.name});expect(copy.prepare('SELECT pin_hash FROM music_legacy_profiles WHERE group_id=? AND profile_id=?').get(a,catalogProfiles.bob)).toEqual({pin_hash:'private'});}finally{copy.close();}
 const digest=s.db.transaction(()=>putPaymentImage(s.db,Buffer.from('unit'),time)).immediate();rmSync(join(s.root,'images',digest.slice(0,2),digest+'.png'));expect((await s.app.inject(request)).statusCode).toBe(200);expect(s.backups.list()).toHaveLength(2);
 const state=s.db.serialize(),response=await s.app.inject({...request,headers:{...headers,'idempotency-key':randomUUID()},payload:{...request.payload,revision:1,pin:'654321'}});expect(response.statusCode,response.body).toBe(503);expect(response.json().code).toBe('BACKUP_REQUIRED');expect(s.db.serialize()).toEqual(state);
});
