import { useEffect, useRef, useState } from 'react';
import { betaPersonalReturn } from './beta-personal-navigation';
import { Link,useLocation,useSearchParams } from './router';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Radio, RefreshCw, Settings2 } from 'lucide-react';
import type { z } from 'zod';
import type { LiveRoom, Viewer } from '@qgroup/contracts';
import { BetaBack, BetaShell } from './beta-shell';
import { BetaButton,BetaInput } from './beta-ui';
import { betaActivities, betaLoginLink } from './beta-navigation';
import { adminSessionQuery } from './admin-access';
import { scopedHttp } from './http';
import { adminReadHttp } from './admin';
import { Failure, LoadingNotice, useSession } from './shared';
import './beta-live.css';

export type Room = z.infer<typeof LiveRoom>;
export const liveRoomLink = (roomId: number) => 'https://live.bilibili.com/' + roomId;
// The image proxy processes two uncached covers at a time. Do not turn
// all other visible rooms into permanent placeholders on a cold page.
const covers = new Set<() => void>();
let fetching = 0;
function queueCover(load:()=>Promise<void>) {
  function start(){
    covers.delete(start);
    fetching++;
    void load().catch(()=>{/* The room link stays usable without artwork. */}).finally(()=>{
      fetching--;
      covers.values().next().value?.();
    });
  }
  if(fetching<2)start();
  else covers.add(start);
  return ()=>covers.delete(start);
}

export function LiveCover({room,viewer,admin=false}:{room:Room;viewer:Viewer;admin?:boolean}) {
  const box=useRef<HTMLDivElement>(null);
  const [visible,setVisible]=useState(false),[image,setImage]=useState<string>();
  useEffect(()=>{
    if(!box.current)return;
    if(typeof IntersectionObserver==='undefined'){setVisible(true);return;}
    const observer=new IntersectionObserver(([entry])=>{
      if(entry?.isIntersecting){setVisible(true);observer.disconnect();}
    },{rootMargin:'160px'});
    observer.observe(box.current);
    return ()=>observer.disconnect();
  },[]);
  useEffect(() => {
    setImage(undefined); if (!visible||!room.hasCover) return;
    const controller=new AbortController(); let url:string|undefined;
    const client=admin?adminReadHttp(viewer):scopedHttp(viewer.scope);
    const cancel=queueCover(async()=>{
      const response=await client.requestRaw(admin?'GET /api/v2/admin/live-rooms/:roomId/cover':'GET /api/v2/live/:roomId/cover',
        {params:{roomId:String(room.roomId)},signal:controller.signal});
      const blob=await response.blob();
      if(controller.signal.aborted)return;
      url=URL.createObjectURL(blob);
      setImage(url);
    });
    return () => {cancel();controller.abort();if(url)URL.revokeObjectURL(url);};
  },[room.roomId,room.coverVersion,room.hasCover,viewer.scope,admin,visible]);
  return <div ref={box} className="live-cover">{image?<img src={image} alt="" decoding="async" onError={()=>setImage(undefined)}/>:<Radio aria-hidden="true"/>}</div>;
}
function LiveList({viewer}:{viewer:Viewer}) {
  const list=useQuery({queryKey:['private',viewer.scope,'live'],queryFn:({signal})=>scopedHttp(viewer.scope).requestContract('GET /api/v2/live',{signal}),refetchInterval:15000,staleTime:0});
  const access=useQuery(adminSessionQuery(viewer));
  const rooms=list.data?.items??[];
  const [params,setParams]=useSearchParams(),location=useLocation();
  const search=params.get('q')??'',term=search.trim().normalize('NFKC').toLowerCase();
  const visible=rooms.filter(r=>[r.name,r.title,r.roomId].join(' ').normalize('NFKC').toLowerCase().includes(term));
  return <>
    <div className="row live-heading">
      <h1>直播</h1>
      <div className="flex">
        {access.data?.authenticated&&<Link className="quiet" state={{betaFrom:'/beta/live'}} to="/beta/admin/live-rooms"><Settings2 className="icon"/>管理直播間</Link>}
        <BetaButton variant="icon" disabled={list.isFetching} onClick={()=>void list.refetch()} aria-label="更新直播列表"><RefreshCw className="icon"/></BetaButton>
      </div>
    </div>
    {list.isPending?<LoadingNotice>正在讀取直播…</LoadingNotice>:list.error?<Failure error={list.error} retry={()=>void list.refetch()}/>:<>
      {list.data.unavailable>0&&<p className="live-alert" role="status">{list.data.unavailable} 個直播間狀態暫時無法確認。</p>}
      {(rooms.length>3||search)&&<div className="live-search">
        <BetaInput type="search" value={search} placeholder="主播、標題或房間號" aria-label="搜尋直播" onChange={e=>{
          const next=new URLSearchParams(params);if(e.target.value)next.set('q',e.target.value);else next.delete('q');
          setParams(next,{replace:true,state:location.state,preventScrollReset:true});
        }}/>
        <small role="status">{visible.length} / {rooms.length}</small>
      </div>}
      {!rooms.length?<div className="sheet live-empty"><Radio className="icon"/>
        <p>{list.data.unavailable?'目前沒有確認開播的直播間。':'目前沒有直播中的直播間。'}</p>
        <small>每 15 秒自動更新</small>
      </div>:!visible.length?<p role="status">沒有符合的直播間。</p>:<div className="live-grid">{visible.map(room=>
        <a className="sheet live-card" key={room.roomId} href={liveRoomLink(room.roomId)} target="_blank" rel="noopener noreferrer">
          <div className="live-art"><LiveCover room={room} viewer={viewer}/><span className="live-badge">直播中</span></div>
          <div className="live-card-info">
            <h2>{room.title||'直播間 '+room.roomId}</h2>
            <div className="row"><span>{room.name||'Bilibili'}</span><ArrowUpRight className="icon" aria-label="在新分頁開啟"/></div>
          </div>
        </a>
      )}</div>}
    </>}
  </>;
}
export default function BetaLive() {
  const session=useSession(),location=useLocation();
  const from=betaPersonalReturn(location.state?.betaFrom,betaActivities);
  return <BetaShell focusPage legacy="/activities"><div className="live-page">
    <BetaBack to={from} label={null}>{from===betaActivities?'活動列表':'返回'}</BetaBack>
    {session.isPending?<LoadingNotice>正在確認帳號…</LoadingNotice>:session.error?<Failure error={session.error} retry={()=>void session.refetch()}/>:
      session.data.authenticated?<LiveList key={session.data.scope} viewer={session.data}/>:
      <><h1>直播</h1><Link className="btn" to={betaLoginLink('/beta/live')}>登入後查看直播</Link></>}
  </div></BetaShell>;
}
