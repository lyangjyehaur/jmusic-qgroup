import type { z } from 'zod';
import { HttpOperations } from './operations.generated';
import { HttpResponses } from './responses';
import { createBoundHttpClient, type HttpContext } from './transport';
import { ApiFailure, RequestId } from './validation';
export { HttpOperations } from './operations.generated';
export { HttpResponses } from './responses';
export type { HttpJsonKey, HttpResult } from './responses';
export { HttpApiError, HttpProtocolError, HttpScopeChangedError, HttpGroupScopeChangedError } from './transport';
export type { HttpContext } from './transport';

type Operation=typeof HttpOperations[keyof typeof HttpOperations];
type ParamNames<Path extends string>=Path extends `${string}:${infer Rest}`?Rest extends `${infer Name}/${infer Tail}`?Name|ParamNames<`/${Tail}`>:Rest:never;
type Params<D extends Operation>=ParamNames<D['path']> extends never?{params?:never}:{params:Record<ParamNames<D['path']>,string>};
type Body<D extends Operation>=D extends {body:infer S extends z.ZodType}?{body:z.input<S>}:{body?:never};
type QueryValue=string|number|boolean|undefined;
type WireQuery<S extends z.ZodType>={[K in keyof z.input<S>]:unknown extends z.input<S>[K]?QueryValue:z.input<S>[K]};
type Query<D extends Operation>=D extends {query:infer S extends z.ZodType}?{query?:WireQuery<S>}:{query?:Readonly<Record<string,QueryValue>>};
type RequestIdentity={requestId?:never;requestScope?:string}|{requestId:string;requestScope:string};
type GroupScope<D extends Operation> = D['path'] extends `/api/v2/groups/:groupId/${string}`
 ? D['method'] extends 'GET' ? {groupScope?:string} : D['path'] extends '/api/v2/groups/:groupId/privacy/receipt'?{groupScope?:string}:{groupScope:string} : {groupScope?:never};
export type HttpInput<Key extends keyof typeof HttpOperations>=Params<typeof HttpOperations[Key]>&Body<typeof HttpOperations[Key]>&Query<typeof HttpOperations[Key]>&GroupScope<typeof HttpOperations[Key]>&RequestIdentity&{
 signal?:AbortSignal;
 cache?:'no-store';
};

export function createHttpClient(options:{fetch?:typeof fetch;context?:()=>HttpContext}={}){
 return createBoundHttpClient({operations:HttpOperations,responses:HttpResponses,requestId:RequestId,failure:ApiFailure},options);
}
