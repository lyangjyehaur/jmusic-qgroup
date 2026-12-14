import {ActivityPlaylist,PlaylistCommand,PlaylistSongInput} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import type {z} from 'zod';
import {withApiError} from './error-display';

export type PlaylistSettings={enabled:number;locked:number;revision:number};
export type PlaylistPerson={id:string;name:string;status:'confirmed'|'waiting'|'tentative';user_id:string|null;manager_id:string};
export type PlaylistSong={id:string;title:string;artist:string;version:string;source_id:string|null;duration_ms:number|null;status:'selected'|'proposed'|'removed';position:number;submitted_by:string|null};
export type PlaylistReply={song_id:string;attendee_id:string;level:'unknown'|'yes'|'partial'|'no';wants:number;revision:number};
export const normalizedSongText=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
export const canReplyToPlaylist=(person:PlaylistPerson,userId:string|null)=>!!userId&&(person.user_id?person.user_id===userId:person.manager_id===userId);

export function projectActivityPlaylist(id:string,config:PlaylistSettings,members:PlaylistPerson[],songs:PlaylistSong[],replies:PlaylistReply[],userId:string|null,manage:boolean,blocker:string,submitter:(id:string)=>string):z.infer<typeof ActivityPlaylist>{
 const list=config.enabled||manage?songs.filter(song=>song.status==='selected'||manage||(!!userId&&(members.some(p=>canReplyToPlaylist(p,userId))||song.submitted_by===userId))):[];
 return {id,revision:config.revision,enabled:!!config.enabled,locked:!!config.locked,canManage:manage,canSuggest:!!userId&&members.some(p=>canReplyToPlaylist(p,userId)),blocker,
  people:userId?members.map(p=>({id:p.id,name:p.name,status:p.status,canReply:canReplyToPlaylist(p,userId)})):[],
  songs:list.map(song=>{
   const active=replies.filter(r=>r.song_id===song.id&&members.some(p=>p.id===r.attendee_id)),confirmed=members.filter(p=>p.status==='confirmed'),waiting=members.filter(p=>p.status==='waiting'),level=(p:PlaylistPerson)=>active.find(r=>r.attendee_id===p.id)?.level??'unknown';
   return {id:song.id,title:song.title,artist:song.artist,version:song.version,sourceId:song.source_id,durationMs:song.duration_ms,status:song.status as 'selected'|'proposed',submittedBy:userId&&song.submitted_by?submitter(song.submitted_by):'',canRemove:manage||(song.status==='proposed'&&song.submitted_by===userId),
    counts:{yes:confirmed.filter(p=>level(p)==='yes').length,partial:confirmed.filter(p=>level(p)==='partial').length,no:confirmed.filter(p=>level(p)==='no').length,unknown:confirmed.filter(p=>level(p)==='unknown').length,wants:active.filter(r=>r.wants&&confirmed.some(p=>p.id===r.attendee_id)).length,waitingYes:waiting.filter(p=>level(p)==='yes').length,waitingWants:active.filter(r=>r.wants&&waiting.some(p=>p.id===r.attendee_id)).length},
    replies:userId?active.map(r=>({attendeeId:r.attendee_id,level:r.level,wants:!!r.wants,revision:r.revision})):[]};
  })};
}

type SongInput=z.infer<typeof PlaylistSongInput>;
export type PlaylistStore={
 settings:()=>PlaylistSettings;people:()=>PlaylistPerson[];songs:()=>PlaylistSong[];target:(id:string)=>PlaylistSong|undefined;
 reply:(songId:string,attendeeId:string)=>PlaylistReply|undefined;
 source:(eventId:string)=>PlaylistSong[];
 ensure:()=>void;setSettings:(enabled:boolean,locked:boolean)=>void;
 add:(song:SongInput,status:'selected'|'proposed',userId:string,stamp:string)=>string;
 edit:(songId:string,song:SongInput,stamp:string)=>void;
 status:(songId:string,status:'selected'|'removed',stamp:string)=>void;
 position:(songId:string,position:number)=>void;
 saveReply:(songId:string,attendeeId:string,level:PlaylistReply['level'],wants:boolean,revision:number,stamp:string)=>void;
 bump:()=>void;
};
type Command=z.infer<typeof PlaylistCommand>;
export type PlaylistCommandAuthority = {command:'settings'|'add'|'import'} | {command:'edit'|'decide'|'remove'|'move';songId:string} | {command:'reply';songId:string;attendeeId:string} | {command:'copy';sourceEventId:string};
export function authorizePlaylistCommand(store:PlaylistStore,input:PlaylistCommandAuthority,userId:string,manage:boolean,committed=false){
 const members=store.people(),target='songId' in input?store.target(input.songId):undefined;
 if(input.command==='copy')store.source(input.sourceEventId);
 if(input.command==='reply'){
  const person=members.find(p=>p.id===input.attendeeId);if(!person||!canReplyToPlaylist(person,userId))throw withApiError(new DomainError('PLAYLIST_PERMISSION','只能填寫本人或尚未認領同行的回覆',403));
 }else if(input.command==='add'||input.command==='import'){
  if(!manage&&!members.some(p=>canReplyToPlaylist(p,userId)))throw withApiError(new DomainError('PLAYLIST_PERMISSION','報名後才能投稿歌曲',403));
 }else if(input.command==='remove'){
  if(!manage&&(!target||(target.status!=='proposed'&&!(committed&&target.status==='removed'))||target.submitted_by!==userId))throw withApiError(new DomainError('PLAYLIST_PERMISSION','只能撤回自己的候選投稿',403));
 }else if(!manage)throw withApiError(new DomainError('PLAYLIST_PERMISSION','需要活動安排管理權限',403));
 return target;
}
const sameSong=(a:PlaylistSong,b:SongInput)=>normalizedSongText(a.title)===normalizedSongText(b.title)&&normalizedSongText(a.artist)===normalizedSongText(b.artist)&&normalizedSongText(a.version)===normalizedSongText(b.version);

/** Schema adapters perform storage; all playlist business rules are shared. */
export function applyPlaylistCommand(store:PlaylistStore,id:string,input:Command,userId:string,manage:boolean,blocked:string,stamp:string){
 const config=store.settings(),target=authorizePlaylistCommand(store,input,userId,manage);
 if(blocked)throw withApiError(new DomainError('PLAYLIST_CLOSED',blocked==='活動已歸檔'?'活動已歸檔':'活動已結束或取消，歌單保留供查看',409));
 if(input.command!=='settings'&&(!config.enabled||config.locked))throw withApiError(new DomainError('PLAYLIST_LOCKED',config.locked?'歌單已鎖定，請由發起者解鎖':'歌單尚未開啟',409));
 if(input.command!=='reply'&&config.revision!==input.revision)throw withApiError(new DomainError('PLAYLIST_CHANGED','歌單已有更新，請核對最新內容後再保存',409));
 if('songId' in input&&(!target||target.status==='removed'))throw withApiError(new DomainError('SONG_NOT_FOUND','歌曲已移除，請重新讀取歌單',404));
 let songId:string|null=target?.id??null,duplicate=false,changed=true,added=0,duplicates=0;
 store.ensure();
 function add(song:SongInput,status:'selected'|'proposed'){
  const existing=store.songs().find(s=>sameSong(s,song));if(existing){duplicate=true;duplicates++;return existing.id;}
  if(store.songs().length>=200)throw withApiError(new DomainError('PLAYLIST_LIMIT','每場最多 200 首，請先移除不需要的歌曲',400));
  const created=store.add(song,status,userId,stamp);added++;return created;
 }
 switch(input.command){
  case 'settings':changed=config.enabled!==Number(input.enabled)||config.locked!==Number(input.locked);store.setSettings(input.enabled,input.locked);break;
  case 'add':songId=add(input.song,manage?'selected':'proposed');changed=!duplicate;break;
  case 'import':for(const song of input.songs)songId=add(song,manage?'selected':'proposed');changed=added>0;break;
  case 'edit':{
   if(input.song.sourceId&&target!.source_id&&input.song.sourceId!==target!.source_id)throw withApiError(new DomainError('SONG_IDENTITY_CHANGED','更換歌曲請移除後新增',400));
   if(store.songs().some(s=>s.id!==target!.id&&sameSong(s,input.song)))throw withApiError(new DomainError('SONG_DUPLICATE','歌單已有相同歌曲，請核對後再修正',400));
   store.edit(target!.id,input.song,stamp);break;
  }
  case 'decide':store.status(target!.id,input.selected?'selected':'removed',stamp);break;
  case 'remove':store.status(target!.id,'removed',stamp);break;
  case 'move':{
   if(target!.status!=='selected')throw withApiError(new DomainError('PLAYLIST_ORDER','採納後才能排序',409));
   const selected=store.songs().filter(s=>s.status==='selected'),index=selected.findIndex(s=>s.id===target!.id),other=selected[index+(input.direction==='up'?-1:1)];
   if(other){store.position(target!.id,other.position);store.position(other.id,target!.position);}else changed=false;break;
  }
  case 'reply':{
   if(target!.status!=='selected')throw withApiError(new DomainError('PLAYLIST_CANDIDATE','歌曲採納後才能填寫會唱程度',409));
   const previous=store.reply(target!.id,input.attendeeId);if((previous?.revision??0)!==input.revision)throw withApiError(new DomainError('REPLY_CHANGED','這位參加者的回覆已有更新，請重新核對',409));
   store.saveReply(target!.id,input.attendeeId,input.level,input.wants,(previous?.revision??0)+1,stamp);changed=false;break;
  }
  case 'copy':{
   if(input.sourceEventId===id)throw withApiError(new DomainError('PLAYLIST_COPY','請選擇另一場活動',400));
   const source=store.source(input.sourceEventId).filter(s=>s.status==='selected');if(!source.length)throw withApiError(new DomainError('PLAYLIST_COPY','來源活動沒有正式歌單',400));
   for(const s of source)add({title:s.title,artist:s.artist,version:s.version,sourceId:s.source_id,durationMs:s.duration_ms},'selected');break;
  }
 }
 if(changed)store.bump();return {id,revision:store.settings().revision,songId,duplicate,...(input.command==='import'?{added,duplicates}:{})};
}
