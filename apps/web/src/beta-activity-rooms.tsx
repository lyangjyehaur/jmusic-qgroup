import { useParticipantView } from './activity-action-context';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Viewer } from '@qgroup/contracts';
import { scopedHttp } from './http';
import { Failure, LoadingNotice } from './shared';
import { Link, useLocation, useSearchParams } from './router';
import { RefreshCw } from 'lucide-react';
import { BetaButton } from './beta-ui';
import { BetaDialog } from './beta-dialog';
import { useRoomHistory } from './activity-room-overview';
import { BetaRoomOverview } from './beta-room-overview';
import { BetaActions } from './beta-compatible-workspace';
import { ActivityRoomsEditorContent, type RoomEditorState } from './activity-rooms';
import { LegacyLocalGuard } from './legacy-local-guard';

export default function BetaActivityRooms({eventId,viewer,hasPlaylist}:{eventId:string;viewer:Viewer;hasPlaylist?:boolean}) {
  const participant=useParticipantView();
  const client=useQueryClient();
  const [history,setHistory]=useState(false);
  const [editing,setEditing]=useState(false),[state,setState]=useState<RoomEditorState>('loading'),trigger=useRef<HTMLElement|null>(null);
  const query=useQuery({queryKey:['private',viewer.scope,'room-overview',eventId],refetchOnMount: 'always',
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/rooms/overview',{params:{id:eventId},signal})});
  const [closeRequested,setCloseRequested]=useState(false);
  const {refetch}=query;
  const [params,setParams]=useSearchParams(),location=useLocation();
  useEffect(()=>{
    if(params.get('edit')!=='1'||query.isFetching||!query.isFetchedAfterMount)return;
    const next=new URLSearchParams(params);
    next.delete('edit');
    setParams(next,{replace:true,state:location.state,preventScrollReset:true});
    if(!participant&&viewer.authenticated&&query.isSuccess&&query.data.can_manage)setEditing(true);
  },[participant,params,query.isFetching,query.isFetchedAfterMount,query.isSuccess,query.data,viewer.authenticated,location.state,setParams]);
  // Escape may arrive between the last keystroke and its IndexedDB commit.
  // Honour that request only after all local saves succeed.
  useEffect(()=>{
    if(!closeRequested||state==='saving')return;
    setCloseRequested(false);
    if(state==='ready'){setEditing(false);void refetch();}
  },[closeRequested,state,refetch]);
  return <section id="rooms" className="beta-room-overview" aria-label="包間安排">
    <div className="beta-playlist-header">
      <h2>{query.data?.kind==='actual'?'實際包間':'預分包間'}{query.data&&query.data.version>0&&<small>第 {query.data.version} 版</small>}</h2>
      <div className="beta-workspace-actions">
        {!participant&&query.data?.can_manage&&viewer.authenticated&&<BetaButton ref={trigger} onClick={()=>{setState('loading');setEditing(true);}}>分配包間</BetaButton>}
        <BetaActions label="更多包間操作">
          <BetaButton variant="quiet" disabled={query.isFetching} onClick={()=>void Promise.all([query.refetch(),client.invalidateQueries({queryKey:['private',viewer.scope,'activity-roster',eventId]})])}><RefreshCw className="icon"/>更新包間</BetaButton>
          <BetaButton variant="quiet" onClick={()=>setHistory(true)}>預分歷史</BetaButton>
          {viewer.authenticated&&<Link className="quiet" to={'/tools/room-lab?'+new URLSearchParams({eventId})}>成分分房試算（舊版）</Link>}
          {query.data?.kind==='actual'&&<Link className="quiet" to={'/beta/activities/'+encodeURIComponent(eventId)+'?view=settlement&version='+query.data.version}>查看本版結算</Link>}
        </BetaActions>
      </div>
    </div>
    {query.isPending?<LoadingNotice>正在讀取包間…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<>
      <BetaRoomOverview data={query.data} hasPlaylist={hasPlaylist}/>
    </>}
    {history&&<BetaDialog title="預分歷史" closeLabel="關閉預分歷史" onClose={()=>setHistory(false)}>
      <RoomHistory key={viewer.scope+':'+eventId} id={eventId} viewer={viewer}/>
    </BetaDialog>}
    {!participant&&editing&&viewer.authenticated&&<BetaDialog className="beta-room-editor-dialog" title="分配包間" closeLabel="關閉包間安排" locked={state==='loading'||state==='submitting'} returnFocus={trigger}
      onClose={()=>{if(state==='saving')setCloseRequested(true);else{setEditing(false);void refetch();}}}>
      <LegacyLocalGuard><ActivityRoomsEditorContent viewer={viewer} id={eventId} onEditorState={setState}/></LegacyLocalGuard>
    </BetaDialog>}
  </section>;
}

function RoomHistory({id,viewer}:{id:string;viewer:Viewer}) {
  const {before,setBefore,selected,setSelected,query,snapshot}=useRoomHistory(id,viewer);
  if(selected!==undefined)return <section className="task-stack beta-room-overview" aria-label="歷史包間安排">
    <div className="row"><h3>預分第 {selected} 版</h3><BetaButton variant="quiet" onClick={()=>setSelected(undefined)}>返回版本列表</BetaButton></div>
    {snapshot.isPending?<LoadingNotice>正在讀取原安排…</LoadingNotice>:snapshot.error?
      <Failure error={snapshot.error} retry={()=>void snapshot.refetch()}/>:<BetaRoomOverview data={snapshot.data}/>}
  </section>;
  if(query.isPending)return <LoadingNotice>正在讀取歷史…</LoadingNotice>;
  if(query.error)return <Failure error={query.error} retry={()=>void query.refetch()}/>;
  return <div className="task-person-list">
    {!query.data.revisions.length&&<p>尚無預分安排版本。</p>}
    {query.data.revisions.map(r=><BetaButton key={r.version} variant="plain" onClick={()=>setSelected(r.version)}>
      <span>預分第 {r.version} 版 · {r.room_count} 間<small>{new Date(r.created_at).toLocaleString('zh-TW',{dateStyle:'short',timeStyle:'short'})}</small></span>
    </BetaButton>)}
    {before&&<BetaButton variant="quiet" onClick={()=>setBefore(undefined)}>最新版本</BetaButton>}
    {query.data.next_before&&<BetaButton variant="quiet" onClick={()=>setBefore(query.data.next_before!) }>更早的版本</BetaButton>}
  </div>;
}
