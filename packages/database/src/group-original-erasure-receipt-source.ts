import {createHash} from 'node:crypto';
import {REBUILD_SCHEMA_VERSION,type DB} from './index';
import type {OriginalPrivacySource} from './group-original-privacy-source';

export type OriginalErasureReceipt={request_id:string;secret_hash:string;signature:string;result_json:string};
export function originalErasureReceiptDigest(source:OriginalPrivacySource,row:OriginalErasureReceipt){
 return createHash('sha256').update(JSON.stringify([source.sourceId,source.groupId,source.sourceDigest,row.request_id,row.secret_hash,row.signature,row.result_json])).digest('hex');
}
/** Only the reviewed offline single-group migration captures these receipts. A later
 * group or caller cannot adopt a global receipt by supplying its UUID. */
export function retainMigratedOriginalErasureReceipts(db:DB,source:OriginalPrivacySource){
 const version=(db.prepare('SELECT version FROM rebuild_schema').get() as {version:number}|undefined)?.version;
 if(version===undefined||![19,20,REBUILD_SCHEMA_VERSION].includes(version))throw Error('Original receipts require offline source migration');
 for(const row of db.prepare('SELECT request_id,secret_hash,signature,result_json FROM privacy_receipts ORDER BY rowid').all() as OriginalErasureReceipt[]){
  if(!db.prepare('SELECT 1 FROM erasure_applied WHERE request_id=?').get(row.request_id))throw Error('Original erasure receipt has no applied marker');
  const digest=originalErasureReceiptDigest(source,row);
  db.prepare('INSERT INTO group_original_erasure_receipt_sources VALUES(?,?,?,?)').run(row.request_id,source.sourceId,source.groupId,digest);
  if(!db.prepare('SELECT 1 FROM group_original_erasure_receipt_sources WHERE request_id=? AND source_id=? AND group_id=? AND identity_digest=?').get(row.request_id,source.sourceId,source.groupId,digest))throw Error('Original erasure receipt source was not preserved');
 }
}
