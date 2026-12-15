import type {z} from 'zod';
import type {HttpInput,HttpJsonKey,HttpResult} from '@qgroup/contracts/http';
import {HttpGroupScopeChangedError,HttpScopeChangedError} from '@qgroup/contracts/http-transport';
import {GroupSession,type Viewer} from '@qgroup/contracts';
import {HttpRoutes,loadHttpBindings} from './http-bindings/index.generated';
import {createGroupClient} from './group-client';
import {createWebHttpClient} from './http';
import type {GroupPageBootstrap} from './group-page-bootstrap';
import {bindPageViewer,type PageHttp} from './page-binding';
type Key=keyof typeof HttpRoutes;
const accountOperations=new Set<Key>([
 'GET /api/v2/me/legacy-browser/source',
 'DELETE /api/v2/me/payment-codes/:codeId','GET /api/v2/account/privacy','POST /api/v2/account/privacy/erase','POST /api/v2/account/privacy/receipt',
 'GET /api/v2/anime/poster','GET /api/v2/auth/qq/status','POST /api/v2/auth/logout','POST /api/v2/auth/qq/cancel','POST /api/v2/auth/qq/finish',
 'POST /api/v2/device-links/accept','POST /api/v2/device-links/view',
 'GET /api/v2/me/account-history','GET /api/v2/me/accounts','POST /api/v2/me/accounts/switch','GET /api/v2/me/devices','POST /api/v2/me/devices/link','POST /api/v2/me/devices/revoke','POST /api/v2/me/devices/revoke-link',
 'GET /api/v2/me/groups','GET /api/v2/me/platform','GET /api/v2/me/payment-codes','GET /api/v2/me/payment-codes/:codeId/image','POST /api/v2/me/payment-codes',
 'GET /api/v2/me/privacy/consent','GET /api/v2/me/privacy/consent/receipts/:key','POST /api/v2/me/privacy/consent',
 'GET /api/v2/me/songs','GET /api/v2/me/songs/artwork','GET /api/v2/me/songs/search','POST /api/v2/me/songs','POST /api/v2/me/songs/parse',
]);
const aliases:Partial<Record<Key,Key>>={
 'GET /api/v2/activities/draft-results/:requestId':'GET /api/v2/groups/:groupId/activities/operation-results/:requestId',
 'GET /api/v2/activities/lifecycle-results/:requestId':'GET /api/v2/groups/:groupId/activities/operation-results/:requestId',
 'GET /api/v2/activities/management-results/:requestId':'GET /api/v2/groups/:groupId/activities/operation-results/:requestId',
 'GET /api/v2/activities/registration-results/:requestId':'GET /api/v2/groups/:groupId/activities/operation-results/:requestId',
};
export function groupPageOperation(key:Key):Key {
 if(accountOperations.has(key)||HttpRoutes[key].path.startsWith('/api/v2/groups/'))return key;
 const route=HttpRoutes[key],candidate=aliases[key]??route.method+' /api/v2/groups/:groupId'+route.path.slice('/api/v2'.length);
 if(!Object.hasOwn(HttpRoutes,candidate))throw Error('群頁面沒有對應操作：'+key);
 return candidate as Key;
}
/** Existing pages may reuse a named wire contract, but differing group shapes
 * require an explicit page change. Never cast a group admin/privacy preview. */
export async function assertPageContract(source:Key,target:Key){
 const [oldBindings,newBindings]=await Promise.all([loadHttpBindings(source),loadHttpBindings(target)]);
 const oldResponse=oldBindings.responses[source],newResponse=newBindings.responses[target];
 if(!oldResponse||!newResponse||oldResponse.kind!==newResponse.kind||oldResponse.status!==newResponse.status||oldResponse.kind==='json'&&(newResponse.kind!=='json'||oldResponse.schemaName!==newResponse.schemaName))throw Error('群頁面須使用明確的群回應契約：'+source);
}
type Session=z.infer<typeof GroupSession>;
type Options={fetch?:typeof fetch;assertCurrent?:()=>void;account:Viewer}&(
 {session:Session;refresh:()=>Promise<{account:Viewer;session:Session}>}|
 {groupId:string;bootstrap:GroupPageBootstrap;refresh:()=>Promise<{account:Viewer;bootstrap:GroupPageBootstrap}>}
);
export function createGroupPageServices(options:Options) {
 const account=Object.freeze({...options.account});
 const bootstrap:GroupPageBootstrap='bootstrap' in options?options.bootstrap:{session:options.session,mode:'member',entryKey:'member',authorityScope:options.session.scope};
 const session=bootstrap.session?GroupSession.parse(bootstrap.session):undefined;
 const groupId='groupId' in options?options.groupId:options.session.group.id;
 if(session&&session.group.id!==groupId)throw new HttpGroupScopeChangedError();
 const client=createGroupClient({groupId,account,authorityScope:bootstrap.authorityScope,fetch:options.fetch,assertCurrent:options.assertCurrent});
 const accountHTTP=createWebHttpClient({fetch:options.fetch,context:()=>({scope:account.scope,csrf:account.csrf}),assertCurrent:()=>{guard();}});
 let active=true;
 const guard=()=>{if(!active)throw new HttpGroupScopeChangedError();options.assertCurrent?.();};
 const retire=()=>{active=false;client.close();};
 const project=(current:Viewer,next:GroupPageBootstrap):Viewer=>{
  if(current.authenticated!==account.authenticated||current.scope!==account.scope||current.csrf!==account.csrf){retire();throw new HttpScopeChangedError();}
  if(next.mode!==bootstrap.mode||next.entryKey!==bootstrap.entryKey||next.authorityScope!==bootstrap.authorityScope||next.session?.group.id!==session?.group.id||next.session?.scope!==session?.scope||next.session?.musicEpoch!==session?.musicEpoch){retire();throw new HttpGroupScopeChangedError();}
  const musicAccess=next.mode==='member'?next.session!.musicAccess:{enabled:false,ready:false,revision:0};
  const viewer=current.authenticated?{...current,groupAccess:next.session?.groupAccess,nickname:next.session?.profile.nickname??current.nickname,administrator:next.mode==='member'&&next.session?.group.role==='admin',musicEpoch:next.session?.musicEpoch??0,musicAccess,nameRegistrationEnabled:next.mode==='member'&&!!next.session?.policy.policy.nameRegistrationAllowed}:{...current,groupAccess:next.session?.groupAccess,musicAccess,nameRegistrationEnabled:false};
  return bindPageViewer(viewer,{client,http,assertCurrent:guard});
 };
 async function run(key:Key,input:object,method:keyof PageHttp,schema?:z.ZodType<unknown>):Promise<unknown>{
  guard();
  // Capture command values before asynchronous contract loading.
  const original=input as Record<string,unknown>;
  const values:Record<string,unknown>={...original,...Object.fromEntries(['body','params','query'].filter(field=>field in original).map(field=>[field,structuredClone(original[field])]))};
  if(key==='GET /api/v2/session'){
   const fresh=await options.refresh();guard();
   const next='bootstrap' in fresh?fresh.bootstrap:{session:fresh.session,mode:'member' as const,entryKey:'member',authorityScope:fresh.session.scope};
   return project(fresh.account,next);
  }
  const target=groupPageOperation(key);await assertPageContract(key,target);guard();
  const grouped=HttpRoutes[target].path.startsWith('/api/v2/groups/');
  if(grouped){const params=(values.params??{}) as Record<string,string>;if(params.groupId&&params.groupId!==client.id)throw new HttpGroupScopeChangedError();values.params={...params,groupId:client.id};if(values.groupScope!==undefined&&values.groupScope!==bootstrap.authorityScope)throw new HttpGroupScopeChangedError();if(bootstrap.authorityScope!==undefined)values.groupScope=bootstrap.authorityScope;}
  const transport=grouped?client.http:accountHTTP;
  const execute=transport[method] as (key:Key,input:Record<string,unknown>,schema?:z.ZodType<unknown>)=>Promise<unknown>;
  const result=await execute(target,values,schema);guard();return result;
 }
 const http:PageHttp={
  requestContract:<K extends HttpJsonKey>(key:K,input:HttpInput<K>)=>run(key,input,'requestContract') as Promise<HttpResult<K>>,
  requestNarrowed:<K extends HttpJsonKey,T extends HttpResult<K>>(key:K,input:HttpInput<K>,schema:z.ZodType<T>)=>run(key,input,'requestNarrowed',schema) as Promise<T>,
  request:<K extends Key,T>(key:K,input:HttpInput<K>,schema:z.ZodType<T>)=>run(key,input,'request',schema) as Promise<T>,
  requestRaw:<K extends Key>(key:K,input:HttpInput<K>)=>run(key,input,'requestRaw') as Promise<Response>,
 };
 return {client,http,viewer:project(account,bootstrap),session,mode:bootstrap.mode,assertCurrent:guard,isActive:()=>active,close:retire};
}
