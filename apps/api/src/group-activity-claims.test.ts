import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {ActivityArrangementInput,IssueAttendeeClaim,RequestAttendeeClaim,DecideAttendeeClaim} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requireActivityInvitationGroup,requireActivityGrantGroup,requireClaimRequestGroup,enqueueGroupDelivery,enqueueClaimRequestDelivery,assertGroupContext,type DB} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {createSecurity,hash,accountScope} from './security';
import {groupAuthorityScope} from './group-security';
import {registerHttpResponseValidation} from './http-responses';
import {registerGroupBusiness} from './group-business';
import {registerGroupActivityDrafts} from './group-activity-drafts';
import {registerGroupActivityClaims} from './group-activity-claims';
import {createGroupActivity} from './group-activity-commands';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {groupActivityPeople} from './group-activity-arrangements';
import {listGroupActivities,readGroupEvent,requireGroupActivityAccess} from './group-activities-repository';
import {readGroupAuthorityResult} from './group-activity-authority-results';
import {activityClaimCommands} from './activity-claims';
import {eventRow} from './activity-arrangements';
const groupA='g_'+'a'.repeat(32),moment=new Date('2026-12-06T08:00:00Z'),origin='https://claims.invalid';
const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const work of cleanup.splice(0).reverse())await work();});
const capture=(db:DB,groupId:string)=>groupOwnedTables.map(t=>[t,db.prepare('SELECT * FROM "'+t+'" WHERE group_id=?').all(groupId)]);
async function setup(payerKind='manager'){
  const db=openDatabase(':memory:');fixture(db);migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
  for(const id of ['charlie','dave']){
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(id,hash('fixture-'+id),id,moment.toISOString());
    db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('fixture-'+id),id,moment.toISOString());
  }
  const {id:groupB}=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',moment);
  const activity=createGroupActivity(db,requireGroupMember(db,groupB,'alice'),{values:ActivityArrangementInput.parse({title:'認領測試',category:'其他',location:'B 地點',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',capacity:2}),publish:true,confirm:true,acceptConditions:true},moment);
  db.prepare("INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at) VALUES(?,'party',?,'alice','individual',?)").run(groupB,activity.id,moment.toISOString());
  db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,party_id,name,note,payer_kind,status,created_at,updated_at) VALUES(?,'guest',?,'alice','party','被代報者','原備註',?,'waiting',?,?)").run(groupB,activity.id,payerKind,moment.toISOString(),moment.toISOString());
  db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq','synthetic-app','synthetic-group',NULL,'active',1,?)").run(groupB,moment.toISOString());
  db.prepare("INSERT INTO group_bot_binding_history VALUES(?,'qq',1,'offline:unit',NULL,?,?)").run(groupB,JSON.stringify({appId:'synthetic-app',platformGroupId:'synthetic-group',status:'active',revision:1}),moment.toISOString());
  db.prepare('UPDATE bot_settings SET config_json=? WHERE group_id=?').run(JSON.stringify({enabled:true,groups:[{id:'synthetic-group',name:'測試',replies:true,broadcast:true}]}),groupB);
  const app=Fastify(),security=createSecurity(db,origin,()=>moment,'unit-secret');await app.register(cookie);registerHttpResponseValidation(app);
  app.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR',reason:error instanceof Error?error.message:'unknown'});});
  registerGroupBusiness(app,db,security,()=>moment);registerGroupActivityDrafts(app,db,security,()=>moment);registerGroupActivityClaims(app,db,security,()=>moment,{enabled:true,personalQueue:true,baseURL:origin,keyboard:true});await app.ready();cleanup.push(async()=>{await app.close();db.close();});
  const headers=(id='alice')=>({cookie:'kanban_session=fixture-'+id,'x-account-scope':accountScope(id)});
  const writeHeaders=(context=requireGroupMember(db,groupB,'alice'))=>{const user={kind:'member' as const,id:context.actorId,nickname:context.actorId,tokenHash:hash('fixture-'+context.actorId),scope:accountScope(context.actorId)};return {...headers(user.id),origin,'x-csrf-token':security.csrf(user),'x-group-scope':groupAuthorityScope(user.scope,context),'idempotency-key':randomUUID()};};
  const base='/api/v2/groups/'+groupB+'/activities/'+activity.id;
  const revision=()=>(db.prepare('SELECT revision FROM events WHERE group_id=? AND id=?').get(groupB,activity.id) as {revision:number}).revision;
  const issue=async(actor='alice')=>{
    const context=actor==='alice'?requireGroupMember(db,groupB,actor):requireActivityGrantGroup(db,groupB,activity.id,actor);
    const request={method:'POST' as const,url:base+'/claims',headers:writeHeaders(context),payload:{revision:revision(),attendeeId:'guest',reason:'本人核對',confirm:true}};
    const saved=await app.inject(request);expect(saved.statusCode,saved.body).toBe(200);
    const claim=db.prepare('SELECT * FROM attendee_claims WHERE group_id=? AND id=?').get(groupB,saved.json().claimId) as {id:string;token:string};return {claim,request,saved};
  };
  const requestClaim=async(token:string,actor='bob')=>{
    const preview=await app.inject({url:base+'/claims/preview/'+token,headers:headers(actor)});expect(preview.statusCode,preview.body).toBe(200);
    return {method:'POST' as const,url:base+'/claims/preview/'+token+'/request',headers:writeHeaders(requireActivityInvitationGroup(db,groupB,activity.id,token,'claim_request',actor,()=>moment)),payload:{revision:preview.json().revision,confirmIdentity:true,keepPayment:true,confirm:true}};
  };
  const decision=(claimId:string,kind='approve',actor='alice')=>({method:'POST' as const,url:base+'/claims/'+claimId,headers:writeHeaders(actor==='alice'?requireGroupMember(db,groupB,actor):requireActivityGrantGroup(db,groupB,activity.id,actor)),payload:{revision:revision(),decision:kind,reason:'已核對',confirmPerson:true,confirm:true}});
  return {db,app,groupB,id:activity.id,base,headers,writeHeaders,revision,issue,requestClaim,decision};
}

it('locates an unexpired attendee claim without exposing roster data or assigning group membership',async()=>{
 const s=await setup(),{claim}=await s.issue(),query={kind:'activity',id:s.id,purpose:'claim_request',token:claim.token};
 const url='/api/v2/navigation/resource?'+new URLSearchParams(query),before=s.db.serialize();
 for(const headers of [undefined,s.headers('bob')]){
  const located=await s.app.inject({url,headers});expect(located.statusCode,located.body).toBe(200);
  expect(located.json()).toEqual({groupId:s.groupB,path:'/g/'+s.groupB+'/activities/'+s.id+'/claims/'+claim.token});
 }
 expect(s.db.serialize()).toEqual(before);
 expect((await s.app.inject({url:s.base,headers:s.headers('bob')})).statusCode).toBe(404);
 s.db.prepare('UPDATE attendee_claims SET expires_at=? WHERE group_id=? AND id=?').run('2020-01-01T00:00:00Z',s.groupB,claim.id);
 expect((await s.app.inject({url})).statusCode).toBe(404);
});

it.each(['self','manager'])('grants only receipt access while pending, preserves %s payment origins on approval and leaves A unchanged',async payerKind=>{
  const s=await setup(payerKind),before=capture(s.db,groupA),{claim}=await s.issue(),request=await s.requestClaim(claim.token);
  const accepted=await s.app.inject(request);expect(accepted.statusCode,accepted.body).toBe(200);
  expect((await s.app.inject(request)).json()).toEqual(accepted.json());
  const receipt=requireClaimRequestGroup(s.db,s.groupB,s.id,claim.id,'bob');
  for(const read of [()=>readGroupEvent(s.db,receipt,s.id),()=>requireGroupActivityAccess(s.db,receipt,s.id),()=>groupActivityPeople(s.db,receipt,s.id),()=>listGroupActivities(s.db,receipt,1,'upcoming',moment)])expect(read).toThrow();
  expect(()=>assertGroupContext(s.db,{...receipt})).toThrow();
  expect(()=>enqueueGroupDelivery(s.db,receipt,{entity:{kind:'activity',id:s.id},kind:'claim_requested',channel:'private',recipientUserId:'alice',payload:{},factKey:'unit'})).toThrow();
  expect(()=>enqueueClaimRequestDelivery(s.db,receipt,'dave',{},'unit')).toThrow();
  for(const suffix of ['', '/claims','/roster','/registration'])expect((await s.app.inject({url:s.base+suffix,headers:s.headers('bob')})).statusCode).toBe(404);
  expect((await s.app.inject({url:'/api/v2/groups/'+s.groupB+'/activities',headers:s.headers('bob')})).statusCode).toBe(404);
  const resultURL='/api/v2/groups/'+s.groupB+'/activities/claim-results/'+request.headers['idempotency-key'];
  expect((await s.app.inject({url:resultURL,headers:s.headers('bob')})).json()).toEqual({state:'completed',result:accepted.json()});
  expect((await s.app.inject({url:resultURL,headers:s.headers('charlie')})).statusCode).toBe(404);
  expect((await s.app.inject({url:'/api/v2/groups/'+s.groupB+'/activities/operation-results/'+request.headers['idempotency-key'],headers:s.headers('bob')})).json())
    .toEqual({state:'completed',result:{id:s.id,revision:accepted.json().revision,removed:false}});
  expect(s.db.prepare('SELECT 1 FROM event_access WHERE group_id=? AND user_id=?').get(s.groupB,'bob')).toBeUndefined();
  const image=Buffer.from('unit-image');
  s.db.prepare('INSERT INTO settlements(group_id,event_id,total_cents,headcount,qr_image,updated_at,note) VALUES(?,?,12000,2,?,?,?)').run(s.groupB,s.id,image,moment.toISOString(),'原帳單');
  s.db.prepare("INSERT INTO settlement_history(group_id,event_id,version,total_cents,headcount,note,qr_image,updated_at,actor_id,actor_name,kind,changed_fields) VALUES(?,?,1,12000,2,'原帳單',?,?,'alice','小青','detailed','[]')").run(s.groupB,s.id,image,moment.toISOString());
  s.db.prepare('INSERT INTO settlement_details(group_id,event_id,version,snapshot_json) VALUES(?,?,1,?)').run(s.groupB,s.id,JSON.stringify({input:{custom_payers:[]},payers:[],people:[]}));
  s.db.prepare("INSERT INTO finance_entries(group_id,id,event_id,kind,payload_json,occurred_at,actor_id,actor_name,created_at) VALUES(?,'unit-payment',?,'prepayment',?,?,'alice','小青',?)").run(s.groupB,s.id,JSON.stringify({amount_cents:3000,parties:[]}),moment.toISOString(),moment.toISOString());
  const personBefore=s.db.prepare("SELECT * FROM attendees WHERE group_id=? AND id='guest'").get(s.groupB) as Record<string,unknown>;
  const immutable=['roster_parties','attendee_consents','settlements','settlement_history','settlement_details','finance_entries','finance_reports'];
  const fixed=immutable.map(t=>[t,s.db.prepare('SELECT * FROM '+t+' WHERE group_id=?').all(s.groupB)]);
  const decision=s.decision(claim.id),approved=await s.app.inject(decision);expect(approved.statusCode,approved.body).toBe(200);expect((await s.app.inject(decision)).json()).toEqual(approved.json());
  const after=s.db.prepare("SELECT * FROM attendees WHERE group_id=? AND id='guest'").get(s.groupB) as Record<string,unknown>;
  for(const key of Object.keys(personBefore))if(!['user_id','manager_id','updated_at'].includes(key))expect(after[key],key).toEqual(personBefore[key]);
  expect(after).toMatchObject({user_id:'bob',manager_id:'bob',status:'waiting',note:'原備註',party_id:'party'});
  expect(immutable.map(t=>[t,s.db.prepare('SELECT * FROM '+t+' WHERE group_id=?').all(s.groupB)])).toEqual(fixed);
  expect(s.db.prepare('SELECT * FROM attendee_payment_origins WHERE group_id=?').get(s.groupB)).toMatchObject({payer_id:payerKind==='self'?'person:guest':'account:'+hash(s.id+':alice').slice(0,16),payer_name:payerKind==='self'?'被代報者':'小青',claimant_owns:payerKind==='self'?1:0,payer_user_id:payerKind==='self'?null:'alice'});
  expect((await s.app.inject(request)).json()).toEqual(accepted.json());expect((await s.app.inject({url:resultURL,headers:s.headers('bob')})).statusCode).toBe(200);
  expect((await s.app.inject({url:s.base,headers:s.headers('bob')})).statusCode).toBe(200);
  expect((await s.app.inject({url:s.base+'/claims/preview/'+claim.token,headers:s.headers('bob')})).json()).toEqual({state:'claimed',id:s.id,title:'認領測試',name:'被代報者'});
  expect(s.db.prepare('SELECT 1 FROM group_memberships WHERE group_id=? AND user_id=?').get(s.groupB,'bob')).toBeUndefined();expect(capture(s.db,groupA)).toEqual(before);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('serializes competing requesters and keeps request notices private with distinct owner/manager recipients',async()=>{
  const s=await setup();s.db.prepare("UPDATE events SET owner_id='charlie' WHERE group_id=? AND id=?").run(s.groupB,s.id);
  const {claim}=await s.issue(),bob=await s.requestClaim(claim.token),dave=await s.requestClaim(claim.token,'dave');
  const results=await Promise.all([s.app.inject(bob),s.app.inject(dave)]);expect(results.map(r=>r.statusCode).sort()).toEqual([200,409]);
  expect(s.db.prepare("SELECT user_id FROM notifications WHERE group_id=? AND kind='claim_requested' ORDER BY user_id").all(s.groupB)).toEqual([{user_id:'alice'},{user_id:'charlie'}]);
  const queue=s.db.prepare("SELECT channel,recipient_user_id,payload_json,target FROM bot_outbox WHERE group_id=? AND kind='claim_requested' ORDER BY recipient_user_id").all(s.groupB) as {channel:string;payload_json:string;target:string}[];
  expect(queue).toHaveLength(2);expect(queue.every(q=>q.channel==='private'&&q.target==='')).toBe(true);expect(queue[0]!.payload_json).toContain('有一条报名认领申请待核对');expect(JSON.stringify(queue)).not.toContain('被代報者');expect(JSON.stringify(queue)).toContain('/g/'+s.groupB+'/activities/');
  expect(s.db.prepare("SELECT 1 FROM bot_outbox WHERE group_id=? AND channel='group' AND kind='registration_changed'").get(s.groupB)).toBeUndefined();
});
it('rejects foreign tokens, stale scope, duplicate identities, expiry and loss of issuer authority without touching claims',async()=>{
  const s=await setup(),{claim}=await s.issue(),request=await s.requestClaim(claim.token);
  expect((await s.app.inject({...request,url:request.url.replace(s.groupB,groupA)})).statusCode).toBe(404);
  expect((await s.app.inject({...request,headers:{...request.headers,'x-group-scope':'wrong'}})).statusCode).toBe(409);
  expect((await s.app.inject({...request,payload:{...request.payload,keepPayment:false}})).statusCode).toBe(400);
  s.db.prepare("INSERT INTO attendees(group_id,id,event_id,user_id,manager_id,name,payer_kind,status,created_at,updated_at) VALUES(?,'self',?,'bob','bob','小白','self','confirmed',?,?)").run(s.groupB,s.id,moment.toISOString(),moment.toISOString());
  expect((await s.app.inject(request)).json().code).toBe('ALREADY_REGISTERED');s.db.prepare("UPDATE attendees SET status='withdrawn' WHERE group_id=? AND id='self'").run(s.groupB);
  s.db.prepare("UPDATE attendee_claims SET expires_at=? WHERE group_id=? AND id=?").run(moment.toISOString(),s.groupB,claim.id);
  expect((await s.app.inject(request)).statusCode).toBe(404);expect((await s.app.inject(s.decision(claim.id,'revoke'))).json().code).toBe('CLAIM_INACTIVE');
  s.db.prepare("UPDATE attendee_claims SET expires_at='2099-12-31T00:00:00Z' WHERE group_id=? AND id=?").run(s.groupB,claim.id);
  s.db.prepare("UPDATE events SET owner_id='charlie' WHERE group_id=? AND id=?").run(s.groupB,s.id);s.db.prepare("UPDATE attendees SET manager_id='charlie' WHERE group_id=? AND id='guest'").run(s.groupB);
  s.db.prepare("UPDATE group_memberships SET role='member',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(s.groupB);
  expect((await s.app.inject(request)).statusCode).toBe(404);expect((await s.app.inject(s.decision(claim.id,'revoke'))).statusCode).toBe(403);
  expect(s.db.prepare('SELECT status,requester_id FROM attendee_claims WHERE group_id=? AND id=?').get(s.groupB,claim.id)).toEqual({status:'invited',requester_id:null});
});
it('recovers rejected request receipts without group membership or music and never grants access from a rejected token',async()=>{
  const s=await setup(),{claim}=await s.issue(),request=await s.requestClaim(claim.token);expect((await s.app.inject(request)).statusCode).toBe(200);
  expect((await s.app.inject(s.decision(claim.id,'reject'))).statusCode).toBe(200);
  s.db.prepare('UPDATE group_settings SET policy_json=json_set(policy_json,\'$.musicAccessRequired\',1),revision=revision+1 WHERE group_id=?').run(s.groupB);
  const resultURL='/api/v2/groups/'+s.groupB+'/activities/operation-results/'+request.headers['idempotency-key'];
  expect((await s.app.inject({url:resultURL,headers:s.headers('bob')})).statusCode).toBe(200);
  // A current receipt scope can recover the exact completed request; it cannot start another request.
  const fresh={...request,headers:{...request.headers,'x-group-scope':groupAuthorityScope(accountScope('bob'),requireClaimRequestGroup(s.db,s.groupB,s.id,claim.id,'bob'))}};
  expect((await s.app.inject(fresh)).statusCode).toBe(200);
  expect((await s.app.inject({...fresh,headers:{...fresh.headers,'idempotency-key':randomUUID()}})).statusCode).toBe(404);
  expect(()=>requireActivityGrantGroup(s.db,s.groupB,s.id,'bob')).toThrow();expect((await s.app.inject({...fresh,payload:{...fresh.payload,revision:99}})).statusCode).toBe(409);
});
it('rolls back required claim/audit/receipt failures and preserves business writes after an outbox savepoint fails',async()=>{
  const s=await setup(),{claim}=await s.issue(),request=await s.requestClaim(claim.token),before=capture(s.db,s.groupB);
  for(const table of ['event_audit','notifications','group_request_results','group_activity_authority_operations']){
    s.db.exec("CREATE TRIGGER unit_failure BEFORE INSERT ON "+table+" BEGIN SELECT RAISE(ABORT,'unit failure'); END");
    expect((await s.app.inject(request)).statusCode).toBe(500);expect(capture(s.db,s.groupB)).toEqual(before);s.db.exec('DROP TRIGGER unit_failure');
  }
  s.db.exec("CREATE TRIGGER unit_failure BEFORE INSERT ON bot_outbox BEGIN SELECT RAISE(ABORT,'unit failure'); END");expect((await s.app.inject(request)).statusCode).toBe(200);s.db.exec('DROP TRIGGER unit_failure');
  const requested=capture(s.db,s.groupB);
  for(const table of ['attendee_payment_origins','event_access','event_audit','notifications','group_request_results','group_activity_authority_operations']){
    const decision=s.decision(claim.id);s.db.exec("CREATE TRIGGER unit_failure BEFORE INSERT ON "+table+" BEGIN SELECT RAISE(ABORT,'unit failure'); END");expect((await s.app.inject(decision)).statusCode).toBe(500);expect(capture(s.db,s.groupB)).toEqual(requested);s.db.exec('DROP TRIGGER unit_failure');
  }
  expect((await s.app.inject(s.decision(claim.id))).statusCode).toBe(200);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('preserves proven legacy claim request bytes and rejects token/audit mismatches without turning receipts into grants',()=>{
  const db=openDatabase(':memory:');fixture(db);
  try{
    db.prepare("INSERT INTO attendees(id,event_id,manager_id,name,payer_kind,status,created_at,updated_at) VALUES('legacy-guest','listen','alice','被代報者','self','confirmed',?,?)").run(moment.toISOString(),moment.toISOString());
    const commands=activityClaimCommands(db,()=>moment),alice={id:'alice',nickname:'小青'},bob={id:'bob',nickname:'小白'};
    const issue=IssueAttendeeClaim.parse({revision:0,attendeeId:'legacy-guest',reason:'本人核對',confirm:true});
    const claimId=db.transaction(()=>commands.issue(commands.prepareIssue(eventRow(db,'listen')!,alice,issue),alice,moment)).immediate();
    const claim=db.prepare('SELECT token FROM attendee_claims WHERE id=?').get(claimId) as {token:string};
    const request=RequestAttendeeClaim.parse({revision:eventRow(db,'listen')!.revision,confirmIdentity:true,keepPayment:true,confirm:true});
    db.transaction(()=>commands.request(commands.prepareRequest(eventRow(db,'listen')!,bob,claim.token,request),bob,moment)).immediate();
    const key=randomUUID(),response=' {"id":"listen","revision":'+eventRow(db,'listen')!.revision+',"claimId":"'+claimId+'"} ';
    const signature='attendee-claim:listen:request:'+hash(claim.token)+':'+hash(JSON.stringify(request));
    db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('bob',key,signature,response,200,moment.toISOString());
    const invalid=randomUUID();db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('bob',invalid,signature.replace(hash(claim.token),hash('wrong')),response,200,moment.toISOString());
    const decision=DecideAttendeeClaim.parse({revision:eventRow(db,'listen')!.revision,decision:'approve',reason:'已核對',confirmPerson:true,confirm:true});
    db.transaction(()=>commands.decide(commands.prepareDecision(eventRow(db,'listen')!,alice,claimId,decision),alice,moment)).immediate();
    const approvedKey=randomUUID(),approvedResponse=' {"id":"listen","revision":'+eventRow(db,'listen')!.revision+',"claimId":"'+claimId+'"} ';
    const approvedSignature='attendee-claim:listen:approve:'+hash(claimId)+':'+hash(JSON.stringify(decision));
    db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',approvedKey,approvedSignature,approvedResponse,200,moment.toISOString());
    const missingAudit=randomUUID();db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run('alice',missingAudit,approvedSignature,JSON.stringify({...JSON.parse(approvedResponse),revision:999}),200,moment.toISOString());
    migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
    expect(db.prepare('SELECT response_json FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupA,'bob',key)).toEqual({response_json:response});
    const receipt=requireClaimRequestGroup(db,groupA,'listen',claimId,'bob');expect(readGroupAuthorityResult(db,receipt,key)).toEqual(JSON.parse(response));
    expect(db.prepare('SELECT scope_kind FROM group_request_result_scopes WHERE user_id=? AND request_key=?').get('bob',invalid)).toEqual({scope_kind:'unresolved'});
    expect(readGroupAuthorityResult(db,requireGroupMember(db,groupA,'alice'),approvedKey)).toEqual(JSON.parse(approvedResponse));
    expect(db.prepare('SELECT scope_kind FROM group_request_result_scopes WHERE user_id=? AND request_key=?').get('alice',missingAudit)).toEqual({scope_kind:'unresolved'});
    expect(()=>readGroupEvent(db,receipt,'listen')).toThrow();
  }finally{db.close();}
});
it('allows an original manager to recover a completed approval after transfer but rejects a fresh decision or recovery after activity access is revoked',async()=>{
  const s=await setup();
  s.db.prepare("UPDATE attendees SET manager_id='bob' WHERE group_id=? AND id='guest'").run(s.groupB);
  s.db.prepare("INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,'bob',?)").run(s.groupB,s.id,moment.toISOString());
  const {claim}=await s.issue('bob'),request=await s.requestClaim(claim.token,'charlie');expect((await s.app.inject(request)).statusCode).toBe(200);
  const decision=s.decision(claim.id,'approve','bob'),approved=await s.app.inject(decision);expect(approved.statusCode,approved.body).toBe(200);expect((await s.app.inject(decision)).json()).toEqual(approved.json());
  expect((await s.app.inject(s.decision(claim.id,'approve','bob'))).statusCode).toBe(403);
  s.db.prepare("DELETE FROM event_access WHERE group_id=? AND event_id=? AND user_id='bob'").run(s.groupB,s.id);
  expect((await s.app.inject(decision)).statusCode).toBe(404);
  expect((await s.app.inject({url:'/api/v2/groups/'+s.groupB+'/activities/claim-results/'+request.headers['idempotency-key'],headers:s.headers('charlie')})).statusCode).toBe(200);
  s.db.prepare("UPDATE attendee_claims SET requester_id='dave' WHERE group_id=? AND id=?").run(s.groupB,claim.id);
  expect((await s.app.inject(request)).statusCode).toBe(404);
});
