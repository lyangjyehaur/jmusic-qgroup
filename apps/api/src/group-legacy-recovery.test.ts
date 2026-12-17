import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember} from '@qgroup/database';
import {ActivityArrangementInput,CreateActivityDraft,CreateTimePoll} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {createSecurity,accountScope,hash} from './security';
import {registerActivityDrafts} from './activity-drafts';
import {registerTimePolls} from './time-polls';
import {registerOnboarding} from './onboarding';
import {groupMusicEpoch} from './group-music-repository';
import {blankProfile} from './music-catalog';
import {registerGroupLegacyRecovery,readLegacyBrowserSource,checkGroupLegacyRequest} from './group-legacy-recovery';
import {registerHttpResponseValidation} from './http-responses';
import {originalRequestSignature} from './legacy-local';
const a='g_'+'a'.repeat(32),origin='https://legacy-recovery.invalid',time=new Date('2026-12-09T02:00:00Z'),cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const activity=CreateActivityDraft.parse({values:ActivityArrangementInput.parse({title:'原活動',category:'其他',location:'原地點',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',capacity:12,botEnabled:false}),clientIntent:randomUUID()});
const poll=CreateTimePoll.parse({title:'原投票',category:'其他',location:'原地點',timezone:'Asia/Taipei',capacity:12,deadline:'2099-12-10T00:00:00Z',time_mode:'date',options:[{date:'2099-12-12'},{date:'2099-12-13'}],bot_enabled:false});
async function setup(){
 const db=openDatabase(':memory:');fixture(db);const security=createSecurity(db,origin,()=>time,'unit-secret'),old=Fastify();await old.register(cookie);
 const headers=(user='alice')=>({cookie:'kanban_session=fixture-'+user,'x-account-scope':accountScope(user)});
 const write=(user='alice')=>({...headers(user),origin,'x-csrf-token':security.csrf({kind:'member',id:user,nickname:user,scope:accountScope(user),tokenHash:hash('fixture-'+user)})});
 registerActivityDrafts(old,db,security,()=>time);registerTimePolls(old,db,security,()=>time);registerOnboarding(old,db,security,()=>time);
 blankProfile(db,{id:'alice',nickname:'alice'},time.toISOString());
 const onboardingKey=randomUUID(),onboarding={command:'start',revision:0,musicEpoch:0};
 const onboarded=await old.inject({method:'POST',url:'/api/v2/me/onboarding',headers:{...write(),'idempotency-key':onboardingKey},payload:onboarding});expect(onboarded.statusCode,onboarded.body).toBe(200);
 const emptyOnboardingKey=randomUUID();
 const emptyOnboarded=await old.inject({method:'POST',url:'/api/v2/me/onboarding',headers:{...write('bob'),'idempotency-key':emptyOnboardingKey},payload:onboarding});expect(emptyOnboarded.statusCode,emptyOnboarded.body).toBe(200);
 const key=randomUUID(),created=await old.inject({method:'POST',url:'/api/v2/activities/drafts',headers:{...write(),'idempotency-key':key},payload:activity});expect(created.statusCode,created.body).toBe(200);
 const pollKey=randomUUID(),pollCreated=await old.inject({method:'POST',url:'/api/v2/time-polls',headers:{...write(),'idempotency-key':pollKey},payload:poll});expect(pollCreated.statusCode,pollCreated.body).toBe(200);
 const python={requestKey:'original_python_request',method:'POST' as const,path:'/api/events',data:{title:'原活動',note:'私人原文'}};
 db.prepare('INSERT INTO request_results VALUES(?,?,?,?,200,?)').run('alice',python.requestKey,originalRequestSignature(python.method,python.path,python.data),JSON.stringify({id:'listen',starts_at:'before',invite_token:'PRIVATE',people:['PRIVATE']}),time.toISOString());
 const before=db.prepare('SELECT * FROM request_results ORDER BY rowid').all();await old.close();
 migrateGroupIsolation(db,{sourceId:'original-site',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time).id;
 const app=Fastify();await app.register(cookie);registerHttpResponseValidation(app);registerGroupLegacyRecovery(app,db,security);
 app.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});
 await app.ready();cleanup.push(async()=>{await app.close();db.close();});
 const source=readLegacyBrowserSource(db,'alice',accountScope('alice'),'rebuild_v2')!;
 const input={requestKey:key,method:'POST' as const,path:'/api/v2/activities/drafts',data:activity,namespace:'rebuild_v2' as const,sourceId:source.sourceId,sourceDigest:source.sourceDigest};
 const send=(payload:object=input,g=a,patch:object={})=>app.inject({method:'POST',url:'/api/v2/groups/'+g+'/me/legacy-requests/check',headers:{...write(),...patch},payload});
 return {db,app,b,key,pollKey,onboardingKey,emptyOnboardingKey,onboarding,created:created.json(),pollCreated:pollCreated.json(),before,python,source,input,headers,write,send};
}
it('only offers original browser adoption in its explicit source group',async()=>{
 const s=await setup();
 expect(readLegacyBrowserSource(s.db,'alice',accountScope('alice'),'rebuild_v2',a)).toEqual(s.source);
 expect(readLegacyBrowserSource(s.db,'alice',accountScope('alice'),'rebuild_v2',s.b)).toBeNull();
 const response=await s.app.inject({url:'/api/v2/me/legacy-browser/source?namespace=rebuild_v2&groupId='+s.b,headers:s.headers()});
 expect(response.statusCode,response.body).toBe(200);expect(response.json()).toBeNull();
 expect(()=>readLegacyBrowserSource(s.db,'bob',accountScope('bob'),'rebuild_v2',s.b)).toThrow();
});
it('checks original onboarding with and without a profile and rejects a changed profile or music epoch',async()=>{
 const s=await setup(),before=s.db.serialize(),input={...s.input,path:'/api/v2/me/onboarding',data:s.onboarding,requestKey:s.onboardingKey};
 expect((await s.send(input)).json()).toEqual({groupId:a,committed:true});
 expect((await s.send({...input,requestKey:s.emptyOnboardingKey},a,s.write('bob'))).json()).toEqual({groupId:a,committed:true});
 expect(s.db.serialize()).toEqual(before);
 const context=requireGroupMember(s.db,a,'alice');expect(groupMusicEpoch(s.db,context)).toBe(0);
 s.db.prepare('INSERT INTO music_account_epochs(group_id,user_id,epoch) VALUES(?,?,1) ON CONFLICT(group_id,user_id) DO UPDATE SET epoch=1').run(a,'alice');
 expect((await s.send(input)).statusCode).toBe(409);
 s.db.prepare('DELETE FROM music_account_epochs WHERE group_id=? AND user_id=?').run(a,'alice');
 s.db.prepare('UPDATE music_profiles SET user_id=NULL WHERE group_id=? AND user_id=?').run(a,'alice');
 expect((await s.send(input)).statusCode).toBe(409);
});
it('freezes the original namespace and every receipt without changing any original wire bytes',async()=>{
 const s=await setup();expect(s.db.prepare('SELECT * FROM request_results ORDER BY rowid').all()).toEqual(s.before);
 const result=await s.app.inject({url:'/api/v2/me/legacy-browser/source?namespace=rebuild_v2',headers:s.headers()});expect(result.statusCode,result.body).toBe(200);expect(result.json()).toEqual(s.source);
 expect(s.db.prepare('SELECT count(*) n FROM group_legacy_request_sources').get()).toEqual({n:s.before.length});
 for(const sql of ["UPDATE group_legacy_browser_sources SET source_id='new'","DELETE FROM group_legacy_browser_sources","INSERT OR REPLACE INTO group_legacy_browser_sources VALUES('rebuild_v2','original-site','"+s.b+"')","UPDATE group_legacy_request_sources SET receipt_digest='"+'f'.repeat(64)+"'","DELETE FROM group_legacy_request_sources","INSERT OR REPLACE INTO group_legacy_request_sources SELECT * FROM group_legacy_request_sources LIMIT 1"])
  expect(()=>s.db.exec(sql)).toThrow();
});
it('confirms original native activity and poll writes repeatedly with no replay, receipt adoption or private response',async()=>{
 const s=await setup(),before=s.db.serialize();
 for(let i=0;i<2;i++){expect((await s.send()).json()).toEqual({groupId:a,committed:true,target:{kind:'activity',id:s.created.id}});
  expect((await s.send({...s.input,requestKey:s.pollKey,path:'/api/v2/time-polls',data:poll})).json()).toEqual({groupId:a,committed:true,target:{kind:'poll',id:s.pollCreated.id}});}
 expect(s.db.serialize()).toEqual(before);
});
it('confirms original Python requests using their sorted Unicode signature and same-group resource access',async()=>{
 const s=await setup(),before=s.db.serialize();const response=await s.send({...s.input,...s.python,namespace:'python_board_v1'});
 expect(response.statusCode,response.body).toBe(200);expect(response.json()).toEqual({groupId:a,committed:true,target:{kind:'activity',id:'listen'}});expect(response.body).not.toContain('PRIVATE');expect(s.db.serialize()).toEqual(before);
});
it('rejects a different group, namespace, source or original content instead of guessing or treating a known operation as missing',async()=>{
 const s=await setup();expect((await s.send(s.input,s.b)).statusCode).toBe(409);
 for(const patch of [{sourceId:'other'},{sourceDigest:'f'.repeat(64)},{namespace:'python_board_v1'},{data:{...activity,values:{...activity.values,title:'changed'}}},{method:'PUT'},{path:'/api/v2/activities/'+s.created.id+'/draft'}])
  expect((await s.send({...s.input,...patch})).statusCode).toBeGreaterThanOrEqual(400);
});
it('a missing original receipt confirms only absence in the frozen source and never executes a new operation',async()=>{
 const s=await setup(),before=s.db.serialize();expect((await s.send({...s.input,requestKey:randomUUID()})).json()).toEqual({groupId:a,committed:false});expect(s.db.serialize()).toEqual(before);
});
it('rejects mutated or deleted original receipts and a later replacement with the same original key',async()=>{
 const s=await setup(),prior=s.db.prepare('SELECT * FROM request_results WHERE user_id=? AND request_key=?').get('alice',s.key) as {signature:string;response_json:string;created_at:string};
 s.db.prepare('UPDATE request_results SET response_json=? WHERE user_id=? AND request_key=?').run(JSON.stringify({...s.created,revision:s.created.revision+1}),'alice',s.key);expect((await s.send()).statusCode).toBe(409);
 s.db.prepare('DELETE FROM request_results WHERE user_id=? AND request_key=?').run('alice',s.key);expect((await s.send()).statusCode).toBe(409);
 s.db.prepare('INSERT INTO request_results VALUES(?,?,?,?,200,?)').run('alice',s.key,prior.signature,prior.response_json,'later');expect((await s.send()).statusCode).toBe(409);
});
it('isolates actors and rejects wrong session scope, origin and CSRF',async()=>{
 const s=await setup();for(const patch of [{'x-account-scope':accountScope('bob')},{origin:'https://elsewhere.invalid'},{'x-csrf-token':'bad'},{cookie:''}])expect((await s.send(s.input,a,patch)).statusCode).toBeGreaterThanOrEqual(400);
 expect((await s.send(s.input,a,s.write('bob'))).json()).toEqual({groupId:a,committed:false});
});
it('revalidates membership, disabled groups, resource authority and the group music gate for original recovery',async()=>{
 const s=await setup(),c=requireGroupMember(s.db,a,'alice');s.db.prepare("UPDATE events SET owner_id='bob' WHERE group_id=? AND id=?").run(a,s.created.id);expect((await s.send()).statusCode).toBe(404);
 s.db.prepare("UPDATE group_memberships SET status='left',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(a);expect(()=>checkGroupLegacyRequest(s.db,c,s.input)).toThrow();expect((await s.send()).statusCode).toBe(404);
 s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(a);expect((await s.app.inject({url:'/api/v2/me/legacy-browser/source?namespace=rebuild_v2',headers:s.headers()})).statusCode).toBe(404);
});
it('refuses earlier development copies lacking required source retention guards',async()=>{
 const s=await setup();s.db.exec('DROP TRIGGER group_legacy_request_source_no_replace');expect((await s.send()).statusCode).toBe(409);
});
