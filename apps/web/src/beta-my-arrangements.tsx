import { useQuery } from '@tanstack/react-query';
import { ChevronRight, DoorOpen, ListMusic, UsersRound } from 'lucide-react';
import type { ActivityView } from '@qgroup/contracts';
import type { Member } from './member-access';
import { scopedHttp } from './http';
import { Link, useLocation, useSearchParams } from './router';
import { activityViewQuery } from './beta-activity-navigation';
import { betaChildState } from './beta-navigation';
import { uiText } from './language';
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
  const state=betaChildState(location.state);
  const rooms=useRoomOverview(viewer,id,!record);
  const music=useQuery({queryKey:['private',viewer.scope,'playlist',id],enabled:hasPlaylist,retry:false,staleTime:30000,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/playlist',{params:{id},signal})});
  const plan=!record&&rooms.isSuccess&&rooms.data.has_self?rooms.data:null;
  const room=plan?.rooms.find(r=>r.id===plan.my_room_id&&r.people.some(p=>p.is_me&&p.id===personId&&!p.missing));
  const peers=room?.people.filter(p=>!p.missing&&!p.is_me&&p.status==='confirmed')??[];
  const list=hasPlaylist&&music.isSuccess&&music.data.enabled?music.data:null;
  const songs=list?.songs.filter(s=>s.status==='selected')??[];
  const mine=songs.map(s=>s.replies.find(r=>r.attendeeId===personId));
  const wanted=mine.filter(r=>r?.wants).length;
  const answered=mine.filter(r=>r&&r.level!=='unknown').length;
  const fill=!record&&list&&!list.locked&&!list.blocker&&list.people.some(p=>p.id===personId&&p.canReply)&&answered<songs.length;
  if(!plan?.rooms.length&&!songs.length&&(!record||!event.confirmed))return null;
  return <div className="beta-my-arrangements" role="group" aria-label={record?'活動紀錄':'我的安排'}>
    {!!plan?.rooms.length&&<Link to={target('rooms')} state={state}>
      <DoorOpen className="icon" aria-hidden/>
      <span>{room?<><small>{plan.kind==='plan'?'預分包間':'我的包間'}</small><strong>{room.name}</strong>
        {!!peers.length&&(stage==='today'||stage==='live')&&<small className="room-peers">{peers.slice(0,2).map(p=>p.name).join('、')}{peers.length>2?' 等 '+peers.length+' 人':''}</small>}
      </>:'查看分房'}</span>
      <ChevronRight className="icon" aria-hidden/>
    </Link>}
    {!!songs.length&&<Link to={target('songs')} state={state}>
      <ListMusic className="icon" aria-hidden/>
      <span><small>{!record&&wanted?uiText('想唱 ')+wanted+uiText(' 首'):fill?uiText('已填 ')+answered+' / '+songs.length:songs.length+uiText(' 首歌')}</small>
        <strong>{record?'本次歌單':fill&&stage!=='live'?'填寫歌單':'查看歌單'}</strong></span>
      <ChevronRight className="icon" aria-hidden/>
    </Link>}
    {record&&event.confirmed>0&&<Link to={location.pathname+location.search+'#participants'} state={state}>
      <UsersRound className="icon" aria-hidden/><span><small>{event.confirmed} 人</small><strong>參加人員</strong></span>
      <ChevronRight className="icon" aria-hidden/>
    </Link>}
  </div>;
}
