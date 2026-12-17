import { optionalEffect } from './optional-effect';
import {randomBytes} from 'node:crypto';
import {withGroupTransaction,transitionActivityAuthority,transitionClaimRequestAuthority,requireClaimRequestGroup,enqueueClaimRequestDelivery,type DB,type GroupContext} from '@qgroup/database';
import {AttendeeClaimResult,IssueAttendeeClaim,RequestAttendeeClaim,DecideAttendeeClaim} from '@qgroup/contracts';
import {GroupActivityPath,GroupActivityTokenPath,GroupActivityClaimPath,GroupRequestIdPath} from '@qgroup/contracts/http-paths';
import {DomainError} from '@qgroup/domain';
import type {FastifyInstance,FastifyRequest,FastifyReply} from 'fastify';
import {z} from 'zod';
import {withApiError} from './error-display';
import {hash,type Security} from './security';
import {groupActivityRead,groupActivityWrite,groupActivityResultRead,groupAuthorityScope,groupRequestScope,groupMutation,requireGroupReady} from './group-security';
import {groupTokenRead,groupTokenWrite,groupTokenActor} from './group-activity-token-context';
import {groupActivityPeople,groupActivityPeopleSnapshot,appendGroupEventAudit,addGroupNotification,rosterDelta} from './group-activity-arrangements';
import {requireGroupActivityAccess,readGroupEvent} from './group-activities-repository';
import {groupActivityReadOptions,requireGroupOperationAccess} from './group-operation-access';
import {legacyStamp,requireEventRevision} from './activity-arrangements';
import {groupClaimPerson,mayManageGroupClaim,requireGroupClaimManagement,readGroupClaim,groupClaimEligible,groupClaimActive,groupClaimTokenFacts,groupClaimDuplicate,type GroupClaim} from './group-activity-claim-context';
import {claimBlocker} from './activity-claims';
import {createGroupActivityBot,groupBotActivityLink} from './group-activity-bot';
import {activityPersonalText} from './activity-bot-message';
import type {ActivityBotDefaults} from './activity-bot';
import {recordGroupAuthorityOperation,readGroupAuthorityResult,replayGroupAuthorityMutation} from './group-activity-authority-results';

export function groupActivityClaims(db:DB,context:GroupContext,id:string,time:Date) {
  return withGroupTransaction(db,context,()=>{
    const event=requireGroupActivityAccess(db,context,id),people=groupActivityPeople(db,context,id);
    const claims=db.prepare(`SELECT c.*,CASE WHEN c.requester_id IS NULL THEN NULL ELSE COALESCE(p.nickname,(SELECT n.actor_name FROM event_audit n WHERE n.group_id=c.group_id AND n.event_id=c.event_id AND n.actor_id=c.requester_id AND n.action='claim_requested' AND json_extract(n.after_json,'$.claim_id')=c.id ORDER BY n.version DESC LIMIT 1),'參與者') END AS requester_name FROM attendee_claims c LEFT JOIN users u ON u.id=c.requester_id
      LEFT JOIN group_member_profiles p ON p.group_id=c.group_id AND p.user_id=c.requester_id WHERE c.group_id=? AND c.event_id=? ORDER BY c.created_at DESC`)
      .all(context.groupId,id) as (GroupClaim&{requester_name:string|null})[];
    return {id,title:event.title,revision:event.revision,
      people:people.filter(p=>!p.user_id&&['confirmed','waiting','tentative'].includes(p.status)&&mayManageGroupClaim(db,context,id,p))
        .map(p=>({id:p.id,name:p.nickname,status:p.status,payerName:p.payer_kind==='manager'?p.manager_name:p.nickname,blocker:claimBlocker(event,p)})),
      claims:claims.flatMap(claim=>{
        const person=people.find(p=>p.id===claim.attendee_id),manager=!!person&&mayManageGroupClaim(db,context,id,person);
        if(!manager&&claim.requester_id!==context.actorId)return [];
        const usable=groupClaimActive(claim,time);
        return [{id:claim.id,attendeeId:claim.attendee_id,name:person?.nickname??'',status:!usable&&['invited','requested'].includes(claim.status)?'expired':claim.status,
          requesterName:claim.requester_name,expiresAt:claim.expires_at,token:manager&&usable&&claim.status==='invited'?claim.token:null,
          canDecide:manager&&usable&&claim.status==='requested'&&person?.status!=='withdrawn',canRevoke:manager&&usable&&person?.status!=='withdrawn'}];
      })};
  });
}

function audit(db:DB,context:GroupContext,id:string,action:string,before:unknown,after:unknown,reason:string,time:Date,defaults:ActivityBotDefaults,hookError:(id:string)=>void) {
  if(appendGroupEventAudit(db,context,id,action,before,after,reason,legacyStamp(time)))
    optionalEffect(db,()=>createGroupActivityBot(db,context,()=>time,defaults).rosterUpdated(id,action,[],[]),()=>{hookError(id);});
}
export function issueGroupAttendeeClaim(db:DB,context:GroupContext,id:string,input:z.infer<typeof IssueAttendeeClaim>,time:Date,defaults:ActivityBotDefaults={},hookError:(id:string)=>void=()=>{}) {
  return withGroupTransaction(db,context,()=>{
    const {event,person}=requireGroupClaimManagement(db,context,id,input.attendeeId);
    requireEventRevision(event,input.revision);groupClaimEligible(event,person);
    const stamp=legacyStamp(time),claimId=randomBytes(8).toString('hex');
    const superseded=(db.prepare("SELECT id FROM attendee_claims WHERE group_id=? AND event_id=? AND attendee_id=? AND status IN ('invited','requested')").all(context.groupId,id,person.id) as {id:string}[]).map(c=>c.id);
    return transitionActivityAuthority(db,context,()=>{
      db.prepare("UPDATE attendee_claims SET status='revoked' WHERE group_id=? AND event_id=? AND attendee_id=? AND status IN ('invited','requested')").run(context.groupId,id,person.id);
      db.prepare("INSERT INTO attendee_claims(group_id,id,event_id,attendee_id,token,issuer_id,requester_id,status,expires_at,created_at,decided_at) VALUES(?,?,?,?,?,?,NULL,'invited',?,?,NULL)")
        .run(context.groupId,claimId,id,person.id,randomBytes(24).toString('base64url'),context.actorId,legacyStamp(new Date(time.getTime()+7*86400000)),stamp);
    },current=>{audit(db,current,id,'claim_invited',{}, {claim_id:claimId,attendee_id:person.id,name:person.nickname,superseded},input.reason,time,defaults,hookError);
      return {id,revision:readGroupEvent(db,current,id).revision,claimId};});
  },true);
}

export function requestGroupAttendeeClaim(db:DB,context:GroupContext,token:string,input:z.infer<typeof RequestAttendeeClaim>,time:Date,defaults:ActivityBotDefaults={},hookError:(id:string)=>void=()=>{}) {
  return withGroupTransaction(db,context,()=>{
    const {event,claim,person}=groupClaimTokenFacts(db,context,token),user=groupTokenActor(db,context),id=event.id;
    requireEventRevision(event,input.revision);
    if(input.confirmIdentity!==true||input.keepPayment!==true)throw withApiError(new DomainError('CLAIM_CONFIRM','請確認本人身份以及保留原付款責任',400));
    if(claim.status!=='invited')throw withApiError(new DomainError('CLAIM_PENDING','已有認領申請，請等待管理人核對',409));
    if(!user.nickname)throw withApiError(new DomainError('NICKNAME_REQUIRED','請先設定自己的稱呼',409));
    if(user.id===person.manager_id)throw withApiError(new DomainError('CLAIM_OWN_MANAGER','請由被代報者自己的帳號申請認領',409));
    if(groupClaimDuplicate(db,context.groupId,id,user.id))throw withApiError(new DomainError('ALREADY_REGISTERED','你已有本人報名；請先與管理人核對重複項，不能自動合併名額或款項',409));
    const stamp=legacyStamp(time);
    return transitionClaimRequestAuthority(db,context,()=>{
      db.prepare("UPDATE attendee_claims SET status='requested',requester_id=? WHERE group_id=? AND event_id=? AND id=?").run(user.id,context.groupId,id,claim.id);return claim.id;
    },current=>{
      // Exact claim receipt authority is intentionally rejected by all ordinary event writers.
      db.prepare('UPDATE events SET revision=revision+1 WHERE group_id=? AND id=?').run(current.groupId,id);
      const revision=(db.prepare('SELECT revision FROM events WHERE group_id=? AND id=?').get(current.groupId,id) as {revision:number}).revision;
      db.prepare("INSERT INTO event_audit(group_id,event_id,version,actor_id,actor_name,action,before_json,after_json,reason,created_at) VALUES(?,?,?,?,?,'claim_requested','{}',?,'',?)")
        .run(current.groupId,id,revision,user.id,user.nickname,JSON.stringify({claim_id:claim.id,name:person.nickname,requester_name:user.nickname}),stamp);
      for(const recipient of new Set([person.manager_id,event.owner_id])){
        db.prepare("INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,'claim_requested',?,?)")
          .run(current.groupId,recipient,id,person.nickname+' 的报名认领申请待核对',stamp);
        if(defaults.personalQueue)optionalEffect(db,()=>{
          const text=activityPersonalText('claim_requested',groupBotActivityLink(db,current,id,undefined,defaults));
          enqueueClaimRequestDelivery(db,current,recipient,{text,msg_type:0,...(defaults.keyboard?{keyboard:{content:{rows:[]}}}:{})},text,time,{enabled:defaults.enabled??false});
        },()=>{hookError(id);});
      }
      return {id,revision,claimId:claim.id};
    });
  },true);
}

export function decideGroupAttendeeClaim(db:DB,context:GroupContext,id:string,claimId:string,input:z.infer<typeof DecideAttendeeClaim>,time:Date,defaults:ActivityBotDefaults={},hookError:(id:string)=>void=()=>{}) {
  return withGroupTransaction(db,context,()=>{
    const claim=readGroupClaim(db,context,id,claimId),{event,person}=requireGroupClaimManagement(db,context,id,claim.attendee_id);
    requireEventRevision(event,input.revision);
    if(!groupClaimActive(claim,time))throw withApiError(new DomainError('CLAIM_INACTIVE','認領邀請已失效',409));
    if(input.decision==='approve'){
      if(!input.confirmPerson)throw withApiError(new DomainError('CLAIM_CONFIRM','請確認核對了申請人就是這位參加者',400));
      if(claim.status!=='requested'||!claim.requester_id)throw withApiError(new DomainError('CLAIM_NOT_REQUESTED','對方尚未申請認領',409));
      groupClaimEligible(event,person);
      if(groupClaimDuplicate(db,context.groupId,id,claim.requester_id))throw withApiError(new DomainError('ALREADY_REGISTERED','申請人新增了本人報名，請先處理重複項後重新核對',409));
    }
    const before=groupActivityPeopleSnapshot(db,context,id),stamp=legacyStamp(time);
    const payerId=person.payer_kind==='manager'?'account:'+hash(id+':'+person.manager_id).slice(0,16):'person:'+person.id;
    return transitionActivityAuthority(db,context,()=>{
      if(input.decision==='approve'){
        db.prepare('INSERT INTO attendee_payment_origins(group_id,attendee_id,payer_id,payer_name,claimant_owns,payer_user_id) VALUES(?,?,?,?,?,?)')
          .run(context.groupId,person.id,payerId,person.payer_kind==='manager'?person.manager_name:person.nickname,person.payer_kind==='self'?1:0,person.payer_kind==='manager'?person.manager_id:null);
        db.prepare('UPDATE attendees SET user_id=?,manager_id=?,updated_at=? WHERE group_id=? AND event_id=? AND id=?').run(claim.requester_id,claim.requester_id,stamp,context.groupId,id,person.id);
        db.prepare('INSERT OR IGNORE INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(context.groupId,id,claim.requester_id,stamp);
      }
      db.prepare('UPDATE attendee_claims SET status=?,decided_at=? WHERE group_id=? AND event_id=? AND id=?')
        .run(input.decision==='approve'?'approved':input.decision==='reject'?'rejected':'revoked',stamp,context.groupId,id,claimId);
    },current=>{
      if(input.decision==='approve'){
        const delta=rosterDelta(before,groupActivityPeopleSnapshot(db,current,id));
        audit(db,current,id,'claim_approved',{participants:delta.prior},{participants:delta.current,claim_id:claimId,attendee_id:person.id,payer_id:payerId},input.reason,time,defaults,hookError);
      }else audit(db,current,id,'claim_'+input.decision,{claim_id:claimId,status:claim.status},{status:input.decision},input.reason,time,defaults,hookError);
      if(claim.requester_id){
        addGroupNotification(db,current,id,claim.requester_id,'claim_decided','报名认领已'+(input.decision==='approve'?'通过，原名额及款项保留':'结束，请联系管理人'),stamp);
        optionalEffect(db,()=>createGroupActivityBot(db,current,()=>time,defaults).personal(id,claim.requester_id!,'claim_decided'),()=>{hookError(id);});
      }
      return {id,revision:readGroupEvent(db,current,id).revision,claimId};
    });
  },true);
}

export function registerGroupActivityClaims(app:FastifyInstance,db:DB,security:Security,now:()=>Date,defaults:ActivityBotDefaults={}) {
  const options={config:{rateLimit:{max:30,timeWindow:'1 minute'}}},hookError=(eventId:string)=>app.log.error({eventId},'Group claim bot hook failed; business write preserved');
  app.get('/api/v2/groups/:groupId/activities/:id/claims',groupActivityReadOptions,async request=>{
    const {groupId,id}=GroupActivityPath.parse(request.params),{context}=groupActivityRead(db,security,request,groupId,id);requireGroupOperationAccess(db,context,request);return groupActivityClaims(db,context,id,now());
  });
  app.get('/api/v2/groups/:groupId/activities/:id/claims/preview/:token',options,async request=>{
    const {groupId,id,token}=GroupActivityTokenPath.parse(request.params);requireGroupReady(db);
    const session=security.read(request),viewer=session?.kind==='member'?security.scopedMember(request):null;
    const completed=viewer&&db.prepare("SELECT attendee_id FROM attendee_claims WHERE group_id=? AND event_id=? AND token=? AND status='approved' AND requester_id=?")
      .get(groupId,id,token,viewer.id) as {attendee_id:string}|null|undefined;
    if(completed){
      const {context}=groupActivityRead(db,security,request,groupId,id);return withGroupTransaction(db,context,()=>{
        const event=requireGroupActivityAccess(db,context,id),person=groupClaimPerson(db,context,id,completed.attendee_id);
        if(person.user_id!==context.actorId)throw withApiError(new DomainError('CLAIM_PERMISSION','此申請不屬於目前帳號',403));
        return {state:'claimed' as const,id,title:event.title,name:person.nickname};
      });
    }
    const {context,user}=groupTokenRead(db,security,request,groupId,id,token,'claim_request',now);
    return withGroupTransaction(db,context,()=>{
      const {event,claim,person}=groupClaimTokenFacts(db,context,token);
      return {state:'open' as const,id,title:event.title,name:person.nickname,status:person.status,payerName:person.payer_kind==='manager'?person.manager_name:person.nickname,payerKind:person.payer_kind,
        revision:event.revision,expiresAt:claim.expires_at,claimStatus:claim.status,requestedByMe:!!user&&claim.requester_id===user.id,duplicate:groupClaimDuplicate(db,groupId,id,user?.id??null),isManager:person.manager_id===user?.id,
        scope:user?groupAuthorityScope(user.scope,context):null};
    });
  });
  app.get('/api/v2/groups/:groupId/activities/claim-results/:requestId',options,async request=>{
    const {groupId,requestId}=GroupRequestIdPath.parse(request.params),{context}=groupActivityResultRead(db,security,request,groupId,requestId);
    const result=readGroupAuthorityResult(db,context,requestId,'claim');return result?{state:'completed' as const,result:AttendeeClaimResult.parse(result)}:{state:'not_found' as const};
  });
  function write(request:FastifyRequest,reply:FastifyReply,groupId:string,id:string,action:'issue'|'request'|'approve'|'reject'|'revoke',target:string,input:unknown,work:(context:GroupContext,time:Date)=>z.infer<typeof AttendeeClaimResult>) {
    return db.transaction(()=>{
      const time=now(),key=z.string().uuid().parse(request.headers['idempotency-key']),operation=JSON.stringify(['claim',id,action,target]);
      const previous=replayGroupAuthorityMutation(db,security,request,groupId,id,'claim',action,operation,input);if(previous)return AttendeeClaimResult.parse(previous);
      const result=groupMutation(db,security,request,reply,groupId,operation,input,context=>work(context,time),time,
        context=>{if(action!=='request')requireGroupOperationAccess(db,context,request);},()=>{},
        ()=>action==='request'?groupTokenWrite(db,security,request,groupId,id,target,'claim_request',now):groupActivityWrite(db,security,request,groupId,id));
      const context=action==='request'?requireClaimRequestGroup(db,groupId,id,result.claimId,security.scopedMember(request).id):groupActivityRead(db,security,request,groupId,id).context;
      recordGroupAuthorityOperation(db,context,key,result,'claim',action,result.claimId,groupRequestScope(db,request,security.scopedMember(request).scope,context));return result;
    }).immediate();
  }
  app.post('/api/v2/groups/:groupId/activities/:id/claims',{config:{...options.config,groupMusicAccess:'required' as const}},async(request,reply)=>{
    const {groupId,id}=GroupActivityPath.parse(request.params),input=IssueAttendeeClaim.parse(request.body);return write(request,reply,groupId,id,'issue',input.attendeeId,input,(context,time)=>issueGroupAttendeeClaim(db,context,id,input,time,defaults,hookError));
  });
  app.post('/api/v2/groups/:groupId/activities/:id/claims/preview/:token/request',options,async(request,reply)=>{
    const {groupId,id,token}=GroupActivityTokenPath.parse(request.params),input=RequestAttendeeClaim.parse(request.body);return write(request,reply,groupId,id,'request',token,input,(context,time)=>requestGroupAttendeeClaim(db,context,token,input,time,defaults,hookError));
  });
  app.post('/api/v2/groups/:groupId/activities/:id/claims/:claimId',{config:{...options.config,groupMusicAccess:'required' as const}},async(request,reply)=>{
    const {groupId,id,claimId}=GroupActivityClaimPath.parse(request.params),input=DecideAttendeeClaim.parse(request.body);return write(request,reply,groupId,id,input.decision,claimId,input,(context,time)=>decideGroupAttendeeClaim(db,context,id,claimId,input,time,defaults,hookError));
  });
}
