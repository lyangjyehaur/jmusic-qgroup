import {afterEach,expect,it} from 'vitest';
import type {InjectOptions} from 'fastify';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {fixture} from '../testsupport/fixture';
import {hash,accountScope} from './security';

const groupId='g_'+'a'.repeat(32),origin='https://original-preview.invalid',stamp='2026-12-10T03:37:10.000Z',token='a'.repeat(32);
type DB=ReturnType<typeof openDatabase>;
const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
async function setup(before?:(db:DB)=>void){
 const old=openDatabase(':memory:');fixture(old);old.exec('DELETE FROM settlements');
 old.prepare("INSERT INTO visitor_sessions VALUES(?,?,?)").run(hash('preview-visitor'),'2026-12-11T03:37:10.000Z',stamp);
 old.prepare("INSERT INTO attendees(id,event_id,manager_id,name,note,payer_kind,status,created_at,updated_at,invitation_token) VALUES('invited','listen','alice','受邀者','邀請備註','manager','invited',?,?,?)").run(stamp,stamp,token);
 old.prepare("INSERT INTO attendees(id,event_id,manager_id,name,note,payer_kind,status,created_at,updated_at) VALUES('guest','listen','alice','同行','認領備註','manager','confirmed',?,?)").run(stamp,stamp);
 old.prepare("INSERT INTO attendee_claims VALUES('claim','listen','guest',?,'alice',NULL,'invited',?, ?,NULL)").run(token,'2026-12-17T03:37:10.000Z',stamp);
 old.prepare("INSERT INTO management_invitations(id,event_id,token,kind,target_name,recipient_id,permissions_json,status,initiator_id,created_at,expires_at) VALUES('delegation','listen',?,'cohost','受邀協辦',NULL,'[\"roster\",\"attendance\"]','pending','alice',?,?)").run(token,stamp,'2026-12-17T03:37:10.000Z');
 before?.(old);
 const {default:SQLite}=await import('better-sqlite3'),db=new SQLite(old.serialize());db.pragma('foreign_keys=ON');
 migrateGroupIsolation(db,{sourceId:'original-token-preview-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 const options=(database:DB)=>({db:database,origin,now:()=>new Date(stamp),csrfSecret:'preview-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:false});
 const reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();
 closes.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const pair=async(options:InjectOptions)=>{const a=await reference.inject(options),b=await app.inject(options);expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);expect(b.headers).toEqual(a.headers);return b;};
 return {old,db,pair,app};
}
const paths=['invitations/'+token,'claims/preview/'+token,'delegation/preview/'+token];
const member=(id='bob')=>({cookie:'kanban_session=fixture-'+id,'x-account-scope':accountScope(id)});

it('retains all three original anonymous previews and account scope projections without writes',async()=>{
 const s=await setup(),old=s.old.serialize(),before=s.db.serialize();
 for(const suffix of paths)for(const headers of [{},{cookie:'kanban_session=fixture-bob'},{...member(),'x-account-scope':''},member(),{...member(),'x-account-scope':'wrong'},{cookie:'kanban_session=preview-visitor','x-account-scope':hash('kanban-visitor-v1:'+hash('preview-visitor'))}]){
  await s.pair({url:'/api/v2/activities/listen/'+suffix+'?ignored=1',headers});
 }
 expect(s.db.serialize()).toEqual(before);expect(s.old.serialize()).toEqual(old);
});
it.each(['draft','invitation','cancelled','archived'])('preserves token preview behavior for %s activities',async mode=>{
 const s=await setup(db=>db.prepare('UPDATE events SET '+(mode==='invitation'?"visibility='invitation'":mode==='archived'?"archived_at='2026-12-09T00:00:00Z'":"lifecycle=?")+" WHERE id='listen'").run(...(mode==='invitation'||mode==='archived'?[]:[mode])));
 for(const suffix of paths)await s.pair({url:'/api/v2/activities/listen/'+suffix});
});
it('keeps recipient binding, exact token validation and original rejection order',async()=>{
 const s=await setup(db=>db.prepare("UPDATE management_invitations SET recipient_id='bob'").run());
 for(const headers of [{},{cookie:'kanban_session=fixture-bob'},member('alice'),member(),{...member(),'x-account-scope':'wrong'}])await s.pair({url:'/api/v2/activities/listen/delegation/preview/'+token,headers});
 for(const suffix of paths)for(const id of ['missing','deleted'])await s.pair({url:'/api/v2/activities/'+id+'/'+suffix,headers:{...member(),'x-account-scope':'wrong'}});
 for(const suffix of paths)for(const invalid of ['bad','b'.repeat(32)])await s.pair({url:'/api/v2/activities/listen/'+suffix.replace(token,invalid)});
});
it('preserves completed claim projection without requiring current activity visibility or membership',async()=>{
 const s=await setup(db=>{db.prepare("UPDATE attendee_claims SET requester_id='bob',status='approved',expires_at='2026-01-01T00:00:00Z'").run();db.prepare("UPDATE attendees SET user_id='bob' WHERE id='guest'").run();db.prepare("UPDATE events SET visibility='invitation',lifecycle='draft' WHERE id='listen'").run();});
 s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(groupId);
 expect((await s.pair({url:'/api/v2/activities/listen/claims/preview/'+token,headers:member()})).json()).toEqual({state:'claimed',id:'listen',title:'週末一起聽日系音樂',name:'小白'});
 await s.pair({url:'/api/v2/activities/listen/claims/preview/'+token});
});
it.each(['expired','issuer','withdrawn','requested','duplicate'])('retains %s claim facts and error bytes',async mode=>{
 const s=await setup(db=>{
  if(mode==='expired')db.prepare("UPDATE attendee_claims SET expires_at=?").run(stamp);
  if(mode==='issuer')db.prepare("UPDATE attendee_claims SET issuer_id='bob'").run();
  if(mode==='withdrawn')db.prepare("UPDATE attendees SET status='withdrawn' WHERE id='guest'").run();
  if(mode==='requested')db.prepare("UPDATE attendee_claims SET status='requested',requester_id='bob'").run();
  if(mode==='duplicate')db.prepare("UPDATE attendees SET user_id='bob' WHERE id='invited'").run();
 });
 await s.pair({url:'/api/v2/activities/listen/claims/preview/'+token,headers:member()});
});
it('runs the original music gate before invalid path and token parsing',async()=>{
 const s=await setup(db=>db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,?)").run(stamp));
 for(const suffix of paths)for(const headers of [{},member(),{...member(),'x-account-scope':'wrong'}])await s.pair({url:'/api/v2/activities/missing/'+suffix.replace(token,'bad'),headers});
});
it('keeps original previews isolated from an additional namespace and rejects public-header substitution',async()=>{
 const s=await setup(),otherId=provisionGroup(s.db,{name:'別群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id,otherToken='b'.repeat(32);
 s.db.prepare("INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at) SELECT ?,'foreign',owner_id,'別群活動',category,location,starts_at,deadline,capacity,description,created_at FROM events WHERE group_id=? AND id='listen'").run(otherId,groupId);
 s.db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,name,note,payer_kind,status,created_at,updated_at,invitation_token) SELECT ?,'other-'||id,'foreign',manager_id,'別群受邀者',note,payer_kind,status,created_at,updated_at,CASE WHEN invitation_token IS NULL THEN NULL ELSE ? END FROM attendees WHERE group_id=?").run(otherId,otherToken,groupId);
 for(const suffix of paths)await s.pair({url:'/api/v2/activities/listen/'+suffix,headers:{...member(),'x-group-id':otherId,'x-group-scope':otherId}});
 const scoped=await s.app.inject({url:'/api/v2/groups/'+otherId+'/activities/foreign/invitations/'+otherToken});expect(scoped.statusCode,scoped.body).toBe(200);expect(scoped.json().name).toBe('別群受邀者');
 for(const suffix of paths.slice(1)){const r=await s.app.inject({url:'/api/v2/groups/'+otherId+'/activities/foreign/'+suffix});expect(r.statusCode).toBe(404);}
 for(const suffix of paths)expect((await s.pair({url:'/api/v2/activities/foreign/'+suffix,headers:{...member(),'x-group-id':otherId}})).statusCode).toBe(404);
});
it.each(paths)('retains the 30 per minute preview limit for %s',async suffix=>{
 const s=await setup();let response;
 for(let i=0;i<31;i++)response=await s.pair({url:'/api/v2/activities/listen/'+suffix});
 expect(response?.statusCode).toBe(429);
});
