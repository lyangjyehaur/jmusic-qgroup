import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Viewer } from '@qgroup/contracts';
import { scopedHttp } from './http';
import { Failure, LoadingNotice } from './shared';
import { Link } from './router';
import { BetaButton } from './beta-ui';
import { BetaDialog } from './beta-dialog';
import { RoomOverviewContent } from './activity-room-overview';
import { ActivityRoomsEditorContent } from './activity-rooms';
import { LegacyLocalGuard } from './legacy-local-guard';

export default function BetaActivityRooms({eventId,viewer}:{eventId:string;viewer:Viewer}) {
  const [editing,setEditing]=useState(false),[locked,setLocked]=useState(true),trigger=useRef<HTMLElement|null>(null);
  const query=useQuery({queryKey:['private',viewer.scope,'room-overview',eventId],
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/rooms/overview',{params:{id:eventId},signal})});
  return <section id="rooms" className="beta-room-overview" aria-label="包間安排">
    <div className="row"><h2>{query.data?.kind==='actual'?'實際包間':'預分包間'}</h2>
      {query.data?.can_manage&&viewer.authenticated&&<BetaButton ref={trigger} variant="secondary" onClick={()=>{setLocked(true);setEditing(true);}}>分配包間</BetaButton>}
    </div>
    {query.isPending?<LoadingNotice>正在讀取包間…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<>
      <RoomOverviewContent data={query.data}/>
      <div className="beta-room-links">
        <BetaButton variant="quiet" disabled={query.isFetching} onClick={()=>void query.refetch()}>更新包間</BetaButton>
        <Link className="quiet" to={'/activities/'+encodeURIComponent(eventId)+'/rooms/history'}>預分歷史（舊版）</Link>
        {viewer.authenticated&&<Link className="quiet" to={'/tools/room-lab?'+new URLSearchParams({eventId})}>成分分房試算（舊版）</Link>}
        {query.data.kind==='actual'&&<Link className="quiet" to={'/activities/'+encodeURIComponent(eventId)+'/settlement?version='+query.data.version}>查看本版結算（舊版）</Link>}
      </div>
    </>}
    {editing&&viewer.authenticated&&<BetaDialog title="分配包間" closeLabel="關閉包間安排" locked={locked} returnFocus={trigger} onClose={()=>{setEditing(false);void query.refetch();}}>
      <LegacyLocalGuard><ActivityRoomsEditorContent viewer={viewer} id={eventId} onLockChange={setLocked}/></LegacyLocalGuard>
    </BetaDialog>}
  </section>;
}
