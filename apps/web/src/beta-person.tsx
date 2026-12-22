import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import type { MusicComparison } from '@qgroup/contracts';
import { Link,useLocation,useParams } from './router';
import { BetaBack,BetaShell } from './beta-shell';
import { BetaButton } from './beta-ui';
import { betaDiscoveryReturn } from './beta-discovery-navigation';
import { MusicMemberAccess,type Member } from './member-access';
import { Avatar } from './beta-avatar';
import { Failure,LoadingNotice } from './shared';
import { scopedHttp } from './http';
import './beta-discovery.css';
import './beta-discovery-detail.css';
const levels=['未選擇','只聽過幾首','聽過一些','常聽','本命'];
function Degree({level,who}:{level:number|null;who:string}){return <small className="discovery-degree"><span>{who}：{levels[level??0]}</span><span className="discovery-degree-meter" aria-hidden="true">{[1,2,3,4].map(step=><i key={step} data-filled={level!==null&&step<=level||undefined}/>)}</span></small>;}
type Pick=z.infer<typeof MusicComparison>['mine'][number]|z.infer<typeof MusicComparison>['shared'][number];
function Picks({items,shared=false,side='other'}:{items:Pick[];shared?:boolean;side?:'mine'|'other'}){const location=useLocation();return <ul className="discovery-picks">{items.map(pick=><li key={pick.id}><Link to={'/beta/interests/music/'+encodeURIComponent(pick.id)} state={{betaFrom:location.pathname+location.search+location.hash}}>{pick.name}</Link><div className="discovery-degrees">{(shared||side==='mine')&&<Degree who="我" level={'myLevel' in pick?pick.myLevel:pick.level}/>} {(shared||side==='other')&&<Degree who="對方" level={'theirLevel' in pick?pick.theirLevel:pick.level}/>}</div></li>)}</ul>;}
function Person({viewer,id}:{viewer:Member;id:string}){
  const location=useLocation(),[compare,setCompare]=useState(false);
  const profile=useQuery({queryKey:['private',viewer.scope,'member-music',viewer.musicEpoch,id],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/music/profiles/:id',{signal,params:{id}}),refetchOnMount:'always',refetchInterval:30000,gcTime:0});
  const own=useQuery({queryKey:['private',viewer.scope,'music',viewer.musicEpoch],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/music',{signal})});
  const isSelf=own.data?.id===id;
  const comparison=useQuery({queryKey:['private',viewer.scope,'profile-card-comparison',viewer.musicEpoch,id],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/music/profiles/:id/comparison',{signal,params:{id}}),refetchOnMount:'always',refetchInterval:30000,enabled:!!profile.data&&!profile.error&&own.isSuccess&&!isSelf,gcTime:0});
  if(profile.isPending||!profile.isFetchedAfterMount)return <LoadingNotice>正在讀取成分…</LoadingNotice>;
  if(profile.error)return <Failure error={profile.error} retry={()=>void profile.refetch()}/>;
  const person=profile.data;
  return <><section className="sheet"><div className="discovery-detail-heading"><Avatar name={person.name} url={person.avatarUrl} size={60}/><div><h1>{person.name}</h1>{comparison.isFetchedAfterMount&&!comparison.error&&comparison.data&&<p className="discovery-detail-meta">共同 {comparison.data.stats.sharedCount} 項 · 匹配度 {comparison.data.stats.matchPercent}%</p>}</div></div>
    {person.note&&<p className="discovery-detail-note">{person.note}</p>}
    {(person.contactQQ||person.gender)&&<details><summary>成分資料</summary><dl>{person.gender&&<div><dt>性別</dt><dd>{person.gender}</dd></div>}{person.contactQQ&&<div><dt>QQ</dt><dd>{person.contactQQ}</dd></div>}</dl></details>}
  </section>
  {!isSelf&&<section className="sheet"><h2>共同喜好</h2>{comparison.isPending||!comparison.isFetchedAfterMount?<LoadingNotice>正在讀取共同喜好…</LoadingNotice>:comparison.error?<Failure error={comparison.error} retry={()=>void comparison.refetch()}/>:<>
    {comparison.data.shared.length?<Picks items={comparison.data.shared} shared/>:<p role="status">沒有共同選擇的詞條。</p>}
    <BetaButton variant="quiet" aria-expanded={compare} onClick={()=>setCompare(value=>!value)}>{compare?'收起比較':'比較成分'}</BetaButton>
    {compare&&<><h2>只有我選擇</h2><Picks items={comparison.data.onlyMine} side="mine"/><h2>只有對方選擇</h2><Picks items={comparison.data.onlyTheirs}/></>}
  </>}</section>}
  <section className="sheet"><details><summary>音樂成分 · {person.selections.length} 項</summary><ul className="discovery-picks">{person.selections.map(pick=><li key={pick.entryId}><Link to={'/beta/interests/music/'+encodeURIComponent(pick.entryId)} state={{betaFrom:location.pathname+location.search+location.hash}}>{pick.name}</Link><Degree who={isSelf?'我':'對方'} level={pick.level}/></li>)}</ul></details></section></>;
}
export default function BetaPerson(){const {id=''}=useParams(),location=useLocation(),back=betaDiscoveryReturn(location.state?.betaFrom,'/beta/people');return <BetaShell focusPage legacy={'/people/'+encodeURIComponent(id)}><div className="discovery-detail"><BetaBack to={back} label={null}>返回</BetaBack><MusicMemberAccess>{viewer=><Person key={viewer.scope+':'+viewer.musicEpoch+':'+id} viewer={viewer} id={id}/>}</MusicMemberAccess></div></BetaShell>;}
