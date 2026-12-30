import type {ActivityPlaylist} from '@qgroup/contracts';
import type {z} from 'zod';
export type Playlist=z.infer<typeof ActivityPlaylist>;
export type Track=Playlist['songs'][number];

export function songLink(eventId:string,options:{pair?:string;track?:string;together?:boolean}={}){
 const params=new URLSearchParams({view:'songs'});
 if(options.pair)params.set('pair',options.pair);
 if(options.track)params.set('track',options.track);
 if(options.together)params.set('mix','together');
 return '/beta/activities/'+encodeURIComponent(eventId)+'?'+params;
}

// Identity is the seat selected for this reply, never the manager's name.
export function duetRank(song:Track,mine:string,confirmed:Set<string>,pair?:string){
 if(!confirmed.has(mine)||song.status!=='selected')return -1;
 const me=song.replies.find(r=>r.attendeeId===mine);
 if(!me||!song.replies.some(r=>r.attendeeId!==mine&&(!pair||r.attendeeId===pair)&&confirmed.has(r.attendeeId)&&r.level==='yes'))return -1;
 if(pair)return me.level==='yes'?0:-1;
 return me.wants?0:me.level==='yes'?1:me.level==='partial'?2:-1;
}
export function duets(data:Playlist,mine?:string,pair?:string){
 const confirmed=new Set(data.people.filter(p=>p.status==='confirmed').map(p=>p.id));
 if(!data.enabled||!mine||!data.people.some(p=>p.canReply&&p.id===mine))return [];
 return data.songs.map(song=>({song,rank:duetRank(song,mine,confirmed,pair)})).filter(v=>v.rank>=0)
  .sort((a,b)=>a.rank-b.rank||b.song.counts.yes-a.song.counts.yes).map(v=>v.song);
}

// Only the current room of the signed-in member can narrow the playlist.
// Intersect both authorized lists, never match names or a seat managed for a guest.
export function roomSingers(data:Playlist,plan:z.infer<typeof import('@qgroup/contracts').ActivityRoomOverview>|undefined,self?:string){
 if(!data.enabled||!self||!plan?.has_self||plan.historical||plan.id!==data.id||!plan.my_room_id||
    !data.people.some(p=>p.id===self&&p.canReply&&p.status==='confirmed'))return null;
 const room=plan.rooms.find(r=>r.id===plan.my_room_id);
 if(!room?.people.some(p=>p.id===self&&p.is_me&&!p.missing&&p.status==='confirmed'))return null;
 const ids=new Set(room.people.filter(p=>!p.missing&&p.status==='confirmed').map(p=>p.id));
 const members=data.people.filter(p=>ids.has(p.id)&&p.status==='confirmed');
 return {name:room.name,ids:new Set(members.map(p=>p.id)),songs:duets({...data,people:members},self)};
}
