import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MonitorPlay } from 'lucide-react';
import { Link,useLocation } from './router';
import { InterestConnections } from './beta-interest-connections';
import { BetaShell } from './beta-shell';
import { DiscoveryRow, InterestList } from './beta-discovery';
import { Failure, LoadingNotice, useSession } from './shared';
import { scopedHttp } from './http';
import type { Viewer } from '@qgroup/contracts';
import { betaMyAnime } from './beta-personal-navigation';

export function AnimePoster({source}:{source:string|null}) {
  const [failed,setFailed]=useState('');
  return <span className="discovery-poster" aria-hidden="true">
    {source&&source!==failed?<img alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
      src={'/api/v2/anime/poster?source='+encodeURIComponent(source)} onError={()=>setFailed(source)}/>:<MonitorPlay className="icon"/>}
  </span>;
}
function Catalog({viewer}:{viewer:Viewer}) {
  const catalog=useQuery({queryKey:['private',viewer.scope,'anime-catalog','exclude-removed'],refetchOnMount:'always',refetchInterval:60000,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/anime',{signal,query:{excludeRemoved:'1'}})});
  const items=useMemo(()=>catalog.data?.entries.map(entry=>({
    ...entry, name:entry.title,aliases:[entry.originalTitle,...entry.aliases].filter(Boolean),
    popularity:entry.viewerCount, created:Date.parse(entry.createdAt)||0,
  }))??[],[catalog.data]);
  if(catalog.isPending)return <LoadingNotice>正在讀取番劇…</LoadingNotice>;
  if(catalog.error)return <Failure error={catalog.error} retry={()=>void catalog.refetch()}/>;
  return <InterestList label="番劇" popularLabel="最多人看" scope={viewer.scope} items={items} placeholder="搜尋番劇或別名"
    render={entry=><DiscoveryRow key={entry.id} to={'/beta/interests/anime/'+encodeURIComponent(entry.id)}
      art={<AnimePoster source={entry.posterUrl}/>} title={entry.title}
      detail={[entry.airDate.slice(0,4),entry.format,entry.episodes?entry.episodes+' 話':''].filter(Boolean).join(' · ')}
      aside={entry.viewerCount===null?null:entry.viewerCount+' 人'}/>}/>;
}
export default function BetaInterestAnime() {
  const session=useSession(),location=useLocation();
  return <BetaShell legacy="/anime" categoryAction={<Link className="quiet" to={betaMyAnime}
    state={{betaFrom:location.pathname+location.search+location.hash}}>
    <MonitorPlay className="icon"/>我的番劇</Link>}>
    {session.data?.authenticated&&!location.search&&<InterestConnections viewer={session.data} topic="anime"/>}
    {session.isPending?<LoadingNotice>正在確認帳號…</LoadingNotice>:
      session.error?<Failure error={session.error} retry={()=>void session.refetch()}/>:<Catalog viewer={session.data}/>}
  </BetaShell>;
}
