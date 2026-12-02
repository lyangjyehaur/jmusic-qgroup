import type { FastifyInstance } from 'fastify';
import type { DB } from '@qgroup/database';
import { ActivityPlaylist, PlaylistCommand, PlaylistResult, PlaylistSearchQuery, PlaylistSongInput, SongArtworkURL, PlaylistParseInput } from '@qgroup/contracts';
import { ActivityPath } from '@qgroup/contracts/http-paths';
import { DomainError } from '@qgroup/domain';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { withApiError } from './error-display';
import { hash, type Security } from './security';
import { requireActivityAccess } from './activity-access';
import { activityViewer } from './activity-roster';
import { eventRow, eventScopes } from './activity-arrangements';
import { createPlaylistParser } from './playlist-parser';

type Settings = { enabled: number; locked: number; revision: number };
type Person = { id: string; name: string; status: 'confirmed'|'waiting'|'tentative'; user_id: string|null; manager_id: string };
type Song = { id: string; title: string; artist: string; version: string; source_id: string|null; duration_ms: number|null; status: 'selected'|'proposed'|'removed'; position: number; submitted_by: string|null };
type Reply = { song_id: string; attendee_id: string; level: 'unknown'|'yes'|'partial'|'no'; wants: number; revision: number };
const normalized = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
function settings(db: DB,id: string): Settings { return db.prepare('SELECT enabled,locked,revision FROM activity_playlists WHERE event_id=?').get(id) as Settings|undefined ?? {enabled:0,locked:0,revision:0}; }
function people(db: DB,id: string): Person[] {
  return db.prepare("SELECT a.id,COALESCE(u.nickname,a.name) name,a.status,a.user_id,a.manager_id FROM attendees a LEFT JOIN users u ON u.id=a.user_id WHERE a.event_id=? AND a.status IN('confirmed','waiting','tentative') ORDER BY a.seq").all(id) as Person[];
}
function canReply(person: Person,userId: string|null) { return !!userId && (person.user_id ? person.user_id===userId : person.manager_id===userId); }
function songs(db: DB,id: string) { return db.prepare("SELECT * FROM activity_songs WHERE event_id=? AND status!='removed' ORDER BY CASE status WHEN 'selected' THEN 0 ELSE 1 END,position,created_at,id").all(id) as Song[]; }
function blocker(db: DB,id: string) { const event=eventRow(db,id)!; return event.archived_at?'活動已歸檔':['ended','cancelled'].includes(event.lifecycle)?'活動已結束或取消，歌單保留供查看':''; }
function view(db: DB,id: string,userId: string|null): z.infer<typeof ActivityPlaylist> {
  requireActivityAccess(db,id,userId);
  const event=eventRow(db,id)!,config=settings(db,id),members=people(db,id),manage=!!userId&&eventScopes(db,event,userId).has('schedule');
  const replies=db.prepare('SELECT r.* FROM activity_song_replies r JOIN activity_songs s ON s.id=r.song_id WHERE s.event_id=?').all(id) as Reply[];
  const list=config.enabled||manage?songs(db,id).filter(song=>song.status==='selected'||manage||(!!userId&&(members.some(p=>canReply(p,userId))||song.submitted_by===userId))):[];
  return {id,revision:config.revision,enabled:!!config.enabled,locked:!!config.locked,canManage:manage,canSuggest:!!userId&&members.some(p=>canReply(p,userId)),blocker:blocker(db,id),
    people:userId?members.map(p=>({id:p.id,name:p.name,status:p.status,canReply:canReply(p,userId)})):[],
    songs:list.map(song=>{
      const active=replies.filter(r=>r.song_id===song.id&&members.some(p=>p.id===r.attendee_id));
      const confirmed=members.filter(p=>p.status==='confirmed'),waiting=members.filter(p=>p.status==='waiting');
      const level=(p:Person)=>active.find(r=>r.attendee_id===p.id)?.level??'unknown';
      return {id:song.id,title:song.title,artist:song.artist,version:song.version,sourceId:song.source_id,durationMs:song.duration_ms,status:song.status as 'selected'|'proposed',submittedBy:userId&&song.submitted_by?((db.prepare('SELECT nickname FROM users WHERE id=?').get(song.submitted_by) as {nickname:string}|undefined)?.nickname??''):'',canRemove:manage||(song.status==='proposed'&&song.submitted_by===userId),
        counts:{yes:confirmed.filter(p=>level(p)==='yes').length,partial:confirmed.filter(p=>level(p)==='partial').length,no:confirmed.filter(p=>level(p)==='no').length,unknown:confirmed.filter(p=>level(p)==='unknown').length,wants:active.filter(r=>r.wants&&confirmed.some(p=>p.id===r.attendee_id)).length,waitingYes:waiting.filter(p=>level(p)==='yes').length,waitingWants:active.filter(r=>r.wants&&waiting.some(p=>p.id===r.attendee_id)).length},
        replies:userId?active.map(r=>({attendeeId:r.attendee_id,level:r.level,wants:!!r.wants,revision:r.revision})):[]};
    })};
}

/** Only this fixed, public metadata endpoint is contacted; no user/roster data leaves the site. */
function artworkURL(value: unknown) { const parsed=SongArtworkURL.safeParse(value);return parsed.success?parsed.data:null; }
export function createSongSearch(fetcher: typeof fetch=fetch) {
  const cache=new Map<string,{at:number;value:z.infer<typeof import('@qgroup/contracts').PlaylistSearch>}>();
  const pending=new Map<string,Promise<z.infer<typeof import('@qgroup/contracts').PlaylistSearch>>>();
  return async (term: string) => {
    const key=normalized(term),saved=cache.get(key);
    if(saved&&Date.now()-saved.at<3600000)return saved.value;
    if(pending.has(key))return pending.get(key)!;
    const task=(async()=>{
      try {
        const url=new URL('https://itunes.apple.com/search');url.search=new URLSearchParams({term,country:'JP',media:'music',entity:'song',lang:'ja_jp',limit:'15'}).toString();
        const response=await fetcher(url,{signal:AbortSignal.timeout(6000)});
        if(!response.ok)throw Error('Search unavailable');
        const raw=z.object({results:z.array(z.object({trackId:z.number().int().positive().safe(),trackName:z.string(),artistName:z.string(),trackTimeMillis:z.number().int().nonnegative().optional(),artworkUrl100:z.unknown().optional()}))}).parse(await response.json());
        const value={available:true,songs:raw.results.map(r=>({...PlaylistSongInput.parse({title:r.trackName,artist:r.artistName,version:'',sourceId:String(r.trackId),durationMs:r.trackTimeMillis??null}),artworkUrl:artworkURL(r.artworkUrl100)})),message:''};
        if(cache.size>=100)cache.delete(cache.keys().next().value!);cache.set(key,{at:Date.now(),value});return value;
      } catch { return {available:false,songs:[],message:'歌曲搜尋暫時無法使用，請手動輸入歌名與歌手。'}; }
    })();pending.set(key,task);
    try{return await task;}finally{pending.delete(key);}
  };
}
/** Covers are fetched separately so provider outages never delay playlist reads/writes. */
export function createSongArtwork(fetcher: typeof fetch=fetch) {
  const cache=new Map<string,{at:number;url:string|null}>(),pending=new Map<string,Promise<void>>();
  return async (sourceIds: string[]) => {
    const ids=[...new Set(sourceIds)].filter(id=>/^[0-9]{1,20}$/.test(id)).slice(0,200);
    const missing=ids.filter(id=>!cache.has(id)||Date.now()-cache.get(id)!.at>=3600000);
    const fresh=missing.filter(id=>!pending.has(id));
    if(fresh.length){
      const task=(async()=>{
        try{
          const url=new URL('https://itunes.apple.com/lookup');url.search=new URLSearchParams({id:fresh.join(','),country:'JP',entity:'song'}).toString();
          const response=await fetcher(url,{signal:AbortSignal.timeout(6000)});if(!response.ok)throw Error('Artwork unavailable');
          const raw=z.object({results:z.array(z.object({trackId:z.number().int().positive().safe(),artworkUrl100:z.unknown().optional()}))}).parse(await response.json());
          const urls=new Map(raw.results.map(r=>[String(r.trackId),artworkURL(r.artworkUrl100)]));
          for(const id of fresh){if(cache.size>=2000)cache.delete(cache.keys().next().value!);cache.set(id,{at:Date.now(),url:urls.get(id)??null});}
        }catch{/* A cover failure leaves songs usable and can be retried on the next request. */}
      })();
      for(const id of fresh)pending.set(id,task);
      void task.finally(()=>{for(const id of fresh)pending.delete(id);});
    }
    await Promise.all(missing.map(id=>pending.get(id)));
    return {songs:ids.map(sourceId=>({sourceId,artworkUrl:cache.get(sourceId)?.url??null}))};
  };
}
export function registerActivityPlaylist(app: FastifyInstance,db: DB,security: Security,now:()=>Date,search=createSongSearch(),artwork=createSongArtwork(),parse=createPlaylistParser()) {
  app.get('/api/v2/activities/:id/playlist',async request=>{
    const {id}=ActivityPath.parse(request.params);return db.transaction(()=>view(db,id,activityViewer(security,request)))();
  });
  app.get('/api/v2/activities/:id/playlist/search',{config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async request=>{
    const {id}=ActivityPath.parse(request.params),input=PlaylistSearchQuery.parse(request.query),user=security.scopedMember(request);requireActivityAccess(db,id,user.id);return search(input.term);
  });
  app.get('/api/v2/activities/:id/playlist/artwork',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async request=>{
    const {id}=ActivityPath.parse(request.params),userId=activityViewer(security,request);
    const visible=db.transaction(()=>view(db,id,userId))();
    return artwork(visible.songs.flatMap(song=>song.sourceId?[song.sourceId]:[]));
  });
  app.post('/api/v2/activities/:id/playlist/parse',{bodyLimit:4096,config:{rateLimit:{max:5,timeWindow:'1 minute'}}},async request=>{
    const {id}=ActivityPath.parse(request.params),input=PlaylistParseInput.parse(request.body);
    const check=()=>{
      const user=security.memberWrite(request),current=view(db,id,user.id);
      if(!current.canManage&&!current.canSuggest)throw withApiError(new DomainError('PLAYLIST_PERMISSION','報名後才能投稿歌曲',403));
      if(current.blocker)throw withApiError(new DomainError('PLAYLIST_CLOSED',eventRow(db,id)!.archived_at?'活動已歸檔':'活動已結束或取消，歌單保留供查看',409));
      if(!current.enabled||current.locked)throw withApiError(new DomainError('PLAYLIST_LOCKED',current.locked?'歌單已鎖定，請由發起者解鎖':'歌單尚未開啟',409));
      return user.id;
    };
    const userId=check(),preview=await parse(input.url);
    if(check()!==userId)throw withApiError(new DomainError('ACCOUNT_CHANGED','帳號已變更',409));
    return preview;
  });
  app.post('/api/v2/activities/:id/playlist',{bodyLimit:1048576,config:{rateLimit:{max:90,timeWindow:'1 minute'}}},async request=>{
    const {id}=ActivityPath.parse(request.params),input=PlaylistCommand.parse(request.body);
    return db.transaction(()=>{
      const user=security.memberWrite(request);requireActivityAccess(db,id,user.id);
      const event=eventRow(db,id)!,config=settings(db,id),manage=eventScopes(db,event,user.id).has('schedule'),members=people(db,id);
      const key=z.string().uuid().parse(request.headers['idempotency-key']);
      const signature='playlist:'+hash(JSON.stringify({id,input}));
      const old=db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(user.id,key) as {signature:string;response_json:string}|undefined;
      if(input.command==='copy')requireActivityAccess(db,input.sourceEventId,user.id);
      const target='songId' in input?db.prepare('SELECT * FROM activity_songs WHERE event_id=? AND id=?').get(id,input.songId) as Song|undefined:undefined;
      if(input.command==='reply'){
        const person=members.find(p=>p.id===input.attendeeId);if(!person||!canReply(person,user.id))throw withApiError(new DomainError('PLAYLIST_PERMISSION','只能填寫本人或尚未認領同行的回覆',403));
      }else if(input.command==='add'||input.command==='import'){
        if(!manage&&!members.some(p=>canReply(p,user.id)))throw withApiError(new DomainError('PLAYLIST_PERMISSION','報名後才能投稿歌曲',403));
      }else if(input.command==='remove'){
        if(!manage&&(!target||(target.status!=='proposed'&&!(old&&old.signature===signature&&target.status==='removed'))||target.submitted_by!==user.id))throw withApiError(new DomainError('PLAYLIST_PERMISSION','只能撤回自己的候選投稿',403));
      }else if(!manage)throw withApiError(new DomainError('PLAYLIST_PERMISSION','需要活動安排管理權限',403));
      if(old){if(old.signature!==signature)throw withApiError(new DomainError('REQUEST_CONFLICT','操作編號已用於另一份內容',409));return PlaylistResult.parse(JSON.parse(old.response_json));}
      const blocked=blocker(db,id);if(blocked)throw withApiError(new DomainError('PLAYLIST_CLOSED',event.archived_at?'活動已歸檔':'活動已結束或取消，歌單保留供查看',409));
      if(input.command!=='settings'&&(!config.enabled||config.locked))throw withApiError(new DomainError('PLAYLIST_LOCKED',config.locked?'歌單已鎖定，請由發起者解鎖':'歌單尚未開啟',409));
      if(input.command!=='reply'&&config.revision!==input.revision)throw withApiError(new DomainError('PLAYLIST_CHANGED','歌單已有更新，請核對最新內容後再保存',409));
      if('songId' in input&&(!target||target.status==='removed'))throw withApiError(new DomainError('SONG_NOT_FOUND','歌曲已移除，請重新讀取歌單',404));
      const stamp=now().toISOString();let songId: string|null=target?.id??null,duplicate=false,changed=true,added=0,duplicates=0;
      db.prepare('INSERT OR IGNORE INTO activity_playlists(event_id) VALUES(?)').run(id);
      function add(song:z.infer<typeof PlaylistSongInput>,status:'selected'|'proposed') {
        const existing=songs(db,id).find(s=>normalized(s.title)===normalized(song.title)&&normalized(s.artist)===normalized(song.artist)&&normalized(s.version)===normalized(song.version));
        if(existing){duplicate=true;duplicates++;return existing.id;}
        if(songs(db,id).length>=200)throw withApiError(new DomainError('PLAYLIST_LIMIT','每場最多 200 首，請先移除不需要的歌曲',400));
        const created=randomUUID(),position=(db.prepare('SELECT COALESCE(max(position),0)+1 n FROM activity_songs WHERE event_id=?').get(id) as {n:number}).n;
        db.prepare('INSERT INTO activity_songs VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(created,id,song.title,song.artist,song.version,song.sourceId,song.durationMs,status,position,user.id,stamp,stamp);
        added++;
        return created;
      }
      switch(input.command){
        case 'settings':changed=config.enabled!==Number(input.enabled)||config.locked!==Number(input.locked);db.prepare('UPDATE activity_playlists SET enabled=?,locked=? WHERE event_id=?').run(Number(input.enabled),Number(input.locked),id);break;
        case 'add':songId=add(input.song,manage?'selected':'proposed');changed=!duplicate;break;
        case 'import':for(const song of input.songs)songId=add(song,manage?'selected':'proposed');changed=added>0;break;
        case 'edit':{
          const song=input.song;
          if(song.sourceId&&target!.source_id&&song.sourceId!==target!.source_id)throw withApiError(new DomainError('SONG_IDENTITY_CHANGED','更換歌曲請移除後新增',400));
          if(songs(db,id).some(s=>s.id!==target!.id&&normalized(s.title)===normalized(song.title)&&normalized(s.artist)===normalized(song.artist)&&normalized(s.version)===normalized(song.version)))throw withApiError(new DomainError('SONG_DUPLICATE','歌單已有相同歌曲，請核對後再修正',400));
          db.prepare('UPDATE activity_songs SET title=?,artist=?,version=?,source_id=?,duration_ms=?,updated_at=? WHERE id=?').run(song.title,song.artist,song.version,song.sourceId,song.durationMs,stamp,target!.id);break;
        }
        case 'decide':db.prepare('UPDATE activity_songs SET status=?,updated_at=? WHERE id=?').run(input.selected?'selected':'removed',stamp,target!.id);break;
        case 'remove':db.prepare("UPDATE activity_songs SET status='removed',updated_at=? WHERE id=?").run(stamp,target!.id);break;
        case 'move':{
          if(target!.status!=='selected')throw withApiError(new DomainError('PLAYLIST_ORDER','採納後才能排序',409));
          const selected=songs(db,id).filter(s=>s.status==='selected'),index=selected.findIndex(s=>s.id===target!.id),other=selected[index+(input.direction==='up'?-1:1)];
          if(other){db.prepare('UPDATE activity_songs SET position=? WHERE id=?').run(other.position,target!.id);db.prepare('UPDATE activity_songs SET position=? WHERE id=?').run(target!.position,other.id);}else changed=false;break;
        }
        case 'reply':{
          if(target!.status!=='selected')throw withApiError(new DomainError('PLAYLIST_CANDIDATE','歌曲採納後才能填寫會唱程度',409));
          const previous=db.prepare('SELECT * FROM activity_song_replies WHERE song_id=? AND attendee_id=?').get(target!.id,input.attendeeId) as Reply|undefined;
          if((previous?.revision??0)!==input.revision)throw withApiError(new DomainError('REPLY_CHANGED','這位參加者的回覆已有更新，請重新核對',409));
          db.prepare('INSERT INTO activity_song_replies VALUES(?,?,?,?,?,?) ON CONFLICT(song_id,attendee_id) DO UPDATE SET level=excluded.level,wants=excluded.wants,revision=excluded.revision,updated_at=excluded.updated_at').run(target!.id,input.attendeeId,input.level,Number(input.wants),(previous?.revision??0)+1,stamp);changed=false;break;
        }
        case 'copy':{
          requireActivityAccess(db,input.sourceEventId,user.id);if(input.sourceEventId===id)throw withApiError(new DomainError('PLAYLIST_COPY','請選擇另一場活動',400));
          const source=songs(db,input.sourceEventId).filter(s=>s.status==='selected');if(!source.length)throw withApiError(new DomainError('PLAYLIST_COPY','來源活動沒有正式歌單',400));
          for(const s of source)add({title:s.title,artist:s.artist,version:s.version,sourceId:s.source_id,durationMs:s.duration_ms},'selected');break;
        }
      }
      if(changed)db.prepare('UPDATE activity_playlists SET revision=revision+1 WHERE event_id=?').run(id);
      const result={id,revision:settings(db,id).revision,songId,duplicate,...(input.command==='import'?{added,duplicates}:{})};
      db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(user.id,key,signature,JSON.stringify(result),200,stamp);return result;
    }).immediate();
  });
}
