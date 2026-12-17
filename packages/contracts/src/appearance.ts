import { z } from 'zod';
import {GroupId} from './groups';
const id=z.string().regex(/^w_(?:[a-f0-9]{24}|[a-f0-9]{32})$/),revision=z.string().regex(/^[a-f0-9]{64}$/);
export const Wallpaper=z.object({id,name:z.string(),url:z.string().regex(/^\/api\/v2\/appearance\/walls\/w_(?:[a-f0-9]{24}|[a-f0-9]{32})\/image$/),digestURL:z.string().regex(/^\/api\/v2\/appearance\/walls\/w_(?:[a-f0-9]{24}|[a-f0-9]{32})\/image\/[a-f0-9]{64}$/).optional(),enabled:z.boolean(),size:z.number().int().nonnegative(),missing:z.boolean()}).refine(item=>!item.digestURL||item.digestURL.startsWith('/api/v2/appearance/walls/'+item.id+'/image/'));
export const SiteTitle=z.string().trim().min(1).refine(value=>Array.from(value).length<=40&&!/[\x00-\x1f\x7f]/.test(value),'網站名稱須為 1–40 字，不可包含控制字元');
export const Appearance=z.object({revision,siteTitle:SiteTitle.default('群聚'),rotateSeconds:z.number().int().min(8).max(600),items:z.array(Wallpaper)});
const common={revision,confirm:z.literal(true)};
export const AppearanceCommand=z.discriminatedUnion('command',[
  z.object({command:z.literal('upload'),...common,name:z.string().max(1024),mime:z.enum(['image/png','image/jpeg','image/webp']),data:z.string().max(2800000)}).strict(),
  z.object({command:z.literal('config'),...common,rotateSeconds:z.number().int().min(8).max(600)}).strict(),
  z.object({command:z.literal('site'),...common,siteTitle:SiteTitle}).strict(),
  z.object({command:z.literal('toggle'),...common,id,enabled:z.boolean()}).strict(),
  z.object({command:z.literal('move'),...common,id,direction:z.union([z.literal(-1),z.literal(1)])}).strict(),
  z.object({command:z.literal('delete'),...common,id}).strict(),
]);
export const AppearanceResult=z.object({id:z.string(),command:z.enum(['upload','config','site','toggle','move','delete']),revision});
export const GroupWallpaper=z.object({
 id,name:z.string(),enabled:z.boolean(),size:z.number().int().nonnegative(),missing:z.boolean(),
 url:z.string().regex(/^\/api\/v2\/groups\/g_[a-f0-9]{32}\/appearance\/walls\/w_(?:[a-f0-9]{24}|[a-f0-9]{32})\/image$/),
 digestURL:z.string().regex(/^\/api\/v2\/groups\/g_[a-f0-9]{32}\/appearance\/walls\/w_(?:[a-f0-9]{24}|[a-f0-9]{32})\/image\/[a-f0-9]{64}$/).optional(),
});
export const GroupAppearance=z.object({groupId:GroupId,revision,siteTitle:SiteTitle,rotateSeconds:z.number().int().min(8).max(600),items:z.array(GroupWallpaper)})
 .refine(value=>value.items.every(item=>item.url==='/api/v2/groups/'+value.groupId+'/appearance/walls/'+item.id+'/image'&&(!item.digestURL||item.digestURL.startsWith(item.url+'/'))),'壁紙網址須属于目前群');
export const GroupAppearanceOperationResult=z.discriminatedUnion('state',[
 z.object({state:z.literal('not_found')}).strict(),z.object({state:z.literal('completed'),result:AppearanceResult}).strict(),
]);
