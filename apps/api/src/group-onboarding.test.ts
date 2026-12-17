import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,changeGroupMemberships,updateGroupPolicy} from '@qgroup/database';
import {StoredOnboarding} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {createSecurity,accountScope,hash} from './security';
import {groupAuthorityScope} from './group-security';
import {groupOnboardingState,registerGroupOnboarding} from './group-onboarding';
import {registerGroupBusiness} from './group-business';
import {registerGroups} from './groups';
import {registerHttpResponseValidation} from './http-responses';
import {onboardingState} from './onboarding';
const a='g_'+'a'.repeat(32),origin='https://onboarding.invalid',time=new Date('2026-12-06T08:00:00Z'),cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function setup(){
 const db=openDatabase(':memory:');fixture(db);
 const legacyState=StoredOnboarding.parse({version:1,profileId:null,musicEpoch:0,status:'new',step:'identity',reminder:'dismissed',reminderAfter:null,basicsDone:false});
 db.prepare("INSERT INTO account_audit(id,user_id,action,details_json,created_at) VALUES(35,'alice','music_onboarding',?,?)").run(JSON.stringify(legacyState),time.toISOString());
 const before=onboardingState(db,'alice');
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time).id;
 const app=Fastify(),security=createSecurity(db,origin,()=>time,'unit-secret');await app.register(cookie);registerHttpResponseValidation(app);
 app.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});
 registerGroupOnboarding(app,db,security,()=>time);registerGroupBusiness(app,db,security,()=>time);registerGroups(app,db,security,()=>time);await app.ready();cleanup.push(async()=>{await app.close();db.close();});
 const headers=(user='alice')=>({cookie:'kanban_session=fixture-'+user,'x-account-scope':accountScope(user)});
 const write=(g=a,user='alice',key=randomUUID())=>({...headers(user),origin,'x-csrf-token':security.csrf({kind:'member',id:user,nickname:user,tokenHash:hash('fixture-'+user),scope:accountScope(user)}),'x-group-scope':groupAuthorityScope(accountScope(user),requireGroupMember(db,g,user)),'idempotency-key':key});
 const get=(g=a,user='alice',path='me/onboarding')=>app.inject({url:'/api/v2/groups/'+g+'/'+path,headers:headers(user)});
 const post=(input:object,g=a,key=randomUUID(),patch:object={})=>app.inject({method:'POST',url:'/api/v2/groups/'+g+'/me/onboarding',headers:{...write(g,'alice',key),...patch},payload:input});
 const snapshot=(g:string)=>['group_onboarding_progress','group_onboarding_sequence','music_profiles','music_profile_fields','music_profile_contacts','group_request_results','music_account_epochs','group_member_profiles'].map(table=>db.prepare('SELECT * FROM '+table+' WHERE group_id=? ORDER BY rowid').all(g));
 return {db,app,b,before,get,post,write,headers,snapshot};
}
it('explicitly migrates source progress and keeps the same account independent in another group',async()=>{
 const s=await setup();expect((await s.get()).json()).toEqual(s.before);const other=s.snapshot(s.b);
 const state=(await s.get()).json(),request={command:'start',revision:state.revision,musicEpoch:state.musicEpoch},key=randomUUID();
 const first=await s.post(request,a,key);expect(first.statusCode,first.body).toBe(200);expect(first.json()).toMatchObject({revision:36,status:'in_progress',reminder:'enabled'});
 const committed=s.snapshot(a);expect((await s.post(request,a,key)).json()).toEqual(first.json());expect(s.snapshot(a)).toEqual(committed);expect(s.snapshot(s.b)).toEqual(other);
 expect((await s.get(s.b)).json()).toMatchObject({revision:0,status:'new',reminder:'enabled'});
 const bResult=await s.post({command:'reminder',revision:0,musicEpoch:0,reminder:'snoozed'},s.b,key);expect(bResult.statusCode,bResult.body).toBe(200);expect(bResult.json().reminderAfter).toBe(new Date(time.getTime()+7*86400000).toISOString());expect(s.snapshot(a)).toEqual(committed);
 expect(()=>onboardingState(s.db,'alice')).toThrow('scoped');
});
it('creates basics atomically, validates normal nickname/contact rules and never changes global account identity',async()=>{
 const s=await setup(),before=s.snapshot(a),account=s.db.prepare("SELECT * FROM users WHERE id='alice'").get();
 const input={command:'basics',revision:0,musicEpoch:0,profileId:null,fieldsRevision:0,contactRevision:0,name:'B Alice',gender:'female',genderPublic:false,contactQQ:'1234567',confirm:true};
 const saved=await s.post(input,s.b);expect(saved.statusCode,saved.body).toBe(200);expect(saved.json()).toMatchObject({status:'in_progress',step:'main',basicsDone:true,profile:{revision:2,selections:[]},fields:{name:'B Alice',gender:'female',genderPublic:false},contact:{contactQQ:'1234567'}});
 expect(s.db.prepare("SELECT * FROM users WHERE id='alice'").get()).toEqual(account);expect(s.snapshot(a)).toEqual(before);
 const c=provisionGroup(s.db,{name:'C',adminUserIds:['alice']},'unit',time).id,prior=s.snapshot(c);
 const bad=await s.post({...input,contactQQ:'invalid'},c);expect(bad.statusCode).toBe(400);expect(s.snapshot(c)).toEqual(prior);
 s.db.exec("CREATE TRIGGER fail_progress BEFORE INSERT ON group_onboarding_progress WHEN NEW.source_id IS NULL BEGIN SELECT RAISE(ABORT,'unit progress failure'); END");
 const failed=await s.post({...input,contactQQ:''},c);expect(failed.statusCode).toBe(500);expect(s.snapshot(c)).toEqual(prior);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('enforces this group music gate while finishing or advancing to anime',async()=>{
 const s=await setup(),context=requireGroupMember(s.db,s.b,'alice');updateGroupPolicy(s.db,context,{policy:{musicAccessRequired:true},revision:1},time);
 expect((await s.get(s.b,'alice','music-access')).json()).toMatchObject({enabled:true,ready:false,revision:2});
 for(const input of [{command:'finish',revision:0,musicEpoch:0},{command:'progress',step:'anime',revision:0,musicEpoch:0}])expect((await s.post(input,s.b)).statusCode).toBe(403);
 const unprotected=await s.post({command:'finish',revision:35,musicEpoch:0});expect(unprotected.statusCode,unprotected.body).toBe(200);expect(unprotected.json()).toMatchObject({status:'skipped',step:'complete'});
});
it('rejects wrong group scope, global admin without membership, stale versions, origin and request conflicts',async()=>{
 const s=await setup(),before=s.snapshot(s.b),input={command:'start',revision:0,musicEpoch:0};
 for(const [patch,status] of [[{'x-group-scope':s.write(a)['x-group-scope']},409],[{'x-account-scope':'wrong'},409],[{'x-csrf-token':'wrong'},403],[{origin:'https://evil.invalid'},403],[{cookie:''},401]] as const)expect((await s.post(input,s.b,randomUUID(),patch)).statusCode).toBe(status);
 expect(s.snapshot(s.b)).toEqual(before);expect((await s.get(s.b,'bob')).statusCode).toBe(404);
 expect((await s.post({...input,revision:1},s.b)).statusCode).toBe(409);expect((await s.post({...input,musicEpoch:1},s.b)).statusCode).toBe(409);
 const key=randomUUID();expect((await s.post(input,s.b,key)).statusCode).toBe(200);expect((await s.post({...input,command:'finish'},s.b,key)).statusCode).toBe(409);
});
it('does not revive old progress after epoch change, deletion or membership revocation, and never reuses a revision',async()=>{
 const s=await setup(),key=randomUUID(),request={command:'start',revision:0,musicEpoch:0};expect((await s.post(request,s.b,key)).statusCode).toBe(200);
 s.db.prepare('INSERT INTO music_account_epochs VALUES(?,?,1)').run(s.b,'alice');expect((await s.post(request,s.b,key)).statusCode).toBe(409);
 s.db.prepare('DELETE FROM group_onboarding_progress WHERE group_id=?').run(s.b);expect((await s.post({...request,musicEpoch:1},s.b)).json().revision).toBe(2);
 const frozen=s.snapshot(s.b);changeGroupMemberships(s.db,requireGroupMember(s.db,s.b,'alice'),{members:[{userId:'alice',role:'admin',status:'suspended',revision:1}]},time);
 expect((await s.app.inject({method:'POST',url:'/api/v2/groups/'+s.b+'/me/onboarding',headers:s.write(a),payload:request})).statusCode).toBe(404);expect(s.snapshot(s.b)).toEqual(frozen);
 expect(()=>s.db.prepare('INSERT INTO group_onboarding_progress VALUES(?,?,?,?,?,?,?,NULL,NULL)').run(s.b,'alice',1,null,1,'{}','unit')).toThrow('reused');
});
it('projects session nickname, music qualification and role only from the current group',async()=>{
 const s=await setup(),session=await s.get(s.b,'alice','session');expect(session.statusCode,session.body).toBe(200);expect(session.json()).toMatchObject({group:{id:s.b,role:'admin'},musicEpoch:0,musicAccess:{enabled:false,ready:false,revision:1}});
 expect(groupOnboardingState(s.db,requireGroupMember(s.db,s.b,'alice')).revision).toBe(0);
});
