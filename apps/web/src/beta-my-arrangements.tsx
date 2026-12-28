import { useQuery } from '@tanstack/react-query';
import { ChevronRight, DoorOpen, ListMusic } from 'lucide-react';
import type { ActivityView } from '@qgroup/contracts';
import type { Member } from './member-access';
import { scopedHttp } from './http';
import { Link, useLocation, useSearchParams } from './router';
import { activityViewQuery } from './beta-activity-navigation';
import { betaChildState } from './beta-navigation';
import { uiText } from './language';
import { participationStage } from './beta-participation';

export function MyArrangements({event,viewer,personId}:{event:ActivityView;viewer:Member;personId:string}){
  const stage=participationStage(event);
  if(stage!=='tomorrow'&&stage!=='today'&&stage!=='live')return null;
  return <NextSteps id={event.id} viewer={viewer} personId={personId} live={stage==='live'}/>;
}

// Only the signed-up member's imminent activity needs the extra reads.
// Reuse the workspace caches and never treat a failed read as an empty room.
function NextSteps({id,viewer,personId,live}:{id:string;viewer:Member;personId:string;live:boolean}){
  const [params]=useSearchParams(),location=useLocation();
  const target=(view:'rooms'|'songs')=>location.pathname+'?'+activityViewQuery(params,view);
  const state=betaChildState(location.state);
  const rooms=useQuery({queryKey:['private',viewer.scope,'room-overview',id],retry:false,staleTime:30000,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/rooms/overview',{params:{id},signal})});
  const music=useQuery({queryKey:['private',viewer.scope,'playlist',id],retry:false,staleTime:30000,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/playlist',{params:{id},signal})});
  const plan=rooms.isSuccess&&rooms.data.has_self?rooms.data:null;
  const room=plan?.rooms.find(r=>r.id===plan.my_room_id&&r.people.some(p=>p.is_me&&p.id===personId&&!p.missing));
  const list=music.isSuccess&&music.data.enabled?music.data:null;
  const songs=list?.songs.filter(s=>s.status==='selected')??[];
  const answered=songs.filter(s=>s.replies.some(r=>r.attendeeId===personId&&r.level!=='unknown')).length;
  const fill=list&&!list.locked&&!list.blocker&&list.people.some(p=>p.id===personId&&p.canReply)&&answered<songs.length;
  if(!plan?.rooms.length&&!songs.length)return null;
  return <div className="beta-my-arrangements" role="group" aria-label="我的安排">
    {!!plan?.rooms.length&&<Link to={target('rooms')} state={state}>
      <DoorOpen className="icon" aria-hidden/>
      <span>{room?<><small>{plan.kind==='plan'?'預分包間':'我的包間'}</small><strong>{room.name}</strong></>:'查看分房'}</span>
      <ChevronRight className="icon" aria-hidden/>
    </Link>}
    {!!songs.length&&<Link to={target('songs')} state={state}>
      <ListMusic className="icon" aria-hidden/>
      <span><small>{fill?uiText('已填 ')+answered+' / '+songs.length: songs.length+uiText(' 首歌')}</small>
        <strong>{fill&&!live?'填寫歌單':'查看歌單'}</strong></span>
      <ChevronRight className="icon" aria-hidden/>
    </Link>}
  </div>;
}
