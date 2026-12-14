import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {afterEach,expect,it,vi} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requirePublicMusicCatalogGroup,requireActivityGrantGroup,updateGroupPolicy,type DB} from '@qgroup/database';
import {DomainError,musicCircles} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {musicCircleFixture,circleId} from '../testsupport/music-circle-fixture';
import {createSecurity,accountScope,hash} from './security';
import {registerHttpResponseValidation} from './http-responses';
import {registerGroupMusicCircles,groupCircleSource} from './group-music-circles';
import {createMusicComputeBudget,createGroupMusicComputeBudget} from './music-compute-budget';
import * as circleJobs from './music-circle-jobs';
import {runCircleTask} from './music-circle-task';
const groupA='g_'+'a'.repeat(32),origin='https://circles.invalid',time=new Date('2026-12-06T08:00:00Z');
const cleanups:(()=>Promise<void>)[]=[];afterEach(async()=>{for(const close of cleanups.splice(0).reverse())await close();vi.restoreAllMocks();});
const snapshot=(db:DB,g:string)=>db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND sql LIKE '%group_id%' ORDER BY name").all().map(row=>{const {name}=row as {name:string};return [name,db.prepare('SELECT * FROM '+name+' WHERE group_id=?').all(g)];});
async function setup(){
 const db=openDatabase(':memory:');fixture(db);musicCircleFixture(db);migrateGroupIsolation(db,{sourceId:'circle',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);const b=provisionGroup(db,{name:'B',adminUserIds:['alice','bob']},'offline:unit',time);
 db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'b-entry','B 圈子詞','sub')").run(b.id);
 for(const [id,user,name] of [[circleId(101),'alice','B 本人'],[circleId(102),'bob','B 同好']]){db.prepare("INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,1,'before')").run(b.id,id,user);db.prepare("INSERT INTO music_profile_fields(group_id,profile_id,name,note,note_at,gender,gender_public,revision,updated_at) VALUES(?,?,?,'B 私人備註',0,'B 私人性別',0,0,'before')").run(b.id,id,name);db.prepare("INSERT INTO music_selections(group_id,profile_id,entry_id,level,position) VALUES(?,?,'b-entry',3,0)").run(b.id,id);}
 const app=Fastify(),security=createSecurity(db,origin,()=>time,'unit'),platform=createMusicComputeBudget(),budgets=createGroupMusicComputeBudget(platform);await app.register(cookie);registerHttpResponseValidation(app);app.get('/api/v2/health',async()=>({ok:true,project:'qgroup-unified-rebuild',schema:21}));app.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});registerGroupMusicCircles(app,db,security,budgets);await app.ready();cleanups.push(async()=>{await app.close();db.close();});
 const headers=(id='alice')=>({cookie:'kanban_session=fixture-'+id,'x-account-scope':accountScope(id)}),read=(g=groupA,query='',id='alice')=>app.inject({url:'/api/v2/groups/'+g+'/music/circles'+query,headers:headers(id)});return {db,app,groupB:b.id,headers,read,budgets};
}
it('preserves original clustering, thresholds, transitive links and stable duplicate names while isolating each group',async()=>{
 const s=await setup(),before=snapshot(s.db,groupA),beforeB=snapshot(s.db,s.groupB),changes=s.db.prepare('SELECT total_changes() n').get();for(const minLink of [20,40,60,100]){const source=groupCircleSource(s.db,requireGroupMember(s.db,groupA,'alice'),minLink),result=await s.read(groupA,'?minLink='+minLink);expect(result.statusCode,result.body).toBe(200);expect(result.json()).toEqual(musicCircles(source.task.members,source.task.entries,minLink));expect(result.headers['cache-control']).toBe('no-store');expect(result.headers.vary).toBe('Cookie');}
 const b=await s.read(s.groupB);expect(b.statusCode,b.body).toBe(200);expect(b.json()).toMatchObject({membersWithSelection:2,clusters:[{size:2,members:[{name:'B 同好'},{name:'B 本人'}]}]});expect(b.body).not.toMatch(/鏈首|鏈尾|橋接|998877|私人|note|gender|contact|token|scope/);expect(snapshot(s.db,groupA)).toEqual(before);expect(snapshot(s.db,s.groupB)).toEqual(beforeB);expect(s.db.prepare('SELECT total_changes() n').get()).toEqual(changes);
});
it('limits admission to own active group profile and rejects forged viewer, foreign group, public catalog and activity grants',async()=>{
 const s=await setup();for(const query of ['?minLink=0','?minLink=101','?minLink=40.5','?minLink=40&viewer=bob','?minLink=40&minLink=60'])expect((await s.read(groupA,query)).statusCode).toBe(400);
 expect((await s.app.inject({url:'/api/v2/groups/'+s.groupB+'/music/circles'})).statusCode).toBe(401);expect((await s.app.inject({url:'/api/v2/groups/'+s.groupB+'/music/circles',headers:{...s.headers(),'x-account-scope':'wrong'}})).statusCode).toBe(409);
 expect(()=>groupCircleSource(s.db,requirePublicMusicCatalogGroup(s.db,groupA),40)).toThrow();s.db.prepare("INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,'invite','bob',?)").run(groupA,time.toISOString());expect(()=>groupCircleSource(s.db,requireActivityGrantGroup(s.db,groupA,'invite','bob'),40)).toThrow();
 s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(s.groupB);expect((await s.read(s.groupB)).statusCode).toBe(404);expect((await s.read()).statusCode).toBe(200);
});
it('shares one per-group task allowance with rooms while retaining the platform total limit',async()=>{
 const s=await setup(),a=s.budgets.forGroup(groupA).acquire()!,other=s.budgets.forGroup('isolated-other-task').acquire()!;
 expect((await s.read()).json().code).toBe('CIRCLE_BUSY');expect((await s.read(s.groupB)).json().code).toBe('CIRCLE_BUSY');other();expect((await s.read(s.groupB)).statusCode).toBe(200);expect((await s.read()).json().code).toBe('CIRCLE_BUSY');a();expect((await s.read()).statusCode).toBe(200);
});
async function delayed(){
 let release!:()=>void,seen!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;}),started=new Promise<void>(resolve=>{seen=resolve;});const run=vi.fn(async(task:Parameters<typeof runCircleTask>[0])=>{seen();await gate;return runCircleTask(task);});vi.spyOn(circleJobs,'createCircleJobs').mockReturnValue({available:()=>{},run,close:async()=>{release();}});return {...await setup(),release,started,run};
}
for(const [change,status] of [['membership',404],['membership regrant',409],['policy',409],['epoch',409],['profile',403],['name',409],['selection',409],['entry',409],['erasure',409],['device',401],['account',409]] as const)it(change+': refuses late results after source or group authority changes',async()=>{
 const s=await delayed(),response=s.read(s.groupB);await s.started;
 if(change==='membership'||change==='membership regrant'){s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(s.groupB);if(change==='membership regrant')s.db.prepare("UPDATE group_memberships SET status='active',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(s.groupB);}
 if(change==='policy')updateGroupPolicy(s.db,requireGroupMember(s.db,s.groupB,'alice'),{revision:1,policy:{publicActivities:true}},time);
 if(change==='epoch')s.db.prepare('INSERT INTO music_account_epochs(group_id,user_id,epoch) VALUES(?,?,1) ON CONFLICT(group_id,user_id) DO UPDATE SET epoch=epoch+1').run(s.groupB,'alice');
 if(change==='profile')s.db.prepare("UPDATE music_profiles SET user_id=NULL WHERE group_id=? AND user_id='alice'").run(s.groupB);
 if(change==='name')s.db.prepare("UPDATE music_profile_fields SET name='B 遲到名稱' WHERE group_id=? AND profile_id=?").run(s.groupB,circleId(102));
 if(change==='selection')s.db.prepare('DELETE FROM music_selections WHERE group_id=? AND profile_id=?').run(s.groupB,circleId(102));
 if(change==='entry')s.db.prepare("UPDATE music_entries SET name='B 遲到詞條' WHERE group_id=?").run(s.groupB);
 if(change==='erasure')s.db.prepare("UPDATE music_profiles SET erased_at='now',user_id=NULL WHERE group_id=? AND id=?").run(s.groupB,circleId(102));
 if(change==='device')s.db.prepare('DELETE FROM browser_sessions WHERE token_hash=?').run(hash('fixture-alice'));
 if(change==='account')s.db.prepare("UPDATE browser_sessions SET user_id='bob' WHERE token_hash=?").run(hash('fixture-alice'));
 const after=snapshot(s.db,s.groupB);s.release();const result=await response;expect(result.statusCode,result.body).toBe(status);expect(result.body).not.toMatch(/B 本人|B 同好|遲到/);expect(snapshot(s.db,s.groupB)).toEqual(after);
});
it('cancels group analysis when its HTTP client disconnects and leaves other requests usable',async()=>{
 let seen!:()=>void,stopped!:()=>void;const started=new Promise<void>(resolve=>{seen=resolve;}),aborted=new Promise<void>(resolve=>{stopped=resolve;});vi.spyOn(circleJobs,'createCircleJobs').mockReturnValue({available:()=>{},close:async()=>{},run:async(_task,signal)=>{seen();await new Promise<void>(resolve=>{signal!.addEventListener('abort',()=>{stopped();resolve();},{once:true});});throw new Error('synthetic cancellation');}});
 const s=await setup(),url=await s.app.listen({host:'127.0.0.1',port:0}),controller=new AbortController(),before=snapshot(s.db,s.groupB),response=fetch(url+'/api/v2/groups/'+s.groupB+'/music/circles',{headers:s.headers(),signal:controller.signal}),rejected=expect(response).rejects.toMatchObject({name:'AbortError'});await started;controller.abort();await rejected;await aborted;expect((await s.app.inject('/api/v2/health')).statusCode).toBe(200);expect(snapshot(s.db,s.groupB)).toEqual(before);
});
it('keeps other-group edits independent during analysis and sends only necessary group data to the worker',async()=>{
 const s=await delayed(),response=s.read(s.groupB);await s.started;expect((await s.app.inject('/api/v2/health')).statusCode).toBe(200);const task=s.run.mock.calls[0]![0];expect(JSON.stringify(task)).not.toMatch(/鏈首|998877|私人|note|gender|contact|token|scope|user_id|sourceFields/);expect(Object.keys(task).sort()).toEqual(['entries','members','minLink']);
 s.db.prepare("UPDATE music_profile_fields SET name='A 另群修改' WHERE group_id=? AND profile_id=?").run(groupA,circleId(3));s.release();const result=await response;expect(result.statusCode,result.body).toBe(200);expect(result.body).not.toContain('A 另群修改');
});
