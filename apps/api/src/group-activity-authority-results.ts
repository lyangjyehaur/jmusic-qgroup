import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { ActivityDelegationResult, ActivityInvitationResult,AttendeeClaimResult,ActivityAccessResult } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { z } from 'zod';
import { withApiError } from './error-display';
import { requireGroupActivityAccess } from './group-activities-repository';
import { requireGroupEventScope } from './group-activity-arrangements';
import type { FastifyRequest } from 'fastify';
import type { Security } from './security';
import { requireGroupReady,groupActivityRead,groupActivityResultRead,groupWriteScopeMatches,groupMutationSignature } from './group-security';
import {originalGroupRequestMatches} from './group-original-request';
import {readGroupClaim,requireGroupClaimManagement} from './group-activity-claim-context';

type Protocol='delegation'|'claim'|'invitation'|'access';
type Link={event_id:string;protocol:Protocol;action:string;item_id:string|null;response_json:string;request_scope:string};
const invalid=()=>withApiError(new DomainError('CREATE_INTENT_CONFLICT','原建立識別的結果無法辨識，請保留原稿',409));
export function recordGroupAuthorityOperation(db:DB,context:GroupContext,key:string,result:{id:string;revision:number},protocol:Protocol,action:string,itemId:string|null,requestScope:string) {
  return withGroupTransaction(db,context,()=>{
    z.string().uuid().parse(key);
    if(context.authority==='receipt'){
      if(protocol!=='claim'||action!=='request'||context.resourceId!==result.id||context.receiptId!==itemId)throw invalid();
    }else{if(!['member','resource'].includes(context.authority))throw invalid();requireGroupActivityAccess(db,context,result.id);}
    const previous=db.prepare('SELECT event_id,protocol,action,item_id,request_scope FROM group_activity_authority_operations WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as Omit<Link,'response_json'>|undefined;
    if(previous){if(previous.event_id!==result.id||previous.protocol!==protocol||previous.action!==action||previous.item_id!==itemId)throw invalid();return;}
    db.prepare('INSERT INTO group_activity_authority_operations VALUES(?,?,?,?,?,?,?,?)').run(context.groupId,context.actorId,key,result.id,protocol,action,itemId,z.string().regex(/^[a-f0-9]{64}$/).parse(requestScope));
  },true);
}
export function readGroupAuthorityResult(db:DB,context:GroupContext,key:string,protocol?:Protocol) {
  return withGroupTransaction(db,context,()=>{
    if(!['member','resource','receipt'].includes(context.authority))throw invalid();
    const row=db.prepare(`SELECT o.event_id,o.protocol,o.action,o.item_id,r.response_json FROM group_activity_authority_operations o
      JOIN group_request_results r ON r.group_id=o.group_id AND r.user_id=o.user_id AND r.request_key=o.request_key
      WHERE o.group_id=? AND o.user_id=? AND o.request_key=?`).get(context.groupId,context.actorId,key) as Link|undefined;
    if(!row)return undefined;
    if(protocol&&row.protocol!==protocol)return undefined;
    if(context.authority==='receipt'&&(row.protocol!=='claim'||row.action!=='request'||context.resourceId!==row.event_id||context.receiptId!==row.item_id))throw invalid();
    if(row.protocol==='access'){
      const result=ActivityAccessResult.parse(JSON.parse(row.response_json));
      if(result.id!==row.event_id||row.action!=='accept'||row.item_id!==null||!db.prepare('SELECT 1 FROM event_access WHERE group_id=? AND event_id=? AND user_id=?').get(context.groupId,result.id,context.actorId))throw invalid();
      const event=requireGroupActivityAccess(db,context,result.id);return {...result,revision:event.revision};
    }
    if(row.protocol==='claim'){
      const result=AttendeeClaimResult.parse(JSON.parse(row.response_json));
      if(result.id!==row.event_id||result.claimId!==row.item_id)throw invalid();
      if(row.action==='request'){
        if(!db.prepare('SELECT 1 FROM attendee_claims WHERE group_id=? AND event_id=? AND id=? AND requester_id=?').get(context.groupId,result.id,result.claimId,context.actorId))
          throw withApiError(new DomainError('CLAIM_PERMISSION','此申請不屬於目前帳號',403));
      }else{
        const claim=readGroupClaim(db,context,result.id,result.claimId);
        if(row.action==='approve'&&claim.status==='approved')requireGroupActivityAccess(db,context,result.id);
        else requireGroupClaimManagement(db,context,result.id,claim.attendee_id);
      }
      return result;
    }
    if(row.protocol==='invitation'){
      const result=ActivityInvitationResult.parse(JSON.parse(row.response_json));
      if(result.id!==row.event_id||result.attendeeId!==row.item_id)throw invalid();
      requireGroupActivityAccess(db,context,result.id);
      if(row.action==='accept'){
        if(!db.prepare('SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND id=? AND user_id=? AND manager_id=?').get(context.groupId,result.id,result.attendeeId,context.actorId,context.actorId))
          throw withApiError(new DomainError('ROSTER_PERMISSION','原報名已不屬於此帳號',403));
      }else requireGroupEventScope(db,context,result.id,'roster');
      return result;
    }
    if(row.protocol!=='delegation')throw invalid();
    const result=ActivityDelegationResult.parse(JSON.parse(row.response_json));
    if(result.id!==row.event_id||result.operationId!==row.item_id)throw invalid();
    requireGroupActivityAccess(db,context,result.id);
    if(row.action==='accept'){
      if(!db.prepare("SELECT 1 FROM management_invitations WHERE group_id=? AND event_id=? AND id=? AND status='accepted' AND accepted_by=?")
        .get(context.groupId,result.id,result.operationId,context.actorId))throw withApiError(new DomainError('ACTIVITY_PERMISSION','此接受結果不屬於目前帳號',403));
    }else requireGroupEventScope(db,context,result.id,'owner');
    return result;
  });
}

/** A consumed token can confirm only the exact receipt, using current resource access. */
export function replayGroupAuthorityMutation(db:DB,security:Security,request:FastifyRequest,groupId:string,id:string,protocol:Protocol,action:string,operation:string,input:unknown) {
  requireGroupReady(db);const user=security.memberWrite(request),key=z.string().uuid().parse(request.headers['idempotency-key']);
  const previous=db.prepare(`SELECT r.signature,o.request_scope FROM group_request_results r JOIN group_activity_authority_operations o
    ON o.group_id=r.group_id AND o.user_id=r.user_id AND o.request_key=r.request_key WHERE r.group_id=? AND r.user_id=? AND r.request_key=? AND o.event_id=? AND o.protocol=? AND o.action=?`)
    .get(groupId,user.id,key,id,protocol,action) as {signature:string;request_scope:string}|undefined;
  if(!previous)return undefined;
  if(previous.signature!==groupMutationSignature(groupId,operation,input))throw withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於另一份內容',409));
  const {context}=protocol==='claim'&&action==='request'?groupActivityResultRead(db,security,request,groupId,key):groupActivityRead(db,security,request,groupId,id);
  return withGroupTransaction(db,context,()=>{
    const original=originalGroupRequestMatches(db,request,context);
    const scopeMatches=original===undefined
      ?request.headers['x-group-scope']===previous.request_scope||groupWriteScopeMatches(db,request,user.scope,context)
      :original;
    if(!scopeMatches)
      throw withApiError(new DomainError('GROUP_AUTHORITY_CHANGED','群資格或設定已變更，請重新讀取後確認',409));
    const applied=readGroupAuthorityResult(db,context,key);if(!applied)throw Error('Invalid consumed token result');return applied;
  });
}
