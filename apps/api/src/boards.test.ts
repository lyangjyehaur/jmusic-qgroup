import {afterEach,expect,it,vi} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,readGroupPolicy,installActivityPlans,requireActivityGrantGroup} from '@qgroup/database';
import {PRIVACY_VERSION} from '@qgroup/contracts';
import {randomUUID} from 'node:crypto';
import {fixture} from '../testsupport/fixture';
import {createGroupApplication} from './group-application';
import {groupAuthorityScope} from './group-security';
const origin='https://mini.test',original='g_'+'a'.repeat(32),cleanups:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanups.splice(0).reverse())await close();});
async function setup(){
 const db=openDatabase(':memory:');fixture(db);const now=()=>new Date('2027-01-01T08:00:00Z');
 migrateGroupIsolation(db,{sourceId:'wechat-board-unit',groupId:original,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:test'},now());installActivityPlans(db);
 const checkText=vi.fn(async()=>({suggest:'pass' as 'pass'|'risky',traceId:'unit'})),wechat={clientId:'wx1234567890abcdef',exchange:async(code:string)=>({subject:'openid-'+code}),checkText};
 const {app}=createGroupApplication({db,origin,now,wechat,qq:{clientId:'12345',authorize:()=>'',exchange:async()=>{throw Error('QQ disabled');}},groupAdmission:{mode:'enforce',directory:'/nonexistent-qgroup-unit',appId:'unit',clientId:'12345',group:'unit',since:now().toISOString()},pairedBackupScheduling:false,activityFormationScheduling:false,botEnabledDefault:false,activityBot:{enabled:false}});
 await app.ready();cleanups.push(async()=>{await app.close();db.close();});
 async function browser(cookie=''){const r=await app.inject({url:'/api/v2/session',headers:{cookie}});expect(r.statusCode,r.body).toBe(200);return {cookie:String(r.headers['set-cookie']??cookie).split(';')[0]!,...r.json()};}
 function call(user:Awaited<ReturnType<typeof browser>>,url:string,method:'GET'|'POST'|'PUT'='GET',payload?:object,key=randomUUID(),groupScope?:string){return app.inject({url,method,payload,headers:{cookie:user.cookie,origin,'x-account-scope':user.scope,'x-csrf-token':user.csrf,'idempotency-key':key,'x-wechat-content-privacy-version':'wechat-text-2027-01-01',...groupScope?{'x-group-scope':groupScope}:{}}});}
 async function login(code:string){const guest=await browser(),requestId=randomUUID();const started=await call(guest,'/api/v2/auth/wechat/start','POST',{requestId,code,confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION});expect(started.statusCode,started.body).toBe(200);const body={requestId,confirm:true,createAccount:true,nickname:code,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION},done=await call(guest,'/api/v2/auth/wechat/finish','POST',body);expect(done.statusCode,done.body).toBe(200);const user=await browser(String(done.headers['set-cookie']).split(';')[0]);return {guest,user,body};}
 async function create(user:Awaited<ReturnType<typeof browser>>,name='我的看板'){const r=await call(user,'/api/v2/boards','POST',{name,confirm:true});expect(r.statusCode,r.body).toBe(200);const id=r.json().id as string,session=await call(user,'/api/v2/groups/'+id+'/session');expect(session.statusCode,session.body).toBe(200);return {id,session:session.json(),base:'/api/v2/groups/'+id};}
 return {db,app,browser,call,login,create,checkText};
}
it('uses WeChat identity without QQ qualification and creates only the caller’s private board',async()=>{
 const s=await setup(),before=s.db.prepare('SELECT * FROM group_memberships WHERE group_id=? ORDER BY user_id').all(original),{guest,user,body}=await s.login('first');
 expect(user).toMatchObject({authenticated:true,groupAccess:{allowed:false,state:'qq_required'},navigationMode:'group_isolated'});
 expect((await s.call(guest,'/api/v2/auth/wechat/finish','POST',body)).headers['set-cookie']).toContain(user.cookie);
 expect((await s.call(user,'/api/v2/boards')).json().groups).toEqual([]);
 for(const url of ['/api/v2/activities','/api/v2/me/music','/api/v2/groups/'+original+'/activities'])expect((await s.call(user,url)).json().code).toBe('GROUP_ACCESS_REQUIRED');
 for(const url of ['/api/v2/me/songs','/api/v2/me/devices','/api/v2/account/privacy'])expect((await s.call(user,url)).statusCode).toBe(200);
 const key=randomUUID(),input={name:'普通用戶看板',confirm:true},first=await s.call(user,'/api/v2/boards','POST',input,key),replay=await s.call(user,'/api/v2/boards','POST',input,key);expect(first.statusCode,first.body).toBe(200);expect(replay.json()).toEqual(first.json());
 const id=first.json().id,userId=(s.db.prepare("SELECT user_id FROM external_identities WHERE provider='wechat'").get() as {user_id:string}).user_id;
 expect(requireGroupMember(s.db,id,userId).role).toBe('admin');expect(readGroupPolicy(s.db,requireGroupMember(s.db,id,userId)).policy).toMatchObject({admission:'self_join',publicActivities:false,publicMusicCatalog:false,publicAnimeCatalog:false});
 expect(s.db.prepare('SELECT * FROM platform_roles WHERE user_id=?').all(userId)).toEqual([]);expect(s.db.prepare('SELECT * FROM group_memberships WHERE group_id=? ORDER BY user_id').all(original)).toEqual(before);
 expect((await s.call(user,'/api/v2/boards/join','POST',{groupId:original,confirm:true})).json().code).toBe('GROUP_ACCESS_REQUIRED');
 expect((await s.call(user,'/api/v2/platform/groups','POST',{name:'平台篡改'})).json().code).toBe('PLATFORM_ROLE_REQUIRED');
 expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('creates activities and surveys in the chosen board, preserves retries, and isolates another board',async()=>{
 const s=await setup(),originalCount=s.db.prepare('SELECT count(*) n FROM events WHERE group_id=?').get(original),{user}=await s.login('owner'),a=await s.create(user,'甲'),b=await s.create(user,'乙');
 const input={values:{title:'独立看板活动',category:'约K',location:'自定场地',startsAt:'2030-01-02T18:00:00+08:00',deadline:'2030-01-01T18:00:00+08:00',capacity:3,timezone:'Asia/Taipei',botEnabled:false,joinOwner:true}},key=randomUUID();
 const draft=await s.call(user,a.base+'/activities/drafts','POST',input,key,a.session.scope);expect(draft.statusCode,draft.body).toBe(200);expect((await s.call(user,a.base+'/activities/drafts','POST',input,key,a.session.scope)).json()).toEqual(draft.json());
 const id=draft.json().id,publish=await s.call(user,a.base+'/activities/'+id+'/draft/publish','POST',{revision:draft.json().revision,confirm:true,acceptConditions:true},randomUUID(),a.session.scope);expect(publish.statusCode,publish.body).toBe(200);
 const events=await s.call(user,a.base+'/activities');expect(events.statusCode,events.body).toBe(200);expect(events.json().events.some((event:{id:string})=>event.id===id)).toBe(true);
 expect((await s.call(user,b.base+'/activities')).json().events).toEqual([]);expect((await s.call(user,b.base+'/activities/'+id)).statusCode).toBe(404);
 const plan=await s.call(user,a.base+'/activity-plans','POST',{action:'create',round:{title:'独立调查',category:'约K',location:'',description:'',deadline:'',privateNames:true,mode:'interest',range:'2030 年'}},randomUUID(),a.session.scope);expect(plan.statusCode,plan.body).toBe(200);
 expect((await s.call(user,b.base+'/activity-plans')).json().plans).toEqual([]);
 expect(s.db.prepare('SELECT count(*) n FROM events WHERE group_id=?').get(original)).toEqual(originalCount);
 expect(s.db.prepare('SELECT count(*) n FROM bot_outbox').get()).toEqual({n:0});expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('retains an exact activity grant for text safety after board membership ends',async()=>{
 const s=await setup(),{user}=await s.login('grant'),board=await s.create(user),draft=await s.call(user,board.base+'/activities/drafts','POST',{values:{title:'授权草稿',category:'约K',location:'本机',startsAt:'2030-01-02T18:00:00+08:00',deadline:'2030-01-01T18:00:00+08:00',capacity:3,timezone:'Asia/Taipei',botEnabled:false}},randomUUID(),board.session.scope);expect(draft.statusCode,draft.body).toBe(200);
 const uid=(s.db.prepare("SELECT user_id FROM external_identities WHERE subject='openid-grant'").get() as {user_id:string}).user_id;s.db.prepare("UPDATE group_memberships SET status='left',revision=revision+1 WHERE group_id=? AND user_id=?").run(board.id,uid);const scope=groupAuthorityScope(user.scope,requireActivityGrantGroup(s.db,board.id,draft.json().id,uid));s.checkText.mockResolvedValue({suggest:'risky',traceId:'unit'});
 const result=await s.call(user,board.base+'/activities/'+draft.json().id+'/draft/publish','POST',{revision:draft.json().revision,confirm:true,acceptConditions:true},randomUUID(),scope);expect(result.statusCode,result.body).toBe(422);expect(result.json().code).toBe('CONTENT_REJECTED');expect(s.db.prepare('SELECT lifecycle FROM events WHERE group_id=? AND id=?').get(board.id,draft.json().id)).toEqual({lifecycle:'draft'});expect((await s.call(user,board.base+'/activities')).statusCode).toBe(404);
});
it('joins a self-join board as a member while denying unknown, private, suspended and original boards',async()=>{
 const s=await setup(),owner=await s.login('host'),board=await s.create(owner.user),second=await s.login('guest');
 expect((await s.call(second.user,board.base+'/activities')).statusCode).toBe(404);
 const body={groupId:board.id,confirm:true},key=randomUUID(),joined=await s.call(second.user,'/api/v2/boards/join','POST',body,key);expect(joined.statusCode,joined.body).toBe(200);expect((await s.call(second.user,'/api/v2/boards/join','POST',body,key)).json()).toEqual(joined.json());
 expect((await s.call(second.user,board.base+'/session')).json().group.role).toBe('member');
 const uid=(s.db.prepare("SELECT user_id FROM external_identities WHERE subject='openid-guest'").get() as {user_id:string}).user_id;s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id=?").run(board.id,uid);
 expect((await s.call(second.user,board.base+'/activities')).statusCode).toBe(404);expect((await s.call(second.user,'/api/v2/boards/join','POST',body)).statusCode).toBe(404);expect((await s.call(second.user,'/api/v2/boards/join','POST',body,key)).statusCode).toBe(404);
 const privateBoard=provisionGroup(s.db,{name:'限制看板',policy:{admission:'listed'}},'offline:test');expect((await s.call(second.user,'/api/v2/boards/join','POST',{groupId:privateBoard.id,confirm:true})).statusCode).toBe(404);
 expect((await s.call(second.user,'/api/v2/boards/join','POST',{groupId:'g_'+'f'.repeat(32),confirm:true})).statusCode).toBe(404);
});
it('requires explicit confirmation, account proof and text safety before a board is created',async()=>{
 const s=await setup(),{user}=await s.login('check'),count=(s.db.prepare('SELECT count(*) n FROM groups').get() as {n:number}).n;
 for(const body of [{name:'未确认'}, {name:'',confirm:true},{name:'伪授权',confirm:true,adminUserIds:['bob']}])expect((await s.call(user,'/api/v2/boards','POST',body)).statusCode).toBe(400);
 s.checkText.mockResolvedValue({suggest:'risky',traceId:'unit'});const rejected=await s.call(user,'/api/v2/boards','POST',{name:'风险名称',confirm:true});expect(rejected.json().code).toBe('CONTENT_REJECTED');expect(s.db.prepare('SELECT count(*) n FROM groups').get()).toEqual({n:count});
});
