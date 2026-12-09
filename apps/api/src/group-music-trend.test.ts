import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {afterEach,expect,it,vi} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requirePublicMusicCatalogGroup,requireGroupTask,updateGroupPolicy,updateGroupState,requirePlatformRole,type DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {musicTrendFixture} from '../testsupport/music-trend-fixture';
import {createSecurity,accountScope} from './security';
import {registerHttpResponseValidation} from './http-responses';
import {registerGroupMusicTrend,readGroupMusicTrend,groupMusicTrendProfiles,groupMusicTrendCounts,groupMusicTrendHistory,sampleGroupMusicTrend,sampleActiveGroupMusicTrends,startGroupMusicTrendSampler} from './group-music-trend';
import {registerMusicTrend,readMusicTrend} from './music-trend';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
const groupA='g_'+'a'.repeat(32),origin='https://trend.invalid',time=new Date('2026-11-17T08:00:00.125Z');
const cleanups:(()=>Promise<void>)[]=[];afterEach(async()=>{vi.useRealTimers();for(const close of cleanups.splice(0).reverse())await close();});
const snapshot=(db:DB,g:string)=>groupOwnedTables.map(t=>db.prepare('SELECT * FROM '+t+' WHERE group_id=?').all(g));
async function setup(){
 const db=openDatabase(':memory:'),old=openDatabase(':memory:');for(const d of [db,old]){fixture(d);musicTrendFixture(d,time);d.prepare('INSERT INTO user_admin_roles VALUES(?,1,1,?)').run('alice',time.toISOString());}
 migrateGroupIsolation(db,{sourceId:'trend',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);const b=provisionGroup(db,{name:'B',adminUserIds:['alice','bob']},'offline:unit',time);
 db.prepare("INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,'b-entry','B 趨勢詞','sub')").run(b.id);db.prepare("INSERT INTO music_entry_details(group_id,entry_id,category,aliases_json,created_by,created_at_json,updated_at_json) VALUES(?,'b-entry','歌手','[]','',?,'null')").run(b.id,JSON.stringify(time.getTime()/1000));
 for(const [id,user] of [['b-profile','alice'],['b-other','bob']]){db.prepare('INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,1,?)').run(b.id,id,user,time.toISOString());db.prepare("INSERT INTO music_profile_fields(group_id,profile_id,name,note,note_at,gender,gender_public,revision,updated_at) VALUES(?,?,?,'B 私人備註',0,'B 私人性別',0,0,?)").run(b.id,id,'B 本人成分 '+user,time.toISOString());db.prepare("INSERT INTO music_selections(group_id,profile_id,entry_id,level,position) VALUES(?,?,'b-entry',3,0)").run(b.id,id);}
 const app=Fastify(),oldApp=Fastify(),security=createSecurity(db,origin,()=>time,'unit'),oldSecurity=createSecurity(old,origin,()=>time,'unit');for(const a of [app,oldApp]){await a.register(cookie);registerHttpResponseValidation(a);a.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});}registerGroupMusicTrend(app,db,security,()=>time);registerMusicTrend(oldApp,old,oldSecurity,()=>time);await app.ready();await oldApp.ready();cleanups.push(async()=>{await app.close();await oldApp.close();db.close();old.close();});
 const headers=(id='alice')=>({cookie:'kanban_session=fixture-'+id,'x-account-scope':accountScope(id)}),get=(g=groupA,path='music/trend',id='alice')=>app.inject({url:'/api/v2/groups/'+g+'/'+path,headers:headers(id)});return {db,old,app,oldApp,groupB:b.id,headers,get};
}
it('preserves source trend history, counts, creation ordering and recent-member projection',async()=>{
 const s=await setup(),context=requireGroupMember(s.db,groupA,'alice');expect(readGroupMusicTrend(s.db,context,time)).toEqual(readMusicTrend(s.old,time));const members=await s.oldApp.inject({url:'/api/v2/music/trend/members',headers:s.headers()});expect((await s.get(groupA,'music/trend/members')).json()).toEqual(members.json());expect(groupMusicTrendProfiles(s.db,context)).toHaveLength(10);
});
it('keeps weights, entries, profiles and historical samples inside their group without writes',async()=>{
 const s=await setup(),before=snapshot(s.db,groupA),beforeB=snapshot(s.db,s.groupB),changes=s.db.prepare('SELECT total_changes() n').get(),b=await s.get(s.groupB);expect(b.statusCode,b.body).toBe(200);expect(b.json()).toMatchObject({totals:{entries:1,members:2},new7d:{entries:1,members:2},recentEntries:[{id:'b-entry',name:'B 趨勢詞',count:2}]});expect(b.body).not.toMatch(/我的成分|共同最多|b-profile|b-other|私人|note|gender|contact|user_id|scope/);expect(groupMusicTrendCounts(s.db,requireGroupMember(s.db,s.groupB,'alice'))).toEqual({'b-entry':2});expect(snapshot(s.db,groupA)).toEqual(before);expect(snapshot(s.db,s.groupB)).toEqual(beforeB);expect(s.db.prepare('SELECT total_changes() n').get()).toEqual(changes);
});
it('gates public aggregates independently from member identities, validates scopes and rejects overrides',async()=>{
 const s=await setup(),base='/api/v2/groups/'+s.groupB+'/music/trend';expect((await s.app.inject({url:base})).statusCode).toBe(404);expect((await s.app.inject({url:'/api/v2/groups/'+groupA+'/music/trend'})).statusCode).toBe(200);expect((await s.app.inject({url:base+'/members'})).statusCode).toBe(401);expect((await s.app.inject({url:base+'/members',headers:{...s.headers(),'x-account-scope':'wrong'}})).statusCode).toBe(409);for(const suffix of ['?viewer=bob','/members?qq=10001'])expect((await s.app.inject({url:base+suffix,headers:s.headers()})).statusCode).toBe(400);
 s.db.prepare("UPDATE music_profiles SET user_id=NULL WHERE group_id=? AND user_id='alice'").run(s.groupB);expect((await s.get(s.groupB)).statusCode).toBe(200);expect((await s.get(s.groupB,'music/trend/members')).statusCode).toBe(403);
});
it('samples only through sealed internal task authority and preserves other groups and non-trend tables',async()=>{
 const s=await setup(),before=snapshot(s.db,groupA),context=requireGroupTask(s.db,s.groupB,'music_trend'),member=requireGroupMember(s.db,s.groupB,'alice'),publicContext=requirePublicMusicCatalogGroup(s.db,groupA);expect(()=>sampleGroupMusicTrend(s.db,member,time)).toThrow();expect(()=>sampleGroupMusicTrend(s.db,publicContext,time)).toThrow();expect(()=>sampleGroupMusicTrend(s.db,{...context},time)).toThrow();expect(()=>readGroupMusicTrend(s.db,context,time)).toThrow();
 const asOf=new Date(Math.trunc(time.getTime()/1000)*1000),otherBefore=groupOwnedTables.filter(t=>t!=='music_documents').map(t=>s.db.prepare('SELECT * FROM '+t+' WHERE group_id=?').all(s.groupB));expect(sampleGroupMusicTrend(s.db,context,asOf)).toBe(true);expect(sampleGroupMusicTrend(s.db,context,asOf)).toBe(false);expect(sampleGroupMusicTrend(s.db,context,new Date(asOf.getTime()+1769*1000))).toBe(false);expect(sampleGroupMusicTrend(s.db,context,new Date(asOf.getTime()-600*1000))).toBe(false);expect(sampleGroupMusicTrend(s.db,context,new Date(asOf.getTime()+1800*1000))).toBe(true);
 for(let n=2;n<=65;n++)expect(sampleGroupMusicTrend(s.db,context,new Date(asOf.getTime()+n*1800*1000))).toBe(true);const docs=s.db.prepare("SELECT payload_json FROM music_documents WHERE group_id=? AND kind='trend_sample' ORDER BY position").all(s.groupB) as {payload_json:string}[];expect(docs).toHaveLength(48);expect(JSON.stringify(docs)).not.toMatch(/b-profile|alice|bob|private|gender|contact|token|scope/);expect(JSON.parse(docs.at(-1)!.payload_json).counts).toEqual({'b-entry':2});expect(snapshot(s.db,groupA)).toEqual(before);expect(groupOwnedTables.filter(t=>t!=='music_documents').map(t=>s.db.prepare('SELECT * FROM '+t+' WHERE group_id=?').all(s.groupB))).toEqual(otherBefore);
});
it('isolates malformed history and continues sampling other active groups without changing failed group state',async()=>{
 const s=await setup();s.db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'trend_sample',0,?)").run(s.groupB,JSON.stringify({t:1,counts:{bad:-1}}));const before=snapshot(s.db,s.groupB),errors:{groupId:string;code:string}[]=[];sampleActiveGroupMusicTrends(s.db,time,(groupId,error)=>errors.push({groupId,code:(error as DomainError).code}));expect(errors).toEqual([{groupId:s.groupB,code:'TREND_HISTORY_INVALID'}]);expect(snapshot(s.db,s.groupB)).toEqual(before);expect(s.db.prepare("SELECT count(*) n FROM music_documents WHERE group_id=? AND kind='trend_sample'").get(groupA)).toEqual({n:1});expect((await s.get()).statusCode).toBe(200);expect((await s.get(s.groupB)).json().code).toBe('TREND_HISTORY_INVALID');
});
it('preserves historical aggregates after profile erasure while removing live counts and new-member names',async()=>{
 const s=await setup(),context=requireGroupTask(s.db,s.groupB,'music_trend');sampleGroupMusicTrend(s.db,context,time);const history=groupMusicTrendHistory(s.db,context);s.db.prepare("UPDATE music_profiles SET erased_at='now',user_id=NULL WHERE group_id=? AND id='b-other'").run(s.groupB);expect(groupMusicTrendHistory(s.db,context)).toEqual(history);expect((await s.get(s.groupB)).json().totals.members).toBe(1);expect((await s.get(s.groupB,'music/trend/members')).json().members.map((m:{id:string})=>m.id)).toEqual(['b-profile']);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('invalidates task and public contexts after policy changes and skips disabled groups',async()=>{
 const s=await setup(),task=requireGroupTask(s.db,s.groupB,'music_trend');updateGroupPolicy(s.db,requireGroupMember(s.db,s.groupB,'alice'),{revision:1,policy:{publicMusicCatalog:true}},time);expect(()=>sampleGroupMusicTrend(s.db,task,time)).toThrow();expect((await s.app.inject({url:'/api/v2/groups/'+s.groupB+'/music/trend'})).statusCode).toBe(200);
 s.db.prepare("INSERT INTO platform_roles(user_id,role,active,revision,updated_at) VALUES('alice','group_operations',1,1,?)").run(time.toISOString());updateGroupState(s.db,requirePlatformRole(s.db,'alice','group_operations'),s.groupB,{revision:1,status:'disabled'},time);const before=snapshot(s.db,s.groupB);sampleActiveGroupMusicTrends(s.db,time,()=>{throw Error('unexpected group failure');});expect(snapshot(s.db,s.groupB)).toEqual(before);expect(()=>requireGroupTask(s.db,s.groupB,'music_trend')).toThrow();
});
it('schedules at source half-hour boundaries, stops cleanly and keeps legacy schema out of group sampling',async()=>{
 const s=await setup();vi.useFakeTimers();let clock=new Date(time);const stop=startGroupMusicTrendSampler(s.db,()=>clock,()=>{throw Error('unexpected group failure');});cleanups.push(async()=>stop());const count=()=>s.db.prepare("SELECT count(*) n FROM music_documents WHERE group_id=? AND kind='trend_sample'").get(s.groupB);expect(count()).toEqual({n:1});clock=new Date('2026-11-17T08:30:00Z');await vi.advanceTimersByTimeAsync(1800*1000);expect(count()).toEqual({n:2});stop();clock=new Date('2026-11-17T09:00:00Z');await vi.advanceTimersByTimeAsync(1800*1000);expect(count()).toEqual({n:2});expect(()=>startGroupMusicTrendSampler(s.old,()=>clock,()=>{})).toThrow();
});
it('contains privacy guard failures at timer boundaries and resumes sampling only after evidence is readable',async()=>{
 const s=await setup();vi.useFakeTimers();let clock=new Date(time),blocked=true;
 const errors:unknown[]=[],guard=()=>{if(blocked)throw Error('Synthetic unreadable privacy evidence');};
 const stop=startGroupMusicTrendSampler(s.db,()=>clock,(groupId,error)=>{expect(groupId).toBeUndefined();errors.push(error);},guard);cleanups.push(async()=>stop());
 const count=()=>s.db.prepare("SELECT count(*) n FROM music_documents WHERE group_id=? AND kind='trend_sample'").get(s.groupB);
 expect(count()).toEqual({n:0});expect(errors).toHaveLength(1);
 clock=new Date('2026-11-17T08:30:00Z');await vi.advanceTimersByTimeAsync(1800*1000);expect(count()).toEqual({n:0});expect(errors).toHaveLength(2);
 blocked=false;clock=new Date('2026-11-17T09:00:00Z');await vi.advanceTimersByTimeAsync(1800*1000);expect(count()).toEqual({n:1});stop();
 clock=new Date('2026-11-17T09:30:00Z');await vi.advanceTimersByTimeAsync(1800*1000);expect(count()).toEqual({n:1});expect(errors).toHaveLength(2);
});
