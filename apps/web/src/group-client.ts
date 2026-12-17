import type {z} from 'zod';
import {GroupId} from '@qgroup/contracts';
import type {HttpContext} from '@qgroup/contracts/http';
import {HttpGroupScopeChangedError,HttpScopeChangedError} from '@qgroup/contracts/http-transport';
import {groupAPIPath,groupPagePath} from '@qgroup/domain/group-navigation';
import {createWebHttpClient} from './http';
import {resolveApiRequest} from './http-path';
import {groupDraftKey} from './group-draft-key';

export interface GroupClientOptions {
  groupId:string;
  account?:Pick<HttpContext,'scope'|'csrf'|'receiptScope'>;
  authorityScope?:string;
  fetch?:typeof fetch;
  assertCurrent?:()=>void;
}

/** A page owns its destination for its entire lifetime. Navigation can retire
 * this client, but never retarget a pending request or read a mutable URL. */
export function createGroupClient(options:GroupClientOptions) {
  const id=GroupId.parse(options.groupId);
  if(options.authorityScope!==undefined&&!/^[a-f0-9]{64}$/.test(options.authorityScope))throw new TypeError('Invalid group authority');
  const account=Object.freeze({...options.account});
  const group=Object.freeze({id,scope:options.authorityScope});
  const context:HttpContext=Object.freeze({...account,group});
  const guard=options.assertCurrent,send=options.fetch;
  let active=true;
  const assertCurrent=()=>{
    if(!active)throw new HttpGroupScopeChangedError();
    guard?.();
  };
  const http=createWebHttpClient({fetch:send,context:()=>context,assertCurrent});
  function request(path:string,init?:RequestInit) {
    const resolved=resolveApiRequest(groupAPIPath(id,path).slice('/api/v2'.length),init);
    for(const field of ['scope','csrf','receiptScope'] as const){
      if(resolved.context[field]!==undefined&&resolved.context[field]!==context[field])throw new HttpScopeChangedError();
    }
    if(resolved.context.group&&resolved.context.group.scope!==group.scope)throw new HttpGroupScopeChangedError();
    // This is the same runtime-validated path boundary as api.ts. Avoid
    // distributing a mapped union across all 424 operation input types.
    const input:Record<string,unknown>={...(resolved.input as object)};
    if('requestId' in input)input.requestScope=context.receiptScope??context.scope;
    if(group.scope!==undefined)input.groupScope=group.scope;
    return {key:resolved.key,input:input as typeof resolved.input};
  }
  return {
    id,accountScope:account.scope,authorityScope:group.scope,
    http,
    async api<T>(path:string,schema:z.ZodType<T>,init?:RequestInit):Promise<T> {
      const resolved=request(path,init);
      return http.request(resolved.key,resolved.input,schema);
    },
    async apiRaw(path:string,init?:RequestInit):Promise<Response> {
      const resolved=request(path,init);
      return http.requestRaw(resolved.key,resolved.input);
    },
    pagePath:(path='/')=>groupPagePath(id,path),
    queryKey:(...parts:readonly unknown[])=>['group',account.scope??'anonymous',id,...parts] as const,
    draftKey:(key:string)=>{
      if(!account.scope)throw new HttpScopeChangedError();
      return groupDraftKey(key,account.scope,id);
    },
    /** Token/resource previews may issue a different authority for this same
     * group. The caller captures it explicitly; retirement applies to both. */
    withAuthority:(scope:string)=>createGroupClient({groupId:id,account,authorityScope:scope,fetch:send,assertCurrent}),
    close:()=>{active=false;},
  };
}
export type GroupClient=ReturnType<typeof createGroupClient>;
