import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {PaymentKind,SettlementPaymentChoices,SettlementReceiptChoice} from '@qgroup/contracts';
import type {z} from 'zod';
import {ownedPaymentCode,type ResolvedPaymentCode} from './payment-codes';
import {paymentImage,imageDigest,readPaymentImage,putPaymentImage} from './payment-media';
import {requireGroupActivityAccess} from './group-activities-repository';
import {groupActivityActor} from './group-activity-arrangements';
import {DomainError,groupAPIPath} from '@qgroup/domain';
import {withApiError} from './error-display';
const kinds:z.infer<typeof PaymentKind>[]=['wechat','alipay','other'];
export function groupSettlementPublishedBy(db:DB,context:GroupContext,id:string,version:number,userId=context.actorId){
 return withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);return !!db.prepare('SELECT 1 FROM settlement_history WHERE group_id=? AND event_id=? AND version=? AND actor_id=?').get(context.groupId,id,version,userId);});
}
export function groupFrozenPaymentCodes(db:DB,context:GroupContext,id:string,version:number){
 return withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);return (db.prepare('SELECT kind,name,digest FROM settlement_code_images WHERE group_id=? AND event_id=? AND version=?').all(context.groupId,id,version) as ResolvedPaymentCode['meta'][]).sort((a,b)=>kinds.indexOf(a.kind)-kinds.indexOf(b.kind));});
}
export function groupExistingPaymentCodes(db:DB,context:GroupContext,id:string,version:number):ResolvedPaymentCode[]{
 return withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);const rows=groupFrozenPaymentCodes(db,context,id,version);if(rows.length)return rows.map(meta=>({meta,raw:readPaymentImage(db,meta.digest)}));
 const old=db.prepare('SELECT qr_image FROM settlement_history WHERE group_id=? AND event_id=? AND version=?').get(context.groupId,id,version) as {qr_image:Buffer|null}|undefined;
 return old?.qr_image?[{meta:{kind:'other',name:'',digest:imageDigest(old.qr_image)},raw:old.qr_image}]:[];});
}
export function groupPaymentCodeDescriptors(db:DB,context:GroupContext,id:string,version:number){
 return withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);const base=groupAPIPath(context.groupId,'/activities/'+encodeURIComponent(id)+'/settlement/history/'+version),rows=groupFrozenPaymentCodes(db,context,id,version);
 if(rows.length)return rows.map(row=>({kind:row.kind,name:row.name,url:base+'/payment-codes/'+row.kind}));
 const old=db.prepare('SELECT length(qr_image) AS size FROM settlement_history WHERE group_id=? AND event_id=? AND version=?').get(context.groupId,id,version) as {size:number|null}|undefined;
 return old?.size?[{kind:'other' as const,name:'',url:base+'/payment-code'}]:[];});
}
export function groupSettlementReceipt(db:DB,context:GroupContext,id:string,version:number,itemId:string):Buffer|null{
 return withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);
 const row=db.prepare('SELECT digest FROM settlement_receipt_images WHERE group_id=? AND event_id=? AND version=? AND item_id=?').get(context.groupId,id,version,itemId) as {digest:string}|undefined;
 if(row)return readPaymentImage(db,row.digest);
 const old=db.prepare('SELECT image FROM settlement_receipts WHERE group_id=? AND event_id=? AND version=? AND item_id=?').get(context.groupId,id,version,itemId) as {image:Buffer}|undefined;return old?.image??null;});
}
export function resolveGroupSettlementReceipt(db:DB,context:GroupContext,id:string,currentVersion:number,value:z.infer<typeof SettlementReceiptChoice>){
 return withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);groupActivityActor(db,context);const choice=SettlementReceiptChoice.parse(value);if(choice===null)return null;if(typeof choice==='string')return paymentImage(choice);
 if(choice.version>currentVersion)throw withApiError(new DomainError('PAYMENT_CODE','消費憑證不存在，請重新選擇圖片',400));
 const raw=groupSettlementReceipt(db,context,id,choice.version,choice.item_id);if(!raw)throw withApiError(new DomainError('PAYMENT_CODE','消費憑證不存在，請重新選擇圖片',400));return raw;});
}
export function resolveGroupPaymentCodes(db:DB,context:GroupContext,id:string,currentVersion:number,values:z.infer<typeof SettlementPaymentChoices>):ResolvedPaymentCode[]{
 return withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);const user=groupActivityActor(db,context);
 return SettlementPaymentChoices.parse(values).map(choice=>{
 if('code_id' in choice){const row=ownedPaymentCode(db,user.id,choice.code_id);if(row.kind!==choice.kind)throw withApiError(new DomainError('PAYMENT_CODE','收款碼類別不一致，請重新選擇',400));return {meta:{kind:row.kind,name:row.name,digest:row.digest},raw:readPaymentImage(db,row.digest)};}
 if('image' in choice){const raw=paymentImage(choice.image);return {meta:{kind:choice.kind,name:choice.name,digest:imageDigest(raw)},raw};}
 if(choice.version>currentVersion)throw withApiError(new DomainError('PAYMENT_CODE','原版收款碼不存在，請重新選擇',400));
 if(!groupSettlementPublishedBy(db,context,id,choice.version,user.id))throw withApiError(new DomainError('PAYMENT_CODE','收款人已變更，請選擇目前帳號自己的收款碼',403));
 const prior=groupExistingPaymentCodes(db,context,id,choice.version).find(code=>code.meta.kind===choice.kind);if(!prior)throw withApiError(new DomainError('PAYMENT_CODE','原版收款碼不存在，請重新選擇',400));return prior;
 }).sort((a,b)=>kinds.indexOf(a.meta.kind)-kinds.indexOf(b.meta.kind));});
}
export function attachGroupPaymentCodes(db:DB,context:GroupContext,id:string,version:number,codes:ResolvedPaymentCode[],now:Date){
 return withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);groupActivityActor(db,context);
 for(const {meta,raw} of codes)db.prepare('INSERT INTO settlement_code_images(group_id,event_id,version,kind,name,digest) VALUES(?,?,?,?,?,?)').run(context.groupId,id,version,meta.kind,meta.name,putPaymentImage(db,raw,now));
 },true);
}
