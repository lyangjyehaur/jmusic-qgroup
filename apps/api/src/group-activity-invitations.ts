import { optionalEffect } from './optional-effect';
import {groupActivityNameSQL} from './group-activity-names';
import { randomBytes } from 'node:crypto';
import { withGroupTransaction,transitionActivityAuthority,type DB,type GroupContext } from '@qgroup/database';
import { AcceptActivityInvitation,ActivityInvitationResult,IssueActivityInvitations } from '@qgroup/contracts';
import { GroupActivityPath,GroupActivityTokenPath } from '@qgroup/contracts/http-paths';
import { activityState,DomainError } from '@qgroup/domain';
import type { FastifyInstance,FastifyRequest,FastifyReply } from 'fastify';
import { z } from 'zod';
import { withApiError } from './error-display';
import type { Security } from './security';
import { groupActivityRead,groupActivityWrite,groupAuthorityScope,groupRequestScope,groupMutation } from './group-security';
import { groupTokenRead,groupTokenWrite,groupTokenActor,groupTokenEvent } from './group-activity-token-context';
import { groupActivityPeople,groupActivityPeopleSnapshot,groupPeopleSnapshot,requireGroupEventScope,groupHasSettlement,appendGroupEventAudit,rosterDelta } from './group-activity-arrangements';
import { requireGroupActivityAccess,groupEventScopes,readGroupEvent } from './group-activities-repository';
import { groupActivityReadOptions,requireGroupOperationAccess } from './group-operation-access';
import { registrationMutableBlocker } from './activity-registration';
import { arrangementSnapshot,legacyStamp,requireEventRevision,type EventRow } from './activity-arrangements';
import { allocateActivity } from './activity-publish';
import { createGroupActivityBot } from './group-activity-bot';
import type { ActivityBotDefaults } from './activity-bot';
import { recordGroupAuthorityOperation,readGroupAuthorityResult,replayGroupAuthorityMutation } from './group-activity-authority-results';

type Person=Record<string,string|number|null>&{id:string;nickname:string;manager_id:string;party_id:string|null;status:string;queue_mode:string|null};
/** Internal token command facts. No generic activity reader accepts this authority. */
function tokenFacts(db:DB,context:GroupContext) {
  const event=groupTokenEvent(db,context,'roster_accept');
  const people=db.prepare(`SELECT a.*,COALESCE(u.nickname,a.name) AS nickname,${groupActivityNameSQL('a.group_id','a.manager_id','a.event_id')} AS manager_name,p.queue_mode
    FROM attendees a JOIN users account ON account.id=a.manager_id LEFT JOIN group_member_profiles m ON m.group_id=a.group_id AND m.user_id=a.manager_id
    LEFT JOIN group_member_profiles u ON u.group_id=a.group_id AND u.user_id=a.user_id LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id
    WHERE a.group_id=? AND a.event_id=? ORDER BY p.seq,a.seq`).all(context.groupId,event.id) as Person[];
  const hasSettlement=!!db.prepare('SELECT 1 FROM settlements WHERE group_id=? AND event_id=?').get(context.groupId,event.id);
  return {event,people,blocker:registrationMutableBlocker(event,hasSettlement)};
}
function allocation(event:EventRow,people:Person[],now:Date) {
  return activityState(event,now).registrationOpen?allocateActivity(people,event.capacity,['new']).get('new')!:
    !event.capacity||people.filter(p=>p.status==='confirmed').length<event.capacity?'confirmed' as const:'waiting' as const;
}
function record(db:DB,context:GroupContext,id:string,time:Date,before:ReturnType<typeof groupActivityPeopleSnapshot>,action:string,reason:string,defaults:ActivityBotDefaults,hookError:(id:string)=>void) {
  const delta=rosterDelta(before,groupActivityPeopleSnapshot(db,context,id));
  if(appendGroupEventAudit(db,context,id,action,{participants:delta.prior},{participants:delta.current},reason,legacyStamp(time)))
    optionalEffect(db,()=>createGroupActivityBot(db,context,()=>time,defaults).rosterUpdated(id,action,delta.prior as {id:string;status:string}[],delta.current as {id:string;status:string}[]),()=>{hookError(id);});
}
export function groupActivityInvitations(db:DB,context:GroupContext,id:string) {
  return withGroupTransaction(db,context,()=>{
    const event=requireGroupActivityAccess(db,context,id),canIssue=groupEventScopes(db,context,id).has('roster');
    return {id,title:event.title,revision:event.revision,blocker:registrationMutableBlocker(event,groupHasSettlement(db,context,event)),canIssue,
      people:groupActivityPeople(db,context,id).filter(p=>p.status==='invited'&&(canIssue||p.manager_id===context.actorId)).map(p=>({id:p.id,name:p.nickname,note:p.note,token:p.invitation_token}))};
  });
}
export function issueGroupActivityInvitations(db:DB,context:GroupContext,id:string,input:z.infer<typeof IssueActivityInvitations>,time:Date,defaults:ActivityBotDefaults={},hookError:(id:string)=>void=()=>{}) {
  return withGroupTransaction(db,context,()=>{
    const event=requireGroupEventScope(db,context,id,'roster');requireEventRevision(event,input.revision);
    const blocker=registrationMutableBlocker(event,groupHasSettlement(db,context,event));if(blocker)throw new DomainError('ROSTER_LOCKED',blocker,409);
    const before=groupActivityPeopleSnapshot(db,context,id),stamp=legacyStamp(time);
    return transitionActivityAuthority(db,context,()=>{
      for(const person of input.people)db.prepare(`INSERT INTO attendees(group_id,id,event_id,manager_id,name,note,payer_kind,status,invitation_token,created_at,updated_at)
        VALUES(?,?,?,?,?,?,'self','invited',?,?,?)`).run(context.groupId,randomBytes(8).toString('hex'),id,context.actorId,person.name,person.note,randomBytes(24).toString('base64url'),stamp,stamp);
    },current=>{record(db,current,id,time,before,'invite',input.reason,defaults,hookError);return {id,revision:readGroupEvent(db,current,id).revision,attendeeId:null};});
  },true);
}
export function acceptGroupActivityInvitation(db:DB,context:GroupContext,token:string,input:z.infer<typeof AcceptActivityInvitation>,time:Date,defaults:ActivityBotDefaults={},hookError:(id:string)=>void=()=>{}) {
  return withGroupTransaction(db,context,()=>{
    const {event,people,blocker}=tokenFacts(db,context),user=groupTokenActor(db,context),id=event.id;requireEventRevision(event,input.revision);
    if(blocker)throw new DomainError('ROSTER_LOCKED',blocker,409);
    const person=people.find(p=>p.status==='invited'&&p.invitation_token===token);if(!person)throw withApiError(new DomainError('INVITATION_NOT_FOUND','邀請不存在、已使用或已撤銷',404));
    if(input.conditionsVersion!==event.conditions_version)throw withApiError(new DomainError('CONDITIONS_CHANGED','安排已有變更，請重新核對後確認',409));
    if(!user.nickname)throw withApiError(new DomainError('NICKNAME_REQUIRED','請先設定稱呼再操作',400));
    if(people.some(p=>p.user_id===user.id&&p.status!=='withdrawn'))throw withApiError(new DomainError('ALREADY_REGISTERED','你已有本人報名，請讓名單管理者核對',409));
    const status=allocation(event,people,time);if(status==='waiting'&&!input.acceptWaiting)throw withApiError(new DomainError('WAITING_CONFIRM','目前需要候補，請明確接受候補後重試',409));
    const before=groupPeopleSnapshot(people),stamp=legacyStamp(time),party=randomBytes(8).toString('hex');
    return transitionActivityAuthority(db,context,()=>{
      db.prepare("INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at) VALUES(?,?,?,?,'individual',?)").run(context.groupId,party,id,user.id,stamp);
      db.prepare(`UPDATE attendees SET manager_id=?,user_id=?,name=?,party_id=?,status=?,invitation_token=NULL,updated_at=?,accepted_conditions_version=?,confirmation_state='accepted'
        WHERE group_id=? AND event_id=? AND id=?`).run(user.id,user.id,user.nickname,party,status,stamp,event.conditions_version,context.groupId,id,person.id);
      db.prepare('INSERT OR IGNORE INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(context.groupId,id,user.id,stamp);
      db.prepare("INSERT INTO attendee_consents(group_id,attendee_id,event_id,version,decision,actor_id,actor_name,reason,created_at) VALUES(?,?,?,?,'accepted',?,?,'报名时接受当前安排',?)")
        .run(context.groupId,person.id,id,event.conditions_version,user.id,user.nickname,stamp);
    },current=>{record(db,current,id,time,before,'invitation_accepted','',defaults,hookError);return {id,revision:readGroupEvent(db,current,id).revision,attendeeId:person.id};});
  },true);
}
export function registerGroupActivityInvitations(app:FastifyInstance,db:DB,security:Security,now:()=>Date,defaults:ActivityBotDefaults={}) {
  const hookError=(eventId:string)=>app.log.error({eventId},'Group invitation bot hook failed; business write preserved'),options={config:{rateLimit:{max:30,timeWindow:'1 minute'}}};
  app.get('/api/v2/groups/:groupId/activities/:id/invitations',groupActivityReadOptions,async request=>{
    const {groupId,id}=GroupActivityPath.parse(request.params),{context}=groupActivityRead(db,security,request,groupId,id);requireGroupOperationAccess(db,context,request);return groupActivityInvitations(db,context,id);
  });
  app.get('/api/v2/groups/:groupId/activities/:id/invitations/:token',options,async request=>{
    const {groupId,id,token}=GroupActivityTokenPath.parse(request.params),{context,user}=groupTokenRead(db,security,request,groupId,id,token,'roster_accept',now);
    return withGroupTransaction(db,context,()=>{const {event,people,blocker}=tokenFacts(db,context),person=people.find(p=>p.status==='invited'&&p.invitation_token===token)!;
      return {id,title:event.title,name:person.nickname,revision:event.revision,conditionsVersion:event.conditions_version,arrangement:arrangementSnapshot(event),status:allocation(event,people,now()),blocker,scope:user?groupAuthorityScope(user.scope,context):null};});
  });
  function write(request:FastifyRequest,reply:FastifyReply,groupId:string,id:string,action:'issue'|'accept',input:unknown,work:(context:GroupContext,time:Date)=>z.infer<typeof ActivityInvitationResult>,token?:string) {
    return db.transaction(()=>{
      const time=now(),key=z.string().uuid().parse(request.headers['idempotency-key']),operation=JSON.stringify(['invitation',id,action,token??null]);
      if(token){const prior=replayGroupAuthorityMutation(db,security,request,groupId,id,'invitation','accept',operation,input);if(prior)return ActivityInvitationResult.parse(prior);}
      const result=groupMutation(db,security,request,reply,groupId,operation,input,context=>work(context,time),time,
        context=>{if(!token){requireGroupOperationAccess(db,context,request);requireGroupEventScope(db,context,id,'roster');}},
        (context,prior)=>{const linked=readGroupAuthorityResult(db,context,key);if(!linked||linked.id!==prior.id)throw Error('Invalid invitation result linkage');},
        ()=>token?groupTokenWrite(db,security,request,groupId,id,token,'roster_accept',now):groupActivityWrite(db,security,request,groupId,id));
      const context=groupActivityRead(db,security,request,groupId,id).context;recordGroupAuthorityOperation(db,context,key,result,'invitation',action,result.attendeeId,groupRequestScope(db,request,security.scopedMember(request).scope,context));return result;
    }).immediate();
  }
  app.post('/api/v2/groups/:groupId/activities/:id/invitations',{config:{...options.config,groupMusicAccess:'required' as const}},async(request,reply)=>{
    const {groupId,id}=GroupActivityPath.parse(request.params),input=IssueActivityInvitations.parse(request.body);return write(request,reply,groupId,id,'issue',input,(context,time)=>issueGroupActivityInvitations(db,context,id,input,time,defaults,hookError));
  });
  app.post('/api/v2/groups/:groupId/activities/:id/invitations/:token/accept',options,async(request,reply)=>{
    const {groupId,id,token}=GroupActivityTokenPath.parse(request.params),input=AcceptActivityInvitation.parse(request.body);return write(request,reply,groupId,id,'accept',input,(context,time)=>acceptGroupActivityInvitation(db,context,token,input,time,defaults,hookError),token);
  });
}
