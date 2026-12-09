import {createHash} from 'node:crypto';
/** A frozen source fingerprint includes exact wire bytes and the original actor.
 * It is provenance for read-only recovery, never permission to replay a write. */
export function legacyReceiptDigest(row:{user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string}) {
 return createHash('sha256').update(JSON.stringify([row.user_id,row.request_key,row.signature,row.response_json,row.response_status,row.created_at])).digest('hex');
}
