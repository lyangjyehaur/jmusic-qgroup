import {randomUUID} from 'node:crypto';
import {withGroupTransaction,requireGroupMember,requireActivityGrantGroup,requirePublicActivityGroup,type DB,type GroupContext} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {requireGroupActivityAccess,groupEventScopes} from './group-activities-repository';
import {requireGroupActivityMusicAccess} from './group-operation-access';
import {projectActivityPlaylist,type PlaylistStore,type PlaylistSettings,type PlaylistPerson,type PlaylistSong,type PlaylistReply} from './playlist-model';
export function groupPlaylistBlocker(db:DB,context:GroupContext,id:string){const event=requireGroupActivityAccess(db,context,id);return event.archived_at?'活動已歸檔':['ended','cancelled'].includes(event.lifecycle)?'活動已結束或取消，歌單保留供查看':'';}
export function groupPlaylistSourceContext(db:DB,context:GroupContext,id:string){
 if(!['member','resource'].includes(context.authority))throw Error('Playlist copying requires account resource authority');
 let source:GroupContext|undefined;
 try{source=requireGroupMember(db,context.groupId,context.actorId);}catch(e){if(!(e instanceof DomainError)||e.code!=='GROUP_NOT_FOUND')throw e;}
 if(!source)try{source=requireActivityGrantGroup(db,context.groupId,id,context.actorId);}catch(e){if(!(e instanceof DomainError)||e.code!=='GROUP_NOT_FOUND')throw e;}
 source??=requirePublicActivityGroup(db,context.groupId);
 requireGroupActivityMusicAccess(db,source);requireGroupActivityAccess(db,source,id);return source;
}
export function groupPlaylistStore(db:DB,context:GroupContext,id:string):PlaylistStore{
 const read=<T>(work:()=>T)=>withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);return work();});
 const write=<T>(work:()=>T)=>withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);if(!['member','resource'].includes(context.authority))throw Error('Playlist writes require account authority');return work();},true);
 const g=context.groupId;
 const settings=()=>read(()=>db.prepare('SELECT enabled,locked,revision FROM activity_playlists WHERE group_id=? AND event_id=?').get(g,id) as PlaylistSettings|undefined??{enabled:0,locked:0,revision:0});
 const people=()=>read(()=>db.prepare("SELECT a.id,COALESCE(p.nickname,a.name) name,a.status,a.user_id,a.manager_id FROM attendees a LEFT JOIN group_member_profiles p ON p.group_id=a.group_id AND p.user_id=a.user_id WHERE a.group_id=? AND a.event_id=? AND a.status IN('confirmed','waiting','tentative') ORDER BY a.seq").all(g,id) as PlaylistPerson[]);
 const songs=()=>read(()=>db.prepare("SELECT * FROM activity_songs WHERE group_id=? AND event_id=? AND status!='removed' ORDER BY CASE status WHEN 'selected' THEN 0 ELSE 1 END,position,created_at,id").all(g,id) as PlaylistSong[]);
 const target=(songId:string)=>read(()=>db.prepare('SELECT * FROM activity_songs WHERE group_id=? AND event_id=? AND id=?').get(g,id,songId) as PlaylistSong|undefined);
 return {
  settings,people,songs,target,
  reply:(songId,attendeeId)=>read(()=>db.prepare('SELECT r.* FROM activity_song_replies r JOIN activity_songs s ON s.group_id=r.group_id AND s.id=r.song_id JOIN attendees a ON a.group_id=r.group_id AND a.id=r.attendee_id WHERE r.group_id=? AND s.event_id=? AND a.event_id=? AND r.song_id=? AND r.attendee_id=?').get(g,id,id,songId,attendeeId) as PlaylistReply|undefined),
  source:eventId=>read(()=>{const source=groupPlaylistSourceContext(db,context,eventId);return groupPlaylistStore(db,source,eventId).songs();}),
  ensure:()=>write(()=>{db.prepare('INSERT INTO activity_playlists(group_id,event_id) VALUES(?,?) ON CONFLICT(group_id,event_id) DO NOTHING').run(g,id);}),
  setSettings:(enabled,locked)=>write(()=>{db.prepare('UPDATE activity_playlists SET enabled=?,locked=? WHERE group_id=? AND event_id=?').run(Number(enabled),Number(locked),g,id);}),
  add:(song,status,actor,stamp)=>write(()=>{if(actor!==context.actorId)throw Error('Playlist submission actor differs');const created=randomUUID(),position=(db.prepare('SELECT COALESCE(max(position),0)+1 n FROM activity_songs WHERE group_id=? AND event_id=?').get(g,id) as {n:number}).n;db.prepare('INSERT INTO activity_songs(group_id,id,event_id,title,artist,version,source_id,duration_ms,status,position,submitted_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(g,created,id,song.title,song.artist,song.version,song.sourceId,song.durationMs,status,position,actor,stamp,stamp);return created;}),
  edit:(songId,song,stamp)=>write(()=>{db.prepare('UPDATE activity_songs SET title=?,artist=?,version=?,source_id=?,duration_ms=?,updated_at=? WHERE group_id=? AND event_id=? AND id=?').run(song.title,song.artist,song.version,song.sourceId,song.durationMs,stamp,g,id,songId);}),
  status:(songId,status,stamp)=>write(()=>{db.prepare('UPDATE activity_songs SET status=?,updated_at=? WHERE group_id=? AND event_id=? AND id=?').run(status,stamp,g,id,songId);}),
  position:(songId,position)=>write(()=>{db.prepare('UPDATE activity_songs SET position=? WHERE group_id=? AND event_id=? AND id=?').run(position,g,id,songId);}),
  saveReply:(songId,attendeeId,level,wants,revision,stamp)=>write(()=>{if(!target(songId)||!people().some(p=>p.id===attendeeId))throw Error('Playlist reply requires same activity resources');db.prepare('INSERT INTO activity_song_replies(group_id,song_id,attendee_id,level,wants,revision,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(group_id,song_id,attendee_id) DO UPDATE SET level=excluded.level,wants=excluded.wants,revision=excluded.revision,updated_at=excluded.updated_at').run(g,songId,attendeeId,level,Number(wants),revision,stamp);}),
  bump:()=>write(()=>{db.prepare('UPDATE activity_playlists SET revision=revision+1 WHERE group_id=? AND event_id=?').run(g,id);}),
 };
}
export function groupPlaylistView(db:DB,context:GroupContext,id:string){
 return withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);const store=groupPlaylistStore(db,context,id),viewer=['member','resource'].includes(context.authority)?context.actorId:null;
  const replies=db.prepare('SELECT r.* FROM activity_song_replies r JOIN activity_songs s ON s.group_id=r.group_id AND s.id=r.song_id WHERE r.group_id=? AND s.event_id=?').all(context.groupId,id) as PlaylistReply[];
  return projectActivityPlaylist(id,store.settings(),store.people(),store.songs(),replies,viewer,!!viewer&&groupEventScopes(db,context,id).has('schedule'),groupPlaylistBlocker(db,context,id),actor=>{
   const profile=db.prepare('SELECT nickname FROM group_member_profiles WHERE group_id=? AND user_id=?').get(context.groupId,actor) as {nickname:string}|undefined;
   return profile?.nickname??(db.prepare('SELECT name FROM attendees WHERE group_id=? AND event_id=? AND user_id=? ORDER BY seq LIMIT 1').get(context.groupId,id,actor) as {name:string}|undefined)?.name??'';
  });
 });
}
