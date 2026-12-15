import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,type DB} from '@qgroup/database';
import {FinanceHistoryQuery,FinancePreviewInput,FinanceSaveInput,FinanceResult,ViewFinanceOrigin,FinanceOriginResult} from '@qgroup/contracts';
import {GroupActivityPath,GroupRequestIdPath} from '@qgroup/contracts/http-paths';
import {DomainError} from '@qgroup/domain';
import {z} from 'zod';
import {withApiError} from './error-display';
import type {Security} from './security';
import {groupActivityRead,groupActivityWrite,groupActivityResultRead,groupMutation} from './group-security';
import {requireGroupActivityAccess,groupEventScopes} from './group-activities-repository';
import {groupActivityReadOptions,requireGroupOperationAccess} from './group-operation-access';
import {activityGroupContext} from './group-business';
import {groupAccountActivityViewer} from './group-original-activity-viewer';
import {groupFinanceView,groupFinanceSummary} from './group-finance-context';
import {groupPreviewFinance,groupExecuteFinance,groupRequireFinanceAuthority} from './group-finance-command';
import {recordGroupFinanceOperation,readGroupFinanceResult} from './group-finance-results';
import {requireEventRevision} from './activity-arrangements';
import {financeKinds} from './finance-context';
import {createGroupActivityBot} from './group-activity-bot';
import type {ActivityBotDefaults} from './activity-bot';
import {originalGroupFormReceipt} from './group-original-form-protocol';
import {isOriginalGroupRequest} from './group-original-request';
export function registerGroupFinance(app:FastifyInstance,db:DB,security:Security,now:()=>Date,defaults:ActivityBotDefaults={}){
 const options={config:{groupMusicAccess:'required' as const,rateLimit:{max:30,timeWindow:'1 minute'}}};
 app.get('/api/v2/groups/:groupId/activities/:id/finance',groupActivityReadOptions,async request=>{
  const {groupId,id}=GroupActivityPath.parse(request.params),query=FinanceHistoryQuery.parse(request.query),context=activityGroupContext(db,groupId,groupAccountActivityViewer(db,security,request,groupId),id);
  requireGroupOperationAccess(db,context,request);return groupFinanceView(db,context,id,query.before,query.before_report);
 });
 app.get('/api/v2/groups/:groupId/activities/finance-results/:requestId',groupActivityReadOptions,async request=>{
  const {groupId,requestId}=GroupRequestIdPath.parse(request.params),{context}=groupActivityResultRead(db,security,request,groupId,requestId);
  requireGroupOperationAccess(db,context,request);const result=readGroupFinanceResult(db,context,requestId);return result?{state:'completed' as const,result}:{state:'not_found' as const};
 });
 app.post('/api/v2/groups/:groupId/activities/:id/finance/origin',options,async request=>{
  const {groupId,id}=GroupActivityPath.parse(request.params),parsed=isOriginalGroupRequest(db,request,groupId)?undefined:ViewFinanceOrigin.parse(request.body),{context}=groupActivityWrite(db,security,request,groupId,id);
  return withGroupTransaction(db,context,()=>{
   requireGroupOperationAccess(db,context,request);const event=requireGroupActivityAccess(db,context,id),input=parsed??ViewFinanceOrigin.parse(request.body),manager=groupEventScopes(db,context,id).has('settlement');
   if(event.lifecycle==='draft')throw withApiError(new DomainError('FINANCE_OPERATION','找不到可核對的活動帳本',404));if(input.kind==='record'&&!manager)throw withApiError(new DomainError('FINANCE_OPERATION','沒有款項管理權限',403));
   const ownership=db.prepare('SELECT group_id,event_id FROM finance_entries WHERE id=? UNION ALL SELECT group_id,event_id FROM finance_reports WHERE id=?').all(input.id,input.id) as {group_id:string;event_id:string}[];
   if(ownership.some(row=>row.group_id!==groupId||row.event_id!==id))throw withApiError(new DomainError('FINANCE_OPERATION','原款項編號已用於不同活動或操作，不能重建',409));
   const entry=db.prepare('SELECT event_id,source_report_id,kind FROM finance_entries WHERE group_id=? AND id=?').get(groupId,input.id) as {event_id:string;source_report_id:string|null;kind:string}|undefined;
   const report=db.prepare('SELECT event_id,reporter_id FROM finance_reports WHERE group_id=? AND id=?').get(groupId,input.id) as {event_id:string;reporter_id:string}|undefined;
   if(entry&&entry.event_id!==id||report&&report.event_id!==id||input.kind==='record'&&(report||entry&&!financeKinds.has(entry.kind))||input.kind==='report'&&entry&&(!report||entry.source_report_id!==input.id))throw withApiError(new DomainError('FINANCE_OPERATION','原款項編號已用於不同活動或操作，不能重建',409));
   if(report&&!manager&&report.reporter_id!==context.actorId)throw withApiError(new DomainError('FINANCE_OPERATION','不能核對其他人的原申報',403));
   if(!entry&&!report){if(input.kind==='report'&&!groupFinanceSummary(db,context,id).can_report)throw withApiError(new DomainError('FINANCE_OPERATION','目前不能申報本人款項',403));return FinanceOriginResult.parse({state:'missing'});}
   const decision=report?(db.prepare('SELECT decision FROM finance_report_actions WHERE group_id=? AND event_id=? AND report_id=?').get(groupId,id,input.id) as {decision:string}|undefined)?.decision:null;
   return FinanceOriginResult.parse({state:'existing',id:input.id,kind:input.kind,status:input.kind==='record'?'recorded':decision??'pending'});
  });
 });
 app.post('/api/v2/groups/:groupId/activities/:id/finance/preview',options,async request=>{
  const {groupId,id}=GroupActivityPath.parse(request.params),input=FinancePreviewInput.parse(request.body),{context}=groupActivityWrite(db,security,request,groupId,id);
  return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);requireEventRevision(requireGroupActivityAccess(db,context,id),input.revision);return groupPreviewFinance(db,context,id,input.operation,now());});
 });
 app.post('/api/v2/groups/:groupId/activities/:id/finance',options,async(request,reply)=>{
  const {groupId,id}=GroupActivityPath.parse(request.params),input=FinanceSaveInput.parse(request.body);
  return db.transaction(()=>{
   const time=now(),key=z.string().uuid().parse(request.headers['idempotency-key']);
   const result=groupMutation(db,security,request,reply,groupId,'finance:'+id,input,context=>groupExecuteFinance(db,context,id,input,time,createGroupActivityBot(db,context,()=>time,defaults),()=>app.log.error({eventId:id},'Group finance bot hook failed; business write preserved')),time,
    context=>{requireGroupOperationAccess(db,context,request);groupRequireFinanceAuthority(db,context,id,input.operation);},(context,prior)=>{const linked=readGroupFinanceResult(db,context,key);if(!linked||linked.id!==prior.id)throw Error('Invalid finance result linkage');},()=>groupActivityWrite(db,security,request,groupId,id),context=>originalGroupFormReceipt(db,context,'finance',id,input,key,time));
   recordGroupFinanceOperation(db,groupActivityRead(db,security,request,groupId,id).context,key,FinanceResult.parse(result),input.operation);return result;
  }).immediate();
 });
}
