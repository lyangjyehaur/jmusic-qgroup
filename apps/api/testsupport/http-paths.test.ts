import { afterEach, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync,readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import * as pathContracts from '@qgroup/contracts/http-paths';
import { openDatabase } from '@qgroup/database';
import { createHttpClient, HttpOperations } from '@qgroup/contracts/http';
import { checkHttpOperations, readHttpOperationSources, sharedSchemaCatalog } from '../../../tools/rebuild/build-http-contracts';
import { assertHttpOpenAPI, httpOpenAPI } from '../../../tools/rebuild/http-openapi';
import { createApp } from '../src/app';
import { hash } from '../src/security';
import { fixture } from './fixture';

const root=fileURLToPath(new URL('../../..',import.meta.url));
const cleanups:(()=>void|Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanups.splice(0).reverse())await close();});
function inventory(source:string,file='routes.ts'){
 const directory=mkdtempSync(join(tmpdir(),'qgroup-path-source-'));cleanups.push(()=>rmSync(directory,{recursive:true,force:true}));
 mkdirSync(join(directory,'apps/api/src'),{recursive:true});writeFileSync(join(directory,'apps/api/src',file),source);
 return readHttpOperationSources(directory);
}
it('binds every parameterized operation and decoded path value to its actual shared validators',async()=>{
 const rows=checkHttpOperations(root),catalog=sharedSchemaCatalog(),spec=httpOpenAPI(rows,catalog);
 expect(rows.filter(row=>row.params.length).map(row=>row.id).sort()).toEqual(Object.entries(HttpOperations).filter(([,row])=>row.params.length).map(([id])=>id).sort());
 for(const row of rows){
  const names=[...row.path.matchAll(/:([^/]+)/g)].map(match=>match[1]!);
  const contract=HttpOperations[row.id as keyof typeof HttpOperations],fields=new Map<string,z.ZodType>();
  for(const schema of contract.params)for(const [name,field] of Object.entries(schema.shape))fields.set(name,field);
  for(const name of names)expect(fields.has(name),row.id+':'+name).toBe(true);
  // The shared entity helper also accepts an optional delivery ID on its list route.
  for(const [name,field] of fields)if(!names.includes(name))expect(field.isOptional(),row.id+':'+name).toBe(true);
 }
 const boundSchemas=new Set<z.ZodType>();
 for(const operation of Object.values(HttpOperations))for(const schema of operation.params)boundSchemas.add(schema);
 expect([...new Set(rows.flatMap(row=>row.params))].sort()).toEqual(Object.entries(pathContracts).filter(([,schema])=>boundSchemas.has(schema)).map(([name])=>name).sort());
 expect(spec['x-qgroup-path-validation-bound']).toBe(true);expect(spec['x-qgroup-permission-bindings-complete']).toBe(false);
 expect(Object.values(HttpOperations).every(row=>Object.isFrozen(row.params))).toBe(true);
 await expect(assertHttpOpenAPI(spec)).resolves.toBeUndefined();
 const version=catalog.schemas.PaymentHistoryPath as {properties:{version:Record<string,unknown>}};
 expect(version.properties.version).toMatchObject({type:'string','x-qgroup-number-coercion':'Number','x-qgroup-parsed-schema':{type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER}});
});
it('keeps every validator reached through lexical helpers and generated history routes',()=>{
 const rows=inventory(`import { ActivityPath,PaymentHistoryPath } from '@qgroup/contracts/http-paths';
 function register(app){
  function access(request){return ActivityPath.parse(request.params).id;}
  for(const prefix of ['/api/v2/activities/:id','/api/events/:id'])app.get(prefix+'/settlement/history/:version/payment-code',request=>{access(request);return PaymentHistoryPath.parse(request.params);});
 }`);
 expect(rows).toHaveLength(1);expect(rows[0]!.params).toEqual(['ActivityPath','PaymentHistoryPath']);
});
it.each(['raw path read','inline path schema','missing validator','missing field','unattached helper','non-object schema'])('rejects %s instead of emitting a permissive path contract',mode=>{
 let source="import { ActivityPath,PaymentLibraryPath } from '@qgroup/contracts/http-paths';import { PaymentCodeId } from '@qgroup/contracts';";
 if(mode==='raw path read')source+="app.get('/api/v2/activities/:id',request=>request.params);";
 if(mode==='inline path schema')source+="app.get('/api/v2/activities/:id',request=>z.object({id:z.string()}).parse(request.params));";
 if(mode==='missing validator')source+="app.get('/api/v2/activities/:id',()=>({}));";
 if(mode==='missing field')source+="app.get('/api/v2/activities/:id',request=>PaymentLibraryPath.parse(request.params));";
 if(mode==='unattached helper')source+="app.get('/api/v2/session',()=>({}));function unused(request){return ActivityPath.parse(request.params);}";
 if(mode==='non-object schema')source+="app.get('/api/v2/activities/:id',request=>PaymentCodeId.parse(request.params));";
 expect(()=>inventory(source)).toThrow(Error);
});
it('validates Number coercion while preserving accepted version strings and delivery IDs in the encoded URL',async()=>{
 const urls:string[]=[],client=createHttpClient({fetch:async url=>{urls.push(String(url));return new Response('{}');}});
 for(const version of [' 1e0 ','0x1','+01','9007199254740991'])await client.requestRaw('GET /api/v2/activities/:id/settlement/history/:version',{params:{id:'合成/a?b',version}});
 await client.requestRaw('GET /api/v2/admin/bot/deliveries/:deliveryId',{params:{deliveryId:'9223372036854775807'}});
 expect(urls).toEqual(['%201e0%20','0x1','%2B01','9007199254740991'].map(v=>'/api/v2/activities/%E5%90%88%E6%88%90%2Fa%3Fb/settlement/history/'+v).concat('/api/v2/admin/bot/deliveries/9223372036854775807'));
});
it('retains resource IDs and their constraints when a query gate and handler bind overlapping path validators',async()=>{
 const groupId='g_'+'a'.repeat(32),memberId='b'.repeat(64),shoutId='c'.repeat(32),urls:string[]=[];
 const client=createHttpClient({fetch:async url=>{urls.push(String(url));return new Response('{}');}});
 await client.requestRaw('GET /api/v2/groups/:groupId/activities/participation/members/:id',{params:{groupId,id:memberId}});
 await client.requestRaw('GET /api/v2/groups/:groupId/music/shouts/:id',{params:{groupId,id:shoutId}});
 expect(urls).toEqual(['/api/v2/groups/'+groupId+'/activities/participation/members/'+memberId,'/api/v2/groups/'+groupId+'/music/shouts/'+shoutId]);
 await expect(client.requestRaw('GET /api/v2/groups/:groupId/music/shouts/:id',{params:{groupId,id:'z'.repeat(129)}})).rejects.toBeInstanceOf(z.ZodError);
 await expect(client.requestRaw('GET /api/v2/groups/:groupId/activities/participation/members/:id',{params:{groupId,id:'x'.repeat(81)}})).rejects.toBeInstanceOf(z.ZodError);
 expect(urls).toHaveLength(2);
});
it.each(['zero version','fractional version','overflow version','overflow delivery','malformed token','malformed profile','overlong identifier'])('rejects %s before transport',async mode=>{
 let calls=0;const client=createHttpClient({fetch:async()=>{calls++;return new Response('{}');}});
 let key:keyof typeof HttpOperations='GET /api/v2/activities/:id/settlement/history/:version',params:Record<string,string>={id:'listen',version:'0'};
 if(mode==='fractional version')params.version='1.5';
 if(mode==='overflow version')params.version='9007199254740992';
 if(mode==='overflow delivery'){key='GET /api/v2/admin/bot/deliveries/:deliveryId';params={deliveryId:'9223372036854775808'};}
 if(mode==='malformed token'){key='GET /api/v2/activities/:id/access/:token';params={id:'listen',token:'x'.repeat(31)};}
 if(mode==='malformed profile'){key='GET /api/v2/music/profiles/:id';params={id:'m_'+'x'.repeat(24)};}
 if(mode==='overlong identifier'){key='GET /api/v2/activities/:id';params={id:'x'.repeat(81)};}
 await expect(client.requestRaw(key,{params} as never)).rejects.toBeInstanceOf(z.ZodError);expect(calls).toBe(0);
});
it('preserves server validation, administrator priority and exact string lookup for delivery IDs',async()=>{
 const db=openDatabase(':memory:');fixture(db);const origin='https://path.example',key='synthetic-path-rescue-'+ 'x'.repeat(32);
 const app=createApp({db,origin,musicTrendSampling:false,pairedBackupScheduling:false,adminCredentialHash:()=>hash(key)});
 cleanups.push(async()=>{await app.close();db.close();});await app.ready();
 const unauthorized=await app.inject({url:'/api/v2/admin/bot/deliveries/not-a-number'});expect(unauthorized.statusCode).toBe(401);
 const session=await app.inject({url:'/api/v2/session'}),viewer=session.json();
 let cookie=String(session.headers['set-cookie']).split(';')[0]!;
 const headers={cookie,origin,'x-account-scope':viewer.scope,'x-csrf-token':viewer.csrf};
 const login=await app.inject({method:'POST',url:'/api/v2/admin/login',headers,payload:{key,confirm:true}});expect(login.statusCode).toBe(200);
 cookie+='; '+String(login.headers['set-cookie']).split(';')[0];headers.cookie=cookie;
 const invalid=await app.inject({url:'/api/v2/admin/bot/deliveries/9223372036854775808',headers});expect(invalid.statusCode).toBe(400);expect(invalid.json().code).toBe('INVALID_INPUT');
 const missing=await app.inject({url:'/api/v2/admin/bot/deliveries/9223372036854775807',headers});expect(missing.statusCode).toBe(404);expect(missing.json().code).toBe('BOT_DELIVERY_NOT_FOUND');
 for(const version of ['0','1.5','9007199254740992']){
  const invalid=await app.inject({url:'/api/v2/activities/listen/rooms/history/'+version});expect(invalid.statusCode).toBe(400);expect(invalid.json().code).toBe('INVALID_INPUT');
 }
 expect((await app.inject({url:'/api/v2/activities/listen/rooms/history/0x1'})).json().code).toBe('ROOM_PLAN_NOT_FOUND');
});

it('binds generated reset routes only to their own group path while preserving the profile validator for deletion',()=>{
 const rows=inventory(`import {GroupPath,GroupMusicProfilePath} from '@qgroup/contracts/http-paths';
 for(const reset of [false,true]){const path=reset?'/api/v2/groups/:groupId/admin/music-reset':'/api/v2/groups/:groupId/admin/music/:id/erase';
 app.get(path,request=>{GroupPath.parse(request.params);return reset?null:GroupMusicProfilePath.parse(request.params);});}`);
 expect(rows.find(row=>row.path.endsWith('music-reset'))!.params).toEqual(['GroupPath']);
 expect(rows.find(row=>row.path.endsWith('/erase'))!.params).toEqual(['GroupMusicProfilePath','GroupPath']);
});

function originalInjectionInventory(transform:(source:string)=>string){
 const directory=mkdtempSync(join(tmpdir(),'qgroup-original-path-source-'));cleanups.push(()=>rmSync(directory,{recursive:true,force:true}));
 mkdirSync(join(directory,'apps/api/src'),{recursive:true});
 writeFileSync(join(directory,'apps/api/src/group-original-http.ts'),transform(readFileSync(join(root,'apps/api/src/group-original-http.ts'),'utf8')));
 writeFileSync(join(directory,'apps/api/src/routes.ts'),"app.get('/api/v2/health',()=>({ok:true,project:'qgroup-unified-rebuild',schema:20}));");
 return readHttpOperationSources(directory);
}
it('audits original path injection while retaining normal handler path bindings',()=>{
 expect(originalInjectionInventory(source=>source).map(row=>row.id)).toEqual(['GET /api/v2/health']);
});
it('keeps both audited delivery registrars under the same original wire contracts',()=>{
 const rows=readHttpOperationSources(root).filter(row=>row.originalSourceVariants?.some(source=>source.file==='apps/api/src/group-original-bot-deliveries.ts'));
 expect(rows).toHaveLength(9);
 expect(rows.every(row=>row.file==='apps/api/src/bot-deliveries.ts')).toBe(true);
 expect(rows.filter(row=>row.method==='POST').map(row=>row.body)).toEqual(['RetryBotDelivery','RetryBotDelivery']);
});
it.each([
 ['caller source',"originalGroupSource(db)","originalGroupSource(request.headers)"],
 ['missing guard',"if(!source)return;",""],
 ['untrusted binder',"'./group-original-request'","'./other-request'"],
 ['wrong database',"bindOriginalGroupRequest(request,db,source.groupId)","bindOriginalGroupRequest(request,otherDB,source.groupId)"],
 ['wrong verified database',"isOriginalGroupRequest(db,request,source.groupId)","isOriginalGroupRequest(otherDB,request,source.groupId)"],
 ['wrong verified request',"isOriginalGroupRequest(db,request,source.groupId)","isOriginalGroupRequest(db,otherRequest,source.groupId)"],
 ['caller verified group',"isOriginalGroupRequest(db,request,source.groupId)","isOriginalGroupRequest(db,request,request.headers['x-group-id'])"],
 ['inverted verified binding',"if(!isOriginalGroupRequest(db,request,source.groupId))","if(isOriginalGroupRequest(db,request,source.groupId))"],
 ['missing binding',"bindOriginalGroupRequest(request,db,source.groupId);",""],
 ['caller group',"groupId:source.groupId","groupId:request.headers['x-group-id']"],
 ['changed resource',"groupId:source.groupId","groupId:source.groupId,id:'other'"],
 ['dropped path',"...(request.params as Record<string,unknown>),", ""],
 ['extra path use',"bindOriginalGroupRequest(request,db,source.groupId);","bindOriginalGroupRequest(request,db,source.groupId);request.params.id='other';"],
 ['unbound query',"bindOriginalGroupRequest(request,db,source.groupId);","bindOriginalGroupRequest(request,db,source.groupId);request.query;"],
 ['shadowed source',"bindOriginalGroupRequest(request,db,source.groupId);","const source=other;bindOriginalGroupRequest(request,db,source.groupId);"],
])('rejects original path injection with %s',(_mode,original,replacement)=>{
 expect(()=>originalInjectionInventory(source=>{expect(source).toContain(original);return source.replace(original,replacement);})).toThrow(Error);
});

it.each(['same-wire','changed-body','unrelated-file','third-declaration'])('audits retained original admin music declarations: %s',mode=>{
 const directory=mkdtempSync(join(tmpdir(),'qgroup-original-admin-contracts-'));cleanups.push(()=>rmSync(directory,{recursive:true,force:true}));
 const source=join(directory,'apps/api/src');mkdirSync(source,{recursive:true});
 const declaration=(body:string)=>`import {SaveMusicLink,PreviewMusicLink} from '@qgroup/contracts';import {MusicProfilePath} from '@qgroup/contracts/http-paths';app.post('/api/v2/admin/music/:id/link',request=>{MusicProfilePath.parse(request.params);return ${body}.parse(request.body);});`;
 writeFileSync(join(source,'admin-music.ts'),declaration('SaveMusicLink'));
 writeFileSync(join(source,mode==='unrelated-file'?'another-admin.ts':'group-original-admin-music.ts'),declaration(mode==='changed-body'?'PreviewMusicLink':'SaveMusicLink'));
 if(mode==='third-declaration')writeFileSync(join(source,'extra-admin.ts'),declaration('SaveMusicLink'));
 if(mode!=='same-wire'){expect(()=>readHttpOperationSources(directory)).toThrow(/Duplicate/);return;}
 const rows=readHttpOperationSources(directory);expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({id:'POST /api/v2/admin/music/:id/link',file:'apps/api/src/admin-music.ts',body:'SaveMusicLink',params:['MusicProfilePath'],originalSourceVariants:[{file:'apps/api/src/group-original-admin-music.ts',line:1}]});
});

it('audits only canonical safety-hook parameters and rejects new raw path reads',()=>{
 const safety=readFileSync(join(root,'apps/api/src/wechat-content-safety.ts'),'utf8'),version="\napp.get('/api/v2/version',()=>({}));";
 expect(inventory(safety+version,'wechat-content-safety.ts')).toHaveLength(1);
 expect(()=>inventory(safety.replace("encodeURIComponent(params[key]??'')","params[key]??''")+version,'wechat-content-safety.ts')).toThrow(/outside the audited/);
 expect(()=>inventory(safety+"\nfunction extra(request){return request.params;}"+version,'wechat-content-safety.ts')).toThrow(/outside the audited/);
 expect(()=>inventory(safety.replace('const routePath=request.routeOptions.url','const routePath=request.url')+version,'wechat-content-safety.ts')).toThrow(/outside the audited/);
});
