import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {DomainError} from '@qgroup/domain';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,changeGroupMemberships,type DB} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {nicknameFixture} from '../testsupport/nickname-fixture';
import {createSecurity,accountScope,hash} from './security';
import {groupAuthorityScope} from './group-security';
import {registerGroups} from './groups';
import {registerGroupBusiness} from './group-business';
import {registerGroupMusicFields} from './group-music-fields';
import {registerHttpResponseValidation} from './http-responses';
import {groupActivityPeople} from './group-activity-arrangements';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';

const groupA='g_'+'a'.repeat(32),origin='https://fields.invalid',time=new Date('2026-12-06T08:00:00.123Z');
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const work of cleanup.splice(0).reverse())await work();});
const rows=(db:DB,tables:readonly string[])=>tables.map(t=>[t,db.prepare('SELECT * FROM "'+t+'"').all()]);
const snapshot=(db:DB,groupId:string)=>groupOwnedTables.map(t=>[t,db.prepare('SELECT * FROM "'+t+'" WHERE group_id=?').all(groupId)]);
async function setup(){
 const db=openDatabase(':memory:');fixture(db);nicknameFixture(db);
 migrateGroupIsolation(db,{sourceId:'fields-source',groupId:groupA,name:'群 A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const b=provisionGroup(db,{name:'群 B',adminUserIds:['alice','bob']},'offline:unit',time);
 db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'b-entry','J-POP','main')").run(b.id);
 const app=Fastify(),security=createSecurity(db,origin,()=>time,'test-secret');await app.register(cookie);registerHttpResponseValidation(app);
 app.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});
 registerGroups(app,db,security,()=>time);registerGroupBusiness(app,db,security,()=>time);registerGroupMusicFields(app,db,security,()=>time);await app.ready();cleanup.push(async()=>{await app.close();db.close();});
 const headers=(id='alice')=>({cookie:'kanban_session=fixture-'+id,'x-account-scope':accountScope(id)});
 const writeHeaders=(g=groupA,id='alice',key=randomUUID())=>{const user={kind:'member' as const,id,nickname:id,tokenHash:hash('fixture-'+id),scope:accountScope(id)};return {...headers(id),origin,'x-csrf-token':security.csrf(user),'x-group-scope':groupAuthorityScope(user.scope,requireGroupMember(db,g,id)),'idempotency-key':key};};
 const get=(kind='fields',g=groupA,id='alice')=>app.inject({url:'/api/v2/groups/'+g+'/me/music/'+kind,headers:headers(id)});
 const save=(input:object,g=groupA,id='alice',key=randomUUID(),kind='fields')=>app.inject({method:'PUT',url:'/api/v2/groups/'+g+'/me/music'+(kind?'/'+kind:''),headers:writeHeaders(g,id,key),payload:input});
 const recovery=(key:string,g=groupA,id='alice')=>get('operation-results/'+key,g,id);
 const accounts:Record<string,{profile:Record<string,unknown>;input:{profileId:string;musicEpoch:number;revision:number;name:string;note:string;gender:string;genderPublic:boolean}}>={};
 for(const g of [groupA,b.id])for(const id of ['alice','bob']){
  const response=await save({profileId:null,musicEpoch:0,revision:0,selections:[{entryId:g===groupA?'main-0':'b-entry',level:3}]},g,id,randomUUID(),'');
  expect(response.statusCode,response.body).toBe(200);
  const {noteAt:_noteAt,...fields}=(await get('fields',g,id)).json();accounts[g+id]={profile:response.json(),input:{...fields,musicEpoch:0}};
 }
 return {db,app,groupB:b.id,headers,writeHeaders,get,save,recovery,accounts};
}

it('isolates same-account fields and nickname changes, preserving roster and payment identities',async()=>{
 const s=await setup(),input=s.accounts[groupA+'alice']!.input;
 const stable=rows(s.db,['users','attendees','roster_parties','finance_entries','settlements','external_identities','qq_accounts','browser_sessions','music_selections']),other=snapshot(s.db,s.groupB);
 const reply=await s.save({...input,name:'  成分\n稱呼 ',note:' 私人\n 留言 ',gender:' FEMALE ',genderPublic:true});
 expect(reply.statusCode,reply.body).toBe(200);expect(reply.json()).toMatchObject({name:'成分 稱呼',note:'私人 留言',noteAt:time.getTime()/1000,gender:'female',genderPublic:true,revision:1});
 expect(rows(s.db,['users','attendees','roster_parties','finance_entries','settlements','external_identities','qq_accounts','browser_sessions','music_selections'])).toEqual(stable);expect(snapshot(s.db,s.groupB)).toEqual(other);
 expect(s.db.prepare('SELECT nickname,revision FROM group_member_profiles WHERE group_id=? AND user_id=?').get(groupA,'alice')).toEqual({nickname:'成分 稱呼',revision:2});
 const people=groupActivityPeople(s.db,requireGroupMember(s.db,groupA,'alice'),'listen');expect(people).toEqual(expect.arrayContaining([expect.objectContaining({id:'self-listen',nickname:'成分 稱呼'}),expect.objectContaining({id:'managed-listen',nickname:'小白',manager_name:'成分 稱呼'})]));
 expect(s.db.prepare("SELECT count(*) n FROM event_audit WHERE group_id=? AND action='nickname_changed'").get(groupA)).toEqual({n:6});
 expect(s.db.prepare('SELECT count(*) n FROM group_member_profile_history WHERE group_id=? AND user_id=?').get(groupA,'alice')).toEqual({n:2});expect(s.db.pragma('foreign_key_check')).toEqual([]);
});

it('uses both nickname entry points with the same group fields and revision fences',async()=>{
 const s=await setup(),input=s.accounts[groupA+'alice']!.input,key=randomUUID(),other=snapshot(s.db,s.groupB);
 const first=await s.save({...input,name:'第一稱呼'},groupA,'alice',key);expect(first.statusCode).toBe(200);
 const rename=(nickname:string,revision:number,requestKey=randomUUID())=>s.app.inject({method:'PUT',url:'/api/v2/groups/'+groupA+'/me/profile',headers:s.writeHeaders(groupA,'alice',requestKey),payload:{nickname,revision}});
 expect((await rename('過期',1)).statusCode).toBe(409);
 const second=await rename('第二稱呼',2);expect(second.statusCode,second.body).toBe(200);expect(second.json()).toEqual({nickname:'第二稱呼',revision:3});
 expect((await s.get()).json()).toMatchObject({name:'第二稱呼',revision:2});expect((await s.save({...input,revision:1,name:'過期成分'})).json().code).toBe('MUSIC_FIELDS_CHANGED');
 expect((await s.save({...input,name:'第一稱呼'},groupA,'alice',key)).json()).toEqual(first.json());expect((await s.get()).json().name).toBe('第二稱呼');
 expect((await rename('小白',3)).json().code).toBe('MUSIC_NAME_IN_USE');expect(snapshot(s.db,s.groupB)).toEqual(other);
});

it('preserves oversized imported fields and rejects changed invalid values without touching other groups',async()=>{
 const s=await setup(),input=s.accounts[groupA+'alice']!.input,old={name:'舊'.repeat(30),note:'原'.repeat(150),gender:'旧自訂'};
 s.db.prepare('UPDATE music_profile_fields SET name=?,note=?,note_at=12.25,gender=?,gender_public=1 WHERE group_id=? AND profile_id=?').run(old.name,old.note,old.gender,groupA,input.profileId);
 const saved=await s.save({...input,...old,genderPublic:false});expect(saved.statusCode,saved.body).toBe(200);expect(saved.json()).toMatchObject({...old,noteAt:12.25,revision:1});
 for(const change of [{name:'🟢'.repeat(25)},{name:'\u200b\ufeff'},{name:'bad\u0001'},{note:'🟢'.repeat(141)},{gender:'新自訂'}])expect((await s.save({...input,...old,revision:1,genderPublic:false,...change})).statusCode).toBe(400);
 expect((await s.get()).json()).toMatchObject({...old,revision:1});expect((await s.save({...input,revision:1,name:'🟢'.repeat(24),note:'🟢'.repeat(140),gender:'',genderPublic:true})).json()).toMatchObject({gender:'',genderPublic:false,revision:2});
});

it('reserves Unicode-equivalent names within one group while allowing them in a different group',async()=>{
 const s=await setup();expect((await s.save({...s.accounts[groupA+'alice']!.input,name:'Ｓtraße'})).statusCode).toBe(200);
 expect((await s.save({...s.accounts[groupA+'bob']!.input,name:'stras\u200bse'},groupA,'bob')).json().code).toBe('MUSIC_NAME_IN_USE');
 expect((await s.save({...s.accounts[s.groupB+'bob']!.input,name:'stras\u200bse'},s.groupB,'bob')).statusCode).toBe(200);
 const competing=await Promise.all([s.save({...s.accounts[groupA+'alice']!.input,revision:1,name:'共同稱呼'}),s.save({...s.accounts[groupA+'bob']!.input,name:' 共 同 稱 呼 '},groupA,'bob')]);expect(competing.map(r=>r.statusCode).sort()).toEqual([200,409]);
});

it('recovers each operation only in its original group without reverting newer values or creating no-op history',async()=>{
 const s=await setup(),input=s.accounts[groupA+'alice']!.input,key=randomUUID();const first=await s.save({...input,note:'第一份'},groupA,'alice',key);expect(first.statusCode).toBe(200);
 expect((await s.save({...input,revision:1,note:'第二份'})).json().revision).toBe(2);expect((await s.save({...input,note:'第一份'},groupA,'alice',key)).json()).toEqual(first.json());expect((await s.get()).json().note).toBe('第二份');
 expect((await s.recovery(key)).json()).toEqual({state:'completed',operation:'fields',result:first.json()});expect((await s.recovery(key,s.groupB)).json()).toEqual({state:'not_found'});expect((await s.recovery(key,groupA,'bob')).json()).toEqual({state:'not_found'});
 expect((await s.save({...input,note:'衝突'},groupA,'alice',key)).json().code).toBe('REQUEST_CONFLICT');expect((await s.save({...input,revision:2,note:'第二份'})).json().revision).toBe(2);
 expect(s.db.prepare('SELECT count(*) n FROM music_field_history WHERE group_id=?').get(groupA)).toEqual({n:2});
 const selection=s.db.prepare("SELECT request_key FROM group_music_operations WHERE group_id=? AND user_id='alice' AND operation='selection'").get(groupA) as {request_key:string};expect((await s.recovery(selection.request_key)).json()).toMatchObject({state:'completed',operation:'selection',result:s.accounts[groupA+'alice']!.profile});
 expect(()=>s.db.exec("UPDATE group_music_operations SET operation='contact'")).toThrow('immutable');expect(()=>s.db.exec('INSERT OR REPLACE INTO group_music_operations SELECT * FROM group_music_operations LIMIT 1')).toThrow('replacement');expect(()=>s.db.exec('DELETE FROM group_member_profile_history')).toThrow('append-only');
});

it('checks account, group scope and CSRF before both mutations and successful receipt replay',async()=>{
 const s=await setup(),input=s.accounts[groupA+'alice']!.input,key=randomUUID(),payload={...input,note:'私人'};expect((await s.save(payload,groupA,'alice',key)).statusCode).toBe(200);
 for(const [override,status] of [[{cookie:''},401],[{origin:'https://evil.invalid'},403],[{'x-account-scope':'wrong'},409],[{'x-csrf-token':'wrong'},403],[{'x-group-scope':s.writeHeaders(s.groupB)['x-group-scope']},409]] as const)expect((await s.app.inject({method:'PUT',url:'/api/v2/groups/'+groupA+'/me/music/fields',headers:{...s.writeHeaders(groupA,'alice',key),...override},payload})).statusCode).toBe(status);
 expect((await s.save({...input,profileId:s.accounts[s.groupB+'alice']!.input.profileId})).json().code).toBe('PROFILE_ERASED');expect((await s.save({...input,musicEpoch:1})).json().code).toBe('PROFILE_ERASED');
 expect((await s.app.inject({url:'/api/v2/groups/'+groupA+'/me/music/fields',headers:{...s.headers(),'x-account-scope':'wrong'}})).statusCode).toBe(409);
});

it('refuses recovery after membership suspension, profile retirement or detach and reattach with a new epoch',async()=>{
 const s=await setup(),input=s.accounts[s.groupB+'alice']!.input,key=randomUUID();expect((await s.save({...input,note:'舊私資料'},s.groupB,'alice',key)).statusCode).toBe(200);
 changeGroupMemberships(s.db,requireGroupMember(s.db,s.groupB,'bob'),{members:[{userId:'alice',role:'member',status:'suspended',revision:1}]},time);expect((await s.recovery(key,s.groupB)).statusCode).toBe(404);
 changeGroupMemberships(s.db,requireGroupMember(s.db,s.groupB,'bob'),{members:[{userId:'alice',role:'member',status:'active',revision:2}]},time);
 s.db.prepare("UPDATE music_profiles SET user_id=NULL WHERE group_id=? AND id=?").run(s.groupB,input.profileId);expect((await s.recovery(key,s.groupB)).statusCode).toBe(410);
 s.db.prepare("UPDATE music_profiles SET user_id='alice' WHERE group_id=? AND id=?").run(s.groupB,input.profileId);s.db.prepare('INSERT INTO music_account_epochs VALUES(?,?,1)').run(s.groupB,'alice');
 expect((await s.recovery(key,s.groupB)).statusCode).toBe(410);expect((await s.save({...input,note:'舊私資料'},s.groupB,'alice',key)).statusCode).toBe(410);
 s.db.prepare("INSERT INTO music_documents VALUES(?,'profile_retirement',0,?)").run(s.groupB,JSON.stringify({profileId:input.profileId}));expect((await s.get('fields',s.groupB)).statusCode).toBe(404);expect((await s.recovery(key,s.groupB)).statusCode).toBe(410);
});

it('isolates contact uniqueness and recovery, including clear and immutable legacy contacts',async()=>{
 const s=await setup();const contactInput=(g=groupA,id='alice',contactQQ='10001',revision=0)=>({profileId:s.accounts[g+id]!.input.profileId,musicEpoch:0,revision,contactQQ});
 const key=randomUUID(),first=await s.save(contactInput(),groupA,'alice',key,'contact');expect(first.statusCode,first.body).toBe(200);expect(first.json()).toMatchObject({contactQQ:'10001',source:'self_reported',revision:1});
 expect((await s.save(contactInput(groupA,'bob'),groupA,'bob',randomUUID(),'contact')).json().code).toBe('CONTACT_IN_USE');expect((await s.save(contactInput(s.groupB),s.groupB,'alice',key,'contact')).statusCode).toBe(200);
 expect((await s.recovery(key)).json()).toEqual({state:'completed',operation:'contact',result:first.json()});expect((await s.save(contactInput(groupA,'alice','',1),groupA,'alice',randomUUID(),'contact')).json()).toMatchObject({contactQQ:'',revision:2});
 expect((await s.save(contactInput(),groupA,'alice',key,'contact')).json()).toEqual(first.json());expect((await s.get('contact')).json().contactQQ).toBe('');
 s.db.prepare("UPDATE music_profile_contacts SET source='legacy' WHERE group_id=? AND profile_id=?").run(s.groupB,contactInput(s.groupB).profileId);expect((await s.save(contactInput(s.groupB,'alice','',1),s.groupB,'alice',randomUUID(),'contact')).json().code).toBe('LEGACY_CONTACT_FIXED');
});

it('keeps orphan imported contact reservations within their own group',async()=>{
 const s=await setup();s.db.prepare("INSERT INTO music_legacy_identity VALUES(?,'profile_contacts',0,?)").run(groupA,JSON.stringify({qq:'unmapped',number:'20002'}));
 const input={profileId:s.accounts[groupA+'alice']!.input.profileId,musicEpoch:0,revision:0,contactQQ:'20002'};expect((await s.save(input,groupA,'alice',randomUUID(),'contact')).json().code).toBe('CONTACT_IN_USE');expect((await s.save({...input,profileId:s.accounts[s.groupB+'alice']!.input.profileId},s.groupB,'alice',randomUUID(),'contact')).statusCode).toBe(200);
});

it('rolls back group fields, nickname, roster audits and result links when any required write fails',async()=>{
 const s=await setup(),input=s.accounts[groupA+'alice']!.input,tables=['users','events','attendees','event_audit','bot_outbox','group_member_profiles','group_member_profile_history','music_profiles','music_profile_fields','music_field_history','music_profile_receipts','group_request_results','group_music_operations'],before=rows(s.db,tables);
 for(const target of ['event_audit','group_member_profile_history','music_field_history','group_request_results','music_profile_receipts','group_music_operations']){
  s.db.exec(`CREATE TRIGGER fail_metadata BEFORE INSERT ON ${target} BEGIN SELECT RAISE(ABORT,'synthetic private failure'); END`);const response=await s.save({...input,name:'不可部分保存',note:'不可部分保存'});expect(response.statusCode).toBe(500);expect(response.body).not.toContain('synthetic private');expect(rows(s.db,tables)).toEqual(before);s.db.exec('DROP TRIGGER fail_metadata');
 }
});

it('rolls back contacts and receipt links, while an optional bot hook failure preserves the nickname write',async()=>{
 const s=await setup(),input=s.accounts[groupA+'alice']!.input,tables=['music_profiles','music_profile_contacts','music_contact_history','music_profile_receipts','group_request_results','group_music_operations'],before=rows(s.db,tables);
 for(const target of ['music_contact_history','group_request_results','music_profile_receipts','group_music_operations']){
  s.db.exec(`CREATE TRIGGER fail_contact BEFORE INSERT ON ${target} BEGIN SELECT RAISE(ABORT,'unit failure'); END`);expect((await s.save({profileId:input.profileId,musicEpoch:0,revision:0,contactQQ:'10001'},groupA,'alice',randomUUID(),'contact')).statusCode).toBe(500);expect(rows(s.db,tables)).toEqual(before);s.db.exec('DROP TRIGGER fail_contact');
 }
 s.db.exec("CREATE TRIGGER fail_optional_bot BEFORE UPDATE ON bot_outbox BEGIN SELECT RAISE(ABORT,'optional hook'); END");const outbox=rows(s.db,['bot_outbox']);expect((await s.save({...input,name:'保存稱呼'})).statusCode).toBe(200);expect(rows(s.db,['bot_outbox'])).toEqual(outbox);expect((await s.get()).json().name).toBe('保存稱呼');
});

it('clears nickname history across the closing account groups without deleting other members history',async()=>{
 const s=await setup(),input=s.accounts[groupA+'alice']!.input;
 expect((await s.save({...input,name:'待清除稱呼'})).statusCode).toBe(200);
 const other=s.db.prepare("SELECT * FROM group_member_profile_history WHERE user_id='bob'").all();
 s.db.prepare("INSERT INTO privacy_requests VALUES('privacy','alice','requested',?,?,'')").run(time.toISOString(),time.toISOString());
 expect(s.db.prepare("SELECT * FROM group_member_profiles WHERE user_id='alice'").all()).toEqual([]);
 expect(s.db.prepare("SELECT * FROM group_member_profile_history WHERE user_id='alice'").all()).toEqual([]);
 expect(s.db.prepare("SELECT * FROM group_member_profile_history WHERE user_id='bob'").all()).toEqual(other);
 expect((await s.get()).statusCode).toBe(401);expect((await s.get('fields',s.groupB)).statusCode).toBe(401);expect(s.db.pragma('foreign_key_check')).toEqual([]);
 expect(()=>s.db.prepare('INSERT INTO group_member_profile_history VALUES(?,?,3,?,NULL,?,?)').run(groupA,'alice','unit','{}',time.toISOString())).toThrow('closed');
});
