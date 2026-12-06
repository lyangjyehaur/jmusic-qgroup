import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { randomUUID } from 'node:crypto';
import { afterEach,expect,it } from 'vitest';
import { z } from 'zod';
import { ActivityArrangementInput } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requireActivityInvitationGroup,requireActivityGrantGroup,type DB } from '@qgroup/database';
import { fixture } from '../testsupport/fixture';
import { createSecurity,hash,accountScope } from './security';
import { groupAuthorityScope } from './group-security';
import { registerHttpResponseValidation } from './http-responses';
import { registerGroupBusiness } from './group-business';
import { registerGroupActivityDrafts } from './group-activity-drafts';
import { registerGroupActivityInvitations } from './group-activity-invitations';
import { createGroupActivity } from './group-activity-commands';
import { groupOwnedTables } from '../../../packages/database/src/group-tables';
import { activityInvitationCommands } from './activity-invitations';
import { eventRow } from './activity-arrangements';
import { readGroupAuthorityResult } from './group-activity-authority-results';
import { IssueActivityInvitations } from '@qgroup/contracts';

const groupA='g_'+'a'.repeat(32),moment=new Date('2026-12-06T08:00:00Z'),origin='https://invitations.invalid';
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const work of cleanup.splice(0).reverse())await work();});
const capture=(db:DB,groupId:string)=>groupOwnedTables.map(t=>[t,db.prepare('SELECT * FROM "'+t+'" WHERE group_id=?').all(groupId)]);
async function setup(){
  const db=openDatabase(':memory:');fixture(db);migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
  const {id:groupB}=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',moment);
  const activity=createGroupActivity(db,requireGroupMember(db,groupB,'alice'),{values:ActivityArrangementInput.parse({title:'補報名測試',category:'其他',location:'B 地點',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',capacity:2}),publish:true,confirm:true,acceptConditions:true},moment);
  const app=Fastify(),security=createSecurity(db,origin,()=>moment,'unit-secret');await app.register(cookie);registerHttpResponseValidation(app);
  app.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR',reason:error instanceof Error?error.message:'unknown'});});
  registerGroupBusiness(app,db,security,()=>moment);registerGroupActivityDrafts(app,db,security,()=>moment);registerGroupActivityInvitations(app,db,security,()=>moment);await app.ready();cleanup.push(async()=>{await app.close();db.close();});
  const headers=(id='alice')=>({cookie:'kanban_session=fixture-'+id,'x-account-scope':accountScope(id)});
  const writeHeaders=(context=requireGroupMember(db,groupB,'alice'))=>{const user={kind:'member' as const,id:context.actorId,nickname:context.actorId,tokenHash:hash('fixture-'+context.actorId),scope:accountScope(context.actorId)};return {...headers(user.id),origin,'x-csrf-token':security.csrf(user),'x-group-scope':groupAuthorityScope(user.scope,context),'idempotency-key':randomUUID()};};
  const base='/api/v2/groups/'+groupB+'/activities/'+activity.id;
  const issue=async()=>{
    const state=(await app.inject({url:base+'/invitations',headers:headers()})).json();
    const request={method:'POST' as const,url:base+'/invitations',headers:writeHeaders(),payload:{revision:state.revision,people:[{isSelf:false,name:'受邀者',note:'個人備註',payerKind:'self'}],reason:'補報名',confirm:true}};
    const saved=await app.inject(request);expect(saved.statusCode,saved.body).toBe(200);expect((await app.inject(request)).json()).toEqual(saved.json());
    const current=(await app.inject({url:base+'/invitations',headers:headers()})).json();return {person:current.people[0],saved};
  };
  const acceptRequest=async(token:string,acceptWaiting=true)=>{const preview=await app.inject({url:base+'/invitations/'+token,headers:headers('bob')});expect(preview.statusCode,preview.body).toBe(200);
    return {preview,request:{method:'POST' as const,url:base+'/invitations/'+token+'/accept',headers:writeHeaders(requireActivityInvitationGroup(db,groupB,activity.id,token,'roster_accept','bob',()=>moment)),payload:{revision:preview.json().revision,conditionsVersion:preview.json().conditionsVersion,acceptConditions:true,acceptWaiting,confirm:true}}};};
  return {db,app,groupB,id:activity.id,base,headers,writeHeaders,issue,acceptRequest};
}
it('accepts only the invited activity, retains the original note/conditions and leaves A unchanged without creating B membership',async()=>{
  const {db,app,groupB,id,base,headers,issue,acceptRequest}=await setup(),before=capture(db,groupA),{person}=await issue();
  const {preview,request}=await acceptRequest(person.token);expect(preview.json().scope).toBe(request.headers['x-group-scope']);expect(preview.json()).not.toHaveProperty('note');
  expect((await app.inject({url:base,headers:headers('bob')})).statusCode).toBe(404);
  const accepted=await app.inject(request);expect(accepted.statusCode,accepted.body).toBe(200);expect(accepted.json().attendeeId).toBe(person.id);expect((await app.inject(request)).json()).toEqual(accepted.json());
  expect(db.prepare('SELECT user_id,manager_id,status,invitation_token,note,confirmation_state FROM attendees WHERE group_id=? AND event_id=? AND id=?').get(groupB,id,person.id))
    .toEqual({user_id:'bob',manager_id:'bob',status:'confirmed',invitation_token:null,note:'個人備註',confirmation_state:'accepted'});
  expect((await app.inject({url:base,headers:headers('bob')})).statusCode).toBe(200);expect((await app.inject({url:'/api/v2/groups/'+groupB+'/music/entries',headers:headers('bob')})).statusCode).toBe(404);
  expect(db.prepare('SELECT 1 FROM group_memberships WHERE group_id=? AND user_id=?').get(groupB,'bob')).toBeUndefined();
  const result=await app.inject({url:'/api/v2/groups/'+groupB+'/activities/operation-results/'+request.headers['idempotency-key'],headers:headers('bob')});expect(result.json()).toEqual({state:'completed',result:{id,revision:accepted.json().revision,removed:false}});
  expect(capture(db,groupA)).toEqual(before);expect(db.pragma('foreign_key_check')).toEqual([]);
});
it('locates a roster invitation using only its exact activity and purpose before acceptance',async()=>{
 const s=await setup(),{person}=await s.issue(),before=s.db.serialize();
 const query={kind:'activity',id:s.id,purpose:'roster_accept',token:person.token};
 const located=await s.app.inject({url:'/api/v2/navigation/resource?'+new URLSearchParams(query)});
 expect(located.statusCode,located.body).toBe(200);
 expect(located.json()).toEqual({groupId:s.groupB,path:'/g/'+s.groupB+'/activities/'+s.id+'/invitations/'+person.token});
 expect(s.db.serialize()).toEqual(before);
 expect((await s.app.inject({url:'/api/v2/navigation/resource?'+new URLSearchParams({...query,purpose:'access_accept'})})).statusCode).toBe(404);
 const {request}=await s.acceptRequest(person.token);expect((await s.app.inject(request)).statusCode).toBe(200);
 expect((await s.app.inject({url:'/api/v2/navigation/resource?'+new URLSearchParams(query)})).statusCode).toBe(404);
});
it('rejects foreign group tokens and changed conditions without consuming invitations, and prevents duplicate own registrations',async()=>{
  const {db,app,groupB,id,issue,acceptRequest}=await setup(),{person}=await issue(),{request}=await acceptRequest(person.token);
  expect((await app.inject({...request,url:request.url.replace(groupB,groupA)})).statusCode).toBe(404);
  expect((await app.inject({...request,payload:{...request.payload,conditionsVersion:99}})).json().code).toBe('CONDITIONS_CHANGED');
  expect(db.prepare('SELECT status FROM attendees WHERE group_id=? AND id=?').get(groupB,person.id)).toEqual({status:'invited'});
  const accepted=await app.inject(request);expect(accepted.statusCode).toBe(200);
  const second=await issue(),next=await acceptRequest(second.person.token);
  expect((await app.inject(next.request)).json().code).toBe('ALREADY_REGISTERED');
  expect(db.prepare('SELECT count(*) AS n FROM attendees WHERE group_id=? AND event_id=? AND user_id=?').get(groupB,id,'bob')).toEqual({n:1});
});
it('keeps together-party waiting order while registration is open and requires explicit waiting acceptance',async()=>{
  const {db,app,groupB,id,issue,acceptRequest}=await setup();
  db.prepare("INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at) VALUES(?,'waiting',?,'alice','together',?)").run(groupB,id,moment.toISOString());
  for(const name of ['guest-1','guest-2'])db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,party_id,name,payer_kind,status,created_at,updated_at) VALUES(?,?,?,'alice','waiting',?,'manager','waiting',?,?)").run(groupB,name,id,name,moment.toISOString(),moment.toISOString());
  const {person}=await issue(),{preview,request}=await acceptRequest(person.token,false);expect(preview.json().status).toBe('waiting');
  expect((await app.inject(request)).json().code).toBe('WAITING_CONFIRM');
  expect((await app.inject({...request,payload:{...request.payload,acceptWaiting:true}})).statusCode).toBe(200);
  expect(db.prepare("SELECT count(*) AS n FROM attendees WHERE group_id=? AND event_id=? AND status='waiting'").get(groupB,id)).toEqual({n:3});
});
it('fills closed-registration free places without promoting the existing queue',async()=>{
  const {db,app,groupB,id,issue,acceptRequest}=await setup();
  db.prepare("UPDATE events SET registration_open=0,status='closed' WHERE group_id=? AND id=?").run(groupB,id);
  db.prepare("INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at) VALUES(?,'waiting',?,'alice','individual',?)").run(groupB,id,moment.toISOString());
  db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,party_id,name,payer_kind,status,created_at,updated_at) VALUES(?,'queued',?,'alice','waiting','候補','manager','waiting',?,?)").run(groupB,id,moment.toISOString(),moment.toISOString());
  const {person}=await issue(),{preview,request}=await acceptRequest(person.token);expect(preview.json().status).toBe('confirmed');expect((await app.inject(request)).statusCode).toBe(200);
  expect(db.prepare("SELECT status FROM attendees WHERE group_id=? AND id='queued'").get(groupB)).toEqual({status:'waiting'});
});

it('preserves proven old invitation receipts after tokens are consumed and refuses receipts without their audit transition',()=>{
  const db=openDatabase(':memory:');fixture(db);
  try{
    const commands=activityInvitationCommands(db,()=>moment),owner={id:'alice',nickname:'小青'},recipient={id:'bob',nickname:'小白'};
    const issueInput=IssueActivityInvitations.parse({revision:0,people:[{isSelf:false,name:'被邀請者',note:'',payerKind:'self'}],reason:'補報名',confirm:true});
    db.transaction(()=>commands.issue(commands.prepareIssue(eventRow(db,'listen')!,owner,issueInput),owner,moment)).immediate();
    const person=db.prepare("SELECT id,invitation_token FROM attendees WHERE event_id='listen' AND status='invited'").get() as {id:string;invitation_token:string};
    const input={revision:eventRow(db,'listen')!.revision,conditionsVersion:1,acceptWaiting:true};
    db.transaction(()=>commands.accept(commands.prepareAccept(eventRow(db,'listen')!,recipient,person.invitation_token,input,true),recipient,moment)).immediate();
    const key=randomUUID(),response=' {"id":"listen","revision":'+eventRow(db,'listen')!.revision+',"attendeeId":"'+person.id+'"} ';
    const signature='activity-invitation:listen:accept:'+hash(person.invitation_token)+':'+hash(JSON.stringify(input));
    db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('bob',key,signature,response,200,moment.toISOString());
    const invalidKey=randomUUID();db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('bob',invalidKey,signature,JSON.stringify({...JSON.parse(response),revision:999}),200,moment.toISOString());
    migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
    expect(db.prepare('SELECT response_json FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupA,'bob',key)).toEqual({response_json:response});
    expect(readGroupAuthorityResult(db,requireGroupMember(db,groupA,'bob'),key)).toEqual(JSON.parse(response));
    expect(db.prepare('SELECT scope_kind FROM group_request_result_scopes WHERE user_id=? AND request_key=?').get('bob',invalidKey)).toEqual({scope_kind:'unresolved'});
  }finally{db.close();}
});
it('rechecks issuer permissions for replay and rolls back a failed acceptance receipt with all roster and grant changes',async()=>{
  const {db,app,groupB,id,issue,acceptRequest}=await setup(),{person}=await issue(),{request}=await acceptRequest(person.token);
  db.exec("CREATE TRIGGER fail_invitation_receipt BEFORE INSERT ON group_activity_authority_operations WHEN NEW.protocol='invitation' AND NEW.action='accept' BEGIN SELECT RAISE(ABORT,'unit failure'); END");
  expect((await app.inject(request)).statusCode).toBe(500);
  expect(db.prepare('SELECT user_id,manager_id,status,invitation_token FROM attendees WHERE group_id=? AND id=?').get(groupB,person.id)).toEqual({user_id:null,manager_id:'alice',status:'invited',invitation_token:person.token});
  expect(()=>requireActivityGrantGroup(db,groupB,id,'bob')).toThrow();expect(db.prepare('SELECT 1 FROM group_request_results WHERE group_id=? AND user_id=?').get(groupB,'bob')).toBeUndefined();
  db.exec('DROP TRIGGER fail_invitation_receipt');expect((await app.inject(request)).statusCode).toBe(200);
  db.prepare('UPDATE attendees SET user_id=NULL WHERE group_id=? AND id=?').run(groupB,person.id);
  expect((await app.inject(request)).statusCode).toBe(403);
  expect(db.pragma('foreign_key_check')).toEqual([]);
});
