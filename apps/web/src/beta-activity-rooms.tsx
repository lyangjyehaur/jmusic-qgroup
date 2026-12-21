import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Viewer } from '@qgroup/contracts';
import { scopedHttp } from './http';
import { Failure, LoadingNotice } from './shared';
import { Link } from './router';
import { Ellipsis, RefreshCw } from 'lucide-react';
import { BetaButton } from './beta-ui';
import { BetaDialog } from './beta-dialog';
import { BetaRoomOverview } from './beta-room-overview';
import { PopupMenu } from './beta-compatible-workspace';
import { ActivityRoomsEditorContent, type RoomEditorState } from './activity-rooms';
import { LegacyLocalGuard } from './legacy-local-guard';

export default function BetaActivityRooms({eventId,viewer}:{eventId:string;viewer:Viewer}) {
  const [editing,setEditing]=useState(false),[state,setState]=useState<RoomEditorState>('loading'),trigger=useRef<HTMLElement|null>(null);
  const query=useQuery({queryKey:['private',viewer.scope,'room-overview',eventId],
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/rooms/overview',{params:{id:eventId},signal})});
  const [closeRequested,setCloseRequested]=useState(false);
  const {refetch}=query;
  // Escape may arrive between the last keystroke and its IndexedDB commit.
  // Honour that request only after all local saves succeed.
  useEffect(()=>{
    if(!closeRequested||state==='saving')return;
    setCloseRequested(false);
    if(state==='ready'){setEditing(false);void refetch();}
  },[closeRequested,state,refetch]);
  return <section id="rooms" className="beta-room-overview" aria-label="包間安排">
    <div className="beta-playlist-header"><div><h2>{query.data?.kind==='actual'?'實際包間':'預分包間'}</h2>{query.data&&<small className="beta-workspace-note">{query.data.rooms.length} 間 · {query.data.kind==='actual'?'結算':'預分'}第 {query.data.version} 版</small>}</div>
      <div className="beta-workspace-actions"><BetaButton variant="icon" aria-label="更新包間" disabled={query.isFetching} onClick={()=>void query.refetch()}><RefreshCw className="icon"/></BetaButton>
        <PopupMenu title={<Ellipsis className="icon"/>} label="更多包間操作"><div className="beta-room-links">
          <Link to={'/activities/'+encodeURIComponent(eventId)+'/rooms/history'}>預分歷史（舊版）</Link>
          {viewer.authenticated&&<Link to={'/tools/room-lab?'+new URLSearchParams({eventId})}>成分分房試算（舊版）</Link>}
          {query.data?.kind==='actual'&&<Link to={'/activities/'+encodeURIComponent(eventId)+'/settlement?version='+query.data.version}>查看本版結算（舊版）</Link>}
        </div></PopupMenu>
        {query.data?.can_manage&&viewer.authenticated&&<BetaButton ref={trigger} onClick={()=>{setState('loading');setEditing(true);}}>分配包間</BetaButton>}
      </div>
    </div>
    {query.isPending?<LoadingNotice>正在讀取包間…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<>
      <BetaRoomOverview data={query.data}/>
    </>}
    {editing&&viewer.authenticated&&<BetaDialog className="beta-room-editor-dialog" title="分配包間" closeLabel="關閉包間安排" locked={state==='loading'||state==='submitting'} returnFocus={trigger}
      onClose={()=>{if(state==='saving')setCloseRequested(true);else{setEditing(false);void refetch();}}}>
      <LegacyLocalGuard><ActivityRoomsEditorContent viewer={viewer} id={eventId} onEditorState={setState}/></LegacyLocalGuard>
    </BetaDialog>}
  </section>;
}
