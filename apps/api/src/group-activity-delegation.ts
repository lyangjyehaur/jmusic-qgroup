import { randomBytes } from 'node:crypto';
import { withGroupTransaction, transitionActivityAuthority, type DB, type GroupContext } from '@qgroup/database';
import { ActivityDelegationResult, AcceptActivityManager, InviteActivityManager, RevokeActivityManager } from '@qgroup/contracts';
import { GroupActivityPath, GroupActivityTokenPath, GroupActivityItemPath } from '@qgroup/contracts/http-paths';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { DomainError } from '@qgroup/domain';
import { z } from 'zod';
import { withApiError } from './error-display';
import type { Security } from './security';
import { requireGroupReady, groupActivityRead, groupActivityWrite, groupAuthorityScope, groupMutation, groupMutationSignature } from './group-security';
import { groupTokenActor, groupTokenEvent, groupTokenRead, groupTokenWrite } from './group-activity-token-context';
import { groupActivityActor, groupActivityPeople, requireGroupEventScope, appendGroupEventAudit, addGroupNotification } from './group-activity-arrangements';
import { readGroupEvent, groupEventScopes, requireGroupActivityAccess } from './group-activities-repository';
import { legacyStamp, requireEventRevision } from './activity-arrangements';
import { createGroupActivityBot } from './group-activity-bot';
import { groupActivityReadOptions, requireGroupOperationAccess } from './group-operation-access';
import type { ActivityBotDefaults } from './activity-bot';
import { recordGroupAuthorityOperation, readGroupAuthorityResult } from './group-activity-authority-results';

type Invitation={id:string;token:string;kind:'cohost'|'transfer';target_name:string;recipient_id:string|null;permissions_json:string;initiator_id:string;status:string;accepted_by:string|null;expires_at:string};
type Role={id:string;user_id:string;permissions_json:string;nickname:string};
function roles(db:DB,context:GroupContext,id:string) {
  return db.prepare(`SELECT r.*,COALESCE(p.nickname,u.nickname) AS nickname FROM event_roles r JOIN users u ON u.id=r.user_id
    LEFT JOIN group_member_profiles p ON p.group_id=r.group_id AND p.user_id=r.user_id WHERE r.group_id=? AND r.event_id=? ORDER BY r.created_at,r.id`)
    .all(context.groupId,id) as Role[];
}
function snapshot(db:DB,context:GroupContext,id:string) {
  const row=db.prepare(`SELECT e.owner_id,COALESCE(p.nickname,u.nickname) AS nickname FROM events e JOIN users u ON u.id=e.owner_id
    LEFT JOIN group_member_profiles p ON p.group_id=e.group_id AND p.user_id=u.id WHERE e.group_id=? AND e.id=?`).get(context.groupId,id) as {owner_id:string;nickname:string};
  return {owner_name:row.nickname,roles:roles(db,context,id).map(r=>({id:r.id,name:r.nickname,permissions:JSON.parse(r.permissions_json) as string[]}))};
}
export function groupActivityDelegation(db:DB,context:GroupContext,id:string,now:Date) {
  return withGroupTransaction(db,context,()=>{
    const event=requireGroupActivityAccess(db,context,id),isOwner=event.owner_id===context.actorId,current=snapshot(db,context,id);
    const invitations=isOwner?(db.prepare(`SELECT * FROM management_invitations WHERE group_id=? AND event_id=? AND status='pending'
      AND julianday(expires_at)>julianday(?) ORDER BY created_at`).all(context.groupId,id,now.toISOString()) as Invitation[]).map(i=>({id:i.id,token:i.token,kind:i.kind,targetName:i.target_name,permissions:JSON.parse(i.permissions_json),expiresAt:i.expires_at})):[];
    return {id,title:event.title,revision:event.revision,ownerName:current.owner_name,isOwner,myScopes:[...groupEventScopes(db,context,id)],roles:current.roles,
      blocker:event.archived_at?'請先取消歸檔再邀請管理者':'',targets:isOwner?groupActivityPeople(db,context,id).filter(p=>p.user_id&&p.user_id!==context.actorId&&p.status!=='withdrawn').map(p=>({id:p.id,name:p.nickname})):[],invitations};
  });
}
function effects(db:DB,context:GroupContext,id:string,time:Date,defaults:ActivityBotDefaults,hookError:(id:string)=>void) {
  const stamp=legacyStamp(time),bot=createGroupActivityBot(db,context,()=>time,defaults);
  const optional=(work:()=>unknown)=>{try{db.transaction(work)();}catch{hookError(id);}};
  return {
    notify(userId:string,kind:'ownership_transferred'|'cohost_accepted'|'cohost_removed',message:string) {addGroupNotification(db,context,id,userId,kind,message,stamp);optional(()=>bot.personal(id,userId,kind));},
    append(action:string,before:unknown,after:unknown,reason:string) {
      if(appendGroupEventAudit(db,context,id,action,before,after,reason,stamp)) optional(()=>{bot.rosterUpdated(id,action,[],[]);if(action==='ownership_transferred')bot.broadcast(id,'ownership_changed');});
    },
  };
}
export function inviteGroupActivityManager(db:DB,context:GroupContext,id:string,input:z.infer<typeof InviteActivityManager>,time:Date,defaults:ActivityBotDefaults={},hookError:(id:string)=>void=()=>{}) {
  return withGroupTransaction(db,context,()=>{
    const event=requireGroupEventScope(db,context,id,'owner'),user=groupActivityActor(db,context);requireEventRevision(event,input.revision);
    if(event.archived_at)throw withApiError(new DomainError('ACTIVITY_ARCHIVED','請先取消歸檔再邀請管理者',409));
    let recipientId:string|null=null;
    if(input.attendeeId){const person=groupActivityPeople(db,context,id).find(p=>p.id===input.attendeeId&&p.user_id&&p.status!=='withdrawn');
      if(!person)throw withApiError(new DomainError('MANAGEMENT_RECIPIENT','對方尚未綁定本人報名，請使用專屬交接連結',400));recipientId=person.user_id as string;
      if(recipientId===user.id)throw withApiError(new DomainError('MANAGEMENT_SELF','不能邀請自己接受交接',400));}
    const permissions=input.kind==='cohost'?[...new Set(input.permissions)].sort():[],invitationId=randomBytes(8).toString('hex'),stamp=legacyStamp(time),expiresAt=legacyStamp(new Date(time.getTime()+7*86400000));
    return transitionActivityAuthority(db,context,()=>{
      if(input.kind==='transfer')db.prepare("UPDATE management_invitations SET status='revoked' WHERE group_id=? AND event_id=? AND kind='transfer' AND status='pending'").run(context.groupId,id);
      db.prepare('INSERT INTO management_invitations(group_id,id,event_id,token,kind,target_name,recipient_id,permissions_json,initiator_id,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .run(context.groupId,invitationId,id,randomBytes(24).toString('base64url'),input.kind,input.targetName,recipientId,JSON.stringify(permissions),user.id,stamp,expiresAt);
    },current=>{
      effects(db,current,id,time,defaults,hookError).append('management_invited',{}, {invitation_id:invitationId,kind:input.kind,target_name:input.targetName,permissions,expires_at:expiresAt},input.reason);
      return {id,revision:readGroupEvent(db,current,id).revision,operationId:invitationId};
    });
  },true);
}
export function acceptGroupActivityManager(db:DB,context:GroupContext,token:string,input:z.infer<typeof AcceptActivityManager>,time:Date,defaults:ActivityBotDefaults={},hookError:(id:string)=>void=()=>{}) {
  return withGroupTransaction(db,context,()=>{
    const event=groupTokenEvent(db,context,'delegation_accept'),user=groupTokenActor(db,context),id=event.id;requireEventRevision(event,input.revision);
    const invitation=db.prepare("SELECT * FROM management_invitations WHERE group_id=? AND event_id=? AND token=? AND status='pending'").get(context.groupId,id,token) as Invitation;
    if(event.owner_id===user.id)throw withApiError(new DomainError('MANAGEMENT_SELF','發起者不能接受自己的交接邀請',409));
    const stamp=legacyStamp(time),before=snapshot(db,context,id),removed:string[]=[];
    return transitionActivityAuthority(db,context,()=>{
      if(invitation.kind==='transfer'){
        db.prepare('UPDATE events SET owner_id=? WHERE group_id=? AND id=?').run(user.id,context.groupId,id);
        db.prepare('DELETE FROM event_roles WHERE group_id=? AND event_id=? AND user_id=?').run(context.groupId,id,user.id);
        db.prepare("UPDATE management_invitations SET status='revoked' WHERE group_id=? AND event_id=? AND status='pending'").run(context.groupId,id);
      }else{
        const accepted=new Set<string>(JSON.parse(invitation.permissions_json)),priorRoles=roles(db,context,id);
        if(accepted.has('settlement')){
          for(const role of priorRoles){const prior=new Set<string>(JSON.parse(role.permissions_json));if(role.user_id!==user.id&&prior.delete('settlement')){
            if(prior.size)db.prepare('UPDATE event_roles SET permissions_json=? WHERE group_id=? AND event_id=? AND id=?').run(JSON.stringify([...prior].sort()),context.groupId,id,role.id);
            else db.prepare('DELETE FROM event_roles WHERE group_id=? AND event_id=? AND id=?').run(context.groupId,id,role.id);removed.push(role.user_id);}}
          const prior=priorRoles.find(r=>r.user_id===user.id);if(prior)for(const permission of JSON.parse(prior.permissions_json))accepted.add(permission);
        }
        db.prepare(`INSERT INTO event_roles(group_id,id,event_id,user_id,permissions_json,created_at) VALUES(?,?,?,?,?,?)
          ON CONFLICT(group_id,event_id,user_id) DO UPDATE SET permissions_json=excluded.permissions_json`).run(context.groupId,randomBytes(8).toString('hex'),id,user.id,JSON.stringify([...accepted].sort()),stamp);
      }
      db.prepare("UPDATE management_invitations SET status='accepted',accepted_by=?,accepted_at=? WHERE group_id=? AND event_id=? AND id=?").run(user.id,stamp,context.groupId,id,invitation.id);
      db.prepare('INSERT OR IGNORE INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(context.groupId,id,user.id,stamp);
    },current=>{
      const next=snapshot(db,current,id),effect=effects(db,current,id,time,defaults,hookError);
      if(invitation.kind==='transfer')effect.notify(event.owner_id,'ownership_transferred',event.title+' 已由 '+user.nickname+' 接任发起者；你仍可管理自己的报名');
      else {for(const recipient of removed)effect.notify(recipient,'cohost_removed',event.title+' 已另行指定结算人，你的结算权限已撤销');effect.notify(event.owner_id,'cohost_accepted',user.nickname+' 已接受 '+event.title+' 的协办邀请');}
      const same=invitation.kind==='transfer'&&JSON.stringify(before)===JSON.stringify(next);
      effect.append(invitation.kind==='transfer'?'ownership_transferred':'cohost_joined',same?{...before,owner_id:event.owner_id}:before,same?{...next,owner_id:user.id}:next,'本人接受管理邀请');
      return {id,revision:readGroupEvent(db,current,id).revision,operationId:invitation.id};
    });
  },true);
}
export function revokeGroupActivityManager(db:DB,context:GroupContext,id:string,itemId:string,input:z.infer<typeof RevokeActivityManager>,kind:'invitation'|'role',time:Date,defaults:ActivityBotDefaults={},hookError:(id:string)=>void=()=>{}) {
  return withGroupTransaction(db,context,()=>{
    const event=requireGroupEventScope(db,context,id,'owner');requireEventRevision(event,input.revision);
    const before=snapshot(db,context,id),item=kind==='invitation'?db.prepare("SELECT * FROM management_invitations WHERE group_id=? AND event_id=? AND id=? AND status='pending'").get(context.groupId,id,itemId) as Invitation|undefined:roles(db,context,id).find(r=>r.id===itemId);
    if(!item)throw withApiError(new DomainError('MANAGEMENT_INVITATION_NOT_FOUND','沒有這份待接受邀請或協辦',404));
    return transitionActivityAuthority(db,context,()=>{
      if(kind==='invitation')db.prepare("UPDATE management_invitations SET status='revoked' WHERE group_id=? AND event_id=? AND id=?").run(context.groupId,id,itemId);
      else db.prepare('DELETE FROM event_roles WHERE group_id=? AND event_id=? AND id=?').run(context.groupId,id,itemId);
    },current=>{
      const effect=effects(db,current,id,time,defaults,hookError);
      if(kind==='invitation'){const invitation=item as Invitation;effect.append('management_invitation_revoked',{invitation_id:itemId,target_name:invitation.target_name,kind:invitation.kind},{},input.reason);}
      else {const role=item as Role;effect.append('cohost_removed',{roles:before.roles},{roles:snapshot(db,current,id).roles},input.reason);effect.notify(role.user_id,'cohost_removed',event.title+' 的协办权限已撤销：'+input.reason);}
      return {id,revision:readGroupEvent(db,current,id).revision,operationId:itemId};
    });
  },true);
}
export function registerGroupActivityDelegation(app:FastifyInstance,db:DB,security:Security,now:()=>Date,defaults:ActivityBotDefaults={}) {
  const hookError=(eventId:string)=>app.log.error({eventId},'Group delegation bot hook failed; business write preserved'),options={config:{rateLimit:{max:30,timeWindow:'1 minute'}}};
  app.get('/api/v2/groups/:groupId/activities/:id/delegation',groupActivityReadOptions,async request=>{
    const {groupId,id}=GroupActivityPath.parse(request.params),{context}=groupActivityRead(db,security,request,groupId,id);requireGroupOperationAccess(db,context,request);return groupActivityDelegation(db,context,id,now());
  });
  app.get('/api/v2/groups/:groupId/activities/:id/delegation/preview/:token',options,async request=>{
    const {groupId,id,token}=GroupActivityTokenPath.parse(request.params),{context,user}=groupTokenRead(db,security,request,groupId,id,token,'delegation_accept',now);
    return withGroupTransaction(db,context,()=>{const event=groupTokenEvent(db,context,'delegation_accept'),invitation=db.prepare('SELECT * FROM management_invitations WHERE group_id=? AND event_id=? AND token=?').get(groupId,id,token) as Invitation;
      return {id,title:event.title,ownerName:snapshot(db,context,id).owner_name,kind:invitation.kind,targetName:invitation.target_name,permissions:JSON.parse(invitation.permissions_json),expiresAt:invitation.expires_at,revision:event.revision,isOwner:event.owner_id===user?.id,scope:user?groupAuthorityScope(user.scope,context):null};});
  });
  function write(request:FastifyRequest,reply:FastifyReply,groupId:string,id:string,action:string,input:unknown,work:(context:GroupContext,time:Date)=>z.infer<typeof ActivityDelegationResult>,token?:string) {
    return db.transaction(()=>{
      const time=now(),key=z.string().uuid().parse(request.headers['idempotency-key']),operation=JSON.stringify(['delegation',id,action,token??null]);
      if(token){
        requireGroupReady(db);const user=security.memberWrite(request);
        const previous=db.prepare(`SELECT r.signature,o.request_scope FROM group_request_results r JOIN group_activity_authority_operations o
          ON o.group_id=r.group_id AND o.user_id=r.user_id AND o.request_key=r.request_key WHERE r.group_id=? AND r.user_id=? AND r.request_key=? AND o.event_id=? AND o.protocol='delegation' AND o.action='accept'`)
          .get(groupId,user.id,key,id) as {signature:string;request_scope:string}|undefined;
        if(previous){
          if(previous.signature!==groupMutationSignature(groupId,operation,input))throw withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於另一份內容',409));
          const {context}=groupActivityRead(db,security,request,groupId,id);
          if(request.headers['x-group-scope']!==previous.request_scope&&request.headers['x-group-scope']!==groupAuthorityScope(user.scope,context))throw withApiError(new DomainError('GROUP_AUTHORITY_CHANGED','群資格或設定已變更，請重新讀取後確認',409));
          const applied=readGroupAuthorityResult(db,context,key);if(!applied)throw Error('Invalid accepted invitation result');return applied;
        }
      }
      const resolve=()=>token?groupTokenWrite(db,security,request,groupId,id,token,'delegation_accept',now):groupActivityWrite(db,security,request,groupId,id);
      const result=groupMutation(db,security,request,reply,groupId,operation,input,context=>work(context,time),time,
        context=>{if(!token){requireGroupOperationAccess(db,context,request);requireGroupEventScope(db,context,id,'owner');}},
        (context,prior)=>{const linked=readGroupAuthorityResult(db,context,request.headers['idempotency-key'] as string);if(!linked||linked.id!==prior.id)throw Error('Invalid delegation result linkage');},resolve);
      recordGroupAuthorityOperation(db,groupActivityRead(db,security,request,groupId,id).context,key,result,'delegation',action,result.operationId,request.headers['x-group-scope'] as string);return result;
    }).immediate();
  }
  app.post('/api/v2/groups/:groupId/activities/:id/delegation/invitations',{config:{...options.config,groupMusicAccess:'required' as const}},async(request,reply)=>{
    const {groupId,id}=GroupActivityPath.parse(request.params),input=InviteActivityManager.parse(request.body);
    return write(request,reply,groupId,id,'invite',input,(context,time)=>inviteGroupActivityManager(db,context,id,input,time,defaults,hookError));
  });
  app.post('/api/v2/groups/:groupId/activities/:id/delegation/preview/:token/accept',options,async(request,reply)=>{
    const {groupId,id,token}=GroupActivityTokenPath.parse(request.params),input=AcceptActivityManager.parse(request.body);
    return write(request,reply,groupId,id,'accept',input,(context,time)=>acceptGroupActivityManager(db,context,token,input,time,defaults,hookError),token);
  });
  app.post('/api/v2/groups/:groupId/activities/:id/delegation/invitations/:itemId/revoke',{config:{...options.config,groupMusicAccess:'required' as const}},async(request,reply)=>{
    const {groupId,id,itemId}=GroupActivityItemPath.parse(request.params),input=RevokeActivityManager.parse(request.body);
    return write(request,reply,groupId,id,'revoke-invitation',input,(context,time)=>revokeGroupActivityManager(db,context,id,itemId,input,'invitation',time,defaults,hookError));
  });
  app.post('/api/v2/groups/:groupId/activities/:id/delegation/roles/:itemId/revoke',{config:{...options.config,groupMusicAccess:'required' as const}},async(request,reply)=>{
    const {groupId,id,itemId}=GroupActivityItemPath.parse(request.params),input=RevokeActivityManager.parse(request.body);
    return write(request,reply,groupId,id,'revoke-role',input,(context,time)=>revokeGroupActivityManager(db,context,id,itemId,input,'role',time,defaults,hookError));
  });
}
