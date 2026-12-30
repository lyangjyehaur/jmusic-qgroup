import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { musicTrendSeries } from '@qgroup/domain';
import { usePageHttp } from './group-page-context';
import { scopedHttp } from './http';
import { MusicMemberAccess,type Member } from './member-access';
import { Compose,shoutDate } from './music-shouts';
import { useMusicCatalogQuery } from './music-catalog-query';
import { Failure,LoadingNotice } from './shared';
import { BetaButton,BetaSegments } from './beta-ui';
import { BetaSelect } from './beta-fields';
import { BetaBack } from './beta-shell';
import { Avatar } from './beta-avatar';
import { MemberContact } from './beta-contact';
import { DiscoveryList,DiscoveryRow } from './beta-discovery';
import { betaPersonalReturn } from './beta-personal-navigation';
import { useBetaListPosition } from './beta-list-navigation';
import { Link,useLocation,useSearchParams } from './router';
import './beta-discovery-detail.css';

const entry=(id:string)=>'/beta/interests/music/'+encodeURIComponent(id);
const profile=(id:string)=>'/beta/people/'+encodeURIComponent(id);
export function MusicRank(){
  const {params,update}=useCommunityParams();
  const rising=params.get('rank')==='growth';
  return <div className="beta-discovery community">
    <h1 className="sr-only">音樂排行</h1>
    <BetaSegments label="排行方式" options={['總人氣','近期漲幅']} index={rising?1:0} onSelect={i=>update('rank',i?'growth':'')}/>
    {rising?<Growth/>:<Popular/>}
  </div>;
}
function Popular(){
  const query=useQuery(useMusicCatalogQuery(true));
  useBetaListPosition(query.isSuccess,'music-popular');
  if(query.isPending)return <LoadingNotice>正在讀取排行…</LoadingNotice>;
  if(query.error)return <Failure error={query.error} retry={()=>void query.refetch()}/>;
  const list=query.data.entries.filter(e=>e.count>0).sort((a,b)=>b.count-a.count).slice(0,20);
  if(!list.length)return <p role="status">尚無人選用音樂詞條。</p>;
  return <DiscoveryList label="總人氣">{list.map(row=>
    <DiscoveryRow key={row.id} to={entry(row.id)} title={row.name}
      art={<b className="rank-place">{list.findIndex(item=>row.count===item.count)+1}</b>}
      detail={<span className="rank-line" aria-hidden="true"><i style={{width:100*row.count/list[0]!.count+'%'}}/></span>}
      aside={row.count+' 人'}/>)}</DiscoveryList>;
}
function Growth(){
  const http=usePageHttp();
  const query=useQuery({queryKey:['music-trend'],queryFn:({signal})=>http.requestContract('GET /api/v2/music/trend',{signal}),staleTime:60000,refetchInterval:60000});
  useBetaListPosition(query.isSuccess,'music-rank');
  if(query.isPending)return <LoadingNotice>正在讀取排行…</LoadingNotice>;
  if(query.error)return <Failure error={query.error} retry={()=>void query.refetch()}/>;
  const {entries,points,recentEntries}=query.data;
  const {gains}=musicTrendSeries(points,entries);
  return <>
    <div><h2>選用漲幅</h2>
      {points.length>=2&&<small>{shoutDate(points[0]!.t)} 至 {shoutDate(points.at(-1)!.t)} · 各時段新增人數累計，減少不扣除</small>}
    </div>
    {gains.length?<DiscoveryList label="選用漲幅">{gains.map((row,i)=>
      <DiscoveryRow key={row.id} title={row.name} to={entry(row.id)} art={<b className="rank-place">{i+1}</b>}
        detail={'目前 '+row.count+' 人'} aside={<b className="rank-gain">+{row.gain}</b>}/>)}</DiscoveryList>:
      <p role="status">{points.length<2?'還需要更多取樣才能計算漲幅。':'這段時間沒有新增選用人數。'}</p>}
    {!!recentEntries.length&&<><h2>最近新增</h2><DiscoveryList label="最近新增">{recentEntries.map(row=>
      <DiscoveryRow key={row.id} title={row.name} to={entry(row.id)} art={<span className="discovery-record" aria-hidden="true"/>}
        detail={row.createdAt?shoutDate(row.createdAt):null} aside={row.count+' 人'}/>)}</DiscoveryList></>}
  </>;
}

function useCommunityParams(){
  const [params,set]=useSearchParams(),location=useLocation();
  function update(name:string,value:string){
    const next=new URLSearchParams(params);
    if(name==='tab'){next.delete('offset');next.delete('minLink');}
    if(name==='tab'||name==='minLink')next.delete('circle');
    if(value)next.set(name,value);else next.delete(name);
    set(next,{state:location.state,replace:true,preventScrollReset:true});
  }
  return {params,update,source:{betaFrom:location.pathname+location.search}};
}

function Posts({viewer,history}:{viewer:Member;history:boolean}){
  const {params,update,source}=useCommunityParams();
  const raw=Number(params.get('offset')),offset=Number.isInteger(raw)&&raw>0&&raw<=1000000?raw:0;
  const [denied,setDenied]=useState(false);
  const query=useQuery({queryKey:['private',viewer.scope,'music-shouts',viewer.musicEpoch,history,offset],
    queryFn:({signal})=>scopedHttp(viewer).requestContract(history?'GET /api/v2/music/shouts/history':'GET /api/v2/music/shouts',{signal,query:{offset,limit:10}}),
    refetchOnMount:'always',refetchInterval:60000,gcTime:0});
  const own=useQuery({queryKey:['private',viewer.scope,'music',viewer.musicEpoch],enabled:!history,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/music',{signal})});
  useBetaListPosition(query.isSuccess&&query.isFetchedAfterMount,viewer.scope);
  if(denied)return <BetaButton onClick={()=>window.location.reload()}>重新確認權限</BetaButton>;
  if(query.error)return <Failure error={query.error} retry={()=>void query.refetch()}/>;
  if(!query.isSuccess||!query.isFetchedAfterMount)return <LoadingNotice>正在讀取找搭子…</LoadingNotice>;
  const {items,total,now,nextAllowedAt}=query.data;
  return <>
    {!history&&(own.error?<Failure error={own.error} retry={()=>void own.refetch()}/>:own.data&&
      <Compose beta key={own.data.id} profileId={own.data.id} viewer={viewer} nextAllowedAt={nextAllowedAt} serverTime={now} onDenied={()=>setDenied(true)}/>)}
    <section aria-label={history?'歷史找搭子名單':'目前找搭子名單'} className="sheet posts">
      {items.map(item=><article key={item.id}>
        <header>
          {item.author?<Link to={profile(item.author.id)} state={source}><Avatar size={36} name={item.name} url={item.author.avatarUrl}/><strong>{item.name}</strong></Link>:<strong>{item.name}</strong>}
          {item.mine&&<small>我</small>}
          {item.author?.contactQQ&&<MemberContact name={item.name} qq={item.author.contactQQ}/>}
        </header>
        <p>{item.text}</p>
        <small>{shoutDate(item.createdAt)} · {item.archivedAt===null?'有效至 '+shoutDate(item.expiresAt):'已歸檔'}</small>
      </article>)}
      {!items.length&&<p role="status">{offset?'此頁已無內容。':history?'尚無歷史紀錄。':'目前沒有人在找搭子。'}</p>}
    </section>
    {(total>10||offset>0)&&<div className="row"><BetaButton variant="quiet" disabled={!offset} onClick={()=>update('offset',String(Math.max(0,offset-10)))}>上一頁</BetaButton>
      <small>第 {Math.floor(offset/10)+1} 頁</small>
      <BetaButton variant="quiet" disabled={offset+10>=total} onClick={()=>update('offset',String(offset+10))}>下一頁</BetaButton></div>}
  </>;
}

function CircleMembers({members,group}:{group:string;members:{id:string;name:string;avatarUrl?:string|undefined}[]}){
  const {params,update}=useCommunityParams();
  const all=params.get('circle')===group;
  const location=useLocation();
  return <>
    <div className="circle-members">{(all?members:members.slice(0,6)).map(m=>
      <Link key={m.id} to={profile(m.id)} state={{betaFrom:location.pathname+location.search}}>
        <Avatar name={m.name} size={30} url={m.avatarUrl}/><span>{m.name}</span>
      </Link>)}</div>
    {members.length>6&&<BetaButton variant="quiet" aria-expanded={all} onClick={()=>update('circle',all?'':group)}>{all?'收起':'查看全部 '+members.length+' 人'}</BetaButton>}
  </>;
}
function Circles({viewer}:{viewer:Member}){
  const {params,update,source}=useCommunityParams();
  const thresholds=[20,40,60,80,100],input=Number(params.get('minLink')),minLink=thresholds.includes(input)?input:40;
  const query=useQuery({queryKey:['private',viewer.scope,'music-circles',viewer.musicEpoch,minLink],
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/music/circles',{signal,query:{minLink}}),
    refetchOnMount:'always',refetchInterval:60000,gcTime:0});
  useBetaListPosition(query.isSuccess&&query.isFetchedAfterMount,viewer.scope);
  return <section aria-label="圈子名單" className="circle-groups">
    <div className="row"><h2>同好圈子</h2>
      <BetaSelect label="圈子連結門檻" value={String(minLink)} disabled={false}
        options={thresholds.map(t=>[String(t),'重合 '+t+'%'] as const)} onChange={v=>update('minLink',v)}/>
    </div>
    <small>與圈內任一人的音樂成分嚴格重合達到門檻，就會連入同一圈。</small>
    {query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:!query.isSuccess||!query.isFetchedAfterMount?<LoadingNotice>正在讀取圈子…</LoadingNotice>:<>
      {!query.data.clusters.length&&<p role="status">目前沒有符合門檻的圈子。</p>}
      {query.data.clusters.map((c,i)=><section className="sheet circle-set" key={c.members[0]?.id}>
        <div className="circle-topics">{c.tags.slice(0,3).map(t=>t.entries.length===1?
          <Link key={t.name} state={source} to={entry(t.entries[0]!.id)}>{t.name}</Link>:<b key={t.name}>{t.name}</b>)}<small>{c.size} 人</small></div>
        <CircleMembers group={String(i)} members={c.members}/>
      </section>)}
      {!!query.data.singleMembers.length&&<details className="sheet circle-set"><summary>未連入圈子 · {query.data.singles} 人</summary>
        <CircleMembers group="single" members={query.data.singleMembers}/></details>}
    </>}
  </section>;
}

export function MusicCommunity(){
  const location=useLocation(),{params,update}=useCommunityParams();
  const tabs=['','circles','history'],tab=Math.max(0,tabs.indexOf(params.get('tab')??''));
  const back=betaPersonalReturn(location.state?.betaFrom,'');
  return <div className="beta-discovery community">
    {back.startsWith('/beta/people')&&<BetaBack to={back} label={null}>返回同好</BetaBack>}
    <h1 className="sr-only">音樂社群</h1>
    <MusicMemberAccess>{viewer=><div className="community-content" key={viewer.scope+':'+viewer.musicEpoch}>
      <BetaSegments label="社群內容" options={['找搭子','圈子','歷史']} index={tab} onSelect={i=>update('tab',tabs[i]!)}/>
      {tab===1?<Circles viewer={viewer}/>:<Posts viewer={viewer} history={tab===2}/>}
    </div>}</MusicMemberAccess>
  </div>;
}
