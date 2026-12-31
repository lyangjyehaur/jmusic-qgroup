import type { DB } from '@qgroup/database';
import type { ListedActivity } from '@qgroup/contracts';
import type { z } from 'zod';
import { groupActivityNameSQL } from './group-activity-names';
import { safeAvatar } from './qq-provider';

type Card=NonNullable<z.infer<typeof ListedActivity>['card']>;
type Page={events:{id:string}[]};
type Profile={event:string;name:string;avatar:string|null};

// Only called inside the authorized member list transaction. Use the exact
// paginated IDs, the roster's ordering, and the configured QQ client binding.
// Never include user IDs, attendee IDs, notes or payment data in a card.
export function withActivityCards<T extends Page>(db:DB,page:T,client:string|undefined,group?:string){
  if(!page.events.length)return page;
  const ids=page.events.map(e=>e.id),keys=ids.map(()=>'?').join(',');
  const grouped=group!==undefined;
  const where=(alias:string)=>grouped?alias+'.group_id=? AND ':'';
  const args=grouped?[group,...ids]:ids;
  const avatar=(user:string)=>`LEFT JOIN external_identities ei ON ei.user_id=${user} AND ei.provider='qq' AND ei.client_id=?
    LEFT JOIN external_profiles ep ON ep.user_id=ei.user_id AND ep.provider=ei.provider AND ep.client_id=ei.client_id`;
  const owners=db.prepare(`SELECT e.id AS event,ep.avatar_url AS avatar,
    ${grouped?groupActivityNameSQL('e.group_id','e.owner_id','e.id'):'u.nickname'} AS name
    FROM events e JOIN users u ON u.id=e.owner_id ${avatar('e.owner_id')}
    WHERE ${where('e')}e.id IN (${keys})`).all(client??'',...args) as Profile[];
  const cards=new Map<string,Card>();
  for(const row of owners)cards.set(row.event,{ownerName:row.name,ownerAvatarUrl:safeAvatar(row.avatar??''),faces:[]});
  const attendees=db.prepare(`SELECT a.event_id AS event,COALESCE(u.nickname,a.name) AS name,ep.avatar_url AS avatar
    FROM attendees a JOIN events e ON e.id=a.event_id ${grouped?'AND e.group_id=a.group_id':''}
    LEFT JOIN roster_parties party ON party.id=a.party_id ${grouped?'AND party.group_id=a.group_id':''}
    LEFT JOIN ${grouped?'group_member_profiles u ON u.user_id=a.user_id AND u.group_id=a.group_id':'users u ON u.id=a.user_id'}
    ${avatar('a.user_id')}
    WHERE ${where('a')}a.event_id IN (${keys}) AND a.status='confirmed' AND a.user_id IS NOT e.owner_id
    ORDER BY a.event_id,party.seq DESC,a.seq DESC`).iterate(client??'',...args) as Iterable<Profile>;
  for(const row of attendees){
    const card=cards.get(row.event);
    if(!card||card.faces.length>=4)continue;
    const avatarUrl=safeAvatar(row.avatar??'');
    if(avatarUrl&&(avatarUrl===card.ownerAvatarUrl||card.faces.some(face=>face.avatarUrl===avatarUrl)))continue;
    card.faces.push({name:row.name,avatarUrl});
  }
  return {...page,events:page.events.map(event=>({...event,card:cards.get(event.id)}))};
}

// An actual room assignment supersedes the latest plan, including an
// explicitly empty room list. Read no membership or song data for navigation.
export function activitySections(db:DB,id:string,version:number,group?:string){
  const where=group===undefined?'event_id=?':'group_id=? AND event_id=?';
  const args=group===undefined?[id]:[group,id];
  const row=db.prepare(`SELECT
    COALESCE((SELECT json_array_length(snapshot_json,'$.rooms') FROM settlement_details WHERE ${where} AND version=?),
      (SELECT json_array_length(snapshot_json) FROM event_room_plans WHERE ${where} ORDER BY version DESC LIMIT 1),0) AS rooms,
    EXISTS(SELECT 1 FROM activity_playlists WHERE ${where} AND enabled=1) AS songs`).get(...args,version,...args,...args) as {rooms:number;songs:number};
  return {rooms:row.rooms>0,songs:!!row.songs};
}
