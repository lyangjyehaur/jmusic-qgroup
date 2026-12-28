import type { DB,GroupContext } from '@qgroup/database';
import type { GroupAdmission } from './group-admission';
import { getGroupProfile } from './group-music-repository';
import { groupMusicProfileVisibleSQL } from './group-music-profile-data';
import { rosterAccess } from './roster-access';

// Called inside the authorized roster transaction. The caller additionally
// filters by its current access snapshot before attaching any of these rows.
export function rosterConnections(db:DB,context:GroupContext,eventId:string){
  const result=new Map<string,{profileId:string;shared:string[]}>();
  if(context.authority!=='member')return result;
  const own=getGroupProfile(db,context);
  if(!own)return result;
  const rows=db.prepare(`SELECT a.id,p.id AS profileId,e.name
    FROM attendees a JOIN music_profiles p ON p.group_id=a.group_id AND p.user_id=a.user_id
    LEFT JOIN music_selections t ON t.group_id=p.group_id AND t.profile_id=p.id
      AND EXISTS(SELECT 1 FROM music_selections s WHERE s.group_id=p.group_id AND s.profile_id=? AND s.entry_id=t.entry_id)
    LEFT JOIN music_entries e ON e.group_id=t.group_id AND e.id=t.entry_id
    WHERE a.group_id=? AND a.event_id=? AND a.status IN ('confirmed','waiting','tentative')
      AND a.user_id!=? AND ${groupMusicProfileVisibleSQL()}
    ORDER BY a.id,t.level DESC,t.position`).iterate(own.id,context.groupId,eventId,context.actorId) as Iterable<{id:string;profileId:string;name:string|null}>;
  for(const {id,profileId,name} of rows){
    const row=result.get(id)??{profileId,shared:[]};
    if(name&&row.shared.length<2)row.shared.push(name);
    result.set(id,row);
  }
  return result;
}

type Shared={id:string;title:string;startsAt:string;timezone:string|null;past:boolean;attendeeId:string};
// A profile never grants activity access. Both people must be linked to confirmed
// seats in the same public event. Only return upcoming indicators for list reads.
export function sharedActivities(db:DB,context:GroupContext,now:Date,admission?:GroupAdmission,profile?:string){
  const result=new Map<string,Shared[]>();
  if(context.authority!=='member')return result;
  const rows=db.prepare(`SELECT p.id AS profileId,a.id AS attendeeId,a.user_id,e.id,e.title,e.timezone,e.starts_at AS startsAt,
      e.lifecycle,e.duration_hours,e.archived_at
    FROM attendees me JOIN events e ON e.group_id=me.group_id AND e.id=me.event_id
    JOIN attendees a ON a.group_id=e.group_id AND a.event_id=e.id
    JOIN music_profiles p ON p.group_id=a.group_id AND p.user_id=a.user_id
    WHERE me.group_id=@group AND me.user_id=@viewer AND me.status='confirmed' AND me.attendance!='absent'
      AND a.status='confirmed' AND a.attendance!='absent' AND a.user_id!=me.user_id
      AND e.visibility='public' AND e.status!='deleted' AND e.lifecycle IN ('scheduled','ongoing','ended')
      AND (@profile IS NULL OR p.id=@profile) AND ${groupMusicProfileVisibleSQL()}
      AND (@profile IS NOT NULL OR (e.archived_at IS NULL AND e.lifecycle='scheduled' AND julianday(e.starts_at)>julianday(@now)))
    ORDER BY e.starts_at,e.id`).all({group:context.groupId,viewer:context.actorId,profile:profile??null,now:now.toISOString()}) as
    (Omit<Shared,'past'>&{profileId:string;user_id:string;lifecycle:string;duration_hours:number|null;archived_at:string|null})[];
  const excluded=rosterAccess(db,rows.map(r=>r.user_id),admission,context.groupId);
  for(const row of rows){
    if(excluded.has(row.user_id))continue;
    const {profileId,id,title,timezone,startsAt,attendeeId}=row;
    if(!profile){result.set(profileId,[]);continue;}
    const past=!!row.archived_at||row.lifecycle==='ended'||Date.parse(startsAt)+(row.duration_hours??0)*3600000<=+now;
    const items=result.get(profileId)??[];
    items.push({id,title,timezone,startsAt,past,attendeeId});
    result.set(profileId,items);
  }
  return result;
}
