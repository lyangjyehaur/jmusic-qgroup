import {requireGroupMember,requireActivityGrantGroup,withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {accountScope} from './security';
import {groupAuthorityScope,requireGroupReady} from './group-security';
import {requireGroupActivityAccess} from './group-activities-repository';
import {requireGroupActivityMusicAccess} from './group-operation-access';
import {groupExistingPaymentCodes,groupSettlementPublishedBy} from './group-payment-assets';
import {legacyPaymentCodeSource,type PaymentCodeSourceReader} from './payment-codes';

const unavailable=()=>withApiError(new DomainError('PAYMENT_CODE','只能保存目前有權存取且由自己發布的結算收款碼',403));

export const groupPaymentCodeSource:PaymentCodeSourceReader=(db,userId,source)=>{
 requireGroupReady(db);
 return db.transaction(()=>{
  // This locator returns ownership only. Neither the account nor public policy grants source access.
  const row=db.prepare('SELECT group_id FROM events WHERE id=?').get(source.event_id) as {group_id:string}|undefined;
  if(!row)throw unavailable();
  let context:GroupContext;
  try{context=requireGroupMember(db,row.group_id,userId);}
  catch(error){
   if(!(error instanceof DomainError)||error.code!=='GROUP_NOT_FOUND')throw error;
   try{context=requireActivityGrantGroup(db,row.group_id,source.event_id,userId);}
   catch(error){if(error instanceof DomainError&&error.code==='GROUP_NOT_FOUND')throw unavailable();throw error;}
  }
  return withGroupTransaction(db,context,()=>{
   requireGroupActivityAccess(db,context,source.event_id);
   requireGroupActivityMusicAccess(db,context);
   if(!groupSettlementPublishedBy(db,context,source.event_id,source.version,userId))throw unavailable();
   const code=groupExistingPaymentCodes(db,context,source.event_id,source.version).find(code=>code.meta.kind===source.kind);
   if(!code)throw withApiError(new DomainError('PAYMENT_CODE','原版收款碼不存在，請重新選擇',400));
   return {raw:code.raw,authorityScope:groupAuthorityScope(accountScope(userId),context)};
  });
 })();
};

/** Explicit schema adapter while schema 20 remains guarded by the application runtime. */
export function paymentCodeSourceForSchema(db:DB):PaymentCodeSourceReader{
 const row=db.prepare('SELECT version FROM rebuild_schema').get() as {version:number}|undefined;
 if(row?.version===19)return legacyPaymentCodeSource;
 if(row?.version===20)return groupPaymentCodeSource;
 throw Error('Unsupported payment code source schema');
}
