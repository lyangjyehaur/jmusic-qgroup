import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { ActivityDelegationResult } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { z } from 'zod';
import { withApiError } from './error-display';
import { requireGroupActivityAccess } from './group-activities-repository';
import { requireGroupEventScope } from './group-activity-arrangements';

type Protocol='delegation'|'claim'|'invitation';
type Link={event_id:string;protocol:Protocol;action:string;item_id:string|null;response_json:string;request_scope:string};
const invalid=()=>withApiError(new DomainError('CREATE_INTENT_CONFLICT','原建立識別的結果無法辨識，請保留原稿',409));
export function recordGroupAuthorityOperation(db:DB,context:GroupContext,key:string,result:z.infer<typeof ActivityDelegationResult>,protocol:Protocol,action:string,itemId:string|null,requestScope:string) {
  return withGroupTransaction(db,context,()=>{
    z.string().uuid().parse(key);requireGroupActivityAccess(db,context,result.id);
    if(!['member','resource'].includes(context.authority))throw invalid();
    const previous=db.prepare('SELECT event_id,protocol,action,item_id,request_scope FROM group_activity_authority_operations WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as Omit<Link,'response_json'>|undefined;
    if(previous){if(previous.event_id!==result.id||previous.protocol!==protocol||previous.action!==action||previous.item_id!==itemId)throw invalid();return;}
    db.prepare('INSERT INTO group_activity_authority_operations VALUES(?,?,?,?,?,?,?,?)').run(context.groupId,context.actorId,key,result.id,protocol,action,itemId,z.string().regex(/^[a-f0-9]{64}$/).parse(requestScope));
  },true);
}
export function readGroupAuthorityResult(db:DB,context:GroupContext,key:string) {
  return withGroupTransaction(db,context,()=>{
    if(!['member','resource'].includes(context.authority))throw invalid();
    const row=db.prepare(`SELECT o.event_id,o.protocol,o.action,o.item_id,r.response_json FROM group_activity_authority_operations o
      JOIN group_request_results r ON r.group_id=o.group_id AND r.user_id=o.user_id AND r.request_key=o.request_key
      WHERE o.group_id=? AND o.user_id=? AND o.request_key=?`).get(context.groupId,context.actorId,key) as Link|undefined;
    if(!row)return undefined;
    if(row.protocol!=='delegation')throw invalid();
    const result=ActivityDelegationResult.parse(JSON.parse(row.response_json));
    if(result.id!==row.event_id||result.operationId!==row.item_id)throw invalid();
    requireGroupActivityAccess(db,context,result.id);
    if(row.action==='accept'){
      if(!db.prepare("SELECT 1 FROM management_invitations WHERE group_id=? AND event_id=? AND id=? AND status='accepted' AND accepted_by=?")
        .get(context.groupId,result.id,result.operationId,context.actorId))throw withApiError(new DomainError('ACTIVITY_PERMISSION','此接受結果不屬於目前帳號',403));
    }else requireGroupEventScope(db,context,result.id,'owner');
    return result;
  });
}
