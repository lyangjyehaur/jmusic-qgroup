import {z} from 'zod';
import {ChangeGroupMemberships,UpdateGroupPolicy} from '@qgroup/contracts';
import {draftKeyIdentity} from './group-draft-key';
import {inspectPageDraft,PageDraftEnvelope} from './page-draft';

export const GroupMembersPending=z.object({key:z.string().uuid(),input:ChangeGroupMemberships,resolved:z.literal(true).optional()}).strict();
export const GroupPolicyPending=z.object({key:z.string().uuid(),input:UpdateGroupPolicy,resolved:z.literal(true).optional()}).strict();
export function administrationTarget(key:string,scope:string){
 const identity=draftKeyIdentity(key);
 if(!identity.groupId)return null;
 const prefix='qgroup:rebuild:',tail=identity.key.slice(prefix.length);
 const match=/^(admin-policy|admin-user):v1:([a-f0-9]{64}):([a-f0-9]{64}):(nameRegistrationAllowed|musicAccessRequired|members)$/.exec(tail);
 if(!match||match[2]!==scope||match[1]==='admin-policy'&&match[4]==='members'||match[1]==='admin-user'&&match[4]!=='members')return null;
 return {groupId:identity.groupId,authorityScope:match[3]!,field:match[4]!,operation:match[1]==='admin-policy'?'policy' as const:'members' as const};
}
export function readAdministrationDraft(key:string,raw:string,scope:string){
 const target=administrationTarget(key,scope);
 if(!target)throw Error('不支援的群管理原稿');
 const captured=inspectPageDraft(raw,key,scope);
 if(captured.authorityScope!==target.authorityScope)throw Error('原稿的群權限不符');
 const value:unknown=JSON.parse(captured.raw);
 if(value===null)return null;
 const pending=target.operation==='policy'?GroupPolicyPending.parse(value):GroupMembersPending.parse(value);
 const query=target.operation==='policy'
  ?{operation:target.operation,requestId:pending.key,input:UpdateGroupPolicy.parse(pending.input)}
  :{operation:target.operation,requestId:pending.key,input:ChangeGroupMemberships.parse(pending.input)};
 return {...target,pending,query};
}
export function resolvedAdministrationDraft(key:string,raw:string,scope:string){
 const data=readAdministrationDraft(key,raw,scope),envelope=PageDraftEnvelope.parse(JSON.parse(raw));
 if(!data)throw Error('原稿沒有待核對操作');
 const {pending}=data;
 return JSON.stringify({...envelope,raw:JSON.stringify({...pending,resolved:true})});
}

/** A confirmed current record resolves only the same captured original. Keep
 * mismatched archived inputs and UUID reuse visible for separate recovery. */
export function administrationArchiveResolved(key:string,archivedRaw:string,currentRaw:string|undefined,scope:string){
 if(!currentRaw)return false;
 try{
  const archive=readAdministrationDraft(key,archivedRaw,scope),current=readAdministrationDraft(key,currentRaw,scope);
  return !!archive&&!!current&&current.pending.resolved===true&&JSON.stringify(archive.query)===JSON.stringify(current.query);
 }catch{return false;}
}
