import type {FastifyInstance,FastifyRequest,FastifyReply} from 'fastify';
import {withGroupTransaction,type DB} from '@qgroup/database';
import {MinVersionQuery} from '@qgroup/contracts';
import {GroupActivityPath,GroupActivityVersionPath,GroupPaymentHistoryKindPath,GroupPaymentHistoryReceiptPath} from '@qgroup/contracts/http-paths';
import {z} from 'zod';
import {DomainError,groupAPIPath} from '@qgroup/domain';
import {withApiError} from './error-display';
import type {Security} from './security';
import {activityViewer} from './activity-roster';
import {activityGroupContext} from './group-business';
import {groupActivityReadOptions,requireGroupOperationAccess} from './group-operation-access';
import {groupSettlementVersion} from './group-settlement-context';
import {groupFrozenPaymentCodes,groupExistingPaymentCodes,groupPaymentCodeDescriptors,groupSettlementReceipt,groupSettlementPublishedBy} from './group-payment-assets';
import {readPaymentImage} from './payment-media';
import {isOriginalGroupRequest} from './group-original-request';
export function registerGroupPaymentAssets(app:FastifyInstance,db:DB,security:Security){
 function access(request:FastifyRequest){const {groupId,id}=GroupActivityPath.parse(request.params);
  let userId:string|null;
  if(isOriginalGroupRequest(db,request,groupId)){const device=security.read(request),legacy=request.routeOptions.url?.startsWith('/api/events/');if(request.headers['x-account-scope']||!legacy&&device)security.scoped(request);userId=device?.kind==='member'?device.id:null;}
  else userId=activityViewer(security,request);
  const context=activityGroupContext(db,groupId,userId,id);requireGroupOperationAccess(db,context,request);return {context,id};}
 function sendImage(request:FastifyRequest,reply:FastifyReply,groupId:string,raw:Buffer,name:string){const original=isOriginalGroupRequest(db,request,groupId);return reply.type('image/png').header('Cache-Control',original?'no-store':'private, no-store').header('Vary',original?'Cookie':'Cookie, X-Account-Scope, X-Group-Scope').header('Content-Disposition','inline; filename="'+name+'.png"').send(raw);}
 // Read under the synchronous authority transaction, then send the image.
 // Fastify replies are thenable and must never be returned by that transaction.
 app.get('/api/v2/groups/:groupId/activities/:id/settlement/history/:version/assets',groupActivityReadOptions,async request=>{
  const {context,id}=access(request),{version}=GroupActivityVersionPath.parse(request.params);return withGroupTransaction(db,context,()=>{
   if(!db.prepare('SELECT 1 FROM settlement_history WHERE group_id=? AND event_id=? AND version=?').get(context.groupId,id,version))throw withApiError(new DomainError('PAYMENT_CODE','結算版本不存在',404));
   const row=db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=? AND event_id=? AND version=?').get(context.groupId,id,version) as {snapshot_json:string}|undefined;
   const items=row?z.object({items:z.array(z.object({id:z.string(),name:z.string().optional()})).optional()}).parse(JSON.parse(row.snapshot_json)).items??[]:[];
   const refs=db.prepare('SELECT item_id FROM settlement_receipt_images WHERE group_id=? AND event_id=? AND version=? UNION SELECT item_id FROM settlement_receipts WHERE group_id=? AND event_id=? AND version=? ORDER BY item_id').all(context.groupId,id,version,context.groupId,id,version) as {item_id:string}[];
   return {codes:groupPaymentCodeDescriptors(db,context,id,version),receipts:refs.map(ref=>({item_id:ref.item_id,name:items.find(item=>item.id===ref.item_id)?.name??'消費憑證',url:groupAPIPath(context.groupId,'/activities/'+encodeURIComponent(id)+'/settlement/history/'+version+'/receipts/'+ref.item_id)})),can_save:['member','resource'].includes(context.authority)&&groupSettlementPublishedBy(db,context,id,version)};
  });
 });
 app.get('/api/v2/groups/:groupId/activities/:id/settlement/asset-versions',groupActivityReadOptions,async request=>{
  const {context,id}=access(request),query=MinVersionQuery.parse(request.query);return withGroupTransaction(db,context,()=>{const rows=db.prepare('SELECT version,total_cents,headcount,actor_name,updated_at FROM settlement_history WHERE group_id=? AND event_id=? AND version<? ORDER BY version DESC LIMIT 51').all(context.groupId,id,query.before??Number.MAX_SAFE_INTEGER) as {version:number;total_cents:number;headcount:number;actor_name:string;updated_at:string}[];return {versions:rows.slice(0,50),next_before:rows.length>50?rows[49]!.version:null};});
 });
 app.get('/api/v2/groups/:groupId/activities/:id/settlement/history/:version/payment-codes/:kind',groupActivityReadOptions,async(request,reply)=>{
  const {context,id}=access(request),{version,kind}=GroupPaymentHistoryKindPath.parse(request.params),raw=withGroupTransaction(db,context,()=>{const code=groupFrozenPaymentCodes(db,context,id,version).find(row=>row.kind===kind);if(!code)throw withApiError(new DomainError('PAYMENT_CODE','收款碼不存在',404));return readPaymentImage(db,code.digest);});return sendImage(request,reply,context.groupId,raw,'payment-code');
 });
 app.get('/api/v2/groups/:groupId/activities/:id/settlement/history/:version/payment-code',groupActivityReadOptions,async(request,reply)=>{
  const {context,id}=access(request),{version}=GroupActivityVersionPath.parse(request.params),raw=withGroupTransaction(db,context,()=>{const code=groupExistingPaymentCodes(db,context,id,version)[0];if(!code)throw withApiError(new DomainError('PAYMENT_CODE','收款碼不存在',404));return code.raw;});return sendImage(request,reply,context.groupId,raw,'payment-code');
 });
 app.get('/api/v2/groups/:groupId/activities/:id/settlement/history/:version/receipts/:itemId',groupActivityReadOptions,async(request,reply)=>{
  const {context,id}=access(request),{version,itemId}=GroupPaymentHistoryReceiptPath.parse(request.params),raw=withGroupTransaction(db,context,()=>{const image=groupSettlementReceipt(db,context,id,version,itemId);if(!image)throw withApiError(new DomainError('PAYMENT_CODE','消費憑證不存在',404));return image;});return sendImage(request,reply,context.groupId,raw,'receipt');
 });
 app.get('/api/v2/groups/:groupId/activities/:id/payment-code',groupActivityReadOptions,async(request,reply)=>{
  const {context,id}=access(request),raw=withGroupTransaction(db,context,()=>{const code=groupExistingPaymentCodes(db,context,id,groupSettlementVersion(db,context,id))[0];if(!code)throw withApiError(new DomainError('PAYMENT_CODE','收款碼不存在',404));return code.raw;});return sendImage(request,reply,context.groupId,raw,'payment-code');
 });
}
