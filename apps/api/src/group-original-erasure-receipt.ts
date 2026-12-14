import {timingSafeEqual} from 'node:crypto';
import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {originalErasureReceiptDigest,type OriginalErasureReceipt} from '../../../packages/database/src/group-original-erasure-receipt-source';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalGroupSource} from './group-original-source';
import type {PrivacyService} from './privacy';
import {hash} from './security';
import {withApiError} from './error-display';

const missing=()=>withApiError(new DomainError('RECEIPT_NOT_FOUND','尚未找到此操作的結果；請回原帳號確認後重試',404));
const blocked=()=>withApiError(new DomainError('ERASURE_RECOVERY_REQUIRED','資料刪除仍待恢復，暫停操作；請稍後重試',503));
/** A receipt secret survives login revocation. The immutable migration proof
 * also restricts this original endpoint to its exact pre-cutover namespace. */
export function originalErasureReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,requestId:string,secret:string):ReturnType<PrivacyService['receipt']>{
 const groupId=originalAdministrationGroup(db,binding,request),source=originalGroupSource(db)!;
 const proof=db.prepare('SELECT identity_digest FROM group_original_erasure_receipt_sources WHERE request_id=? AND group_id=? AND source_id=?').get(requestId,groupId,source.sourceId) as {identity_digest:string}|undefined;
 if(!proof)throw missing();
 const row=db.prepare('SELECT request_id,secret_hash,signature,result_json FROM privacy_receipts WHERE request_id=?').get(requestId) as OriginalErasureReceipt|undefined;
 if(!row||originalErasureReceiptDigest(source,row)!==proof.identity_digest||!db.prepare('SELECT 1 FROM erasure_applied WHERE request_id=?').get(requestId))throw blocked();
 if(!timingSafeEqual(Buffer.from(hash(secret),'hex'),Buffer.from(row.secret_hash,'hex')))throw missing();
 return JSON.parse(row.result_json) as ReturnType<PrivacyService['receipt']>;
}
