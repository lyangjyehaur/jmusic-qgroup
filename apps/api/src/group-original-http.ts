import type {FastifyInstance,FastifyRequest,HTTPMethods} from 'fastify';
import {HttpOperations,HttpResponses} from '@qgroup/contracts/http';
import type {DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {EmptyHttpQuery} from '@qgroup/contracts';
import {OriginalHttpOptions} from './group-original-http-options.generated';
import {originalGroupSource} from './group-original-source';
import {bindOriginalGroupRequest,isOriginalGroupRequest} from './group-original-request';
import {musicProtectedAPI} from './music-access';

type Key=keyof typeof HttpOperations;
// These handlers explicitly retain the original ignored-query behavior. Other
// null/Empty pairs still need their own response and operation preservation.
const originalIgnoredQuery=new Set<Key>([
 'GET /api/v2/anime','GET /api/v2/anime/:id',
 'GET /api/v2/me/anime','GET /api/v2/anime/matches',
]);
function sameProtocol(original:Key,scoped:Key){
 const a=HttpOperations[original],b=HttpOperations[scoped];
 const body=(value:typeof a)=>'body' in value?value.body:undefined;
 const query=a.query===b.query||originalIgnoredQuery.has(original)&&a.query===null&&b.query===EmptyHttpQuery;
 if(body(a)!==body(b)||!query)return false;
 const x=HttpResponses[original],y=HttpResponses[scoped];
 if(x.kind!==y.kind||x.status!==y.status)return false;
 if(x.kind==='json')return y.kind==='json'&&x.schemaName===y.schemaName;
 if(x.kind==='download')return y.kind==='download'&&x.schemaName===y.schemaName&&x.disposition===y.disposition&&JSON.stringify(x.mediaTypes)===JSON.stringify(y.mediaTypes);
 return y.kind==='image'&&JSON.stringify(x.mediaTypes)===JSON.stringify(y.mediaTypes);
}
/** Reuse the scoped handler once, with the original wire options and no redirect. */
export function registerOriginalGroupHttp(app:FastifyInstance,db:DB,musicGate?:(request:FastifyRequest)=>void){
 const source=originalGroupSource(db);if(!source)return;
 app.addHook('onRoute',function(options){
  const prefix='/api/v2/groups/:groupId';
  if(!options.url.startsWith(prefix+'/'))return;
  const nativeUrl='/api/v2'+options.url.slice(prefix.length);
  for(const method of Array.isArray(options.method)?options.method:[options.method]){
   if(!['GET','POST','PUT','PATCH','DELETE'].includes(method))continue;
   const original=method+' '+nativeUrl,scoped=method+' '+options.url;
   if(!Object.hasOwn(OriginalHttpOptions,original)||!Object.hasOwn(HttpOperations,original)||!Object.hasOwn(HttpOperations,scoped))continue;
   if(!sameProtocol(original as Key,scoped as Key))continue;
   const image=HttpResponses[original as Key].kind==='image'&&/^\/api\/v2\/activities\/:id\/(?:payment-code|settlement\/history\/:version\/(?:payment-code|payment-codes\/:kind|receipts\/:itemId))$/.test(nativeUrl);
   const urls=image?[nativeUrl,'/api/events/:id'+nativeUrl.slice('/api/v2/activities/:id'.length)]:[nativeUrl];
   for(const url of urls){
    if(this.hasRoute({method:method as HTTPMethods,url}))continue;
   const wire=OriginalHttpOptions[original]!,config={...options.config} as Record<string,unknown>;
   delete config.rateLimit;if(wire.rateLimit)config.rateLimit={...wire.rateLimit};
   if(url.startsWith('/api/events/'))delete config.groupMusicAccess;
   const hooks=options.onRequest===undefined?[]:Array.isArray(options.onRequest)?options.onRequest:[options.onRequest];
   const checks=options.preHandler===undefined?[]:Array.isArray(options.preHandler)?options.preHandler:[options.preHandler];
   // The native music gate checks the current account scope before a scoped
   // handler can choose a public context. Preserve that order only for aliases.
   const preHandler=musicGate&&musicProtectedAPI(url)
    ? [async(request:FastifyRequest)=>musicGate(request),...checks]:options.preHandler;
   // The alias has no group prefix, so it cannot re-enter this registration.
   // Plugin hooks may append to arrays; keep the two route definitions separate.
   const arrays=Object.fromEntries(Object.entries(options).filter(([,value])=>Array.isArray(value)).map(([key,value])=>[key,[...value as unknown[]]]));
   // Native finance constructors did not carry display metadata. The explicit
   // group handler retains its audited display fields; only this alias projects
   // the original financial failure protocol.
   const handler:typeof options.handler=/^\/api\/v2\/activities\/:id\/finance(?:\/|$)/.test(url)?async function(request,reply){
    try{return await options.handler.call(this,request,reply);}
    catch(error){if(error instanceof DomainError&&error.code==='FINANCE_OPERATION')throw new DomainError(error.code,error.message,error.status);throw error;}
   }:image?async function(request,reply){
    try{return await options.handler.call(this,request,reply);}
    catch(error){if(error instanceof DomainError&&error.code==='PAYMENT_CODE')throw new DomainError(error.code,error.message,error.status);throw error;}
   }:options.handler;
   this.route({...options,...arrays,method,url,config,preHandler,handler,bodyLimit:wire.bodyLimit,exposeHeadRoute:wire.exposeHeadRoute,
    onRequest:[async(request:FastifyRequest)=>{
     if(!isOriginalGroupRequest(db,request,source.groupId))bindOriginalGroupRequest(request,db,source.groupId);
     request.params={...(request.params as Record<string,unknown>),groupId:source.groupId};
    },...hooks],
   });
   }
  }
 });
}
