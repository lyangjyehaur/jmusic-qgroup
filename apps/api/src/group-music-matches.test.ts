import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requireActivityGrantGroup,changeGroupMemberships,type DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {musicMatchingFixture,matchId} from '../testsupport/music-matching-fixture';
import {createSecurity,accountScope,hash} from './security';
import {groupAuthorityScope} from './group-security';
import {registerHttpResponseValidation} from './http-responses';
import {registerGroupMusicMatches,groupMusicMatches,groupMusicComparison} from './group-music-matches';
import {groupMusicMatchData,resolveGroupMusicProfileId,groupMusicNoteAllowed,groupMusicAvatars} from './group-music-match-data';
import {createGroupAdmission,type AdmissionState} from './group-admission';
import {groupMusicCatalog,groupMusicEntryMembers} from './group-music-catalog-data';
import {musicMatchData} from './music-match-data';
import {registerMusicMatches} from './music-matches';
import {registerMusicContact} from './music-contact';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
const groupA='g_'+'a'.repeat(32),origin='https://matching.invalid',time=new Date('2026-12-06T08:00:00Z');
const cleanups:(()=>Promise<void>)[]=[];afterEach(async()=>{for(const close of cleanups.splice(0).reverse())await close();});
const snapshot=(db:DB,g:string)=>groupOwnedTables.map(t=>db.prepare('SELECT * FROM '+t+' WHERE group_id=?').all(g));
async function setup(){
 const db=openDatabase(':memory:'),old=openDatabase(':memory:');for(const d of [db,old]){fixture(d);musicMatchingFixture(d);}
 migrateGroupIsolation(db,{sourceId:'match',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice','bob']},'offline:unit',time),bMe=matchId(101),bOther=matchId(102);
 for(let n=0;n<4;n++)db.prepare('INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,?,?,?)').run(b.id,'b-'+n,'B 詞條 '+n,n===0?'main':'sub');
 for(const [id,user,name,note] of [[bMe,'alice','B 本人成分','B 本人備註'],[bOther,'bob','B 同好','B 同好備註']]){
  db.prepare("INSERT INTO music_profiles(group_id,id,user_id,revision,updated_at) VALUES(?,?,?,1,'before')").run(b.id,id,user);
  db.prepare("INSERT INTO music_profile_fields(group_id,profile_id,name,note,note_at,gender,gender_public,revision,updated_at) VALUES(?,?,?,?,0,'female',0,0,'before')").run(b.id,id,name,note);
  for(let n=0;n<4;n++)db.prepare('INSERT INTO music_selections(group_id,profile_id,entry_id,level,position) VALUES(?,?,?,?,?)').run(b.id,id,'b-'+n,3,n);
 }
 db.prepare("INSERT INTO music_profile_contacts(group_id,profile_id,contact_qq,source,revision,updated_at) VALUES(?,?,'234567','self_reported',0,'before')").run(b.id,bOther);
 const app=Fastify(),oldApp=Fastify(),security=createSecurity(db,origin,()=>time,'unit'),oldSecurity=createSecurity(old,origin,()=>time,'unit');
 for(const a of [app,oldApp]){await a.register(cookie);registerHttpResponseValidation(a);a.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});}
 registerGroupMusicMatches(app,db,security);registerMusicMatches(oldApp,old,oldSecurity);registerMusicContact(oldApp,old,oldSecurity,()=>time);await app.ready();await oldApp.ready();cleanups.push(async()=>{await app.close();await oldApp.close();db.close();old.close();});
 const headers=(id='alice')=>({cookie:'kanban_session=fixture-'+id,'x-account-scope':accountScope(id)});
 const writeHeaders=(g=groupA,id='alice')=>{const user={kind:'member' as const,id,nickname:id,tokenHash:hash('fixture-'+id),scope:accountScope(id)};return {...headers(id),origin,'x-csrf-token':security.csrf(user),'x-group-scope':groupAuthorityScope(user.scope,requireGroupMember(db,g,id))};};
 const get=(path='music/matches',g=groupA,id='alice')=>app.inject({url:'/api/v2/groups/'+g+'/'+path,headers:headers(id)});
 const post=(query:string,g=groupA,id='alice',path='music/compare')=>app.inject({method:'POST',url:'/api/v2/groups/'+g+'/'+path,headers:writeHeaders(g,id),payload:{query}});
 return {db,old,app,oldApp,groupB:b.id,bMe,bOther,headers,writeHeaders,get,post};
}

it('opts Beta into confirmed departure filtering and preserves default reads and all stored selections',async()=>{
 const s=await setup(),before=(await s.get()).json(),context=requireGroupMember(s.db,groupA,'alice');
 const originalCatalog=groupMusicCatalog(s.db,context,time);
 s.db.prepare("UPDATE group_memberships SET status='left',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(groupA);
 const stored=snapshot(s.db,groupA),after=(await s.get()).json();expect(after).toEqual(before);
 const filtered=await s.get('music/matches?excludeRemoved=1');expect(filtered.statusCode,filtered.body).toBe(200);
 expect(filtered.json().matches.some((row:{member:{id:string}})=>row.member.id===matchId(2))).toBe(false);
 expect((await s.get('music/profiles/'+matchId(2)+'?excludeRemoved=1')).statusCode).toBe(404);
 expect((await s.get('music/profiles/'+matchId(2))).statusCode).toBe(200);
 const catalog=groupMusicCatalog(s.db,context,time,{excludeRemoved:true});
 expect(catalog.entries.find(row=>row.id==='sub-4')!.count).toBe(originalCatalog.entries.find(row=>row.id==='sub-4')!.count-1);
 expect(groupMusicEntryMembers(s.db,context,'sub-4',undefined,{excludeRemoved:true}).members.some(row=>row.id===matchId(2))).toBe(false);
 expect(snapshot(s.db,groupA)).toEqual(stored);
 s.db.prepare("UPDATE group_memberships SET status='active',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(groupA);
 expect((await s.get('music/matches?excludeRemoved=1')).json()).toEqual(before);
});

it('preserves original rankings, familiarity, profile lookup and note visibility after group migration',async()=>{
 const s=await setup();expect(groupMusicMatchData(s.db,requireGroupMember(s.db,groupA,'alice'))).toEqual(musicMatchData(s.old));
 for(const sort of ['rare','familiar']){
  const original=await s.oldApp.inject({url:'/api/v2/music/matches?sort='+sort,headers:s.headers()}),scoped=await s.get('music/matches?sort='+sort);expect(scoped.statusCode,scoped.body).toBe(200);expect(scoped.json()).toEqual(original.json());
  const share=await s.oldApp.inject({url:'/api/v2/me/music/share?sort='+sort,headers:s.headers()});expect((await s.get('me/music/share?sort='+sort)).json()).toEqual(share.json());
 }
 for(const query of [matchId(2),matchId(3),'20003','345678']){
  const original=await s.oldApp.inject({method:'POST',url:'/api/v2/music/compare',headers:s.writeHeaders(),payload:{query}});expect((await s.post(query)).json()).toEqual(original.json());
  const profile=await s.oldApp.inject({method:'POST',url:'/api/v2/music/profiles/lookup',headers:s.writeHeaders(),payload:{query}});expect((await s.post(query,groupA,'alice','music/profiles/lookup')).json()).toEqual(profile.json());
 }
 expect((await s.get('music/profiles/'+matchId(2))).json().note).toBe('留言 共同最多');expect((await s.get('music/profiles/'+matchId(3))).json().note).toBe('');
 expect((await s.get('music/profiles/'+matchId(1))).json()).toMatchObject({note:'留言 我的成分',gender:'不可外洩性別'});
});

it('uses local entries, weights, aliases, contacts and notes for the same account in each group',async()=>{
 const s=await setup(),before=snapshot(s.db,groupA),a=(await s.get()).json(),b=await s.get('music/matches',s.groupB);expect(b.statusCode,b.body).toBe(200);expect(b.json()).toMatchObject({me:{id:s.bMe,name:'B 本人成分'},matches:[{member:{id:s.bOther,name:'B 同好',note:'B 同好備註'}}]});expect(b.body).not.toContain('留言 共同最多');
 expect((await s.post('234567',s.groupB)).json().other.id).toBe(s.bOther);expect((await s.post('234567')).json().other.id).toBe(matchId(2));
 expect((await s.get('me/music/share',s.groupB)).json()).toMatchObject({profileId:s.bMe,topMatch:{id:s.bOther}});
 s.db.prepare('DELETE FROM music_selections WHERE group_id=? AND profile_id=?').run(s.groupB,s.bOther);expect((await s.get('music/matches',s.groupB)).json().matches).toEqual([]);expect((await s.get()).json()).toEqual(a);expect(snapshot(s.db,groupA)).toEqual(before);
});

it('rejects foreign profile IDs, guessed viewers and invalid paths without revealing another group',async()=>{
 const s=await setup();const missing=await s.post('missing',s.groupB),foreign=await s.post(matchId(2),s.groupB);expect(foreign.statusCode).toBe(404);expect(foreign.json()).toEqual(missing.json());
 expect((await s.get('music/profiles/'+matchId(2),s.groupB)).statusCode).toBe(404);expect((await s.get('music/profiles/'+s.bOther)).statusCode).toBe(404);expect((await s.post(s.bMe,s.groupB)).json().code).toBe('COMPARE_SELF');
 expect((await s.get('music/profiles/234567/comparison')).statusCode).toBe(400);expect((await s.get('music/matches?sort=other')).statusCode).toBe(400);expect((await s.get('music/matches?me=bob')).statusCode).toBe(400);
 expect((await s.app.inject({method:'POST',url:'/api/v2/groups/'+groupA+'/music/compare',headers:s.writeHeaders(),payload:{query:matchId(2),viewer:s.bMe}})).statusCode).toBe(400);
});

it('revalidates membership, own profile, scope and CSRF for comparison and card reads',async()=>{
 const s=await setup(),url='/api/v2/groups/'+s.groupB+'/music/compare';
 for(const [override,status] of [[{cookie:''},401],[{'x-account-scope':'wrong'},409],[{origin:'https://evil.invalid'},403],[{'x-csrf-token':'wrong'},403],[{'x-group-scope':s.writeHeaders()['x-group-scope']},409]] as const)expect((await s.app.inject({method:'POST',url,headers:{...s.writeHeaders(s.groupB),...override},payload:{query:s.bOther}})).statusCode).toBe(status);
 s.db.prepare("UPDATE music_profiles SET user_id=NULL WHERE group_id=? AND id=?").run(s.groupB,s.bMe);expect((await s.get('music/matches',s.groupB)).json().code).toBe('MUSIC_PROFILE_REQUIRED');expect((await s.get('me/music/share',s.groupB)).json()).toMatchObject({profileId:null,name:'小青',topMatch:null});
 changeGroupMemberships(s.db,requireGroupMember(s.db,s.groupB,'bob'),{members:[{userId:'alice',role:'member',status:'suspended',revision:1}]},time);expect((await s.get('music/matches',s.groupB)).statusCode).toBe(404);expect((await s.get()).statusCode).toBe(200);
});

it('excludes retired and erased profiles and refreshes first-match note permission without cross-group effects',async()=>{
 const s=await setup(),context=requireGroupMember(s.db,groupA,'alice');expect(groupMusicNoteAllowed(s.db,context,matchId(2))).toBe(true);expect(groupMusicNoteAllowed(s.db,context,s.bOther)).toBe(false);
 const beforeB=snapshot(s.db,s.groupB);s.db.prepare('DELETE FROM music_selections WHERE group_id=? AND profile_id=?').run(groupA,matchId(2));expect((await s.get('music/profiles/'+matchId(2))).json().note).toBe('');expect(groupMusicNoteAllowed(s.db,context,matchId(2))).toBe(false);
 s.db.prepare("INSERT INTO music_documents VALUES(?,'profile_retirement',0,?)").run(groupA,JSON.stringify({profileId:matchId(3)}));expect((await s.post('345678')).statusCode).toBe(404);expect((await s.get('music/profiles/'+matchId(3))).statusCode).toBe(404);
 s.db.prepare('UPDATE music_profiles SET erased_at=? WHERE group_id=? AND id=?').run(time.toISOString(),groupA,matchId(4));expect((await s.get()).json().matches.some((m:{member:{id:string}})=>m.member.id===matchId(4))).toBe(false);expect(snapshot(s.db,s.groupB)).toEqual(beforeB);
});

it('uses only this group source order for ties and keeps all comparison reads free of writes',async()=>{
 const s=await setup(),context=requireGroupMember(s.db,groupA,'alice'),a=groupMusicMatches(s.db,context,'rare');
 s.db.prepare("INSERT INTO music_documents VALUES(?,'source_rebase',0,'{}')").run(s.groupB);s.db.prepare("INSERT INTO music_documents VALUES(?,'profile_source',0,?)").run(s.groupB,JSON.stringify({profileId:s.bOther}));expect(groupMusicMatches(s.db,context,'rare')).toEqual(a);
 const before=snapshot(s.db,groupA),other=snapshot(s.db,s.groupB),changes=s.db.prepare('SELECT total_changes() n').get();
 expect((await s.get()).statusCode).toBe(200);expect((await s.post(matchId(2))).statusCode).toBe(200);expect((await s.get('music/profiles/'+matchId(2)+'/comparison')).json()).toEqual(groupMusicComparison(s.db,context,matchId(2)));expect(resolveGroupMusicProfileId(s.db,context,'234567')).toBe(matchId(2));
 expect(s.db.prepare('SELECT total_changes() n').get()).toEqual(changes);expect(snapshot(s.db,groupA)).toEqual(before);expect(snapshot(s.db,s.groupB)).toEqual(other);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});

it('limits shared account avatars to active profiles in the requested group and QQ app',async()=>{
 const s=await setup(),a=requireGroupMember(s.db,groupA,'alice'),b=requireGroupMember(s.db,s.groupB,'alice');
 s.db.exec("INSERT INTO external_identities VALUES('qq','current','subject','bob','external','before'); INSERT INTO external_profiles VALUES('qq','current','bob','http://q1.qlogo.cn/avatar'); INSERT INTO external_identities VALUES('qq','other','subject','bob','external','before'); INSERT INTO external_profiles VALUES('qq','other','bob','https://q1.qlogo.cn/wrong')");
 expect([...groupMusicAvatars(s.db,a,'current')]).toEqual([[matchId(2),'https://q1.qlogo.cn/avatar']]);expect([...groupMusicAvatars(s.db,b,'current')]).toEqual([[s.bOther,'https://q1.qlogo.cn/avatar']]);
 expect(groupMusicMatches(s.db,b,'rare','current').matches[0]!.member.avatarUrl).toBe('https://q1.qlogo.cn/avatar');expect(groupMusicAvatars(s.db,b).size).toBe(0);
 s.db.prepare("UPDATE music_profiles SET erased_at='now',user_id=NULL WHERE group_id=? AND id=?").run(s.groupB,s.bOther);expect(groupMusicAvatars(s.db,b,'current').size).toBe(0);expect(groupMusicAvatars(s.db,a,'current').size).toBe(1);
 s.db.prepare("UPDATE external_profiles SET avatar_url='https://evil.invalid/private' WHERE client_id='current'").run();expect(groupMusicAvatars(s.db,a,'current').size).toBe(0);
});

it('does not extend a retained activity grant into group matching, contact lookup or avatars',async()=>{
 const s=await setup();s.db.prepare("INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,'invite','bob',?)").run(groupA,time.toISOString());
 s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(groupA);
 const guest=requireActivityGrantGroup(s.db,groupA,'invite','bob');expect(guest.authority).toBe('resource');
 for(const read of [()=>groupMusicMatchData(s.db,guest),()=>resolveGroupMusicProfileId(s.db,guest,'234567'),()=>groupMusicAvatars(s.db,guest,'current'),()=>groupMusicMatches(s.db,guest,'rare')])expect(read).toThrow();
 for(const path of ['music/matches','me/music/share','music/profiles/'+matchId(2)])expect((await s.get(path,groupA,'bob')).statusCode).toBe(404);
 expect((await s.get('music/matches',s.groupB,'bob')).statusCode).toBe(200);
});

it.each(['left','suspended'])('hides %s members from discovery, direct cards, comparison and counts while retaining records',async status=>{
 const s=await setup(),group=s.groupB,context=requireGroupMember(s.db,group,'alice');
 const before=s.db.prepare('SELECT * FROM music_selections WHERE group_id=? AND profile_id=?').all(group,s.bOther);
 expect(groupMusicCatalog(s.db,context,time,{}).entries[0]!.count).toBe(2);
 s.db.prepare('UPDATE group_memberships SET status=?,revision=revision+1 WHERE group_id=? AND user_id=?').run(status,group,'bob');
 const matches=await s.get('music/matches',group);expect(matches.statusCode,matches.body).toBe(200);expect(matches.json().matches).toEqual([]);expect((await s.get('me/music/share',group)).json().topMatch).toBeNull();
 for(const suffix of ['', '/comparison'])expect((await s.get('music/profiles/'+s.bOther+suffix,group)).statusCode).toBe(404);
 expect((await s.post('234567',group)).statusCode).toBe(404);expect((await s.post('234567',group,'alice','music/profiles/lookup')).statusCode).toBe(404);
 expect(groupMusicCatalog(s.db,context,time,{}).entries.every(entry=>entry.count===1)).toBe(true);
 expect(groupMusicEntryMembers(s.db,context,'b-0',undefined,{}).members.map(member=>member.id)).toEqual([s.bMe]);
 expect(s.db.prepare('SELECT * FROM music_selections WHERE group_id=? AND profile_id=?').all(group,s.bOther)).toEqual(before);
 // History/locks keep the original storage projection.
 expect(groupMusicCatalog(s.db,context,time).entries[0]!.count).toBe(2);
});

it.each(['removed','pending','unavailable'] as const)('preserves original discovery under observer %s and keeps foreign-group isolation',async state=>{
 const s=await setup(),context=requireGroupMember(s.db,groupA,'alice');

 // Bind this legacy fixture to a real account so qualification is verifiable.
 s.db.prepare('UPDATE music_profiles SET user_id=? WHERE group_id=? AND id=?').run('bob',groupA,matchId(2));
 const admission={...createGroupAdmission(s.db,undefined,()=>time),enabled:true,checkMany:(ids:string[])=>({mode:'enforce' as const,available:state!=='unavailable',checkedAt:time.toISOString(),authoritySince:time.toISOString(),accounts:new Map(ids.map(id=>[id,{mode:'enforce' as const,state:(id==='bob'?state:'allowed') as AdmissionState,allowed:id!=='bob',confirmedAt:null}]))})};
 const access={admission};
 expect(groupMusicComparison(s.db,context,matchId(2),undefined,access)).toEqual(groupMusicComparison(s.db,context,matchId(2)));
 expect(groupMusicMatches(s.db,context,'rare',undefined,access)).toEqual(groupMusicMatches(s.db,context,'rare'));
 expect(groupMusicEntryMembers(s.db,context,'main-0',undefined,access)).toEqual(groupMusicEntryMembers(s.db,context,'main-0'));
 expect(groupMusicCatalog(s.db,context,time,access)).toEqual(groupMusicCatalog(s.db,context,time));
 const filtered=groupMusicMatches(s.db,context,'rare',undefined,{...access,excludeRemoved:true});
 expect(filtered.matches.some(row=>row.member.id===matchId(2))).toBe(state!=='removed');
 expect(groupMusicMatches(s.db,requireGroupMember(s.db,s.groupB,'alice'),'rare',undefined,access).matches[0]!.member.id).toBe(s.bOther);
 expect(s.db.prepare('SELECT count(*) AS n FROM music_selections WHERE group_id=? AND profile_id=?').get(groupA,matchId(2))).toMatchObject({n:5});

});

it('keeps original calculations independent of observer changes between requests',async()=>{
 const s=await setup(),context=requireGroupMember(s.db,groupA,'alice');
 s.db.prepare('UPDATE music_profiles SET user_id=? WHERE group_id=? AND id=?').run('bob',groupA,matchId(2));
 let reads=0,eligible=true;
 const access={admission:{...createGroupAdmission(s.db,undefined,()=>time),enabled:true,checkMany:(ids:string[])=>{
   reads++;
   return {mode:'enforce' as const,available:true,checkedAt:time.toISOString(),authoritySince:time.toISOString(),
     accounts:new Map(ids.map(id=>{const allowed=eligible||id!=='bob';return [id,{mode:'enforce' as const,state:(allowed?'allowed':'removed') as AdmissionState,allowed,confirmedAt:null}] as const;}))};
 }}};
 expect(groupMusicComparison(s.db,context,matchId(2),undefined,access).other.id).toBe(matchId(2));
 expect(reads).toBe(0);
 eligible=false;
 expect(groupMusicComparison(s.db,context,matchId(2),undefined,access).other.id).toBe(matchId(2));
 expect(reads).toBe(0);
 groupMusicCatalog(s.db,context,time,access);
 expect(reads).toBe(0);
});
