import { optionalEffect } from './optional-effect';
import type {OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalActivityResultOptions,readOriginalActivityResult} from './group-original-activity-results';
import {originalAdministrationGroup} from './group-original-admin-binding';
import {createOriginalActivityBot} from './group-original-activity-bot';
import {originalActivityAccessEvent,originalActivityAccessScopes,requireOriginalActivityAccess} from './group-original-activity-access';
import {readOriginalActivityCommandReceipt,adoptOriginalActivityCommandReceipt,recordOriginalActivityCommandReceipt} from './group-original-activity-command-receipts';
import {groupActivityRead} from './group-security';
import {changeGroupActivityLifecycle} from './group-activity-lifecycle';
import { ActivityPath, RequestIdPath } from '@qgroup/contracts/http-paths';
import { withApiError } from './error-display';
import type { FastifyInstance } from 'fastify';
import type { DB } from '@qgroup/database';
import { ActivityDraftResult, ActivityLifecycleAction, ChangeActivityLifecycle } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { botMoment } from '@qgroup/domain';
import { z } from 'zod';
import { hash, type Security } from './security';
import { requireActivityAccess } from './activity-access';
import { appendEventAudit, eventRow, eventScopes, eventSnapshot, legacyStamp, removalBlocker, requireEventRevision, type EventRow } from './activity-arrangements';
import { activityPeopleSnapshot, rebalanceActivity, rosterDelta } from './activity-publish';
import { createActivityBot, type ActivityBotDefaults } from './activity-bot';

type Action=z.infer<typeof ActivityLifecycleAction>;
const actions=ActivityLifecycleAction.options;
export const lifecycleOwnerActions=new Set<Action>(['cancel','archive','unarchive','formation','remove']);
function authorize(db:DB,id:string,userId:string,action?:Action){
  const event=eventRow(db,id);
  // A removed activity is visible only to organizer authorities for recovering the removal receipt.
  if(event?.status==='deleted'&&eventScopes(db,event,userId).has('owner')&&(!action||action==='remove'))return event;
  requireActivityAccess(db,id,userId);
  if(action&&!eventScopes(db,event!,userId).has(lifecycleOwnerActions.has(action)?'owner':'schedule'))throw withApiError(new DomainError('ACTIVITY_PERMISSION','沒有這項活動管理權限',403));
  return event!;
}
function blocker(db:DB,event:EventRow,action:Action,now:Date){return lifecycleBlocker(event,action,now,{
  hasSettlement:['pause','resume'].includes(action)&&!!db.prepare('SELECT 1 FROM settlements WHERE event_id=?').get(event.id),
  removalBlocker:action==='remove'?removalBlocker(db,event):'',
});}
export function lifecycleBlocker(event:EventRow,action:Action,now:Date,facts:{hasSettlement:boolean;removalBlocker:string}){
  const terminal=['ended','cancelled'].includes(event.lifecycle),draft=event.lifecycle==='draft';
  if(event.status==='deleted')return '活動已移除';
  if(event.archived_at&&!['unarchive','remove'].includes(action))return '請先取消歸檔再修改活動';
  if(action==='remove')return facts.removalBlocker;
  if(['archive','unarchive'].includes(action))return terminal?'':'只有實際結束或取消的活動可以歸檔';
  if(action==='cancel')return draft?'草稿尚未發布，請從活動草稿編輯':'';
  if(action==='formation'&&event.formation_state==='confirmed')return '';
  if(action==='finish')return draft||event.lifecycle==='cancelled'?'草稿或已取消活動不能標記為結束；取消活動可直接填寫結算':'';
  if(terminal||draft)return '這個活動不能執行這項狀態操作';
  if(['pause','resume'].includes(action)&&facts.hasSettlement)return '已有結算，不能切換報名狀態';
  const end=botMoment(event.starts_at,event.timezone)+(event.duration_hours??0)*3600000;
  if(action==='resume'&&(botMoment(event.deadline,event.timezone)<=now.getTime()||end<=now.getTime()))return '報名截止或活動結束時間已過，請先調整安排或使用邀請補報名';
  return '';
}
export function lifecycleRequiresReason(event:EventRow,action:Action,confirmed:number){return action==='cancel'||(action==='formation'&&!['confirmed','formed'].includes(event.formation_state)&&confirmed<event.minimum_participants);}
function needsReason(db:DB,event:EventRow,action:Action){return lifecycleRequiresReason(event,action,(db.prepare("SELECT count(*) AS n FROM attendees WHERE event_id=? AND status='confirmed'").get(event.id) as {n:number}).n);}
export function activityLifecycle(db:DB,id:string,userId:string,now:Date){
  const event=authorize(db,id,userId),scopes=eventScopes(db,event,userId);
  return {id,title:event.title,revision:event.revision,lifecycle:event.lifecycle,registrationOpen:!!event.registration_open,formationState:event.formation_state,actualStartedAt:event.actual_started_at,actualEndedAt:event.actual_ended_at,archivedAt:event.archived_at,cancellationReason:event.cancellation_reason,removed:event.status==='deleted',actions:actions.filter(action=>scopes.has(lifecycleOwnerActions.has(action)?'owner':'schedule')).map(action=>({action,blockedReason:blocker(db,event,action,now),requiresReason:needsReason(db,event,action)}))};
}

export function prepareActivityLifecycle(db:DB,event:EventRow,userId:string,action:Action,reason:string,time:Date){
  authorize(db,event.id,userId,action);
  const blocked=blocker(db,event,action,time);
  if(blocked)throw new DomainError('LIFECYCLE_BLOCKED',blocked,409);
  if(needsReason(db,event,action)&&!reason)throw withApiError(new DomainError('LIFECYCLE_REASON',action==='cancel'?'請填寫取消原因；原名單和帳務將保留':'尚未達到最低人數，請填寫仍決定成團的原因',400));
  return {event,action,reason};
}
export function executeActivityLifecycle(db:DB,plan:ReturnType<typeof prepareActivityLifecycle>,user:{id:string;nickname:string},time:Date,defaults:ActivityBotDefaults,hookError:(id:string,error?:unknown)=>void){
  const {event}=plan,id=event.id;
  const {action,reason}=plan;
  const stamp=legacyStamp(time),before=eventSnapshot(event),peopleBefore=activityPeopleSnapshot(db,id);
  let notice: {kind:string;message:string}|undefined;
  const noOp=(action==='start'&&event.lifecycle==='ongoing'&&!!event.actual_started_at)||(action==='finish'&&event.lifecycle==='ended')||(action==='cancel'&&event.lifecycle==='cancelled'&&event.cancellation_reason===reason)||(action==='formation'&&event.formation_state==='confirmed');
  if(!noOp){
    if(action==='pause'||action==='resume')db.prepare('UPDATE events SET registration_open=?,status=? WHERE id=?').run(Number(action==='resume'),action==='resume'?'open':'closed',id);
    if(action==='start'){
      db.prepare("UPDATE events SET lifecycle='ongoing',actual_started_at=? WHERE id=?").run(stamp,id);
      notice={kind:'event_started',message:event.title+' 已开始'};
    }
    if(action==='finish'){
      db.prepare("UPDATE events SET lifecycle='ended',actual_ended_at=?,registration_open=0,status='finished' WHERE id=?").run(stamp,id);
      notice={kind:'event_finished',message:event.title+' 已结束，请核对结算'};
    }
    if(action==='cancel'){
      db.prepare("UPDATE events SET lifecycle='cancelled',registration_open=0,status='cancelled',cancellation_reason=? WHERE id=?").run(reason,id);
      notice={kind:'event_cancelled',message:event.title+' 已取消：'+reason+'；费用与退款以公布的结算为准'};
    }
    if(action==='archive'||action==='unarchive')db.prepare('UPDATE events SET archived_at=? WHERE id=?').run(action==='archive'?stamp:null,id);
    if(action==='formation'){
      db.prepare("UPDATE events SET formation_state='confirmed' WHERE id=?").run(id);
      notice={kind:'formation_confirmed',message:event.title+' 已由发起者确认成团'};
    }
    if(action==='remove'){
      db.prepare("UPDATE events SET status='deleted',registration_open=0,bot_enabled=0 WHERE id=?").run(id);
      db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已删除' WHERE event_id=? AND status IN ('pending','sending')").run(id);
    }
    if(notice){
      const targets=db.prepare("SELECT manager_id AS id FROM attendees WHERE event_id=? AND status!='withdrawn' UNION SELECT user_id AS id FROM event_roles WHERE event_id=? ORDER BY id").all(id,id) as {id:string}[];
      for(const target of targets)db.prepare('INSERT INTO notifications(user_id,event_id,kind,message,created_at) VALUES(?,?,?,?,?)').run(target.id,id,notice.kind,notice.message,stamp);
    }
    const promoted=rebalanceActivity(db,eventRow(db,id)!,()=>time,defaults,hookError),delta=rosterDelta(peopleBefore,activityPeopleSnapshot(db,id));
    const changed=appendEventAudit(db,event,user,'event_'+action,{event:before,participants:delta.prior},{event:eventSnapshot(eventRow(db,id)!),participants:delta.current},reason,stamp);
    if(changed)optionalEffect(db,()=>createActivityBot(db,()=>time,defaults).lifecycleUpdated(id,action,promoted),error=>{hookError(id,error);});
  }
  return {id,revision:eventRow(db,id)!.revision,removed:plan.action==='remove'};
}

export function registerActivityLifecycle(app:FastifyInstance,db:DB,security:Security,now:()=>Date,defaults:ActivityBotDefaults={}){
  app.get('/api/v2/activities/:id/lifecycle',async request=>db.transaction(()=>activityLifecycle(db,ActivityPath.parse(request.params).id,security.scopedMember(request).id,now()))());
  registerActivityLifecycleResults(app,db,security);
  registerActivityLifecycleCommands(app,db,security,now,defaults);
}

export function registerActivityLifecycleCommands(app:FastifyInstance,db:DB,security:Security,now:()=>Date,defaults:ActivityBotDefaults={},original?:OriginalAdministrationBinding){
  const hookError=(id:string,error?:unknown)=>app.log.error({err:error,eventId:id},'Activity lifecycle bot hook failed; business write preserved');
  app.post('/api/v2/activities/:id/lifecycle',{...(original?originalActivityResultOptions(db,security,original):{}),config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async request=>{
    const id=ActivityPath.parse(request.params).id,input=ChangeActivityLifecycle.parse(request.body);
    return db.transaction(()=>{
      const user=security.memberWrite(request);
      const event=original?(()=>{
        const event=originalActivityAccessEvent(db,original,request,id),scopes=event?originalActivityAccessScopes(db,original,request,event,user.id):new Set<string>();
        if(event?.status==='deleted'&&scopes.has('owner')&&input.action==='remove')return event;
        const accessible=requireOriginalActivityAccess(db,original,request,id,user.id);
        if(!scopes.has(lifecycleOwnerActions.has(input.action)?'owner':'schedule'))throw withApiError(new DomainError('ACTIVITY_PERMISSION','沒有這項活動管理權限',403));
        return accessible;
      })():authorize(db,id,user.id,input.action);
      const key=z.string().uuid().parse(request.headers['idempotency-key']);
      const signature='activity-lifecycle:'+encodeURIComponent(id)+':'+input.action+':'+hash(JSON.stringify(input));
      if(original){
        const old=readOriginalActivityCommandReceipt(db,original,request,user.id,key,signature);
        if(old){
          const result=ActivityDraftResult.parse(JSON.parse(old.response_json));
          adoptOriginalActivityCommandReceipt(db,original,request,old,id,'lifecycle',{action:input.action});return result;
        }
        requireEventRevision(event,input.revision);
        const groupId=originalAdministrationGroup(db,original,request),context=groupActivityRead(db,security,request,groupId,id,input.action==='remove').context;
        const result=changeGroupActivityLifecycle(db,context,id,input,now(),defaults,hookError,{skipSendingOnRemove:true,executionClock:now,
         bot:(current,clock)=>createOriginalActivityBot(db,original,request,current,clock,defaults)});
        recordOriginalActivityCommandReceipt(db,original,request,user.id,key,signature,result,legacyStamp(now()),id,'lifecycle',{action:input.action});return result;
      }
      const old=db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(user.id,key) as {signature:string;response_json:string}|undefined;
      if(old){if(old.signature!==signature)throw withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於另一份內容',409));return ActivityDraftResult.parse(JSON.parse(old.response_json));}
      requireEventRevision(event,input.revision);
      const plan=prepareActivityLifecycle(db,event,user.id,input.action,input.reason,now());
      executeActivityLifecycle(db,plan,user,now(),defaults,hookError);
      const result={id,revision:eventRow(db,id)!.revision,removed:input.action==='remove'},stamp=legacyStamp(now());
      db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(user.id,key,signature,JSON.stringify(result),200,stamp);return result;
    }).immediate();
  });
}

export function registerActivityLifecycleResults(app:FastifyInstance,db:DB,security:Security,original?:OriginalAdministrationBinding){
  app.get('/api/v2/activities/lifecycle-results/:requestId',original?originalActivityResultOptions(db,security,original):{},async request=>db.transaction(()=>{
    const user=security.scopedMember(request),key=RequestIdPath.parse(request.params).requestId;
    if(original)return readOriginalActivityResult(db,original,request,'lifecycle',user.id,key);
    const row=db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(user.id,key) as {signature:string;response_json:string}|undefined;
    if(!row||!row.signature.startsWith('activity-lifecycle:'))return {state:'not_found' as const};
    const [,id,action]=row.signature.split(':'),result=ActivityDraftResult.parse(JSON.parse(row.response_json));
    if(decodeURIComponent(id!)!==result.id)throw Error('Invalid lifecycle receipt');
    authorize(db,result.id,user.id,ActivityLifecycleAction.parse(action));return {state:'completed' as const,result};
  })());
}
