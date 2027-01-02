import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,installActivityPlans} from '@qgroup/database';
import {PRIVACY_VERSION,ReservationSession,ReservationActivities} from '@qgroup/contracts';
import {randomUUID} from 'node:crypto';
import {fixture} from '../testsupport/fixture';
import {createGroupApplication} from './group-application';
const original='g_'+'a'.repeat(32),origin='https://mini.test',cleanups:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanups.splice(0))await close()});
async function setup(){
 const db=openDatabase(':memory:');fixture(db);const now=()=>new Date('2027-01-02T08:00:00Z');
 migrateGroupIsolation(db,{sourceId:'reservation-test',groupId:original,name:'Original',membershipBasis:'existing_site_accounts',actorRef:'offline:test'},now());installActivityPlans(db);
 const {app}=createGroupApplication({db,origin,now,qq:{clientId:'12345',authorize:()=>'',exchange:async()=>{throw Error('QQ disabled in unit test')}},wechat:{clientId:'wx1234567890abcdef',exchange:async(code:string)=>({subject:code}),checkText:async()=>({suggest:'pass',traceId:'unit'})},groupAdmission:{mode:'enforce',directory:'/nonexistent-qgroup-test',appId:'unit',clientId:'12345',group:'unit',since:now().toISOString()},pairedBackupScheduling:false,musicTrendSampling:false,activityFormationScheduling:false,botEnabledDefault:false,activityBot:{enabled:false}});
 await app.ready();cleanups.push(async()=>{await app.close();db.close()});
 async function session(cookie=''){const r=await app.inject({url:'/api/v2/session',headers:{cookie}});expect(r.statusCode,r.body).toBe(200);return {...r.json(),cookie:String(r.headers['set-cookie']??cookie).split(';')[0]}};
 function call(user:Awaited<ReturnType<typeof session>>,url:string,method:'GET'|'POST'|'PUT'='GET',payload?:object,scope?:string,key=randomUUID()){
  return app.inject({url,method,payload,headers:{cookie:user.cookie,origin,'x-account-scope':user.scope,'x-csrf-token':user.csrf,'idempotency-key':key,'x-wechat-content-privacy-version':'wechat-text-2027-01-01',...scope?{'x-group-scope':scope}:{}}});
 }
 async function login(code:string){const guest=await session(),requestId=randomUUID();expect((await call(guest,'/api/v2/auth/wechat/start','POST',{requestId,code,confirm:true,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION})).statusCode).toBe(200);const done=await call(guest,'/api/v2/auth/wechat/finish','POST',{requestId,confirm:true,createAccount:true,nickname:code,acceptPrivacy:true,privacyVersion:PRIVACY_VERSION});expect(done.statusCode,done.body).toBe(200);return session(String(done.headers['set-cookie']).split(';')[0])}
 async function workspace(user:Awaited<ReturnType<typeof session>>){const result=await call(user,'/api/v2/reservations/workspace','POST',{confirm:true});expect(result.statusCode,result.body).toBe(200);return ReservationSession.parse(result.json()).workspace!}
 async function publish(user:Awaited<ReturnType<typeof session>>,place:Awaited<ReturnType<typeof workspace>>,title:string){const r=await call(user,'/api/v2/groups/'+place.id+'/activities/drafts','POST',{values:{title,category:'其他',location:'Venue',startsAt:'2030-01-02T18:00:00+08:00',deadline:'2030-01-01T18:00:00+08:00',capacity:3,timezone:'Asia/Shanghai',visibility:'invitation',botEnabled:false,joinOwner:false},publish:true,confirm:true,acceptConditions:true},place.scope);expect(r.statusCode,r.body).toBe(200);return r.json().id as string}
 return {db,app,session,call,login,workspace,publish};
}
it('creates exactly one private reservation workspace and keeps original memberships and bot work unchanged',async()=>{
 const s=await setup(),before=s.db.prepare('SELECT * FROM group_memberships WHERE group_id=? ORDER BY user_id').all(original),user=await s.login('owner');
 expect((await s.call(user,'/api/v2/reservations/session')).json()).toEqual({workspace:null});
 for(const payload of [{},{confirm:false},{confirm:true,name:'arbitrary board'}])expect((await s.call(user,'/api/v2/reservations/workspace','POST',payload)).statusCode).toBe(400);
 const own=await s.workspace(user);expect(await s.workspace(user)).toEqual(own);
 
 const other=await s.login('other');expect((await s.call(other,'/api/v2/boards/join','POST',{groupId:own.id,confirm:true})).statusCode).toBe(404);
 expect((await s.call(other,'/api/v2/groups/'+own.id+'/activities')).statusCode).toBe(404);
 const id=await s.publish(user,own,'Reservation');
 const listed=await s.call(user,'/api/v2/reservations/activities');expect(listed.statusCode,listed.body).toBe(200);expect(ReservationActivities.parse(listed.json()).events.map(e=>e.id)).toEqual([id]);
 expect((await s.call(other,'/api/v2/reservations/activities')).json().events).toEqual([]);
 expect((await s.call(user,'/api/v2/reservations/activities?groupId='+own.id)).statusCode).toBe(400);
 expect(s.db.prepare('SELECT * FROM group_memberships WHERE group_id=? ORDER BY user_id').all(original)).toEqual(before);
 expect(s.db.prepare('SELECT count(*) n FROM bot_outbox').get()).toEqual({n:0});expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('accepts only the invited activity, registers with exact conditions, recovers receipts and withdraws without board membership',async()=>{
 const s=await setup(),owner=await s.login('host'),own=await s.workspace(owner),id=await s.publish(owner,own,'Invited activity'),second=await s.publish(owner,own,'Other activity'),guest=await s.login('participant'),base='/api/v2/groups/'+own.id+'/activities/'+id;
 const shared=await s.call(owner,base+'/share');expect(shared.statusCode,shared.body).toBe(200);const token=shared.json().path.split('/').at(-1);
 expect((await s.call(guest,base+'/session')).statusCode).toBe(404);
 expect((await s.call(guest,base+'/access/'+'x'.repeat(32))).statusCode).toBe(404);
 const preview=await s.call(guest,base+'/access/'+token);expect(preview.statusCode,preview.body).toBe(200);expect(preview.json().title).toBe('Invited activity');
 const key=randomUUID(),input={revision:preview.json().revision,confirm:true};
 expect((await s.call(guest,base+'/access/'+token+'/accept','POST',input,'0'.repeat(64))).statusCode).toBe(409);
 const accepted=await s.call(guest,base+'/access/'+token+'/accept','POST',input,preview.json().scope,key);expect(accepted.statusCode,accepted.body).toBe(200);
 expect((await s.call(guest,base+'/access/'+token+'/accept','POST',input,preview.json().scope,key)).json()).toEqual(accepted.json());
 const details=await s.call(guest,base+'/session');expect(details.statusCode,details.body).toBe(200);expect(details.json().authority).toBe('resource');let scope=details.json().scope;
 expect((await s.call(guest,'/api/v2/groups/'+own.id+'/activities/'+second)).statusCode).toBe(404);
 expect((await s.call(guest,'/api/v2/groups/'+own.id+'/activities')).statusCode).toBe(404);
 const context=await s.call(guest,base+'/registration');expect(context.statusCode,context.body).toBe(200);
 const values={revision:context.json().revision,people:[{isSelf:true,name:'',note:'',payerKind:'self'}],queueMode:'individual',intent:'registered'};
 const allocation=await s.call(guest,base+'/registration/preview','POST',values,scope);expect(allocation.statusCode,allocation.body).toBe(200);
 const body={...values,revision:allocation.json().revision,previewToken:allocation.json().token,conditionsVersion:allocation.json().conditionsVersion,acceptConditions:true,acceptPartial:false,confirm:true},signupKey=randomUUID();
 const registered=await s.call(guest,base+'/registration','POST',body,scope,signupKey);expect(registered.statusCode,registered.body).toBe(200);
 const receipt=await s.call(guest,'/api/v2/groups/'+own.id+'/activities/operation-results/'+signupKey);expect(receipt.statusCode,receipt.body).toBe(200);expect(receipt.json().state).toBe('completed');
 expect(ReservationActivities.parse((await s.call(guest,'/api/v2/reservations/activities?filter=registered')).json()).events.map(e=>e.id)).toEqual([id]);
 const after=await s.call(guest,base+'/registration');const person=after.json().people.find((p:{isMe:boolean})=>p.isMe);scope=(await s.call(guest,base+'/session')).json().scope;
 const withdrawn=await s.call(guest,base+'/attendees/'+person.id+'/registration','POST',{revision:after.json().revision,action:'withdraw',payerKind:'self',confirm:true},scope);expect(withdrawn.statusCode,withdrawn.body).toBe(200);
 expect((await s.call(guest,base+'/registration')).json().selfRegistered).toBe(false);
 const userId=(s.db.prepare("SELECT user_id FROM external_identities WHERE provider='wechat' AND subject='participant'").get() as {user_id:string}).user_id;
 expect(s.db.prepare('SELECT * FROM group_memberships WHERE group_id=? AND user_id=?').all(own.id,userId)).toEqual([]);
 s.db.prepare('DELETE FROM event_access WHERE group_id=? AND event_id=? AND user_id=?').run(own.id,id,userId);
 expect((await s.call(guest,base+'/session')).statusCode).toBe(404);expect((await s.call(guest,'/api/v2/reservations/activities')).json().events).toEqual([]);
 expect(s.db.pragma('integrity_check',{simple:true})).toBe('ok');expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
