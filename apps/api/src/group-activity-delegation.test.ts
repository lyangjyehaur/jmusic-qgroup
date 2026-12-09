import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { randomUUID } from 'node:crypto';
import { afterEach, expect, it } from 'vitest';
import { z } from 'zod';
import { ActivityArrangementInput, InviteActivityManager, AcceptActivityManager } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { openDatabase, migrateGroupIsolation, provisionGroup, requireGroupMember, requireGroupAdmin, requireActivityGrantGroup,
  requireActivityInvitationGroup, changeGroupMemberships, withGroupTransaction, updateGroupPolicy, type DB } from '@qgroup/database';
import { enqueueGroupDelivery } from '@qgroup/database';
import { fixture } from '../testsupport/fixture';
import { createSecurity, hash, accountScope } from './security';
import { groupAuthorityScope } from './group-security';
import { registerHttpResponseValidation } from './http-responses';
import { registerGroupBusiness } from './group-business';
import { registerGroupActivityDrafts } from './group-activity-drafts';
import { registerGroupActivityState } from './group-activity-state';
import { registerGroupActivityAttendance } from './group-activity-attendance-routes';
import { registerGroupActivityDelegation, inviteGroupActivityManager, acceptGroupActivityManager } from './group-activity-delegation';
import { createGroupActivity } from './group-activity-commands';
import { readGroupEvent,requireGroupActivityAccess,listGroupActivities } from './group-activities-repository';
import { readGroupAuthorityResult } from './group-activity-authority-results';
import { activityDelegationCommands } from './activity-delegation';
import { eventRow } from './activity-arrangements';
import { groupOwnedTables } from '../../../packages/database/src/group-tables';

const groupA='g_'+'a'.repeat(32),moment=new Date('2026-12-06T08:00:00Z'),origin='https://delegation.invalid';
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const work of cleanup.splice(0).reverse())await work();});
const capture=(db:DB,groupId:string)=>groupOwnedTables.map(table=>[table,db.prepare('SELECT * FROM "'+table+'" WHERE group_id=?').all(groupId)]);
async function setup(){
  const db=openDatabase(':memory:');fixture(db);
  db.prepare('INSERT INTO user_admin_roles VALUES(?,1,1,?)').run('alice',moment.toISOString());
  migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
  const {id:groupB}=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',moment);
  const activity=createGroupActivity(db,requireGroupMember(db,groupB,'alice'),{values:ActivityArrangementInput.parse({title:'交接測試',category:'其他',location:'B 地點',
    startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',capacity:12}),publish:true,confirm:true,acceptConditions:true},moment);
  const app=Fastify(),security=createSecurity(db,origin,()=>moment,'unit-secret');await app.register(cookie);registerHttpResponseValidation(app);
  app.setErrorHandler((error,_request,reply)=>{
    if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});
    if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});
    return reply.code(500).send({code:'INTERNAL_ERROR',reason:error instanceof Error?error.message:'unknown'});
  });
  registerGroupBusiness(app,db,security,()=>moment);registerGroupActivityDrafts(app,db,security,()=>moment);
  registerGroupActivityDelegation(app,db,security,()=>moment);registerGroupActivityState(app,db,security,()=>moment);
  registerGroupActivityAttendance(app,db,security,()=>moment);await app.ready();
  cleanup.push(async()=>{await app.close();db.close();});
  const headers=(userId='alice')=>({cookie:'kanban_session=fixture-'+userId,'x-account-scope':accountScope(userId)});
  const writeHeaders=(context=requireGroupMember(db,groupB,'alice'))=>{
    const user={kind:'member' as const,id:context.actorId,nickname:context.actorId,tokenHash:hash('fixture-'+context.actorId),scope:accountScope(context.actorId)};
    return {...headers(user.id),origin,'x-csrf-token':security.csrf(user),'x-group-scope':groupAuthorityScope(user.scope,context),'idempotency-key':randomUUID()};
  };
  const invite=(kind:'cohost'|'transfer'='cohost',permissions:('schedule'|'roster'|'attendance'|'settlement')[]=['schedule'])=>{
    const event=readGroupEvent(db,requireGroupMember(db,groupB,'alice'),activity.id);
    const result=inviteGroupActivityManager(db,requireGroupMember(db,groupB,'alice'),activity.id,InviteActivityManager.parse({revision:event.revision,kind,permissions,targetName:'受邀者',reason:'指定管理',confirm:true}),moment);
    const {token}=db.prepare('SELECT token FROM management_invitations WHERE group_id=? AND id=?').get(groupB,result.operationId) as {token:string};
    return {result,token};
  };
  const base='/api/v2/groups/'+groupB+'/activities/'+activity.id;
  return {db,app,groupB,id:activity.id,base,headers,writeHeaders,invite};
}

it('keeps content edits separate from grant versions, invalidates revoke/regrant and rejects revision resets',async()=>{
  const {db,groupB,id}=await setup();
  db.prepare('INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(groupB,id,'bob',moment.toISOString());
  const context=requireActivityGrantGroup(db,groupB,id,'bob');
  db.prepare('UPDATE events SET title=?,revision=revision+1 WHERE group_id=? AND id=?').run('內容變更',groupB,id);
  expect(()=>withGroupTransaction(db,context,()=>readGroupEvent(db,context,id))).not.toThrow();
  db.prepare('DELETE FROM event_access WHERE group_id=? AND event_id=? AND user_id=?').run(groupB,id,'bob');
  db.prepare('INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(groupB,id,'bob',moment.toISOString());
  expect(()=>withGroupTransaction(db,context,()=>{})).toThrow();
  expect(()=>db.prepare('UPDATE group_activity_authority SET revision=1 WHERE group_id=? AND event_id=?').run(groupB,id)).toThrow();
  expect(()=>db.prepare('INSERT OR REPLACE INTO group_activity_authority VALUES(?,?,1)').run(groupB,id)).toThrow();
  expect(()=>db.prepare('DELETE FROM group_activity_authority WHERE group_id=? AND event_id=?').run(groupB,id)).toThrow();
});

it('binds invitation proofs to the exact group, resource, purpose and recipient; token knowledge grants no general reads',async()=>{
  const {db,app,groupB,id,base,headers,invite}=await setup(),{token}=invite();
  const context=requireActivityInvitationGroup(db,groupB,id,token,'delegation_accept','bob',()=>moment);
  expect(()=>readGroupEvent(db,context,id)).toThrow();
  expect(()=>requireGroupActivityAccess(db,context,id)).toThrow();expect(()=>listGroupActivities(db,context,1,'upcoming',moment)).toThrow();
  expect(()=>enqueueGroupDelivery(db,context,{entity:{kind:'activity',id},kind:'activity_published',channel:'group',payload:{text:'forbidden'},factKey:'test'},moment)).toThrow();
  expect(()=>requireActivityInvitationGroup(db,groupA,id,token,'delegation_accept','bob',()=>moment)).toThrow();
  expect(()=>requireActivityInvitationGroup(db,groupB,id,token,'claim_request','bob',()=>moment)).toThrow();
  expect((await app.inject({url:base+'/delegation/preview/'+token,headers:headers('bob')})).statusCode).toBe(200);
  expect((await app.inject({url:base,headers:headers('bob')})).statusCode).toBe(404);
  db.prepare('UPDATE management_invitations SET recipient_id=? WHERE group_id=? AND event_id=? AND token=?').run('alice',groupB,id,token);
  expect((await app.inject({url:base+'/delegation/preview/'+token,headers:headers('bob')})).statusCode).toBe(404);
  expect(()=>withGroupTransaction(db,context,()=>{})).toThrow();
});
it('locates a manager invitation with recipient restrictions and expiry intact',async()=>{
 const s=await setup(),{token}=s.invite(),query={kind:'activity',id:s.id,purpose:'delegation_accept',token};
 const url='/api/v2/navigation/resource?'+new URLSearchParams(query);
 s.db.prepare('UPDATE management_invitations SET recipient_id=? WHERE group_id=? AND token=?').run('bob',s.groupB,token);
 const before=s.db.serialize(),located=await s.app.inject({url,headers:s.headers('bob')});
 expect(located.statusCode,located.body).toBe(200);
 expect(located.json()).toEqual({groupId:s.groupB,path:'/g/'+s.groupB+'/activities/'+s.id+'/delegation/'+token});
 expect(s.db.serialize()).toEqual(before);
 expect((await s.app.inject({url})).statusCode).toBe(404);
 expect((await s.app.inject({url,headers:s.headers('alice')})).statusCode).toBe(404);
 s.db.prepare('UPDATE management_invitations SET expires_at=? WHERE group_id=? AND token=?').run('2020-01-01T00:00:00Z',s.groupB,token);
 expect((await s.app.inject({url,headers:s.headers('bob')})).statusCode).toBe(404);
});

it('accepts a cohost without group membership, retains exact scopes, commits receipts and leaves every A table unchanged',async()=>{
  const {db,app,groupB,id,base,headers,writeHeaders,invite}=await setup(),before=capture(db,groupA),{token}=invite('cohost',['schedule','attendance']);
  const preview=await app.inject({url:base+'/delegation/preview/'+token,headers:headers('bob')});expect(preview.statusCode,preview.body).toBe(200);
  const context=requireActivityInvitationGroup(db,groupB,id,token,'delegation_accept','bob',()=>moment),key=randomUUID();
  const request={method:'POST' as const,url:base+'/delegation/preview/'+token+'/accept',headers:{...writeHeaders(context),'idempotency-key':key},
    payload:{revision:preview.json().revision,acceptResponsibility:true,confirm:true}};
  const response=await app.inject(request);
  expect(response.statusCode,response.body).toBe(200);
  expect((await app.inject(request)).json()).toEqual(response.json());
  expect((await app.inject({...request,payload:{...request.payload,revision:response.json().revision}})).statusCode).toBe(409);
  expect(db.prepare('SELECT 1 FROM group_memberships WHERE group_id=? AND user_id=?').get(groupB,'bob')).toBeUndefined();
  expect((await app.inject({url:'/api/v2/groups/'+groupB+'/music/entries',headers:headers('bob')})).statusCode).toBe(404);
  expect((await app.inject({url:'/api/v2/groups/'+groupB+'/activities',headers:headers('bob')})).statusCode).toBe(404);
  const delegation=(await app.inject({url:base+'/delegation',headers:headers('bob')})).json();expect(delegation.myScopes).toEqual(['attendance','schedule']);expect(delegation.invitations).toEqual([]);
  const recovered=await app.inject({url:'/api/v2/groups/'+groupB+'/activities/operation-results/'+key,headers:headers('bob')});
  expect(recovered.statusCode,recovered.body).toBe(200);expect(recovered.json()).toEqual({state:'completed',result:{id,revision:response.json().revision,removed:false}});
  expect(capture(db,groupA)).toEqual(before);expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('allows a retained cohost to save arrangements repeatedly and preserves current same-group administrator management',async()=>{
  const {db,app,groupB,id,base,headers,writeHeaders,invite}=await setup(),{token}=invite('cohost',['schedule']);
  const invitation=requireActivityInvitationGroup(db,groupB,id,token,'delegation_accept','bob',()=>moment);
  const event=db.prepare('SELECT revision FROM events WHERE group_id=? AND id=?').get(groupB,id) as {revision:number};
  acceptGroupActivityManager(db,invitation,token,AcceptActivityManager.parse({revision:event.revision,acceptResponsibility:true,confirm:true}),moment);
  const grant=requireActivityGrantGroup(db,groupB,id,'bob'),arrangement=(await app.inject({url:base+'/arrangements',headers:headers('bob')})).json();
  const request={method:'PUT' as const,url:base+'/arrangements',headers:writeHeaders(grant),payload:{revision:arrangement.revision,values:{...arrangement.values,title:'協辦保存'},reason:'調整'}};
  const saved=await app.inject(request);expect(saved.statusCode,saved.body).toBe(200);expect((await app.inject(request)).json()).toEqual(saved.json());
  expect(()=>withGroupTransaction(db,grant,()=>{})).not.toThrow();
  const other=createGroupActivity(db,requireGroupMember(db,groupB,'alice'),{values:ActivityArrangementInput.parse({...arrangement.values,title:'另一活動'}),publish:true,confirm:true,acceptConditions:true},moment);
  expect((await app.inject({...request,url:request.url.replace(id,other.id)})).statusCode).toBe(404);
  changeGroupMemberships(db,requireGroupAdmin(db,groupB,'alice'),{members:[{userId:'bob',role:'admin',status:'active',revision:0}]},moment);
  const adminRequest=await app.inject({...request,headers:writeHeaders(requireGroupMember(db,groupB,'bob')),url:request.url.replace(id,other.id),payload:{...request.payload,revision:other.revision}});
  expect(adminRequest.statusCode,adminRequest.body).toBe(200);
  const adminAttendance=await app.inject({url:request.url.replace(id,other.id).replace('/arrangements','/attendance'),headers:headers('bob')});expect(adminAttendance.statusCode).toBe(200);
  const adminDelegation=await app.inject({url:request.url.replace(id,other.id).replace('/arrangements','/delegation'),headers:headers('bob')});expect(adminDelegation.json().myScopes).toEqual(['owner','schedule','roster','attendance','settlement']);
});

it('records same-name ownership transfer, revokes other pending invitations and denies the prior owner fresh writes and replays',async()=>{
  const {db,app,groupB,id,base,headers,writeHeaders,invite}=await setup();
  const first=invite(),priorRequest={method:'POST' as const,url:base+'/delegation/invitations',headers:writeHeaders(),payload:{revision:first.result.revision,kind:'cohost',permissions:['attendance'],targetName:'協辦',reason:'邀請',confirm:true}};
  expect((await app.inject(priorRequest)).statusCode).toBe(200);
  const handoff=invite('transfer');db.prepare('UPDATE management_invitations SET target_name=? WHERE group_id=? AND token=?').run('小青',groupB,handoff.token);
  const tokenContext=requireActivityInvitationGroup(db,groupB,id,handoff.token,'delegation_accept','bob',()=>moment);
  const event=db.prepare('SELECT revision FROM events WHERE group_id=? AND id=?').get(groupB,id) as {revision:number};
  const saved=acceptGroupActivityManager(db,tokenContext,handoff.token,AcceptActivityManager.parse({revision:event.revision,acceptResponsibility:true,confirm:true}),moment);
  expect(db.prepare('SELECT owner_id FROM events WHERE group_id=? AND id=?').get(groupB,id)).toEqual({owner_id:'bob'});
  expect(db.prepare('SELECT status FROM management_invitations WHERE group_id=? AND id=?').get(groupB,first.result.operationId)).toEqual({status:'revoked'});
  expect(db.prepare("SELECT 1 FROM event_audit WHERE group_id=? AND event_id=? AND action='ownership_transferred'").get(groupB,id)).toBeTruthy();
  db.prepare("UPDATE group_memberships SET role='member',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(groupB);
  const request=await app.inject({method:'POST',url:base+'/delegation/invitations',headers:writeHeaders(),payload:{revision:saved.revision,kind:'cohost',permissions:['schedule'],targetName:'協辦',reason:'邀請',confirm:true}});expect(request.statusCode).toBe(403);
  expect((await app.inject(priorRequest)).statusCode).toBe(409);
  expect((await app.inject({...priorRequest,headers:writeHeaders()})).statusCode).toBe(403);
  const audit=db.prepare("SELECT before_json,after_json FROM event_audit WHERE group_id=? AND event_id=? AND action='ownership_transferred'").get(groupB,id) as {before_json:string;after_json:string};
  expect(JSON.parse(audit.before_json).owner_id).toBe('alice');expect(JSON.parse(audit.after_json).owner_id).toBe('bob');
  const details=await app.inject({url:base+'/delegation',headers:headers('bob')});expect(details.json().isOwner).toBe(true);
});

it('invalidates consumed, expired and withdrawn grants; rolls back a failed authority receipt with ownership and audit',async()=>{
  const {db,app,groupB,id,base,headers,writeHeaders,invite}=await setup(),{token}=invite('transfer');
  const preview=await app.inject({url:base+'/delegation/preview/'+token,headers:headers('bob')});
  const grant=requireActivityInvitationGroup(db,groupB,id,token,'delegation_accept','bob',()=>moment);
  db.exec("CREATE TRIGGER fail_authority_receipt BEFORE INSERT ON group_activity_authority_operations BEGIN SELECT RAISE(ABORT,'unit failure'); END");
  const response=await app.inject({method:'POST',url:base+'/delegation/preview/'+token+'/accept',headers:writeHeaders(grant),payload:{revision:preview.json().revision,acceptResponsibility:true,confirm:true}});
  expect(response.statusCode).toBe(500);expect(db.prepare('SELECT owner_id FROM events WHERE group_id=? AND id=?').get(groupB,id)).toEqual({owner_id:'alice'});
  expect(()=>withGroupTransaction(db,grant,()=>{})).not.toThrow();
  expect(db.prepare('SELECT 1 FROM group_request_results WHERE group_id=? AND user_id=?').get(groupB,'bob')).toBeUndefined();
  expect(()=>requireActivityInvitationGroup(db,groupB,id,token,'delegation_accept','bob',()=>new Date(moment.getTime()+8*86400000))).toThrow();
  db.prepare("UPDATE management_invitations SET status='revoked' WHERE group_id=? AND event_id=? AND token=?").run(groupB,id,token);
  expect((await app.inject({url:base+'/delegation/preview/'+token,headers:headers('bob')})).statusCode).toBe(404);
});

it('preserves a resource-only participant consent write without granting group music access and uses an explicit resource gate',async()=>{
  const {db,app,groupB,id,base,headers,writeHeaders}=await setup();
  updateGroupPolicy(db,requireGroupAdmin(db,groupB,'alice'),{revision:1,policy:{admission:'listed',publicActivities:false,musicAccessRequired:true,resourceActivityMusicRequired:false,nameRegistrationAllowed:false}},moment);
  db.prepare('INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(groupB,id,'bob',moment.toISOString());
  db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES(?,?,?,?,?,?,'self','confirmed',?,?)")
    .run(groupB,'retained',id,'bob','bob','本人',moment.toISOString(),moment.toISOString());
  const session=await app.inject({url:base+'/session',headers:headers('bob')});expect(session.statusCode,session.body).toBe(200);
  const state=(await app.inject({url:base+'/conditions',headers:headers('bob')})).json(),grant=requireActivityGrantGroup(db,groupB,id,'bob');
  const request={method:'POST' as const,url:base+'/attendees/retained/conditions',headers:writeHeaders(grant),payload:{revision:state.revision,conditionsVersion:state.current.version,decision:'accepted',reason:''}};
  const response=await app.inject(request);expect(response.statusCode,response.body).toBe(200);expect((await app.inject(request)).json()).toEqual(response.json());
  expect((await app.inject({url:'/api/v2/groups/'+groupB+'/me/music',headers:headers('bob')})).statusCode).toBe(404);
  updateGroupPolicy(db,requireGroupAdmin(db,groupB,'alice'),{revision:2,policy:{admission:'listed',publicActivities:false,musicAccessRequired:true,resourceActivityMusicRequired:true,nameRegistrationAllowed:false}},moment);
  expect((await app.inject({url:base+'/session',headers:headers('bob')})).statusCode).toBe(403);
});

it('replaces only the settlement permission, preserves prior cohost scopes and records same-group revoke-role recovery',async()=>{
  const {db,app,groupB,id,base,headers,writeHeaders,invite}=await setup(),first=invite('cohost',['schedule','settlement']);
  acceptGroupActivityManager(db,requireActivityInvitationGroup(db,groupB,id,first.token,'delegation_accept','bob',()=>moment),first.token,
    AcceptActivityManager.parse({revision:first.result.revision,acceptResponsibility:true,confirm:true}),moment);
  const before=requireActivityGrantGroup(db,groupB,id,'bob');
  db.prepare('INSERT INTO users(id,token_hash,nickname,created_at) VALUES(?,?,?,?)').run('charlie',hash('charlie-local'),'另一位',moment.toISOString());
  const next=invite('cohost',['attendance','settlement']);
  acceptGroupActivityManager(db,requireActivityInvitationGroup(db,groupB,id,next.token,'delegation_accept','charlie',()=>moment),next.token,
    AcceptActivityManager.parse({revision:next.result.revision,acceptResponsibility:true,confirm:true}),moment);
  expect(()=>withGroupTransaction(db,before,()=>{})).toThrow();
  const state=(await app.inject({url:base+'/delegation',headers:headers()})).json();
  expect(state.roles.map((r:{permissions:string[]})=>r.permissions).sort()).toEqual([['attendance','settlement'],['schedule']]);
  const role=db.prepare('SELECT id FROM event_roles WHERE group_id=? AND event_id=? AND user_id=?').get(groupB,id,'bob') as {id:string};
  const key=randomUUID(),request={method:'POST' as const,url:base+'/delegation/roles/'+role.id+'/revoke',headers:{...writeHeaders(),'idempotency-key':key},payload:{revision:state.revision,reason:'完成任務',confirm:true}};
  const removed=await app.inject(request);expect(removed.statusCode,removed.body).toBe(200);expect((await app.inject(request)).json()).toEqual(removed.json());
  expect(readGroupAuthorityResult(db,requireGroupMember(db,groupB,'alice'),key)).toEqual(removed.json());
  expect((await app.inject({url:base+'/delegation',headers:headers('bob')})).json().myScopes).toEqual([]);
  expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('migrates only proven legacy delegation receipts, preserves their exact bytes and reauthorizes recovery',async()=>{
  const db=openDatabase(':memory:');fixture(db);
  try{
    const commands=activityDelegationCommands(db,()=>moment),user={id:'alice',nickname:'小青'};
    const input=InviteActivityManager.parse({revision:eventRow(db,'listen')!.revision,kind:'cohost',targetName:'小白',permissions:['schedule'],reason:'邀請',confirm:true});
    const itemId=db.transaction(()=>commands.invite(commands.prepareInvite(eventRow(db,'listen')!,user,input),user,moment)).immediate();
    const invitation=db.prepare('SELECT token FROM management_invitations WHERE id=?').get(itemId) as {token:string},recipient={id:'bob',nickname:'小白'};
    const acceptInput=AcceptActivityManager.parse({revision:eventRow(db,'listen')!.revision,acceptResponsibility:true,confirm:true});
    db.transaction(()=>commands.accept(commands.prepareAccept(eventRow(db,'listen')!,recipient,invitation.token,acceptInput),recipient,moment)).immediate();
    const key=randomUUID(),response=' {"id":"listen","revision":'+eventRow(db,'listen')!.revision+',"operationId":"'+itemId+'"} ';
    const signature='activity-delegation:listen:accept:'+hash(invitation.token)+':'+hash(JSON.stringify(acceptInput));
    db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('bob',key,signature,response,200,moment.toISOString());
    const invalidKey=randomUUID();db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('bob',invalidKey,'activity-delegation:listen:accept:'+hash('wrong-token')+':'+hash(JSON.stringify(acceptInput)),response,200,moment.toISOString());
    migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
    expect(db.prepare('SELECT signature,response_json FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupA,'bob',key)).toEqual({signature,response_json:response});
    expect(readGroupAuthorityResult(db,requireGroupMember(db,groupA,'bob'),key)).toEqual(JSON.parse(response));
    expect(db.prepare('SELECT scope_kind FROM group_request_result_scopes WHERE user_id=? AND request_key=?').get('bob',invalidKey)).toEqual({scope_kind:'unresolved'});
    db.prepare("UPDATE events SET visibility='invitation' WHERE group_id=? AND id=?").run(groupA,'listen');
    db.prepare('DELETE FROM event_roles WHERE group_id=? AND event_id=? AND user_id=?').run(groupA,'listen','bob');
    db.prepare('DELETE FROM event_access WHERE group_id=? AND event_id=? AND user_id=?').run(groupA,'listen','bob');
    expect(()=>readGroupAuthorityResult(db,requireGroupMember(db,groupA,'bob'),key)).toThrow();
  }finally{db.close();}
});

it('preserves removal and recovery for a resource-only owner without reopening the deleted activity',async()=>{
  const {db,app,groupB,headers,writeHeaders}=await setup();
  const values=ActivityArrangementInput.parse({title:'移除測試',category:'其他',location:'B 地點',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',capacity:12});
  const draft=createGroupActivity(db,requireGroupMember(db,groupB,'alice'),{values},moment);
  const activity=createGroupActivity(db,requireGroupMember(db,groupB,'alice'),{values,publish:true,confirm:true,acceptConditions:true},moment);
  changeGroupMemberships(db,requireGroupAdmin(db,groupB,'alice'),{members:[{userId:'bob',role:'admin',status:'active',revision:0}]},moment);
  changeGroupMemberships(db,requireGroupAdmin(db,groupB,'bob'),{members:[{userId:'alice',role:'member',status:'suspended',revision:1}]},moment);
  for(const item of [draft,activity]){
    const grant=requireActivityGrantGroup(db,groupB,item.id,'alice'),key=randomUUID(),base='/api/v2/groups/'+groupB+'/activities/'+item.id;
    const removed=await app.inject({method:'POST',url:base+(item===draft?'/draft/remove':'/lifecycle'),headers:{...writeHeaders(grant),'idempotency-key':key},payload:{revision:item.revision,...(item===draft?{}:{action:'remove',reason:''}),confirm:true}});
    expect(removed.statusCode,removed.body).toBe(200);expect(removed.json().removed).toBe(true);
    expect(()=>requireActivityGrantGroup(db,groupB,item.id,'alice')).toThrow();
    const result=await app.inject({url:'/api/v2/groups/'+groupB+'/activities/operation-results/'+key,headers:headers()});
    expect(result.statusCode,result.body).toBe(200);expect(result.json()).toEqual({state:'completed',result:removed.json()});
    expect((await app.inject({url:base,headers:headers()})).statusCode).toBe(404);
  }
  expect(db.pragma('foreign_key_check')).toEqual([]);
});
