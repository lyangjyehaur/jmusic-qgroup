import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {hash} from './security';
import {legacyStamp} from './activity-arrangements';
import {withApiError} from './error-display';
import {isOriginalSiteGroup} from './group-legacy-identity';

/** Called after current command authorization; source identity selects only the wire protocol. */
export function originalGroupFormReceipt(db:DB,context:GroupContext,protocol:'finance'|'settlement',id:string,input:unknown,key:string,time:Date){
 return withGroupTransaction(db,context,()=>{
  if(!isOriginalSiteGroup(db,context))return undefined;
  const signature=protocol+':'+encodeURIComponent(id)+':'+hash(JSON.stringify(input));
  const previous=db.prepare('SELECT signature FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as {signature:string}|undefined;
  if(previous&&previous.signature!==signature){
   if(protocol==='finance')throw withApiError(new DomainError('FINANCE_OPERATION','這個操作編號已用於另一份內容',409));
   throw withApiError(new DomainError('SETTLEMENT','這個操作編號已用於另一份內容',409));
  }
  return {signature,createdAt:legacyStamp(time)};
 });
}
