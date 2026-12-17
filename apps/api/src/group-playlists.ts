import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,type DB} from '@qgroup/database';
import {PlaylistCommand,PlaylistResult,PlaylistSearchQuery,PlaylistParseInput} from '@qgroup/contracts';
import {GroupActivityPath,GroupRequestIdPath} from '@qgroup/contracts/http-paths';
import {DomainError} from '@qgroup/domain';
import {z} from 'zod';
import type {Security} from './security';
import {withApiError} from './error-display';
import {activityViewer} from './activity-roster';
import {activityGroupContext} from './group-business';
import {groupActivityRead,groupActivityWrite,groupActivityResultRead,groupMutation,groupMutationSignature,groupAuthorityScope} from './group-security';
import {groupActivityReadOptions,requireGroupOperationAccess} from './group-operation-access';
import {createSongSearch,createSongArtwork} from './activity-playlist';
import {createPlaylistParser} from './playlist-parser';
import {applyPlaylistCommand} from './playlist-model';
import {groupPlaylistStore,groupPlaylistView,groupPlaylistBlocker} from './group-playlist-context';
import {groupEventScopes} from './group-activities-repository';
import {authorizeGroupPlaylistCommand,recordGroupPlaylistOperation,readGroupPlaylistResult} from './group-playlist-results';
export function registerGroupPlaylists(app:FastifyInstance,db:DB,security:Security,now:()=>Date,search=createSongSearch(),artwork=createSongArtwork(),parse=createPlaylistParser()){
 app.get('/api/v2/groups/:groupId/activities/:id/playlist',groupActivityReadOptions,async request=>{
  const {groupId,id}=GroupActivityPath.parse(request.params),context=activityGroupContext(db,groupId,activityViewer(security,request),id);
  return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);return groupPlaylistView(db,context,id);});
 });
 app.get('/api/v2/groups/:groupId/activities/:id/playlist/search',{config:{groupMusicAccess:'required',rateLimit:{max:10,timeWindow:'1 minute'}}},async request=>{
  const {groupId,id}=GroupActivityPath.parse(request.params),input=PlaylistSearchQuery.parse(request.query),{context,user}=groupActivityRead(db,security,request,groupId,id);
  const check=()=>withGroupTransaction(db,context,()=>{const current=groupActivityRead(db,security,request,groupId,id);if(current.user.id!==user.id)throw withApiError(new DomainError('ACCOUNT_CHANGED','帳號已變更',409));requireGroupOperationAccess(db,context,request);groupPlaylistView(db,context,id);});
  check();const result=await search(input.term);check();return result;
 });
 app.get('/api/v2/groups/:groupId/activities/:id/playlist/artwork',{config:{groupMusicAccess:'required',rateLimit:{max:30,timeWindow:'1 minute'}}},async request=>{
  const {groupId,id}=GroupActivityPath.parse(request.params),viewer=activityViewer(security,request),context=activityGroupContext(db,groupId,viewer,id);
  const check=()=>withGroupTransaction(db,context,()=>{if(activityViewer(security,request)!==viewer)throw withApiError(new DomainError('ACCOUNT_CHANGED','帳號已變更',409));requireGroupOperationAccess(db,context,request);return groupPlaylistView(db,context,id);});
  const visible=check(),result=await artwork(visible.songs.flatMap(s=>s.sourceId?[s.sourceId]:[])),current=check(),allowed=new Set(current.songs.flatMap(s=>s.sourceId?[s.sourceId]:[]));
  return {songs:result.songs.filter(s=>allowed.has(s.sourceId))};
 });
 app.post('/api/v2/groups/:groupId/activities/:id/playlist/parse',{bodyLimit:4096,config:{groupMusicAccess:'required',rateLimit:{max:5,timeWindow:'1 minute'}}},async request=>{
  const {groupId,id}=GroupActivityPath.parse(request.params),input=PlaylistParseInput.parse(request.body),initial=groupActivityWrite(db,security,request,groupId,id),scope=groupAuthorityScope(initial.user.scope,initial.context);
  const check=()=>withGroupTransaction(db,initial.context,()=>{const {user,context}=groupActivityWrite(db,security,request,groupId,id);if(user.id!==initial.user.id||groupAuthorityScope(user.scope,context)!==scope)throw withApiError(new DomainError('GROUP_AUTHORITY_CHANGED','群資格或設定已變更，請重新讀取後確認',409));requireGroupOperationAccess(db,context,request);const view=groupPlaylistView(db,context,id);
   if(!view.canManage&&!view.canSuggest)throw withApiError(new DomainError('PLAYLIST_PERMISSION','報名後才能投稿歌曲',403));if(view.blocker)throw withApiError(new DomainError('PLAYLIST_CLOSED',view.blocker==='活動已歸檔'?'活動已歸檔':'活動已結束或取消，歌單保留供查看',409));if(!view.enabled||view.locked)throw withApiError(new DomainError('PLAYLIST_LOCKED',view.locked?'歌單已鎖定，請由發起者解鎖':'歌單尚未開啟',409));
  });check();const result=await parse(input.url);check();return result;
 });
 app.post('/api/v2/groups/:groupId/activities/:id/playlist',{bodyLimit:1048576,config:{groupMusicAccess:'required',rateLimit:{max:90,timeWindow:'1 minute'}}},async(request,reply)=>{
  const {groupId,id}=GroupActivityPath.parse(request.params),input=PlaylistCommand.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']),operation='playlist:'+id;
  return db.transaction(()=>{
   const result=groupMutation(db,security,request,reply,groupId,operation,input,context=>applyPlaylistCommand(groupPlaylistStore(db,context,id),id,input,context.actorId,groupEventScopes(db,context,id).has('schedule'),groupPlaylistBlocker(db,context,id),now().toISOString()),now(),context=>{
    requireGroupOperationAccess(db,context,request);const old=db.prepare('SELECT signature FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,context.actorId,key) as {signature:string}|undefined;
    authorizeGroupPlaylistCommand(db,context,id,input,old?.signature===groupMutationSignature(groupId,operation,input));
   },(context,result)=>{const prior=readGroupPlaylistResult(db,context,key);if(!prior||PlaylistResult.parse(result).id!==id||JSON.stringify(prior)!==JSON.stringify(PlaylistResult.parse(result)))throw Error('Playlist receipt relation differs');},()=>groupActivityWrite(db,security,request,groupId,id));
   const {context}=groupActivityRead(db,security,request,groupId,id);recordGroupPlaylistOperation(db,context,key,result,input);return result;
  }).immediate();
 });
 app.get('/api/v2/groups/:groupId/playlists/operation-results/:requestId',groupActivityReadOptions,async request=>{
  const {groupId,requestId}=GroupRequestIdPath.parse(request.params),{context}=groupActivityResultRead(db,security,request,groupId,requestId);requireGroupOperationAccess(db,context,request);const result=readGroupPlaylistResult(db,context,requestId);return result?{state:'completed' as const,result}:{state:'not_found' as const};
 });
}
