import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,type DB} from '@qgroup/database';
import {PositiveVersionQuery,SaveSettlement,SettlementContext,SettlementHistory,SettlementInput,SettlementPreview,SettlementResult,SettlementView} from '@qgroup/contracts';
import {GroupPath,GroupActivityPath,GroupActivityVersionPath,GroupRequestIdPath} from '@qgroup/contracts/http-paths';
import {z} from 'zod';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import type {Security} from './security';
import {groupActivityRead,groupActivityWrite,groupActivityResultRead,groupMutation} from './group-security';
import {groupActivityReadOptions,groupQueryReadOptions,requireGroupOperationAccess} from './group-operation-access';
import {activityGroupContext} from './group-business';
import {groupAccountActivityViewer} from './group-original-activity-viewer';
import {isOriginalGroupRequest} from './group-original-request';
import {requireGroupActivityAccess,groupEventScopes} from './group-activities-repository';
import {requireGroupSettlement,groupSettlementBill,groupSettlementRoster,groupRoomPlan} from './group-settlement-context';
import {groupFinanceEntries} from './group-finance-context';
import {projectJournal} from './finance-projection';
import {calculateGroupSettlement,groupSettlementToken} from './group-settlement-calculation';
import {publishGroupSettlement} from './group-settlement-command';
import {recordGroupSettlementOperation,readGroupSettlementResult} from './group-settlement-results';
import {settlementNotice} from './settlement-notice';
import {requireEventRevision} from './activity-arrangements';
import {createGroupActivityBot} from './group-activity-bot';
import type {ActivityBotDefaults} from './activity-bot';
import {originalGroupFormReceipt} from './group-original-form-protocol';
export function registerGroupSettlements(app:FastifyInstance,db:DB,security:Security,now:()=>Date,defaults:ActivityBotDefaults={}){
 const limits={config:{groupMusicAccess:'required' as const,rateLimit:{max:30,timeWindow:'1 minute'}},bodyLimit:10*1024*1024};
 app.get('/api/v2/groups/:groupId/activities/:id/settlement',groupActivityReadOptions,async request=>{
  const {groupId,id}=GroupActivityPath.parse(request.params),context=activityGroupContext(db,groupId,groupAccountActivityViewer(db,security,request,groupId),id);return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);const event=requireGroupActivityAccess(db,context,id);return SettlementView.parse({id,title:event.title,revision:event.revision,can_manage:groupEventScopes(db,context,id).has('settlement'),bill:groupSettlementBill(db,context,id)});});
 });
 app.get('/api/v2/groups/:groupId/activities/:id/settlement/context',groupActivityReadOptions,async request=>{
  const {groupId,id}=GroupActivityPath.parse(request.params),{context}=groupActivityRead(db,security,request,groupId,id);return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);const event=requireGroupSettlement(db,context,id),ctx=groupSettlementRoster(db,context,id),entries=groupFinanceEntries(db,context,id),state=projectJournal(entries),active=entries.filter(e=>state.expenses.has(e.id)||state.deposits.has(e.id));return SettlementContext.parse({...ctx,id,title:event.title,revision:event.revision,lifecycle:event.lifecycle,is_owner:groupEventScopes(db,context,id).has('owner'),can_manage:true,has_merchant_records:!!(state.expenses.size||state.deposits.size),rooms:groupRoomPlan(db,context,id).rooms,room_record_ids:[...new Set(active.flatMap(e=>e.payload.room_id?[e.payload.room_id]:[]))].sort(),bill:groupSettlementBill(db,context,id)});});
 });
 app.get('/api/v2/groups/:groupId/activities/:id/settlement/history',groupQueryReadOptions(db,security,'activity',request=>GroupActivityPath.parse(request.params),true),async request=>{
  const {groupId,id}=GroupActivityPath.parse(request.params),device=security.read(request);if(device||request.headers['x-account-scope'])security.scoped(request);const context=activityGroupContext(db,groupId,device?.kind==='member'?device.id:null,id);return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);requireGroupActivityAccess(db,context,id);const query=PositiveVersionQuery.parse(request.query);const rows=db.prepare('SELECT version FROM settlement_history WHERE group_id=? AND event_id=? AND version<? ORDER BY version DESC LIMIT 51').all(groupId,id,query.before??Number.MAX_SAFE_INTEGER) as {version:number}[];return SettlementHistory.parse({revisions:rows.slice(0,50).map(r=>groupSettlementBill(db,context,id,r.version)),next_before:rows.length>50?rows[49]!.version:null});});
 });
 app.get('/api/v2/groups/:groupId/activities/:id/settlement/history/:version',groupActivityReadOptions,async request=>{
  const {groupId,id,version}=GroupActivityVersionPath.parse(request.params),context=activityGroupContext(db,groupId,groupAccountActivityViewer(db,security,request,groupId),id);return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);const bill=groupSettlementBill(db,context,id,version);if(!bill){if(isOriginalGroupRequest(db,request,groupId))throw new DomainError('SETTLEMENT','結算版本不存在',404);throw withApiError(new DomainError('SETTLEMENT','結算版本不存在',404));}return bill;});
 });
 app.get('/api/v2/groups/:groupId/activities/settlement-results/:requestId',groupActivityReadOptions,async request=>{
  const {groupId,requestId}=GroupRequestIdPath.parse(request.params),{context}=groupActivityResultRead(db,security,request,groupId,requestId);requireGroupOperationAccess(db,context,request);const result=readGroupSettlementResult(db,context,requestId);return result?{state:'completed' as const,result}:{state:'not_found' as const};
 });
 app.post('/api/v2/groups/:groupId/activities/:id/settlement/preview',limits,async request=>{
  const target=GroupPath.safeParse(request.params),original=target.success&&isOriginalGroupRequest(db,request,target.data.groupId);
  if(original)security.memberWrite(request);
  const {groupId,id}=GroupActivityPath.parse(request.params),parsed=original?undefined:SettlementInput.parse(request.body),{context}=groupActivityWrite(db,security,request,groupId,id);return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);const event=requireGroupActivityAccess(db,context,id),input=parsed??SettlementInput.parse(request.body);requireEventRevision(event,input.revision);const {snapshot}=calculateGroupSettlement(db,context,id,input,now());return SettlementPreview.parse({snapshot,group_preview:snapshot.group_notice?settlementNotice(snapshot).join('\n'):'',preview_token:groupSettlementToken(db,context,id,snapshot,input.base_version),base_revision:event.revision,base_version:input.base_version});});
 });
 app.post('/api/v2/groups/:groupId/activities/:id/settlement',limits,async(request,reply)=>{
  const target=GroupPath.safeParse(request.params),original=target.success&&isOriginalGroupRequest(db,request,target.data.groupId);
  if(original)security.memberWrite(request);
  const {groupId,id}=GroupActivityPath.parse(request.params),parsed=original?undefined:SaveSettlement.parse(request.body);return db.transaction(()=>{
   if(original){const {context}=groupActivityWrite(db,security,request,groupId,id);withGroupTransaction(db,context,()=>requireGroupActivityAccess(db,context,id));}
   const input=parsed??SaveSettlement.parse(request.body);
   const time=now(),key=z.string().uuid().parse(request.headers['idempotency-key']);
   const result=groupMutation(db,security,request,reply,groupId,'settlement:'+id,input,context=>{
    requireEventRevision(requireGroupActivityAccess(db,context,id),input.revision);const {preview_token,confirm,...calculation}=input;void confirm;
    const prepared=calculateGroupSettlement(db,context,id,calculation,time);if(preview_token!==groupSettlementToken(db,context,id,prepared.snapshot,input.base_version))throw withApiError(new DomainError('SETTLEMENT','費用、圖片、款項或名單已改變，請重新預覽再發布',409));
    return publishGroupSettlement(db,context,id,input.base_version,prepared,()=>time,createGroupActivityBot(db,context,()=>time,defaults),eventId=>app.log.error({eventId},'Group settlement bot hook failed; business write preserved'));
   },time,context=>{requireGroupOperationAccess(db,context,request);requireGroupSettlement(db,context,id);},(context,previous)=>{const linked=readGroupSettlementResult(db,context,key);if(!linked||linked.id!==previous.id||linked.version!==previous.version)throw Error('Invalid settlement result linkage');},()=>groupActivityWrite(db,security,request,groupId,id),context=>originalGroupFormReceipt(db,context,'settlement',id,input,key,time));
   recordGroupSettlementOperation(db,groupActivityRead(db,security,request,groupId,id).context,key,SettlementResult.parse(result));return result;
  }).immediate();
 });
}
