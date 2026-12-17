import type { FastifyInstance } from 'fastify';
import { REBUILD_SCHEMA_VERSION,type DB } from '@qgroup/database';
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

import {normalizedSongText as normalized,projectActivityPlaylist,applyPlaylistCommand,authorizePlaylistCommand,type PlaylistStore,type PlaylistSettings as Settings,type PlaylistPerson as Person,type PlaylistSong as Song,type PlaylistReply as Reply} from './playlist-model';
function legacySchema(db:DB){if(![19,20,REBUILD_SCHEMA_VERSION].includes((db.prepare('SELECT version FROM rebuild_schema').get() as {version:number}).version))throw Error('Legacy playlist adapter requires schema 19');}
function settings(db: DB,id: string): Settings { legacySchema(db);return db.prepare('SELECT enabled,locked,revision FROM activity_playlists WHERE event_id=?').get(id) as Settings|undefined ?? {enabled:0,locked:0,revision:0}; }
function people(db: DB,id: string): Person[] {
  return db.prepare("SELECT a.id,COALESCE(u.nickname,a.name) name,a.status,a.user_id,a.manager_id FROM attendees a LEFT JOIN users u ON u.id=a.user_id WHERE a.event_id=? AND a.status IN('confirmed','waiting','tentative') ORDER BY a.seq").all(id) as Person[];
}
function songs(db: DB,id: string) { return db.prepare("SELECT * FROM activity_songs WHERE event_id=? AND status!='removed' ORDER BY CASE status WHEN 'selected' THEN 0 ELSE 1 END,position,created_at,id").all(id) as Song[]; }
function blocker(db: DB,id: string) { const event=eventRow(db,id)!; return event.archived_at?'活動已歸檔':['ended','cancelled'].includes(event.lifecycle)?'活動已結束或取消，歌單保留供查看':''; }
export function legacyPlaylistStore(db:DB,id:string,userId:string):PlaylistStore{
 legacySchema(db);
 return {
  settings:()=>settings(db,id),people:()=>people(db,id),songs:()=>songs(db,id),
  target:songId=>db.prepare('SELECT * FROM activity_songs WHERE event_id=? AND id=?').get(id,songId) as Song|undefined,
  reply:(songId,attendeeId)=>db.prepare('SELECT * FROM activity_song_replies WHERE song_id=? AND attendee_id=?').get(songId,attendeeId) as Reply|undefined,
  source:eventId=>{requireActivityAccess(db,eventId,userId);return songs(db,eventId);},
  ensure:()=>{db.prepare('INSERT OR IGNORE INTO activity_playlists(event_id) VALUES(?)').run(id);},
  setSettings:(enabled,locked)=>{db.prepare('UPDATE activity_playlists SET enabled=?,locked=? WHERE event_id=?').run(Number(enabled),Number(locked),id);},
  add:(song,status,actor,stamp)=>{const created=randomUUID(),position=(db.prepare('SELECT COALESCE(max(position),0)+1 n FROM activity_songs WHERE event_id=?').get(id) as {n:number}).n;db.prepare('INSERT INTO activity_songs VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(created,id,song.title,song.artist,song.version,song.sourceId,song.durationMs,status,position,actor,stamp,stamp);return created;},
  edit:(songId,song,stamp)=>{db.prepare('UPDATE activity_songs SET title=?,artist=?,version=?,source_id=?,duration_ms=?,updated_at=? WHERE event_id=? AND id=?').run(song.title,song.artist,song.version,song.sourceId,song.durationMs,stamp,id,songId);},
  status:(songId,status,stamp)=>{db.prepare('UPDATE activity_songs SET status=?,updated_at=? WHERE event_id=? AND id=?').run(status,stamp,id,songId);},
  position:(songId,position)=>{db.prepare('UPDATE activity_songs SET position=? WHERE event_id=? AND id=?').run(position,id,songId);},
  saveReply:(songId,attendeeId,level,wants,revision,stamp)=>{db.prepare('INSERT INTO activity_song_replies VALUES(?,?,?,?,?,?) ON CONFLICT(song_id,attendee_id) DO UPDATE SET level=excluded.level,wants=excluded.wants,revision=excluded.revision,updated_at=excluded.updated_at').run(songId,attendeeId,level,Number(wants),revision,stamp);},
  bump:()=>{db.prepare('UPDATE activity_playlists SET revision=revision+1 WHERE event_id=?').run(id);},
 };
}
export function legacyPlaylistView(db: DB,id: string,userId: string|null): z.infer<typeof ActivityPlaylist> {
  legacySchema(db);requireActivityAccess(db,id,userId);
  const event=eventRow(db,id)!,config=settings(db,id),members=people(db,id),manage=!!userId&&eventScopes(db,event,userId).has('schedule');
  const replies=db.prepare('SELECT r.* FROM activity_song_replies r JOIN activity_songs s ON s.id=r.song_id WHERE s.event_id=?').all(id) as Reply[];
  return projectActivityPlaylist(id,config,members,songs(db,id),replies,userId,manage,blocker(db,id),actor=>(db.prepare('SELECT nickname FROM users WHERE id=?').get(actor) as {nickname:string}|undefined)?.nickname??'');
}
const view=legacyPlaylistView;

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
      const event=eventRow(db,id)!,manage=eventScopes(db,event,user.id).has('schedule'),store=legacyPlaylistStore(db,id,user.id);
      const key=z.string().uuid().parse(request.headers['idempotency-key']),signature='playlist:'+hash(JSON.stringify({id,input}));
      const old=db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(user.id,key) as {signature:string;response_json:string}|undefined;
      authorizePlaylistCommand(store,input,user.id,manage,!!old&&old.signature===signature);
      if(old){if(old.signature!==signature)throw withApiError(new DomainError('REQUEST_CONFLICT','操作編號已用於另一份內容',409));return PlaylistResult.parse(JSON.parse(old.response_json));}
      const stamp=now().toISOString(),result=applyPlaylistCommand(store,id,input,user.id,manage,blocker(db,id),stamp);
      db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(user.id,key,signature,JSON.stringify(result),200,stamp);return result;
    }).immediate();
  });
}
