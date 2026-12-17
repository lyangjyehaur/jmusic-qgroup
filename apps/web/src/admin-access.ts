import type {Viewer,AdminSession} from '@qgroup/contracts';
import type {z} from 'zod';
import {scopedHttp} from './http';
import {pageBinding} from './page-binding';
import {ApiError} from './api-errors';
export type AdminAccess=z.infer<typeof AdminSession>|{authenticated:true;authMethod:'group';scope:string;adminCsrf:'';currentUserId:null;rescueEnabled:false;groupId:string};
/** Local administrative presentation is derived from a fresh canonical group session. */
export async function readAdminAccess(viewer:Viewer,signal?:AbortSignal):Promise<AdminAccess>{
 const page=pageBinding(viewer);
 if(!page)return scopedHttp(viewer).requestContract('GET /api/v2/admin/session',{signal});
 page.assertCurrent();const session=await page.http.requestContract('GET /api/v2/groups/:groupId/session',{params:{groupId:page.client.id},signal});page.assertCurrent();
 if(session.scope!==page.client.authorityScope)throw new ApiError(409,'GROUP_AUTHORITY_CHANGED','群資格或設定已變更，請重新讀取');
 if(session.group.role!=='admin')throw new ApiError(403,'GROUP_ADMIN_REQUIRED','需要本群管理權限');
 return {authenticated:true,authMethod:'group',scope:session.scope,adminCsrf:'',currentUserId:null,rescueEnabled:false,groupId:session.group.id};
}
export const adminSessionQuery=(viewer:Viewer)=>({queryKey:['private',viewer.scope,'admin-session'],queryFn:({signal}:{signal:AbortSignal})=>readAdminAccess(viewer,signal),retry:false,refetchOnMount:'always' as const,refetchOnWindowFocus:'always' as const,refetchInterval:30000});
