import { optionalEffect } from './optional-effect';
import type {OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalAdministrationGroup} from './group-original-admin-binding';
import {originalActivityAccessScopes,requireOriginalActivityAccess} from './group-original-activity-access';
import {readOriginalActivityCommandReceipt,adoptOriginalActivityCommandReceipt,recordOriginalActivityCommandReceipt} from './group-original-activity-command-receipts';
import {groupActivityRead} from './group-security';
import {saveGroupActivity} from './group-activity-commands';
import {createOriginalActivityBot} from './group-original-activity-bot';
import {prepareOriginalActivityConsent,executeOriginalActivityConsent} from './group-original-activity-consent';
import {originalActivityResultOptions,readOriginalActivityResult} from './group-original-activity-results';
import { canAssistActivitySchedule,requireActivitySchedule,prepareActivityEdit,executeActivityEdit } from './activity-edit-command';
import { ActivityPath, ActivityPersonPath, RequestIdPath } from '@qgroup/contracts/http-paths';
import { withApiError } from './error-display';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DB } from '@qgroup/database';
import { PageQuery, ActivityDraftResult, RespondActivityConditions, SaveActivityDraft } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { z } from 'zod';
import { hash, type Security } from './security';
import { requireActivityAccess } from './activity-access';
import { activityViewer } from './activity-roster';
import { appendEventAudit, arrangementSnapshot, eventRow, eventScopes, legacyStamp, requireEventRevision, storedArrangement, type EventRow } from './activity-arrangements';
import { createActivityBot, type ActivityBotDefaults } from './activity-bot';

export function activeConditionPerson(db:DB,eventId:string,personId:string,userId:string){
  const person=db.prepare("SELECT a.*,COALESCE(u.nickname,a.name) AS current_name FROM attendees a LEFT JOIN users u ON u.id=a.user_id WHERE a.id=? AND a.event_id=? AND status IN ('confirmed','waiting','tentative')").get(personId,eventId) as {id:string;manager_id:string;current_name:string;confirmation_state:string;accepted_conditions_version:number|null}|undefined;
  if(!person)throw withApiError(new DomainError('ATTENDEE_NOT_FOUND','這位參加者不在有效名單中',404));
  if(person.manager_id!==userId)throw withApiError(new DomainError('CONSENT_PERMISSION','只能確認本人或自己代報人員的安排',403));
  return person;
}
export function activityArrangements(db:DB,id:string,userId:string){
  requireActivityAccess(db,id,userId);const event=eventRow(db,id)!;
  if(event.lifecycle==='draft')throw withApiError(new DomainError('IS_DRAFT','活動尚未發布，請從活動草稿編輯',409));
  const owner=eventScopes(db,event,userId).has('owner'),assisted=event.owner_id!==userId&&canAssistActivitySchedule(db,event,userId);
  const settled=!!db.prepare('SELECT 1 FROM settlements WHERE event_id=?').get(id);
  const canEdit=(eventScopes(db,event,userId).has('schedule')||assisted)&&!['ended','cancelled'].includes(event.lifecycle)&&!event.archived_at&&!settled;
  return {id,revision:event.revision,ownerName:(db.prepare('SELECT nickname FROM users WHERE id=?').get(event.owner_id) as {nickname:string}).nickname,isOwner:owner,assisted,canEdit,canRemove:false,removalBlocker:'',values:storedArrangement(event)};
}
function conditionVersion(row:{version:number;snapshot_json:string;summary:string;created_at:string;actor_name:string}){return {version:row.version,arrangement:JSON.parse(row.snapshot_json),summary:row.summary,createdAt:row.created_at,actorName:row.actor_name};}
export function activityConditions(db:DB,id:string,userId:string|null,page:number){
  requireActivityAccess(db,id,userId);const event=eventRow(db,id)!;
  const current=db.prepare('SELECT * FROM event_conditions WHERE event_id=? AND version=?').get(id,event.conditions_version) as Parameters<typeof conditionVersion>[0]|undefined;
  const rows=db.prepare('SELECT * FROM event_conditions WHERE event_id=? ORDER BY version DESC LIMIT 21 OFFSET ?').all(id,(page-1)*20) as Parameters<typeof conditionVersion>[0][];
  const people=userId?db.prepare("SELECT a.id,COALESCE(u.nickname,a.name) AS name,a.status,a.confirmation_state AS confirmationState,a.accepted_conditions_version AS acceptedVersion FROM attendees a LEFT JOIN users u ON u.id=a.user_id LEFT JOIN roster_parties p ON p.id=a.party_id WHERE a.event_id=? AND a.manager_id=? AND a.status IN ('confirmed','waiting','tentative') ORDER BY p.seq,a.seq").all(id,userId):[];
  return {id,revision:event.revision,current:current?conditionVersion(current):{version:event.conditions_version,arrangement:arrangementSnapshot(event),summary:'尚未发布的安排',createdAt:event.created_at,actorName:''},history:rows.slice(0,20).map(conditionVersion),page,hasMore:rows.length>20,canRespond:['scheduled','ongoing'].includes(event.lifecycle)&&!event.archived_at,people};
}
export function prepareActivityConsent(db:DB,event:EventRow,user:{id:string},personId:string,input:Pick<z.infer<typeof RespondActivityConditions>,'conditionsVersion'|'decision'|'reason'>){
 return planActivityConsent(event,input,()=>activeConditionPerson(db,event.id,personId,user.id));
}
export function planActivityConsent(event:EventRow,input:Pick<z.infer<typeof RespondActivityConditions>,'conditionsVersion'|'decision'|'reason'>,readPerson:()=>ReturnType<typeof activeConditionPerson>){
      if(!['scheduled','ongoing'].includes(event.lifecycle)||event.archived_at)throw withApiError(new DomainError('CONDITIONS_CLOSED','活動已結束、取消或歸檔，不能再確認新安排',409));
      if(input.conditionsVersion!==event.conditions_version)throw withApiError(new DomainError('CONDITIONS_CHANGED','安排又有變更，請載入最新安排再確認',409));
      const person=readPerson(),decision=input.decision;

 if(decision==='declined'&&!input.reason)throw withApiError(new DomainError('ROSTER_REASON','暫不同意時請填寫原因',400));
 return {event,person,input};
}
export function executeActivityConsent(db:DB,plan:ReturnType<typeof prepareActivityConsent>,user:{id:string;nickname:string},time:Date,defaults:ActivityBotDefaults={},hookError:(id:string,error?:unknown)=>void=()=>{}){
 const {event,person,input}=plan,id=event.id,personId=person.id,decision=input.decision,stamp=legacyStamp(time);
 if(person.confirmation_state===decision&&(decision!=='accepted'||person.accepted_conditions_version===event.conditions_version))return {id,revision:event.revision,removed:false};
      const before={person_id:personId,nickname:person.current_name,confirmation:person.confirmation_state,accepted_version:person.accepted_conditions_version};
      const accepted=decision==='accepted'?event.conditions_version:person.accepted_conditions_version;
      db.prepare('UPDATE attendees SET confirmation_state=?,accepted_conditions_version=?,updated_at=? WHERE id=?').run(decision,accepted,stamp,personId);
      db.prepare('INSERT INTO attendee_consents(attendee_id,event_id,version,decision,actor_id,actor_name,reason,created_at) VALUES(?,?,?,?,?,?,?,?)').run(personId,id,event.conditions_version,decision,user.id,user.nickname,input.reason,stamp);
      appendEventAudit(db,event,user,'conditions_response',before,{person_id:personId,nickname:person.current_name,confirmation:decision,accepted_version:accepted},input.reason,stamp);
      if(decision==='declined'){
        db.prepare("INSERT INTO notifications(user_id,event_id,kind,message,created_at) VALUES(?,?,'conditions_declined',?,?)").run(event.owner_id,id,person.current_name+' 暂不同意新安排：'+input.reason+'；原报名及原约定保留，请协调处理',stamp);
        optionalEffect(db,()=>createActivityBot(db,()=>time,defaults).personal(id,event.owner_id,'conditions_declined'),error=>{hookError(id,error);});
      }
 return {id,revision:eventRow(db,id)!.revision,removed:false};
}
  function authorize(db:DB,id:string,userId:string,kind:'arrangement'|'consent',personId?:string){
    requireActivityAccess(db,id,userId);const event=eventRow(db,id)!;
    if(kind==='arrangement')requireActivitySchedule(db,event,userId);else activeConditionPerson(db,id,personId!,userId);
    return event;
  }
export function registerActivityManagement(app:FastifyInstance,db:DB,security:Security,now:()=>Date,defaults:ActivityBotDefaults={}){
  app.get('/api/v2/activities/:id/arrangements',async request=>db.transaction(()=>activityArrangements(db,ActivityPath.parse(request.params).id,security.scopedMember(request).id))());
  app.get('/api/v2/activities/:id/conditions',async request=>db.transaction(()=>{
    const {page}=PageQuery.parse(request.query);
    return activityConditions(db,ActivityPath.parse(request.params).id,activityViewer(security,request),page);
  })());
  registerActivityManagementResults(app,db,security);
  registerActivityManagementCommands(app,db,security,now,defaults);
}

export function registerActivityManagementCommands(app:FastifyInstance,db:DB,security:Security,now:()=>Date,defaults:ActivityBotDefaults={},original?:OriginalAdministrationBinding){
  const hookError=(id:string,error?:unknown)=>app.log.error({err:error,eventId:id},'Activity promotion bot hook failed; business write preserved');
  function access(request:FastifyRequest,id:string,userId:string,kind:'arrangement'|'consent',personId?:string){
    if(!original)return authorize(db,id,userId,kind,personId);
    const event=requireOriginalActivityAccess(db,original,request,id,userId);
    if(kind==='arrangement'){
      if(!originalActivityAccessScopes(db,original,request,event,userId).has('schedule'))throw withApiError(new DomainError('ACTIVITY_PERMISSION','沒有這項活動管理權限',403));
    }else{
      const person=db.prepare("SELECT manager_id FROM attendees WHERE group_id=? AND event_id=? AND id=? AND status IN ('confirmed','waiting','tentative')").get(originalAdministrationGroup(db,original,request),id,personId) as {manager_id:string}|undefined;
      if(!person)throw withApiError(new DomainError('ATTENDEE_NOT_FOUND','這位參加者不在有效名單中',404));
      if(person.manager_id!==userId)throw withApiError(new DomainError('CONSENT_PERMISSION','只能確認本人或自己代報人員的安排',403));
    }
    return event;
  }
  const context=(request:FastifyRequest,id:string)=>groupActivityRead(db,security,request,originalAdministrationGroup(db,original!,request),id).context;
  function write(request:FastifyRequest,id:string,kind:'arrangement'|'consent',input:unknown,run:(event:EventRow,user:ReturnType<Security['memberWrite']>,stamp:string)=>z.infer<typeof ActivityDraftResult>,personId?:string){
    return db.transaction(()=>{
      const user=security.memberWrite(request),event=access(request,id,user.id,kind,personId),key=z.string().uuid().parse(request.headers['idempotency-key']);
      const signature='activity-management:'+kind+':'+encodeURIComponent(id)+':'+(personId?encodeURIComponent(personId)+':':'')+hash(JSON.stringify(input));
      const old=original?readOriginalActivityCommandReceipt(db,original,request,user.id,key,signature):db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(user.id,key) as {signature:string;response_json:string}|undefined;
      if(old){
        if(old.signature!==signature)throw withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於另一份內容',409));
        const result=ActivityDraftResult.parse(JSON.parse(old.response_json));
        if(original)adoptOriginalActivityCommandReceipt(db,original,request,readOriginalActivityCommandReceipt(db,original,request,user.id,key,signature)!,id,kind,personId?{personId,action:'respond'}:{});
        return result;
      }
      const result=run(event,user,legacyStamp(now()));
      if(original)recordOriginalActivityCommandReceipt(db,original,request,user.id,key,signature,result,legacyStamp(now()),id,kind,personId?{personId,action:'respond'}:{});
      else db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(user.id,key,signature,JSON.stringify(result),200,legacyStamp(now()));
      return result;
    }).immediate();
  }
  const routeOptions={...(original?originalActivityResultOptions(db,security,original):{}),config:{rateLimit:{max:30,timeWindow:'1 minute'}}};
  app.put('/api/v2/activities/:id/arrangements',routeOptions,async request=>{
    const id=ActivityPath.parse(request.params).id,input=SaveActivityDraft.parse(request.body);
    return write(request,id,'arrangement',input,(event,user)=>{
      requireEventRevision(event,input.revision);
      if(original){const time=now(),group=context(request,id);return saveGroupActivity(db,group,id,input,time,false,defaults,hookError,{allowDraftArrangement:true,bot:createOriginalActivityBot(db,original,request,group,()=>time,defaults)});}
      const time=now(),plan=prepareActivityEdit(db,event,user,input.values,input.reason,time);
      return executeActivityEdit(db,plan,user,time,defaults,hookError);
    });
  });
  app.post('/api/v2/activities/:id/attendees/:personId/conditions',routeOptions,async request=>{
    const {id,personId}=ActivityPersonPath.parse(request.params),input=RespondActivityConditions.parse(request.body);
    return write(request,id,'consent',input,(event,user,stamp)=>{
      requireEventRevision(event,input.revision);
      if(original){const time=new Date(stamp);return executeOriginalActivityConsent(db,original,request,prepareOriginalActivityConsent(db,original,request,event,user,personId,input),user,time,defaults,hookError);}
      return executeActivityConsent(db,prepareActivityConsent(db,event,user,personId,input),user,new Date(stamp),defaults,hookError);
    },personId);
  });
}

export function registerActivityManagementResults(app:FastifyInstance,db:DB,security:Security,original?:OriginalAdministrationBinding){
  app.get('/api/v2/activities/management-results/:requestId',original?originalActivityResultOptions(db,security,original):{},async request=>db.transaction(()=>{
    const user=security.scopedMember(request),key=RequestIdPath.parse(request.params).requestId;
    if(original)return readOriginalActivityResult(db,original,request,'management',user.id,key);
    const row=db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(user.id,key) as {signature:string;response_json:string}|undefined;
    if(!row||!row.signature.startsWith('activity-management:'))return {state:'not_found' as const};
    const [,kind,id,personId]=row.signature.split(':');if(kind!=='arrangement'&&kind!=='consent')return {state:'not_found' as const};
    const result=ActivityDraftResult.parse(JSON.parse(row.response_json));if(decodeURIComponent(id!)!==result.id)throw Error('Invalid activity receipt');
    authorize(db,result.id,user.id,kind,kind==='consent'?decodeURIComponent(personId!):undefined);return {state:'completed' as const,result};
  })());
}
