import { createHash } from 'node:crypto';
import { withGroupTransaction, legacyMusicFields, type DB, type GroupContext } from '@qgroup/database';
import { RoomLabSource, SettlementRoom } from '@qgroup/contracts';
import { DomainError, musicCodepointOrder, musicMatches, type MatchEntry, type RoomMember } from '@qgroup/domain';
import { z } from 'zod';
import { withApiError } from './error-display';
import { getGroupProfile } from './group-music-repository';
import { groupActivityRoster } from './group-activity-roster';
import { requireGroupActivityAccess } from './group-activities-repository';

const active=`p.erased_at IS NULL AND NOT EXISTS(SELECT 1 FROM music_documents mr WHERE mr.group_id=p.group_id AND mr.kind='profile_retirement' AND json_extract(mr.payload_json,'$.profileId')=p.id)`;
const order=(kind:'profile'|'entry',alias:'p'|'e')=>`CASE WHEN EXISTS(SELECT 1 FROM music_documents d WHERE d.group_id=${alias}.group_id AND d.kind='source_rebase')
  THEN COALESCE((SELECT d.position FROM music_documents d WHERE d.group_id=${alias}.group_id AND d.kind='${kind}_source' AND json_extract(d.payload_json,'$.${kind}Id')=${alias}.id),9223372036854775807)
  ELSE ${alias}.rowid END,${alias}.rowid`;

/** Workers receive only this group's public music projection and exact attendee links. */
export function groupMusicRoomSource(db:DB,context:GroupContext,eventId:string|null,admit?:()=>void) {
  return withGroupTransaction(db,context,()=>{
    const own=getGroupProfile(db,context);if(!own)throw withApiError(new DomainError('MUSIC_PROFILE_REQUIRED','請先保存成分，再使用分房試算',403));
    const activity=eventId?{roster:groupActivityRoster(db,context,eventId),event:requireGroupActivityAccess(db,context,eventId)}:null;admit?.();
    const entries=db.prepare(`SELECT e.id,e.name,e.kind,count(p.id) count FROM music_entries e
      LEFT JOIN music_selections s ON s.group_id=e.group_id AND s.entry_id=e.id LEFT JOIN music_profiles p ON p.group_id=s.group_id AND p.id=s.profile_id AND ${active}
      WHERE e.group_id=? GROUP BY e.id ORDER BY ${order('entry','e')}`).all(context.groupId) as MatchEntry[];
    const profiles=db.prepare(`SELECT p.id,p.user_id,COALESCE(NULLIF(f.name,''),NULLIF(l.name,''),m.nickname,u.nickname,'未命名成分') AS name,
      f.gender,f.gender_public,l.fields_json,l.legacy_key FROM music_profiles p
      LEFT JOIN music_profile_fields f ON f.group_id=p.group_id AND f.profile_id=p.id LEFT JOIN music_legacy_profiles l ON l.group_id=p.group_id AND l.profile_id=p.id
      LEFT JOIN group_member_profiles m ON m.group_id=p.group_id AND m.user_id=p.user_id LEFT JOIN users u ON u.id=p.user_id
      WHERE p.group_id=? AND ${active} ORDER BY ${order('profile','p')}`).all(context.groupId) as
      {id:string;user_id:string|null;name:string;gender:string|null;gender_public:number|null;fields_json:string|null;legacy_key:string|null}[];
    const ranks=new Map([...profiles].sort((a,b)=>musicCodepointOrder(a.legacy_key??a.id,b.legacy_key??b.id)).map((profile,index)=>[profile.id,index]));
    const picks=new Map<string,RoomMember['selections'][number][]>();
    for(const row of db.prepare('SELECT profile_id,entry_id,level FROM music_selections WHERE group_id=? ORDER BY profile_id,position').all(context.groupId) as {profile_id:string;entry_id:string;level:number}[]){
      const list=picks.get(row.profile_id)??[];list.push({entryId:row.entry_id,level:row.level});picks.set(row.profile_id,list);
    }
    const music=profiles.map(profile=>{
      const legacy=profile.gender_public===null?legacyMusicFields(profile.name,profile.fields_json??'{}'):null;
      return {id:profile.id,name:profile.name,selections:picks.get(profile.id)??[],gender:(legacy?legacy.genderPublic:!!profile.gender_public)?(legacy?.gender??profile.gender??''):'',tieBreakOrder:ranks.get(profile.id)!,userId:profile.user_id};
    });
    let work:RoomMember[],members:z.infer<typeof RoomLabSource>['members'],revision:number|null=null,title='自由分房',canAdopt=false,currentRooms:z.infer<typeof RoomLabSource>['currentRooms'];
    if(activity&&eventId){
      const {event,roster}=activity;revision=roster.revision;title=event.title;
      const links=new Map((db.prepare('SELECT id,user_id FROM attendees WHERE group_id=? AND event_id=?').all(context.groupId,eventId) as {id:string;user_id:string|null}[]).map(row=>[row.id,row.user_id]));
      const closed=new Set((db.prepare('SELECT user_id FROM privacy_requests').all() as {user_id:string}[]).map(row=>row.user_id));
      const byUser=new Map(music.filter(member=>member.userId&&!closed.has(member.userId)).map(member=>[member.userId,member]));work=[];
      members=roster.participants.map(person=>{
        const profile=byUser.get(links.get(person.id)??null);work.push({id:person.id,name:person.name,selections:profile?.selections??[],gender:profile?.gender??'',...(profile?{tieBreakOrder:profile.tieBreakOrder}:{})});
        return {id:person.id,name:person.name,profileId:profile?.id??null,pickCount:profile?.selections.length??0,status:person.status,isMe:person.isMe,recommendation:null};
      });
      const version=(db.prepare('SELECT COALESCE(max(version),0) AS version FROM settlement_history WHERE group_id=? AND event_id=?').get(context.groupId,eventId) as {version:number}).version;
      canAdopt=event.owner_id===context.actorId&&!event.archived_at&&!['draft','cancelled'].includes(event.lifecycle)&&!version;
      const detail=db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=? AND event_id=? AND version=?').get(context.groupId,eventId,version) as {snapshot_json:string}|undefined;
      const invoice=detail?z.object({rooms:z.array(SettlementRoom).nullish(),people:z.array(z.object({id:z.string(),label:z.string(),status:z.string()}))}).parse(JSON.parse(detail.snapshot_json)):null;
      const plan=db.prepare('SELECT version,snapshot_json FROM event_room_plans WHERE group_id=? AND event_id=? ORDER BY version DESC LIMIT 1').get(context.groupId,eventId) as {version:number;snapshot_json:string}|undefined;
      const roomVersion=invoice?.rooms?version:(plan?.version??0);
      if(roomVersion)currentRooms={kind:invoice?.rooms?'actual':'plan',version:roomVersion,rooms:(invoice?.rooms??(plan?z.array(SettlementRoom).parse(JSON.parse(plan.snapshot_json)):[])).map(room=>({id:room.id,name:room.name,members:room.person_ids}))};
    }else{
      work=music.map(({id,name,selections,gender,tieBreakOrder})=>({id,name,selections,gender,tieBreakOrder}));
      const me=music.find(member=>member.id===own.id)!,scores=new Map(musicMatches(me,music,entries).matches.map(row=>[row.member.id,row.stats.matchPercent]));
      members=music.map(member=>({id:member.id,name:member.name,profileId:member.id,pickCount:member.selections.length,status:'',isMe:member.id===own.id,recommendation:scores.get(member.id)??null}));
    }
    const sourceVersion=createHash('sha256').update(JSON.stringify({groupId:context.groupId,userId:context.actorId,ownId:own.id,eventId,revision,canAdopt,currentRooms,members,work,entries})).digest('hex');
    return {source:RoomLabSource.parse({eventId,title,sourceVersion,revision,canAdopt,...(currentRooms?{currentRooms}:{}),members,selfId:members.find(member=>member.isMe)?.id??null}),work,entries};
  });
}
