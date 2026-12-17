import {createHash} from 'node:crypto';
import {assertGroupSchema,type DB} from './index';

export type OriginalPrivacyIdentity={id:string;user_id:string;created_at:string};
export type OriginalPrivacySource={sourceId:string;groupId:string;sourceDigest:string};
export function originalPrivacyIdentityDigest(source:OriginalPrivacySource,row:OriginalPrivacyIdentity){
 return createHash('sha256').update(JSON.stringify([source.sourceId,source.groupId,source.sourceDigest,row.id,row.user_id,row.created_at])).digest('hex');
}
/** Account closures qualify only through the original group's membership.
 * Already closed source accounts are captured by the offline migration itself. */
export function retainOriginalPrivacyRequest(db:DB,id:string){
 assertGroupSchema(db);
 const source=db.prepare("SELECT s.source_id AS sourceId,s.group_id AS groupId,s.source_digest AS sourceDigest FROM group_legacy_browser_sources b JOIN group_migration_sources s ON s.source_id=b.source_id AND s.group_id=b.group_id WHERE b.namespace='rebuild_v2'").get() as OriginalPrivacySource|undefined;
 if(!source)return;
 const row=db.prepare('SELECT id,user_id,created_at FROM privacy_requests WHERE id=?').get(id) as OriginalPrivacyIdentity|undefined;
 if(!row)throw Error('Original privacy request is missing');
 if(!db.prepare('SELECT 1 FROM group_memberships WHERE group_id=? AND user_id=?').get(source.groupId,row.user_id))return;
 const digest=originalPrivacyIdentityDigest(source,row),prior=db.prepare('SELECT user_id,created_at,source_id,group_id,identity_digest FROM group_original_privacy_sources WHERE request_id=?').get(id) as {user_id:string;created_at:string;source_id:string;group_id:string;identity_digest:string}|undefined;
 if(prior){if(prior.user_id!==row.user_id||prior.created_at!==row.created_at||prior.source_id!==source.sourceId||prior.group_id!==source.groupId||prior.identity_digest!==digest)throw Error('Original privacy identity differs');return;}
 db.prepare('INSERT INTO group_original_privacy_sources VALUES(?,?,?,?,?,?)').run(row.id,row.user_id,row.created_at,source.sourceId,source.groupId,digest);
 if(!db.prepare('SELECT 1 FROM group_original_privacy_sources WHERE request_id=? AND identity_digest=?').get(id,digest))throw Error('Original privacy identity was not preserved');
}
