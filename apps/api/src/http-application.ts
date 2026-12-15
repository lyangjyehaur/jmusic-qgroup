import Fastify, {type FastifyInstance,type FastifyRequest} from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import staticFiles from '@fastify/static';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {z} from 'zod';
import type {DB} from '@qgroup/database';
import {ANALYTICS_HOST,ANALYTICS_ORIGIN,displayLanguage} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {runtimeInfo} from '@qgroup/runtime';
import {clientAddress} from './client-address';
import {redactRequestURL} from './request-log';
import {registerHttpResponseValidation} from './http-responses';
import {apiFailure} from './error-response';
import {withApiError} from './error-display';
import {playlistDiagnosticId} from './playlist-parser';
import {staticCacheControl} from './static-cache';
import {registerFrontendRelease} from './frontend-release';
import {registerOriginalGroupHttp} from './group-original-http';

export interface HttpApplicationOptions {
 db:DB;origin:string;logger?:boolean;staticRoot?:string;frontendRoot?:string;runtimeInfo?:ReturnType<typeof runtimeInfo>;
 originalMusicAccess?:(request:FastifyRequest)=>void;
}
/** Both storage compositions use the same transport, errors and static shell. */
export function createApplicationHost(options:HttpApplicationOptions){
 const origin=new URL(options.origin).origin;
 const app=Fastify({logger:options.logger?{serializers:{req(request){return {method:request.method,url:redactRequestURL(request.url),remoteAddress:clientAddress(request)};}},redact:['req.headers.cookie','req.headers.authorization']}:false,bodyLimit:32768,trustProxy:false,routerOptions:{maxParamLength:256}});
 // Capture handler options before plugin onRoute hooks attach rate limiters.
 registerOriginalGroupHttp(app,options.db,options.originalMusicAccess);
 app.register(cookie);
 const analyticsHosts=origin===ANALYTICS_ORIGIN?[ANALYTICS_HOST]:[];
 app.register(helmet,{contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'",...analyticsHosts],styleSrc:["'self'","'unsafe-inline'"],imgSrc:["'self'",'data:','blob:','https://qlogo.cn','https://*.qlogo.cn','https://*.mzstatic.com','https://lain.bgm.tv'],connectSrc:["'self'",...analyticsHosts],objectSrc:["'none'"],frameAncestors:["'none'"],upgradeInsecureRequests:null}}});
 app.addHook('onRoute',route=>{
  const config=route.config as typeof route.config&{rootPath?:unknown;file?:unknown},methods=Array.isArray(route.method)?route.method:[route.method];
  if(options.staticRoot&&typeof config?.rootPath==='string'&&resolve(config.rootPath)===resolve(options.staticRoot)&&typeof config.file==='string'&&methods.every(method=>method==='GET'||method==='HEAD'))config.rateLimit=false;
 });
 app.register(rateLimit,{max:180,timeWindow:'1 minute',keyGenerator:clientAddress});
 return app;
}
export function registerApplicationRequests(app:FastifyInstance,guard:()=>void){
 registerHttpResponseValidation(app);
 app.addHook('onRequest',async(request,reply)=>{
  if(request.url.startsWith('/api/')||/^\/music\/api(?:[/?]|$)/.test(request.url)||request.url.startsWith('/auth/'))reply.header('Cache-Control','no-store').header('Vary','Cookie');
  guard();
 });
 app.setErrorHandler((error,request,reply)=>{
  const diagnosticId=error instanceof Error?playlistDiagnosticId(error):undefined;
  if(diagnosticId)reply.header('X-Playlist-Diagnostic-Id',diagnosticId);
  if(error instanceof DomainError)return reply.code(error.status).send(apiFailure(error));
  if(error instanceof z.ZodError)return reply.code(400).send(apiFailure(withApiError(new DomainError('INVALID_INPUT','輸入格式不符，請檢查欄位與確認項目'))));
  if(error instanceof Error&&'statusCode' in error&&typeof error.statusCode==='number'&&error.statusCode<500)return reply.code(error.statusCode).send(apiFailure(withApiError(new DomainError('INVALID_REQUEST',error.statusCode===429?'操作太頻繁，請稍後再試':'請求格式不符'))));
  request.log.error(error);
  return reply.code(500).send(apiFailure(withApiError(new DomainError('INTERNAL_ERROR','暫時無法完成操作，請保留選擇後重試'))));
 });
}
export function registerApplicationHealth(app:FastifyInstance,options:HttpApplicationOptions,schema:number){
 const health=async()=>{try{if(!(options.db.prepare('SELECT 1 AS alive').get() as {alive:number}).alive)throw Error();return {ok:true,project:'qgroup-unified-rebuild',schema};}catch{throw withApiError(new DomainError('HEALTH_UNAVAILABLE','資料庫無法讀取',503));}};
 app.get('/api/v2/health',health);app.get('/api/health',health);
 app.get('/api/v2/version',async()=>options.runtimeInfo??runtimeInfo('web',{}));
}
export async function registerApplicationFrontend(app:FastifyInstance,options:HttpApplicationOptions){
 if(options.frontendRoot){
  if(options.staticRoot||!options.runtimeInfo?.commit)throw Error('Independent frontend requires one root and a versioned API');
  await registerFrontendRelease(app,options.frontendRoot,options.runtimeInfo.commit);
 }else if(options.staticRoot){
  const shell=readFileSync(join(options.staticRoot,'index.html'),'utf8');
  const sendShell=(request:import('fastify').FastifyRequest,reply:import('fastify').FastifyReply)=>{
   const language=displayLanguage(request.headers['accept-language']);
   return reply.header('Content-Language',language).header('Vary','Accept-Language').header('Cache-Control','no-store').type('text/html').send(shell.replace(/<html lang="[^"]*"/,`<html lang="${language}"`));
  };
  app.get('/',sendShell);app.get('/index.html',sendShell);
  app.register(staticFiles,{root:options.staticRoot,wildcard:false,preCompressed:true,cacheControl:false,etag:true,dotfiles:'deny',globIgnore:['index.html','**/*.br','**/*.gz','**/*.deflate'],setHeaders(response,path){response.header('Cache-Control',staticCacheControl(options.staticRoot!,path));}});
  app.setNotFoundHandler((request,reply)=>{
   if(!['GET','HEAD'].includes(request.method)||request.url.startsWith('/api/')||/^\/music\/api(?:[/?]|$)/.test(request.url)||(request.url.split('?')[0]!.includes('.')&&!['/music/index.html','/music/admin.html','/privacy.html','/music/privacy.html','/contact.html','/guide.html'].includes(request.url.split('?')[0]!)))return reply.code(404).send({code:'NOT_FOUND',message:'找不到此入口'});
   return sendShell(request,reply);
  });
 }
}
