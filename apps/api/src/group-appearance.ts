import {randomBytes} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {withGroupTransaction,requireGroupMember,requirePublicAppearanceGroup,wallpaperDigest,type DB,type GroupContext} from '@qgroup/database';
import {GroupAppearance,AppearanceCommand,AppearanceResult,SiteTitle,EmptyHttpQuery} from '@qgroup/contracts';
import {GroupPath,GroupWallpaperPath,GroupWallpaperDigestPath,GroupRequestIdPath} from '@qgroup/contracts/http-paths';
import {DomainError,musicText,groupAPIPath} from '@qgroup/domain';
import {z} from 'zod';
import {hash,type Security} from './security';
import {withApiError} from './error-display';
import {groupMemberRead,groupMemberWrite,groupMutation,requireContextAdmin,requireGroupReady} from './group-security';
import {wallpaperImage,validateWallpaperAsset} from './appearance';

const missing=()=>withApiError(new DomainError('WALLPAPER_NOT_FOUND','壁紙不存在或已刪除',404));
const changed=()=>withApiError(new DomainError('APPEARANCE_CHANGED','外觀設定已有更新，請核對最新版後重新確認',409));
const conflict=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));
const imageURL=(groupId:string,id:string)=>groupAPIPath(groupId,'/appearance/walls/'+id+'/image');
function reader(context:GroupContext){if(!['member','appearance_public'].includes(context.authority))throw missing();}
export function groupAppearance(db:DB,context:GroupContext,publicOnly=true){
 return withGroupTransaction(db,context,()=>{reader(context);if(!publicOnly)requireContextAdmin(context);
  const site=db.prepare("SELECT payload_json FROM music_documents WHERE group_id=? AND kind='site_appearance' AND position=0").get(context.groupId) as {payload_json:string}|undefined,siteTitle=site?SiteTitle.parse(JSON.parse(site.payload_json).title):'群聚';
  const config=db.prepare('SELECT rotate_seconds,revision FROM wallpaper_config WHERE group_id=? AND id=1').get(context.groupId) as {rotate_seconds:number;revision:number};
  const rows=db.prepare('SELECT i.*,a.size FROM wallpaper_items i LEFT JOIN wallpaper_assets a ON a.digest=i.digest WHERE i.group_id=? ORDER BY i.position').all(context.groupId) as {id:string;name:string;source:string;enabled:number;position:number;digest:string|null;size:number|null}[];
  return GroupAppearance.parse({groupId:context.groupId,revision:hash(JSON.stringify([context.groupId,config,rows,siteTitle])),siteTitle,rotateSeconds:config.rotate_seconds,
   items:rows.filter(row=>!publicOnly||row.enabled&&row.digest).map(row=>({id:row.id,name:row.name,enabled:!!row.enabled,url:imageURL(context.groupId,row.id),digestURL:row.digest?imageURL(context.groupId,row.id)+'/'+row.digest:undefined,size:row.size??0,missing:!row.digest}))});
 });
}
export function groupWallpaperAsset(db:DB,context:GroupContext,id:string,digest?:string){
 return withGroupTransaction(db,context,()=>{reader(context);const asset=db.prepare(`SELECT a.mime,a.data,a.digest FROM wallpaper_items i JOIN wallpaper_assets a ON a.digest=i.digest WHERE i.group_id=? AND i.id=? AND (i.enabled=1 OR ?=1)`)
   .get(context.groupId,id,Number(context.authority==='member'&&context.role==='admin')) as {mime:string;data:Buffer;digest:string}|undefined;
  if(!asset||(digest&&digest!==asset.digest))throw missing();return validateWallpaperAsset(asset);
 });
}
export function saveGroupAppearance(db:DB,context:GroupContext,input:z.infer<typeof AppearanceCommand>,time:Date,raw:Buffer|null){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);const before=groupAppearance(db,context,false);if(input.revision!==before.revision)throw changed();let id='';
  if(input.command==='upload'){
   if(!raw)throw Error('Validated wallpaper bytes required');const name=musicText(input.name)||'壁紙';if(Array.from(name).length>40||/[\x00-\x1f\x7f]/.test(name))throw withApiError(new DomainError('WALLPAPER_NAME','壁紙名稱最多 40 字，不可包含控制字元'));
   id='w_'+randomBytes(16).toString('hex');const digest=wallpaperDigest(raw),prior=db.prepare('SELECT mime,data,digest FROM wallpaper_assets WHERE digest=?').get(digest) as {mime:string;data:Buffer;digest:string}|undefined;
   if(prior){validateWallpaperAsset(prior);if(prior.mime!==input.mime||!prior.data.equals(raw))throw withApiError(new DomainError('WALLPAPER_UNAVAILABLE','壁紙暫時無法讀取',503));}
   else db.prepare('INSERT INTO wallpaper_assets VALUES(?,?,?,?)').run(digest,input.mime,raw,raw.length);
   const position=(db.prepare('SELECT COALESCE(max(position),-1)+1 n FROM wallpaper_items WHERE group_id=?').get(context.groupId) as {n:number}).n;
   db.prepare('INSERT INTO wallpaper_items(group_id,id,source,name,enabled,position,digest) VALUES(?,?,?,?,1,?,?)').run(context.groupId,id,'/walls/'+id+'.'+(input.mime==='image/png'?'png':input.mime==='image/jpeg'?'jpg':'webp'),name,position,digest);
  }else if(input.command==='site')db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'site_appearance',0,?) ON CONFLICT(group_id,kind,position) DO UPDATE SET payload_json=excluded.payload_json").run(context.groupId,JSON.stringify({title:input.siteTitle}));
  else if(input.command==='config')db.prepare('UPDATE wallpaper_config SET rotate_seconds=? WHERE group_id=? AND id=1').run(input.rotateSeconds,context.groupId);
  else{
   id=input.id;const item=db.prepare('SELECT position,digest FROM wallpaper_items WHERE group_id=? AND id=?').get(context.groupId,id) as {position:number;digest:string|null}|undefined;if(!item)throw missing();
   if(input.command==='toggle')db.prepare('UPDATE wallpaper_items SET enabled=? WHERE group_id=? AND id=?').run(Number(input.enabled),context.groupId,id);
   if(input.command==='delete'){
    db.prepare('DELETE FROM wallpaper_items WHERE group_id=? AND id=?').run(context.groupId,id);
    // Content-addressed bytes may be shared; collect only an asset with no remaining group reference.
    if(item.digest)db.prepare('DELETE FROM wallpaper_assets WHERE digest=? AND NOT EXISTS(SELECT 1 FROM wallpaper_items WHERE digest=?)').run(item.digest,item.digest);
   }
   if(input.command==='move'){
    const index=before.items.findIndex(row=>row.id===id),other=before.items[index+input.direction];if(other){const position=(db.prepare('SELECT position FROM wallpaper_items WHERE group_id=? AND id=?').get(context.groupId,other.id) as {position:number}).position;
     db.prepare('UPDATE wallpaper_items SET position=-1 WHERE group_id=? AND id=?').run(context.groupId,id);db.prepare('UPDATE wallpaper_items SET position=? WHERE group_id=? AND id=?').run(item.position,context.groupId,other.id);db.prepare('UPDATE wallpaper_items SET position=? WHERE group_id=? AND id=?').run(position,context.groupId,id);
    }
   }
  }
  db.prepare('UPDATE wallpaper_config SET revision=revision+1,initialized=1 WHERE group_id=? AND id=1').run(context.groupId);
  const actionId=Number(db.prepare('INSERT INTO appearance_actions(group_id,actor_id,actor_ref,command,item_id,created_at) VALUES(?,?,?,?,?,?)').run(context.groupId,context.actorId,'account:'+context.actorId,input.command,id,time.toISOString()).lastInsertRowid);
  return {actionId,result:AppearanceResult.parse({id,command:input.command,revision:groupAppearance(db,context,false).revision})};
 },true);
}
export function readGroupAppearanceResult(db:DB,context:GroupContext,key:string){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);const row=db.prepare(`SELECT a.actor_id,a.actor_ref,a.command,a.item_id,o.result_revision,r.response_json,r.response_status FROM group_appearance_operations o JOIN appearance_actions a ON a.group_id=o.group_id AND a.id=o.action_id JOIN group_request_results r ON r.group_id=o.group_id AND r.user_id=o.user_id AND r.request_key=o.request_key WHERE o.group_id=? AND o.user_id=? AND o.request_key=?`).get(context.groupId,context.actorId,key) as {actor_id:string;actor_ref:string;command:string;item_id:string;result_revision:string;response_json:string;response_status:number}|undefined;
  if(!row)return undefined;const result=AppearanceResult.parse(JSON.parse(row.response_json));if(row.actor_id!==context.actorId||row.actor_ref!=='account:'+context.actorId||row.command!==result.command||row.item_id!==result.id||row.result_revision!==result.revision||row.response_status!==200)throw conflict();return result;
 });
}
export function groupAppearanceContext(db:DB,security:Security,request:FastifyRequest,groupId:string){
 requireGroupReady(db);const device=security.read(request);if(device?.kind==='member'){const user=security.scopedMember(request);try{return requireGroupMember(db,groupId,user.id);}catch(error){if(!(error instanceof DomainError)||error.code!=='GROUP_NOT_FOUND')throw error;}}
 return requirePublicAppearanceGroup(db,groupId);
}
export function registerGroupAppearance(app:FastifyInstance,db:DB,security:Security,now:()=>Date,decode:typeof wallpaperImage=wallpaperImage){
 app.get('/api/v2/groups/:groupId/appearance',{exposeHeadRoute:false},async(request,reply)=>{const {groupId}=GroupPath.parse(request.params);EmptyHttpQuery.parse(request.query);reply.header('Cache-Control','no-store');return groupAppearance(db,groupAppearanceContext(db,security,request,groupId));});
 app.get('/api/v2/groups/:groupId/admin/appearance',{exposeHeadRoute:false},async(request,reply)=>{const {groupId}=GroupPath.parse(request.params);EmptyHttpQuery.parse(request.query);reply.header('Cache-Control','no-store');return groupAppearance(db,groupMemberRead(db,security,request,groupId).context,false);});
 app.post('/api/v2/groups/:groupId/admin/appearance',{bodyLimit:3*1024*1024,config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(request,reply)=>{
  const {groupId}=GroupPath.parse(request.params),input=AppearanceCommand.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']),initial=groupMemberWrite(db,security,request,groupId);requireContextAdmin(initial.context);reply.header('Cache-Control','no-store');
  const mutate=(raw:Buffer|null)=>db.transaction(()=>{let saved:ReturnType<typeof saveGroupAppearance>|undefined;const time=now();const result=groupMutation(db,security,request,reply,groupId,'POST admin/appearance',input,context=>{saved=saveGroupAppearance(db,context,input,time,raw);return saved.result;},time,requireContextAdmin,(context,result)=>{const old=readGroupAppearanceResult(db,context,key);if(!old||JSON.stringify(old)!==JSON.stringify(result))throw conflict();});
   if(saved){const {context}=groupMemberRead(db,security,request,groupId);withGroupTransaction(db,context,()=>db.prepare('INSERT INTO group_appearance_operations VALUES(?,?,?,?,?)').run(groupId,context.actorId,key,saved!.actionId,saved!.result.revision),true);}return result;
  }).immediate();
  if(readGroupAppearanceResult(db,initial.context,key))return mutate(null);
  const before=groupAppearance(db,initial.context,false);if(before.revision!==input.revision)throw changed();
  let raw:Buffer|null=null,failure:unknown;if(input.command==='upload')try{raw=await decode(input.data,input.mime);}catch(error){failure=error;}
  return withGroupTransaction(db,initial.context,()=>{const fresh=groupMemberWrite(db,security,request,groupId);requireContextAdmin(fresh.context);if(fresh.user.scope!==initial.user.scope||fresh.user.tokenHash!==initial.user.tokenHash)throw withApiError(new DomainError('ACCOUNT_CHANGED','帳號已變更',409));if(groupAppearance(db,fresh.context,false).revision!==before.revision)throw changed();if(failure)throw failure;return mutate(raw);},true);
 });
 app.get('/api/v2/groups/:groupId/appearance/operation-results/:requestId',{exposeHeadRoute:false},async(request,reply)=>{const {groupId,requestId}=GroupRequestIdPath.parse(request.params);EmptyHttpQuery.parse(request.query);reply.header('Cache-Control','no-store');const result=readGroupAppearanceResult(db,groupMemberRead(db,security,request,groupId).context,requestId);return result?{state:'completed' as const,result}:{state:'not_found' as const};});
 app.get('/api/v2/groups/:groupId/appearance/walls/:id/image',{exposeHeadRoute:false},async(request,reply)=>{reply.header('Cache-Control','no-store');const {groupId,id}=GroupWallpaperPath.parse(request.params);EmptyHttpQuery.parse(request.query);const asset=groupWallpaperAsset(db,groupAppearanceContext(db,security,request,groupId),id);return reply.type(asset.mime).header('Cache-Control','no-store').header('X-Content-Type-Options','nosniff').send(asset.data);});
 app.get('/api/v2/groups/:groupId/appearance/walls/:id/image/:digest',{exposeHeadRoute:false},async(request,reply)=>{reply.header('Cache-Control','no-store');const {groupId,id,digest}=GroupWallpaperDigestPath.parse(request.params);EmptyHttpQuery.parse(request.query);const asset=groupWallpaperAsset(db,groupAppearanceContext(db,security,request,groupId),id,digest);return reply.type(asset.mime).header('Cache-Control','no-store').header('X-Content-Type-Options','nosniff').send(asset.data);});
}
