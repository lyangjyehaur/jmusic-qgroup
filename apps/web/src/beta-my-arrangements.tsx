import { useQuery } from '@tanstack/react-query';
import { ChevronRight, DoorOpen, ListMusic, Mic2 } from 'lucide-react';
import type { ActivityView } from '@qgroup/contracts';
import type { Member } from './member-access';
import { scopedHttp } from './http';
import { Link, useLocation, useSearchParams } from './router';
import { activityViewQuery } from './beta-activity-navigation';
import { betaChildState } from './beta-navigation';
import { uiText } from './language';
import { duets } from './beta-duets';
import { useConnectionRoster, useEventSongs } from './beta-event-connections';
import { participationStage } from './beta-participation';

export function useRoomOverview(viewer:Member,id:string,enabled=true){
  return useQuery({queryKey:['private',viewer.scope,'room-overview',id],enabled,retry:false,staleTime:30000,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/rooms/overview',{params:{id},signal})});
}

// Mounted for a verified registration, or for a read-only activity record.
// Never infer a room from a name, another guest, or a failed request.
export function MyArrangements({event,viewer,personId,record=false,hasPlaylist=true}:{
  event:ActivityView;viewer:Member;personId?:string;record?:boolean;hasPlaylist?:boolean;
}){
  const id=event.id,stage=participationStage(event);
  const [params]=useSearchParams(),location=useLocation();
  const target=(view:'rooms'|'songs')=>location.pathname+'?'+activityViewQuery(params,view);
  const state=params.get('view')==='join'?{betaFrom:location.pathname+location.search}:betaChildState(location.state);
  const rooms=useRoomOverview(viewer,id,!record);
  const music=useEventSongs(viewer,id,hasPlaylist);
  const access=useConnectionRoster(viewer,id);
  const plan=!record&&rooms.isSuccess&&rooms.data.has_self?rooms.data:null;
  const room=plan?.rooms.find(r=>r.id===plan.my_room_id&&r.people.some(p=>p.is_me&&p.id===personId&&!p.missing));
  const peers=room?.people.filter(p=>!p.missing&&!p.is_me&&p.status==='confirmed')??[];
  const list=hasPlaylist&&music.isSuccess&&music.data.enabled?music.data:null;
  const songs=list?.songs.filter(s=>s.status==='selected')??[];
  const connected=access.isSuccess&&access.data.hasPlaylist&&access.data.participants.some(p=>
    p.id===personId&&p.isMe&&p.status==='confirmed'&&!p.accessState&&!p.participationNeedsReview);
  const together=connected&&list?duets(list,personId):[];
  const songTarget=(mix?:string,track?:string)=>{
    const query=activityViewQuery(params,'songs');
    if(mix)query.set('mix',mix);
    if(track)query.set('track',track);
    return location.pathname+'?'+query;
  };
  const mine=songs.map(s=>s.replies.find(r=>r.attendeeId===personId));
  const wanted=mine.filter(r=>r?.wants).length;
  const answered=mine.filter(r=>r&&r.level!=='unknown').length;
  const fill=!record&&list&&!list.locked&&!list.blocker&&list.people.some(p=>p.id===personId&&p.canReply)&&answered<songs.length;
  const liveWants=!record&&stage==='live'&&connected&&wanted>0;
  if(!plan?.rooms.length&&!songs.length)return null;
  return <div className="beta-my-arrangements" role="group" aria-label={record?'活動紀錄':'我的安排'}>
    {!!plan?.rooms.length&&<Link to={target('rooms')} state={state}>
      <DoorOpen className="icon" aria-hidden/>
      <span>{room?<><small>{plan.kind==='plan'?'預分包間':'我的包間'}</small><strong>{room.name}</strong>
        {!!peers.length&&(stage==='today'||stage==='live')&&<small className="room-peers">{peers.slice(0,2).map(p=>p.name).join('、')}{peers.length>2?' 等 '+peers.length+' 人':''}</small>}
      </>:'查看分房'}</span>
      <ChevronRight className="icon" aria-hidden/>
    </Link>}
    {!!songs.length&&<Link to={songTarget(liveWants?'mine':fill&&stage!=='live'?'unanswered':undefined)} state={state}>
      <ListMusic className="icon" aria-hidden/>
      <span><small>{wanted?uiText('想唱 ')+wanted+uiText(' 首'):fill?uiText('已填 ')+answered+' / '+songs.length:songs.length+uiText(' 首歌')}</small>
        <strong>{record?'本次歌單':liveWants?'我的想唱':fill&&stage!=='live'?'填寫歌單':'查看歌單'}</strong></span>
      <ChevronRight className="icon" aria-hidden/>
    </Link>}
    {!!together.length&&<div className="beta-together">
      <Link to={songTarget('together')} state={state}><Mic2 className="icon" aria-hidden/>
        <span>可以一起唱 · {together.length} 首</span><ChevronRight className="icon" aria-hidden/></Link>
      {together.slice(0,2).map(track=><Link key={track.id} to={songTarget('together',track.id)} state={state}>
        <span>{track.title}</span><small>{track.artist}</small></Link>)}
    </div>}
  </div>;
}
