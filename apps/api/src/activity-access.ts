import { ActivityPath, ActivityTokenPath } from '@qgroup/contracts/http-paths';
import { withApiError } from './error-display';
import type { DB } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AcceptActivityAccess, ActivityAccessResult } from '@qgroup/contracts';
import { hash, type Security } from './security';
import { eventRow, eventScopes, legacyStamp, requireEventRevision, storedArrangement } from './activity-arrangements';
import type {OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalActivityAccessMusicGate,originalActivityAccessEvent,originalActivityAccessScopes,requireOriginalActivityAccess,readOriginalActivityAccessReceipt,adoptOriginalActivityAccessReceipt,grantOriginalActivityAccess,recordOriginalActivityAccessReceipt} from './group-original-activity-access';
/** Named administrators share organizer access; deleted activities stay hidden. */
export function requireActivityAccess(db: DB, id: string, viewerId: string | null) {
  const event = db.prepare('SELECT id,owner_id,visibility,lifecycle,status,revision FROM events WHERE id=?').get(id) as {id:string;owner_id:string;visibility:string;lifecycle:string;status:string;revision:number} | undefined;
  if (!event || event.status === 'deleted') throw withApiError(new DomainError('NOT_FOUND', '找不到活動或尚未公開', 404));
  let allowed = event.visibility === 'public' || !!viewerId&&eventScopes(db,event,viewerId).has('owner');
  if (event.lifecycle === 'draft') {
    allowed = !!viewerId && eventScopes(db,event,viewerId).size > 0;
  } else if (!allowed && viewerId) allowed = !!db.prepare('SELECT 1 FROM event_access WHERE event_id=? AND user_id=?').get(id, viewerId);
  if (!allowed) throw withApiError(new DomainError('NOT_FOUND', '找不到活動或尚未公開', 404));
  return event;
}

export function registerActivityAccess(app:FastifyInstance,db:DB,security:Security,now:()=>Date,original?:OriginalAdministrationBinding){

  const bound=original?{onRequest:original.onRequest,preHandler:async(request:import('fastify').FastifyRequest)=>{originalActivityAccessMusicGate(db,original,security,request);}}:{},limited={...bound,config:{rateLimit:{max:30,timeWindow:'1 minute'}}};
  const row=(request:import('fastify').FastifyRequest,id:string)=>original?originalActivityAccessEvent(db,original,request,id):eventRow(db,id);
  const access=(request:import('fastify').FastifyRequest,id:string,userId:string|null)=>original?requireOriginalActivityAccess(db,original,request,id,userId):requireActivityAccess(db,id,userId);
  const scopes=(request:import('fastify').FastifyRequest,event:Parameters<typeof eventScopes>[1],userId:string)=>original?originalActivityAccessScopes(db,original,request,event,userId):eventScopes(db,event,userId);
  function byToken(request:import('fastify').FastifyRequest,id:string,token:string){
    const event=row(request,id),stored=original?originalActivityAccessEvent(db,original,request,id):db.prepare('SELECT invite_token FROM events WHERE id=?').get(id) as {invite_token:string|null}|undefined;
    if(!event||event.status==='deleted'||event.lifecycle==='draft'||!stored?.invite_token||token!==stored.invite_token)throw withApiError(new DomainError('INVITATION_NOT_FOUND','邀請連結不存在或已失效',404));
    return event;
  }
  app.get('/api/v2/activities/:id/access/:token',limited,async request=>db.transaction(()=>{
    const {id,token}=ActivityTokenPath.parse(request.params),event=byToken(request,id,token);
    return {id,title:event.title,revision:event.revision};
  })());
  app.post('/api/v2/activities/:id/access/:token/accept',limited,async request=>db.transaction(()=>{
    const {id,token}=ActivityTokenPath.parse(request.params),input=AcceptActivityAccess.parse(request.body),user=security.memberWrite(request),event=byToken(request,id,token),key=z.string().uuid().parse(request.headers['idempotency-key']);
    const signature='activity-access:'+hash(JSON.stringify({id,token,input}));
    const old=original?readOriginalActivityAccessReceipt(db,original,request,id,user.id,key,signature):db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(user.id,key) as {signature:string;response_json:string}|undefined;
    if(old){if(old.signature!==signature)throw withApiError(new DomainError('REQUEST_CONFLICT','這個操作編號已用於另一份內容',409));access(request,id,user.id);if(original)adoptOriginalActivityAccessReceipt(db,original,request,old as NonNullable<ReturnType<typeof readOriginalActivityAccessReceipt>>);return ActivityAccessResult.parse(JSON.parse(old.response_json));}
    requireEventRevision(event,input.revision);
    const stamp=legacyStamp(now());if(original)grantOriginalActivityAccess(db,original,request,id,token,user.id,stamp,now);else db.prepare('INSERT OR IGNORE INTO event_access VALUES(?,?,?)').run(id,user.id,stamp);
    const result={id,granted:true};if(original)recordOriginalActivityAccessReceipt(db,original,request,user.id,key,signature,result,stamp);else db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(user.id,key,signature,JSON.stringify(result),200,stamp);return result;
  }).immediate());
  app.get('/api/v2/activities/:id/share',bound,async request=>db.transaction(()=>{
    const {id}=ActivityPath.parse(request.params),viewer=request.headers['x-account-scope']?security.scoped(request):null,userId=viewer?.kind==='member'?viewer.id:null,event=access(request,id,userId);
    if(event.lifecycle==='draft')throw withApiError(new DomainError('NOT_FOUND','草稿尚未公開',404));
    let path='/activities/'+encodeURIComponent(id);
    if(event.visibility==='invitation'){
      if(!userId||!scopes(request,event,userId).has('owner'))throw withApiError(new DomainError('SHARE_PERMISSION','只有發起者或管理員可以取得邀請可見連結',403));
      const {invite_token:token}=original?originalActivityAccessEvent(db,original,request,id)!:db.prepare('SELECT invite_token FROM events WHERE id=?').get(id) as {invite_token:string|null};
      if(!token||!/^[A-Za-z0-9_-]{32}$/.test(token))throw withApiError(new DomainError('INVITATION_NOT_FOUND','活動尚無有效邀請連結',409));
      path+='/access/'+token;
    }
    return {id,path,invitation:event.visibility==='invitation'};
  })());
  app.get('/api/v2/activities/:id/copy-source',bound,async request=>db.transaction(()=>{
    const {id}=ActivityPath.parse(request.params),user=security.scopedMember(request);access(request,id,user.id);
    const {startsAt,deadline,withdrawalDeadline,botEnabled,joinOwner,...values}=storedArrangement(row(request,id)!);
    return {id,values};
  })());
}
