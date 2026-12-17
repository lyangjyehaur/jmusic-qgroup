import type {z} from 'zod';
import type {GroupSession,Viewer} from '@qgroup/contracts';
import type {GroupClient} from './group-client';
import {ApiError} from './api-errors';

export type GroupPageBootstrap={
 session?:z.infer<typeof GroupSession>;
 authorityScope?:string;
 mode:'member'|'resource'|'invitation'|'public'|'admission';
 entryKey:string;
};
export function activityPageTarget(path:string){
 const match=/^\/(?:beta\/)?activities\/([^/]+)(?:\/(access|invitations|delegation|claims)\/([A-Za-z0-9_-]{32}))?(?:\/|$)/.exec(path);
 if(!match||['new','participation'].includes(match[1]!))return null;
 return {id:decodeURIComponent(match[1]!),kind:match[2],token:match[3]};
}
const missing=(error:unknown)=>error instanceof ApiError&&error.status===404;
/** Bootstrap uses existing authorized reads. A token grants only its preview;
 * neither a public page nor an activity grant becomes group membership. */
export async function readGroupPageBootstrap(client:GroupClient,account:Viewer,path:string,signal?:AbortSignal,known?:{session?:z.infer<typeof GroupSession>}):Promise<GroupPageBootstrap>{
 const groupId=client.id,http=client.http,target=activityPageTarget(path);
 let session=known?.session;
 if(account.authenticated&&!known){try{session=await http.requestContract('GET /api/v2/groups/:groupId/session',{params:{groupId},signal,cache:'no-store'});}catch(error){if(!missing(error))throw error;}}
 if(target?.kind&&target.token){
  const params={groupId,id:target.id,token:target.token},input={params,signal,cache:'no-store' as const};
  const preview=target.kind==='access'?await http.requestContract('GET /api/v2/groups/:groupId/activities/:id/access/:token',input)
   :target.kind==='invitations'?await http.requestContract('GET /api/v2/groups/:groupId/activities/:id/invitations/:token',input)
   :target.kind==='delegation'?await http.requestContract('GET /api/v2/groups/:groupId/activities/:id/delegation/preview/:token',input)
   :await http.requestContract('GET /api/v2/groups/:groupId/activities/:id/claims/preview/:token',input);
  return {session,authorityScope:('scope' in preview?preview.scope:session?.scope)??undefined,mode:'invitation',entryKey:path};
 }
 if(session)return {session,authorityScope:session.scope,mode:'member',entryKey:'member'};
 if(path==='/me/music/recover'){
  const claim=await http.requestContract('GET /api/v2/groups/:groupId/music/claim/session',{params:{groupId},signal,cache:'no-store'});
  if(claim.groupId!==groupId)throw new ApiError(409,'GROUP_AUTHORITY_CHANGED','群資格已變更，請重新讀取');
  return {authorityScope:claim.scope,mode:'admission',entryKey:path};
 }
 if(target){
  if(account.authenticated){try{const resource=await http.requestContract('GET /api/v2/groups/:groupId/activities/:id/session',{params:{groupId,id:target.id},signal,cache:'no-store'});return {authorityScope:resource.scope,mode:'resource',entryKey:'/activities/'+target.id};}catch(error){if(!missing(error))throw error;}}
  await http.requestContract('GET /api/v2/groups/:groupId/activities/:id',{params:{groupId,id:target.id},signal,cache:'no-store'});
 }else if(path==='/'||path==='/activities'||path==='/beta/activities'){
  await http.requestContract('GET /api/v2/groups/:groupId/activities',{params:{groupId},signal,cache:'no-store'});
 }else if(path==='/time-polls'){
  await http.requestContract('GET /api/v2/groups/:groupId/time-polls',{params:{groupId},signal,cache:'no-store'});
 }else if(/^\/time-polls\/[^/]+(?:\/manage)?$/.test(path)&&path!=='/time-polls/new'){
  await http.requestContract('GET /api/v2/groups/:groupId/time-polls/:id',{params:{groupId,id:decodeURIComponent(path.split('/')[2]!)},signal,cache:'no-store'});
 }else if(path==='/music'||/^\/music\/entries\/[^/]+$/.test(path)){
  await http.requestContract('GET /api/v2/groups/:groupId/music/catalog',{params:{groupId},signal,cache:'no-store'});
 }else if(path==='/anime'){
  await http.requestContract('GET /api/v2/groups/:groupId/anime',{params:{groupId},signal,cache:'no-store'});
 }else if(/^\/anime\/[^/]+$/.test(path)&&!['/anime/new','/anime/matches'].includes(path)){
  await http.requestContract('GET /api/v2/groups/:groupId/anime/:id',{params:{groupId,id:decodeURIComponent(path.split('/')[2]!)},signal,cache:'no-store'});
 }else throw new ApiError(404,'GROUP_NOT_FOUND','找不到群空間或沒有存取權限');
 return {mode:'public',entryKey:path};
}
