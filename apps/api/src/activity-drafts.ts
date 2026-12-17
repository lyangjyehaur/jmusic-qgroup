import type {OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalAdministrationGroup} from './group-original-admin-binding';
import {originalActivityAccessEvent,originalActivityAccessScopes} from './group-original-activity-access';
import {readOriginalActivityCommandReceipt,adoptOriginalActivityCommandReceipt,recordOriginalActivityCommandReceipt} from './group-original-activity-command-receipts';
import {createOriginalActivityDraft,publishOriginalActivityDraft,removeOriginalActivityDraft} from './group-original-activity-draft-business';
import {groupActivityRead} from './group-security';
import {groupRemovalBlocker} from './group-activity-arrangements';
import {saveGroupActivity} from './group-activity-commands';
import {originalActivityResultOptions,readOriginalActivityResult} from './group-original-activity-results';
import { prepareActivityEdit,executeActivityEdit } from './activity-edit-command';
import { prepareActivityCreation, executeActivityCreation } from './activity-create-command';
import { optionalEffect } from './optional-effect';
import { ActivityPath, RequestIdPath } from '@qgroup/contracts/http-paths';
import { withApiError } from './error-display';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DB } from '@qgroup/database';
import { PageQuery, CreateActivityDraft, SaveActivityDraft, RemoveActivityDraft, PublishActivityDraft } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { z } from 'zod';
import { hash, type Security } from './security';
import { requireActivityAccess } from './activity-access';
import { appendEventAudit, arrangementValues, eventRow, eventScopes, isActivityAdministrator, eventSnapshot, legacyStamp, removalBlocker, requireEventRevision, storedArrangement } from './activity-arrangements';
import { publishActivityDraft } from './activity-publish';
import { type ActivityBotDefaults } from './activity-bot';
import { priorCreateIntent,recordCreateIntent } from './create-intents';

function authorize(db:DB,id:string,userId:string,scope?:'schedule'|'owner',allowDeleted=false,allowPublished=false){
  const event=eventRow(db,id);
  if(!event||(!allowDeleted&&event.status==='deleted'))throw withApiError(new DomainError('NOT_FOUND','找不到活動草稿',404));
  const scopes=eventScopes(db,event,userId);
  if(!scopes.size)throw withApiError(new DomainError('NOT_FOUND','找不到活動草稿',404));
  if(!allowPublished&&event.lifecycle!=='draft')throw withApiError(new DomainError('NOT_A_DRAFT','活動已發布；草稿輸入仍保留，請回到活動核對',409));
  if(scope&&!scopes.has(scope))throw withApiError(new DomainError('ACTIVITY_PERMISSION','沒有這項活動管理權限',403));
  return event;
}
export function activityDraft(db:DB,id:string,userId:string){
  requireActivityAccess(db,id,userId);
  const event=authorize(db,id,userId);const scopes=eventScopes(db,event,userId);
  const owner=db.prepare('SELECT nickname FROM users WHERE id=?').get(event.owner_id) as {nickname:string};
  const blocker=removalBlocker(db,event);
  return {id,revision:event.revision,ownerName:owner.nickname,isOwner:scopes.has('owner'),canEdit:scopes.has('schedule'),canRemove:scopes.has('owner')&&!blocker,removalBlocker:blocker,values:storedArrangement(event)};
}
export function registerActivityDrafts(app:FastifyInstance,db:DB,security:Security,now:()=>Date,botDefaults:ActivityBotDefaults={}){
  app.get('/api/v2/me/activity-drafts',async request=>db.transaction(()=>{
    const user=security.scopedMember(request);
    const {page}=PageQuery.parse(request.query);
    const rows=db.prepare(`SELECT e.id,e.title,e.starts_at,e.owner_id,e.revision,u.nickname AS owner_name,r.permissions_json
      FROM events e JOIN users u ON u.id=e.owner_id LEFT JOIN event_roles r ON r.event_id=e.id AND r.user_id=?
      WHERE e.lifecycle='draft' AND e.status!='deleted' AND (e.owner_id=? OR json_array_length(r.permissions_json)>0 OR ?)
      ORDER BY e.created_at DESC,e.id DESC LIMIT 21 OFFSET ?`).all(user.id,user.id,Number(isActivityAdministrator(db,user.id)),(page-1)*20) as {id:string;title:string;starts_at:string;owner_id:string;revision:number;owner_name:string;permissions_json:string|null}[];
    return {page,hasMore:rows.length>20,drafts:rows.slice(0,20).map(row=>{const scopes=eventScopes(db,eventRow(db,row.id)!,user.id);return {id:row.id,title:row.title,startsAt:row.starts_at,ownerName:row.owner_name,isOwner:scopes.has('owner'),canEdit:scopes.has('schedule'),revision:row.revision};})};
  })());
  app.get('/api/v2/activities/:id/draft',async request=>db.transaction(()=>activityDraft(db,ActivityPath.parse(request.params).id,security.scopedMember(request).id))());
  registerActivityDraftResults(app,db,security);
  registerActivityDraftCommands(app,db,security,now,botDefaults);
}

export function registerActivityDraftCommands(app:FastifyInstance,db:DB,security:Security,now:()=>Date,botDefaults:ActivityBotDefaults={},original?:OriginalAdministrationBinding){
  const routeOptions={...(original?originalActivityResultOptions(db,security,original):{}),config:{rateLimit:{max:20,timeWindow:'1 minute'}}};
  function access(request:FastifyRequest,id:string,userId:string,scope?:'schedule'|'owner',allowDeleted=false,allowPublished=false){
    if(!original)return authorize(db,id,userId,scope,allowDeleted,allowPublished);
    const event=originalActivityAccessEvent(db,original,request,id);
    if(!event||(!allowDeleted&&event.status==='deleted'))throw withApiError(new DomainError('NOT_FOUND','找不到活動草稿',404));
    const scopes=originalActivityAccessScopes(db,original,request,event,userId);
    if(!scopes.size)throw withApiError(new DomainError('NOT_FOUND','找不到活動草稿',404));
    if(!allowPublished&&event.lifecycle!=='draft')throw withApiError(new DomainError('NOT_A_DRAFT','活動已發布；草稿輸入仍保留，請回到活動核對',409));
    if(scope&&!scopes.has(scope))throw withApiError(new DomainError('ACTIVITY_PERMISSION','沒有這項活動管理權限',403));
    return event;
  }
  const context=(request:FastifyRequest,id:string)=>groupActivityRead(db,security,request,originalAdministrationGroup(db,original!,request),id).context;
  const hookError=(id:string,error?:unknown)=>app.log.error({err:error,eventId:id},'Draft bot hook failed; business write preserved');
  function write<T>(request:FastifyRequest,path:string,input:unknown,run:(user:ReturnType<Security['memberWrite']>,stamp:string)=>T,existing?:{id:string;scope:'schedule'|'owner'}){
    return db.transaction(()=>{
      const user=security.memberWrite(request);const key=z.string().uuid().parse(request.headers['idempotency-key']);
      const signature='activity-draft:'+hash('v2:'+request.method+':'+path+':'+JSON.stringify(input));
      // Re-authorize before a receipt, including a completed removal. No stale role replay.
      if(existing)access(request,existing.id,user.id,existing.scope,true,true);
      const previous=original?readOriginalActivityCommandReceipt(db,original,request,user.id,key,signature):db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(user.id,key) as {signature:string;response_json:string}|undefined;
      if(previous){
        if(previous.signature!==signature)throw withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於另一份內容',409));
        const result=JSON.parse(previous.response_json) as T;
        if(!existing&&typeof result==='object'&&result&&'id' in result&&typeof result.id==='string')access(request,result.id,user.id,undefined,true,true);
        if(original&&typeof result==='object'&&result&&'id' in result&&typeof result.id==='string'&&originalActivityAccessEvent(db,original,request,result.id)){
          const receipt=readOriginalActivityCommandReceipt(db,original,request,user.id,key,signature)!;
          const operation=existing?(path.endsWith('/remove')?'remove':path.endsWith('/publish')?'publish':'draft'):'create';
          adoptOriginalActivityCommandReceipt(db,original,request,receipt,result.id,operation,{},true);
        }
        return result;
      }
      const stamp=legacyStamp(now());const result=run(user,stamp);
      if(original){
        const operation=existing?(path.endsWith('/remove')?'remove':path.endsWith('/publish')?'publish':'draft'):'create';
        recordOriginalActivityCommandReceipt(db,original,request,user.id,key,signature,result,stamp,(result as {id:string}).id,operation);
      }else db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(user.id,key,signature,JSON.stringify(result),200,stamp);
      return result;
    }).immediate();
  }
  app.post('/api/v2/activities/drafts',routeOptions,async request=>{
    const input=CreateActivityDraft.parse(request.body);
    return write(request,'/api/v2/activities/drafts',input,(user,stamp)=>{
      const binding=original?{binding:original,request}:undefined;
      const previous=priorCreateIntent<{id:string;revision:number;removed:boolean}>(db,user.id,'activity',input.clientIntent,input,binding);if(previous)return previous;
      if(original){const result=createOriginalActivityDraft(db,original,request,user,input,now(),botDefaults,hookError);recordCreateIntent(db,user.id,'activity',input.clientIntent,input,result,stamp,binding);return result;}
      const time=now(),id=executeActivityCreation(db,prepareActivityCreation(input.publish?{...input.values,joinOwner:true}:input.values,time,input.publish?'scheduled':'draft'),user,time,botDefaults,work=>{
        if(!input.publish)return;
        optionalEffect(db,work,error=>request.log.error({err:error,publication:true},'Creation bot hook failed; business write preserved'));
      });
      const result={id,revision:eventRow(db,id)!.revision,removed:false};recordCreateIntent(db,user.id,'activity',input.clientIntent,input,result,stamp);return result;
    });
  });
  app.put('/api/v2/activities/:id/draft',routeOptions,async request=>{
    const {id}=ActivityPath.parse(request.params);const input=SaveActivityDraft.parse(request.body);
    return write(request,'/api/v2/activities/'+id+'/draft',input,user=>{
      const event=access(request,id,user.id,'schedule');requireEventRevision(event,input.revision);
      if(event.archived_at||(original?db.prepare('SELECT 1 FROM settlements WHERE group_id=? AND event_id=?').get(originalAdministrationGroup(db,original,request),id):db.prepare('SELECT 1 FROM settlements WHERE event_id=?').get(id)))throw withApiError(new DomainError('ACTIVITY_LOCKED','活動已有歸檔或結算記錄，不能重寫安排',409));
      if(original)return saveGroupActivity(db,context(request,id),id,input,now(),true,botDefaults,hookError);
      const time=now(),plan=prepareActivityEdit(db,event,user,input.values,input.reason,time);
      return executeActivityEdit(db,plan,user,time,botDefaults,(eventId,error)=>request.log.error({err:error,eventId},'Draft bot hook failed; business write preserved'),true);
    },{id,scope:'schedule'});
  });
  app.post('/api/v2/activities/:id/draft/remove',routeOptions,async request=>{
    const {id}=ActivityPath.parse(request.params);const input=RemoveActivityDraft.parse(request.body);
    return write(request,'/api/v2/activities/'+id+'/draft/remove',input,(user,stamp)=>{
      const event=access(request,id,user.id,'owner');requireEventRevision(event,input.revision);
      const blocked=original?groupRemovalBlocker(db,context(request,id),id):removalBlocker(db,event);if(blocked)throw new DomainError('ACTIVITY_HAS_RECORDS',blocked,409);
      if(original)return removeOriginalActivityDraft(db,original,request,event,user,stamp);
      db.prepare("UPDATE events SET status='deleted',registration_open=0,bot_enabled=0 WHERE id=?").run(id);
      db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已删除' WHERE event_id=? AND status IN ('pending','sending')").run(id);
      appendEventAudit(db,event,user,'event_remove',{event:eventSnapshot(event),participants:[]},{event:eventSnapshot(eventRow(db,id)!),participants:[]},'',stamp);
      return {id,revision:eventRow(db,id)!.revision,removed:true};
    },{id,scope:'owner'});
  });
  app.post('/api/v2/activities/:id/draft/publish',routeOptions,async request=>{
    const {id}=ActivityPath.parse(request.params);const input=PublishActivityDraft.parse(request.body);
    return write(request,'/api/v2/activities/'+id+'/draft/publish',input,user=>{
      const event=access(request,id,user.id,'owner');requireEventRevision(event,input.revision);
      const arrangement=arrangementValues(storedArrangement(event) as z.infer<typeof CreateActivityDraft>['values'],now(),true,event);
      if(original)return publishOriginalActivityDraft(db,original,request,event,user,arrangement,now,botDefaults,hookError);
      return publishActivityDraft(db,event,user,now,arrangement,botDefaults,(eventId,error)=>request.log.error({err:error,eventId},'Publication bot hook failed; business write preserved'));
    },{id,scope:'owner'});
  });
}

export function registerActivityDraftResults(app:FastifyInstance,db:DB,security:Security,original?:OriginalAdministrationBinding){
  app.get('/api/v2/activities/draft-results/:requestId',original?originalActivityResultOptions(db,security,original):{},async request=>db.transaction(()=>{
    const user=security.scopedMember(request);const {requestId}=RequestIdPath.parse(request.params);
    if(original)return readOriginalActivityResult(db,original,request,'draft',user.id,requestId);
    const row=db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(user.id,requestId) as {signature:string;response_json:string}|undefined;
    if(!row||!row.signature.startsWith('activity-draft:'))return {state:'not_found' as const};
    // A global receipt can also belong to another domain. Only expose the minimal draft result.
    const parsed=z.object({id:z.string(),revision:z.number().int(),removed:z.boolean()}).strict().safeParse(JSON.parse(row.response_json));
    if(!parsed.success)return {state:'not_found' as const};
    const event=eventRow(db,parsed.data.id);if(!event||!eventScopes(db,event,user.id).size)throw withApiError(new DomainError('NOT_FOUND','找不到這個操作結果',404));
    return {state:'completed' as const,result:parsed.data};
  })());
}
