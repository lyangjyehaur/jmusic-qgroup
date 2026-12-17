import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {MusicShout,MusicShouts} from '@qgroup/contracts';
import {shoutTTL,shoutHistoryMax} from '@qgroup/domain';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {groupMusicProfileActiveSQL,groupMusicProfileVisibleSQL} from './group-music-profile-data';
import {musicNameSQL} from './music-fields';
import {safeAvatar} from './qq-provider';
import {withMusicAvatar} from './music-identity';
import type {MusicShoutRow,ShoutModerationSource} from './music-shouts';

/** Preserve the original row fingerprint and rescue authority inside one private namespace. */
export function createOriginalShoutModerationSource(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,clientId?:string):ShoutModerationSource {
  const group=()=>originalAdministrationGroup(db,binding,request);
  const columns='id,profile_id,legacy_key,name,body,created_at,archived_at,ordinal';
  function remove(id:string,status:'deleted'|'pruned'){
    const groupId=group();
    db.prepare(`UPDATE migration_map SET status=? WHERE source='music' AND EXISTS(
      SELECT 1 FROM group_music_document_sources x JOIN music_documents d ON d.group_id=x.group_id AND d.kind=x.kind AND d.position=x.position
      JOIN music_shouts s ON s.group_id=d.group_id AND s.id=json_extract(d.payload_json,'$.id')
      WHERE x.group_id=? AND s.id=? AND x.resource_id=s.id AND d.kind IN ('shouts','shoutHistory')
      AND x.kind=migration_map.entity_type AND CAST(x.position AS TEXT)=migration_map.source_id
      AND x.map_target_id=migration_map.target_id AND x.map_payload_digest=migration_map.payload_digest)`).run(status,groupId,id);
    db.prepare("DELETE FROM music_documents WHERE group_id=? AND kind IN ('shouts','shoutHistory') AND json_extract(payload_json,'$.id')=?").run(groupId,id);
    db.prepare('DELETE FROM music_shouts WHERE group_id=? AND id=?').run(groupId,id);
  }
  function archive(time:number){
    const groupId=group();
    const expired=db.prepare('SELECT id FROM music_shouts WHERE group_id=? AND archived_at IS NULL AND created_at<=? ORDER BY ordinal').all(groupId,time-shoutTTL) as {id:string}[];
    for(const row of expired){
      const ordinal=(db.prepare('SELECT COALESCE(max(ordinal),-1)+1 n FROM music_shouts WHERE group_id=?').get(groupId) as {n:number}).n;
      db.prepare('UPDATE music_shouts SET archived_at=?,ordinal=? WHERE group_id=? AND id=?').run(Math.trunc(time),ordinal,groupId,row.id);
    }
    if(expired.length)for(const row of db.prepare('SELECT id FROM music_shouts WHERE group_id=? AND archived_at IS NOT NULL ORDER BY created_at DESC,ordinal LIMIT -1 OFFSET ?').all(groupId,shoutHistoryMax) as {id:string}[])remove(row.id,'pruned');
  }
  function avatars(){
    if(!clientId)return new Map<string,string>();
    const rows=db.prepare(`SELECT p.id,ep.avatar_url FROM music_profiles p JOIN external_identities ei ON ei.user_id=p.user_id AND ei.provider='qq' AND ei.client_id=?
      JOIN external_profiles ep ON ep.user_id=ei.user_id AND ep.provider=ei.provider AND ep.client_id=ei.client_id WHERE p.group_id=? AND ${groupMusicProfileVisibleSQL()}`).all(clientId,group()) as {id:string;avatar_url:string}[];
    return new Map(rows.flatMap(row=>{const url=safeAvatar(row.avatar_url??'');return url?[[row.id,url] as const]:[];}));
  }
  function view(row:MusicShoutRow){
    const author=row.profile_id?db.prepare(`SELECT p.id,${musicNameSQL} name,COALESCE(c.contact_qq,'') contactQQ,COALESCE(c.source,'') contactSource
      FROM music_profiles p LEFT JOIN music_profile_fields f ON f.group_id=p.group_id AND f.profile_id=p.id
      LEFT JOIN music_legacy_profiles l ON l.group_id=p.group_id AND l.profile_id=p.id LEFT JOIN users u ON u.id=p.user_id
      LEFT JOIN music_profile_contacts c ON c.group_id=p.group_id AND c.profile_id=p.id WHERE p.group_id=? AND p.id=? AND ${groupMusicProfileActiveSQL()}`)
      .get(group(),row.profile_id) as {id:string;name:string;contactQQ:string;contactSource:'legacy'|'self_reported'|''}|undefined:undefined;
    return MusicShout.parse({id:row.id,text:row.body,name:author?.name||row.name,author:author?withMusicAvatar(author,avatars()):null,
      createdAt:Math.trunc(row.created_at),expiresAt:Math.trunc(row.created_at)+shoutTTL,archivedAt:row.archived_at===null?null:Math.trunc(row.archived_at),mine:false});
  }
  return {
    archive,view,
    row:id=>db.prepare('SELECT '+columns+' FROM music_shouts WHERE group_id=? AND id=?').get(group(),id) as MusicShoutRow|undefined,
    list(history,offset,limit,time){
      const period=history?'s.archived_at IS NOT NULL':`s.archived_at IS NULL AND NOT EXISTS(SELECT 1 FROM music_profiles p WHERE p.group_id=s.group_id AND p.id=s.profile_id AND NOT (${groupMusicProfileActiveSQL()}))`;
      const rows=db.prepare('SELECT s.* FROM music_shouts s WHERE s.group_id=? AND '+period+' ORDER BY created_at DESC,ordinal LIMIT ? OFFSET ?').all(group(),limit,offset) as MusicShoutRow[];
      return MusicShouts.parse({items:rows.map(view),total:(db.prepare('SELECT count(*) n FROM music_shouts s WHERE s.group_id=? AND '+period).get(group()) as {n:number}).n,
        offset,limit,now:Math.trunc(time),mine:null,nextAllowedAt:0});
    },
    remove:id=>remove(id,'deleted'),
    recordDeletion(id,actorRef,stamp){db.prepare('INSERT INTO music_shout_deletions(group_id,shout_id,actor_ref,created_at) VALUES(?,?,?,?)').run(group(),id,actorRef,stamp);},
  };
}
