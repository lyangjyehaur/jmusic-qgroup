import type {DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import type {PaymentCodeSourceReader} from './payment-codes';
import {imageDigest,readPaymentImage} from './payment-media';
import {originalGroupSource} from './group-original-source';

/** Account source authority retains the original publisher check. The target
 * comes from immutable migration provenance, never a request group selector. */
export function createOriginalPaymentSource(db:DB){
 const source=originalGroupSource(db);if(!source)return;
 const bound=()=>{
  const current=originalGroupSource(db);
  if(!current||current.sourceId!==source.sourceId||current.groupId!==source.groupId||current.sourceDigest!==source.sourceDigest)throw Error('Original payment source changed');
  if(!db.prepare("SELECT 1 FROM groups WHERE id=? AND status='active'").get(source.groupId))throw new DomainError('GROUP_NOT_FOUND','找不到群空間或沒有存取權限',404);
 };
 // A frozen result verifies its original image and code ownership. Current
 // publisher/event authority applies only when preparing a new write.
 const frozenRaw=(input:Parameters<PaymentCodeSourceReader>[2])=>{
  bound();
  const kinds=['wechat','alipay','other'],rows=(db.prepare('SELECT kind,name,digest FROM settlement_code_images WHERE group_id=? AND event_id=? AND version=?').all(source.groupId,input.event_id,input.version) as {kind:string;name:string;digest:string}[]).sort((a,b)=>kinds.indexOf(a.kind)-kinds.indexOf(b.kind));
  // The retained reader loads every frozen image before selecting one kind.
  // An unreadable unselected image must produce the same original error.
  const codes=rows.length?rows.map(meta=>({meta,raw:readPaymentImage(db,meta.digest)})):(()=>{
   const old=db.prepare('SELECT qr_image FROM settlement_history WHERE group_id=? AND event_id=? AND version=?').get(source.groupId,input.event_id,input.version) as {qr_image:Buffer|null}|undefined;
   return old?.qr_image?[{meta:{kind:'other',name:'',digest:imageDigest(old.qr_image)},raw:old.qr_image}]:[];
  })();
  return codes.find(code=>code.meta.kind===input.kind)?.raw;
 };
 const read:PaymentCodeSourceReader=(_db,userId,input)=>{
  if(_db!==db)throw Error('Original payment source database changed');bound();
  if(!db.prepare("SELECT 1 FROM events WHERE group_id=? AND id=? AND status!='deleted'").get(source.groupId,input.event_id)||!db.prepare('SELECT 1 FROM settlement_history WHERE group_id=? AND event_id=? AND version=? AND actor_id=?').get(source.groupId,input.event_id,input.version,userId))throw new DomainError('PAYMENT_CODE','只能保存自己發布結算時使用的收款碼',403);
  const raw=frozenRaw(input);
  if(!raw)throw new DomainError('PAYMENT_CODE','原版收款碼不存在，請重新選擇',400);
  return {raw};
 };
 return Object.freeze({groupId:source.groupId,read,frozenRaw});
}
