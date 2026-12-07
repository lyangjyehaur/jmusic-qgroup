import type { z } from 'zod';
import type { ApiFailure, RequestId } from './validation';
import type { HttpOperations } from './operations.generated';
import type { HttpResponses, HttpJsonKey, HttpResult } from './responses';
import type { HttpInput } from './client';

// Receipt namespaces can differ from the current device/account header scope.
export interface HttpContext {scope?:string;csrf?:string;adminCsrf?:string;adminScope?:string;receiptScope?:string;group?:{id:string;scope?:string}}
export class HttpGroupScopeChangedError extends Error {
 readonly code='GROUP_AUTHORITY_CHANGED';
 constructor(){super('群資格或設定已變更，請核對原操作結果再繼續。');}
}
export class HttpScopeChangedError extends Error {
 readonly code='ACCOUNT_CHANGED';
 constructor(){super('操作身分已變更，請核對原操作結果再繼續。');}
}
export class HttpApiError extends Error {
 readonly name='HttpApiError';
 constructor(readonly status:number,readonly code:string,message:string,readonly messageDisplay?:{hans:string;hant:string},readonly diagnosticId?:string){super(message);}
}
export class HttpProtocolError extends Error {
 readonly name='HttpProtocolError';
 constructor(readonly status:number,readonly reason:'unreadable-json'|'unverified'='unverified',options?:ErrorOptions){super('回應資料尚未核對，請先確認操作結果再重試。',options);}
}
const object=(value:unknown)=>{
 if(value===null||typeof value!=='object'||Array.isArray(value))throw new TypeError('Invalid HTTP request input');
 return value as Record<string,unknown>;
};
function requestPath(path:string,input:Record<string,unknown>,schema:z.ZodType|null,pathSchemas:readonly z.ZodType[]){
 const names=[...path.matchAll(/:([^/]+)/g)].map(match=>match[1]!),params=object(input.params??{});
 if(Object.keys(params).sort().join(',')!==[...names].sort().join(','))throw new TypeError('HTTP route parameters differ');
 // Fetch normalizes whole dot segments, even when the dots are percent-encoded.
 for(const name of names)if(typeof params[name]!=='string'||params[name]===''||params[name]==='.'||params[name]==='..')throw new TypeError('Invalid HTTP route parameter');
 for(const pathSchema of pathSchemas)pathSchema.parse(params);
 const pathname=path.replace(/:([^/]+)/g,(_,name:string)=>encodeURIComponent(params[name] as string)),query=new URLSearchParams();
 for(const [key,value] of Object.entries(object(input.query??{}))){
  if(value===undefined)continue;
  if(!['string','boolean','number'].includes(typeof value)||typeof value==='number'&&!Number.isFinite(value))throw new TypeError('Invalid HTTP query parameter');
  query.set(key,String(value));
 }
 // Validate the actual wire strings. Keep the caller's URL intact: server
 // defaults and transforms (including BigInt cursors) are not URL values.
 schema?.parse(Object.fromEntries(query));
 return pathname+(query.size?'?'+query.toString():'');
}

/** Fixed same-origin routes and shared request-body schemas. The caller keeps
 * durable request IDs and pending outcomes; this transport never retries.
 * Shared queries validate the wire; membership and authorization remain server-authoritative. */
export function createBoundHttpClient(bindings: { operations: Readonly<Partial<typeof HttpOperations>>; responses: Readonly<Partial<typeof HttpResponses>>; requestId:typeof RequestId; failure:typeof ApiFailure }, options:{fetch?:typeof fetch;context?:()=>HttpContext}={}){
 const {operations: HttpOperations, responses: HttpResponses} = bindings;
 const send=options.fetch??globalThis.fetch;
 const checks=new WeakMap<Response,()=>void>();
 async function response<Key extends keyof typeof HttpOperations>(key:Key,input:HttpInput<Key>):Promise<Response>{
  if(!Object.hasOwn(HttpOperations,key))throw new TypeError('Unknown HTTP operation');
  const operation=HttpOperations[key],values=object(input);
  if(!operation)throw new TypeError('Unknown HTTP operation');
  if(Object.keys(values).some(name=>!['params','query','body','requestId','requestScope','groupScope','signal','cache'].includes(name)))throw new TypeError('Unexpected HTTP request option');
  if(values.cache!==undefined&&values.cache!=='no-store')throw new TypeError('Invalid HTTP cache option');
  const url=requestPath(operation.path,values,operation.query,operation.params),headers=new Headers({Accept:'application/json'}),context=options.context?.()??{};
  const groupAuthority=context.group&&{...context.group},accountAuthority=context.scope;
  const groupRoute=operation.params.some(schema=>Object.hasOwn((schema as z.ZodObject).shape,'groupId')) && operation.path.startsWith('/api/v2/groups/');
  if(groupRoute){
   const id=object(values.params).groupId;
   if(groupAuthority && groupAuthority.id!==id)throw new HttpGroupScopeChangedError();
   if(operation.method!=='GET'&&operation.path!=='/api/v2/groups/:groupId/privacy/receipt'||values.groupScope!==undefined){
    if(typeof values.groupScope!=='string'||!/^[a-f0-9]{64}$/.test(values.groupScope)||!groupAuthority||groupAuthority.id!==id||groupAuthority.scope!==values.groupScope)throw new HttpGroupScopeChangedError();
    headers.set('x-group-scope',values.groupScope);
   }
  }else if(values.groupScope!==undefined)throw new TypeError('This operation has no group authority scope');
  if(values.requestId!==undefined||values.requestScope!==undefined){
   if(typeof values.requestScope!=='string'||!values.requestScope||values.requestScope!==(context.receiptScope??context.scope))throw new HttpScopeChangedError();
  }
  if(context.scope!==undefined)headers.set('x-account-scope',context.scope);
  if(context.csrf!==undefined)headers.set('x-csrf-token',context.csrf);
  if(context.adminCsrf!==undefined)headers.set('x-admin-csrf',context.adminCsrf);
  if(context.adminScope!==undefined)headers.set('x-admin-scope',context.adminScope);
  if(values.requestId!==undefined)headers.set('idempotency-key',bindings.requestId.parse(values.requestId));
  let body:string|undefined;
  if('body' in operation){body=JSON.stringify(operation.body.parse(values.body));headers.set('Content-Type','application/json');}
  else if(Object.hasOwn(values,'body'))throw new TypeError('This HTTP operation has no request body');
  const result=await send(url,{method:operation.method,headers,body,signal:input.signal,credentials:'same-origin',redirect:'error',...input.cache?{cache:input.cache}:{}});
  const check=()=>{
   if(groupRoute&&groupAuthority){
    const observed=options.context?.();
    if(observed?.scope!==accountAuthority)throw new HttpScopeChangedError();
    const current=observed?.group;
    if(current?.id!==groupAuthority.id||current.scope!==groupAuthority.scope)throw new HttpGroupScopeChangedError();
   }
  };
  check();checks.set(result,check);
  if(!result.ok){
   let value:unknown;try{value=await result.json();}catch(error){throw new HttpProtocolError(result.status,'unreadable-json',{cause:error});}
   check();const failure=bindings.failure.safeParse(value);if(!failure.success)throw new HttpProtocolError(result.status);
   const diagnostic=result.headers.get('x-playlist-diagnostic-id');
   const diagnosticId=diagnostic&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(diagnostic)?diagnostic:undefined;
   throw new HttpApiError(result.status,failure.data.code,failure.data.message,failure.data.messageDisplay,diagnosticId);
  }
  return result;
 }
 async function structured<Key extends HttpJsonKey>(key:Key,input:HttpInput<Key>):Promise<HttpResult<Key>>{
   const binding=HttpResponses[key];
   if(!binding||binding.kind!=='json')throw new TypeError('This HTTP operation has no structured JSON response');
   const result=await response(key,input);let value:unknown;
   try{value=await result.json();}catch(error){throw new HttpProtocolError(result.status,'unreadable-json',{cause:error});}
   checks.get(result)?.();
   return binding.schema.parse(value) as HttpResult<Key>;
 }
 return {
  requestContract:structured,
  async requestNarrowed<Key extends HttpJsonKey,T extends HttpResult<Key>>(key:Key,input:HttpInput<Key>,schema:z.ZodType<T>):Promise<T>{
   // Additional caller invariants can narrow a bound response, never bypass it.
   return schema.parse(await structured(key,input));
  },
  async request<Key extends keyof typeof HttpOperations,T>(key:Key,input:HttpInput<Key>,schema:z.ZodType<T>):Promise<T>{
   const result=await response(key,input);let value:unknown;
   try{value=await result.json();}catch(error){throw new HttpProtocolError(result.status,'unreadable-json',{cause:error});}
   checks.get(result)?.();
   return schema.parse(value);
  },
  // Assets and attachment downloads keep their response stream; no JSON guess.
  requestRaw:response,
 };
}
