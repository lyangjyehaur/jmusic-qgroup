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
