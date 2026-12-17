import {randomBytes} from 'node:crypto';
import type {FastifyRequest} from 'fastify';
import {requirePublicAppearanceGroup,withGroupTransaction,wallpaperDigest,type DB} from '@qgroup/database';
import {Appearance,AppearanceResult,AppearanceCommand,SiteTitle} from '@qgroup/contracts';
import {DomainError,musicText} from '@qgroup/domain';
import type {z} from 'zod';
import {hash} from './security';
import {withApiError} from './error-display';
import {validateWallpaperAsset} from './appearance';
import type {AdminSecurity} from './admin-security';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';

const missing=()=>withApiError(new DomainError('WALLPAPER_NOT_FOUND','壁紙不存在或已刪除',404));
const imageURL=(id:string)=>'/api/v2/appearance/walls/'+id+'/image';
/** Original manifests hash exactly the original columns and return original URLs.
 * The extra group column is never serialized or included in the old revision. */
export function originalAppearance(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,publicOnly=false){
 const groupId=originalAdministrationGroup(db,binding,request);
 const read=()=>{
  const site=db.prepare("SELECT payload_json FROM music_documents WHERE group_id=? AND kind='site_appearance' AND position=0").get(groupId) as {payload_json:string}|undefined;
  const siteTitle=site?SiteTitle.parse(JSON.parse(site.payload_json).title):'群聚';
  const config=db.prepare('SELECT rotate_seconds,revision FROM wallpaper_config WHERE group_id=? AND id=1').get(groupId) as {rotate_seconds:number;revision:number};
  const rows=db.prepare('SELECT i.id,i.source,i.name,i.enabled,i.position,i.digest,a.size FROM wallpaper_items i LEFT JOIN wallpaper_assets a ON a.digest=i.digest WHERE i.group_id=? ORDER BY i.position').all(groupId) as {id:string;source:string;name:string;enabled:number;position:number;digest:string|null;size:number|null}[];
  return Appearance.parse({revision:hash(JSON.stringify([config,rows,siteTitle])),siteTitle,rotateSeconds:config.rotate_seconds,items:rows.filter(row=>!publicOnly||row.enabled&&row.digest).map(row=>({id:row.id,name:row.name,enabled:!!row.enabled,url:imageURL(row.id),digestURL:row.digest?imageURL(row.id)+'/'+row.digest:undefined,size:row.size??0,missing:!row.digest}))});
 };
 return publicOnly?withGroupTransaction(db,requirePublicAppearanceGroup(db,groupId),read):read();
}
/** The original image URL was public even when the reference was disabled.
 * Only the immutable original group can supply its current reference. */
export function originalWallpaperAsset(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,id:string,digest?:string){
 const groupId=originalAdministrationGroup(db,binding,request);
 return withGroupTransaction(db,requirePublicAppearanceGroup(db,groupId),()=>{
  const asset=db.prepare('SELECT a.mime,a.data,a.digest FROM wallpaper_items i JOIN wallpaper_assets a ON a.digest=i.digest WHERE i.group_id=? AND i.id=?').get(groupId,id) as {mime:string;data:Buffer;digest:string}|undefined;
  if(!asset||digest&&asset.digest!==digest)throw missing();return validateWallpaperAsset(asset);
 });
}
export function originalWallpaperFile(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,file:string){
 const groupId=originalAdministrationGroup(db,binding,request);
 const row=db.prepare('SELECT id FROM wallpaper_items WHERE group_id=? AND source=?').get(groupId,'/walls/'+file) as {id:string}|undefined;
 if(!row)throw missing();return originalWallpaperAsset(db,binding,request,row.id);
}
/** Called after both original administrator checks and preservation, inside the
 * original immediate transaction. Rescue credentials keep their original actor. */
export function saveOriginalAppearance(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,input:z.infer<typeof AppearanceCommand>,before:z.infer<typeof Appearance>,raw:Buffer|null,access:ReturnType<AdminSecurity['authority']>,now:()=>Date){
 const groupId=originalAdministrationGroup(db,binding,request);let id='';
 if(input.command==='upload'){
  if(!raw)throw Error('Validated original wallpaper bytes required');
  const name=musicText(input.name)||'壁紙';if(Array.from(name).length>40||/[\x00-\x1f\x7f]/.test(name))throw withApiError(new DomainError('WALLPAPER_NAME','壁紙名稱最多 40 字，不可包含控制字元'));
  id='w_'+randomBytes(16).toString('hex');const digest=wallpaperDigest(raw);
  // Retain the original INSERT OR IGNORE behavior; existing bytes are not rewritten.
  db.prepare('INSERT OR IGNORE INTO wallpaper_assets VALUES(?,?,?,?)').run(digest,input.mime,raw,raw.length);
  const position=(db.prepare('SELECT COALESCE(max(position),-1)+1 n FROM wallpaper_items WHERE group_id=?').get(groupId) as {n:number}).n;
  db.prepare('INSERT INTO wallpaper_items(group_id,id,source,name,enabled,position,digest) VALUES(?,?,?,?,1,?,?)').run(groupId,id,'/walls/'+id+'.'+(input.mime==='image/png'?'png':input.mime==='image/jpeg'?'jpg':'webp'),name,position,digest);
 }else if(input.command==='site')db.prepare("INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,'site_appearance',0,?) ON CONFLICT(group_id,kind,position) DO UPDATE SET payload_json=excluded.payload_json").run(groupId,JSON.stringify({title:input.siteTitle}));
 else if(input.command==='config')db.prepare('UPDATE wallpaper_config SET rotate_seconds=? WHERE group_id=? AND id=1').run(input.rotateSeconds,groupId);
 else{
  id=input.id;const item=db.prepare('SELECT position,digest FROM wallpaper_items WHERE group_id=? AND id=?').get(groupId,id) as {position:number;digest:string|null}|undefined;if(!item)throw missing();
  if(input.command==='toggle')db.prepare('UPDATE wallpaper_items SET enabled=? WHERE group_id=? AND id=?').run(input.enabled?1:0,groupId,id);
  if(input.command==='delete'){
   db.prepare('DELETE FROM wallpaper_items WHERE group_id=? AND id=?').run(groupId,id);
   db.prepare('DELETE FROM wallpaper_assets WHERE digest=? AND NOT EXISTS(SELECT 1 FROM wallpaper_items WHERE digest=?)').run(item.digest,item.digest);
  }
  if(input.command==='move'){
   const index=before.items.findIndex(row=>row.id===id),other=before.items[index+input.direction];
   if(other){const position=(db.prepare('SELECT position FROM wallpaper_items WHERE group_id=? AND id=?').get(groupId,other.id) as {position:number}).position;
    db.prepare('UPDATE wallpaper_items SET position=-1 WHERE group_id=? AND id=?').run(groupId,id);db.prepare('UPDATE wallpaper_items SET position=? WHERE group_id=? AND id=?').run(item.position,groupId,other.id);db.prepare('UPDATE wallpaper_items SET position=? WHERE group_id=? AND id=?').run(position,groupId,id);
   }
  }
 }
 db.prepare('UPDATE wallpaper_config SET revision=revision+1,initialized=1 WHERE group_id=? AND id=1').run(groupId);
 db.prepare('INSERT INTO appearance_actions(group_id,actor_id,actor_ref,command,item_id,created_at) VALUES(?,?,?,?,?,?)').run(groupId,access.userId,access.actorRef,input.command,id,now().toISOString());
 return AppearanceResult.parse({id,command:input.command,revision:originalAppearance(db,binding,request).revision});
}
