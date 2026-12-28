import { useEffect, useMemo, useRef, useState } from 'react';
import { createMusicSearchRank } from '@qgroup/domain';
import { BetaButton, BetaSegments } from './beta-ui';
import { useNextGathering } from './beta-interest-connections';
import { useConnectionRoster,useAnimeConnections } from './beta-event-connections';
import { BetaBack } from './beta-shell';
import { betaPersonalReturn } from './beta-personal-navigation';
import { useQuery } from '@tanstack/react-query';
import './beta-access.css';
import { Link, useLocation, useNavigate, useSearchParams } from './router';
import { Avatar } from './beta-avatar';
import { BetaShell } from './beta-shell';
import { DiscoveryList, DiscoveryRow } from './beta-discovery';
import { BetaSelect } from './beta-fields';
import { betaMyMusic } from './beta-personal-navigation';
import { useBetaListPosition } from './beta-list-navigation';
import { scopedHttp } from './http';
import { MemberAccess, MusicMemberAccess, type Member } from './member-access';
import { useMusicMatchSort } from './music-match-sort';
import { Failure, LoadingNotice } from './shared';
import { DiscoveryTools } from './beta-discovery-tools';
import { authHttp } from './auth-session';
import { errorText } from './language';
import { useAnimeRecord } from './use-anime-record';
import { BetaCheckbox } from './beta-fields';
import { DraftFeedback } from './draft-feedback';
import { animeStatuses } from './beta-anime-library';

function Suggestions({viewer}:{viewer:Member}) {
  const location=useLocation();
  const {sort,change}=useMusicMatchSort();
  const [params,setParams]=useSearchParams();
  const next=useNextGathering(viewer);
  const event=params.get('event')||next?.id||'',only=!!event&&(params.has('event')?params.get('scope')!=='all':params.get('scope')==='event');
  const back=betaPersonalReturn(location.state?.betaFrom,'/beta/activities/'+encodeURIComponent(event));
  const roster=useConnectionRoster(viewer,only?event:'');
  const ids=new Set(roster.isSuccess?roster.data.participants.filter(p=>p.status==='confirmed'&&p.attendance!=='absent').map(p=>p.connection?.profileId):[]);
  const anime=useAnimeConnections(viewer);

  const q=params.get('q')??'';
  const take=Number(params.get('take')),limit=Number.isSafeInteger(take)&&take>=24?Math.min(take,10000) :24;
  function update(key:string,value:string){const next=new URLSearchParams(params);if(key!=='take')next.delete('take');if(value)next.set(key,value);else next.delete(key);setParams(next,{replace:true,preventScrollReset:true,state:location.state});}
  const query=useQuery({queryKey:['private',viewer.scope,'music-matches',viewer.musicEpoch,sort,'exclude-removed','connections'],
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/music/matches',{signal,query:{sort,excludeRemoved:'1',connections:'1'}}),
    refetchOnMount:'always',refetchInterval:30000});
  const ready=query.isSuccess&&query.isFetchedAfterMount&&(!only||roster.isSuccess);
  useBetaListPosition(ready,viewer.scope);
  const {matches=[],sparseMatches=[]}=query.data??{};
  const {regular,limited,rank}=useMemo(()=>{
    const sharedShows=anime.isSuccess&&anime.data.shared?anime.data.matches:[];
    const shows=new Map(sharedShows.map(person=>[person.musicProfileId,person.anime]));
    const known=new Set([...matches,...sparseMatches].map(row=>row.member.id));
    const project=({member,shared,stats,upcoming}:typeof matches[number])=>{
      const titles=shows.get(member.id)?.map(item=>item.title)??[];
      return {id:member.id,name:member.name,avatar:member.avatarUrl,upcoming,count:stats.sharedCount+titles.length,
        aliases:[...shared.map(pick=>pick.name),...titles]};
    };
    const regular=matches.map(project),limited=sparseMatches.map(project);
    for(const person of sharedShows){
      const id=person.musicProfileId;
      if(!id||known.has(id)||!person.anime.length)continue;
      regular.push({id,name:person.name,avatar:undefined,upcoming:undefined,count:person.anime.length,aliases:person.anime.map(item=>item.title)});
    }
    return {regular,limited,rank:createMusicSearchRank([...regular,...limited])};
  },[matches,sparseMatches,anime.data,anime.isSuccess]);
  const filter=(items:typeof regular)=>items.filter(row=>!only||ids.has(row.id)).map(row=>({row,rank:q?rank(row.id,q):0}))
    .filter(value=>Number.isFinite(value.rank)).sort((a,b)=>a.rank-b.rank).map(value=>value.row);
  const found=filter(regular),sparse=filter(limited),total=found.length+sparse.length;
  const rows=(items:typeof regular)=>items.map(({id,name,avatar,count,aliases,upcoming})=>
    <DiscoveryRow key={id} to={'/beta/people/'+encodeURIComponent(id)}
      art={<Avatar name={name} url={avatar} size={44}/>}
      title={name} detail={aliases.slice(0,2).join(' · ')}
      aside={<>共同 {count} 項{upcoming&&<span className="duet-upcoming">即將同場</span>}</>}/>);
  return <div className="beta-discovery">
    {params.has('event')&&<BetaBack to={back} label={null}>返回活動</BetaBack>}
    {event&&<BetaSegments label="同好範圍" options={['全部',params.has('event')?'這場活動':'下一場活動']} index={only?1:0} onSelect={i=>update('scope',params.has('event')?(i?'':'all'):(i?'event':''))}/>}
    <DiscoveryTools q={q} label="搜尋同好" placeholder="稱呼、共同喜好或 QQ" change={value=>update('q',value)}
      action={/^\d{5,20}$/.test(q.trim())?<Lookup viewer={viewer} query={q.trim()}/>:undefined}>
      <BetaSelect label="推薦排序" value={sort} disabled={false}
        options={[['rare','共同項優先'],['familiar','熟悉度優先']]} onChange={value=>change(value==='familiar'?'familiar':'rare')}/>
    </DiscoveryTools>
    {only&&roster.error?<Failure error={roster.error} retry={()=>void roster.refetch()}/>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:
      !ready?<LoadingNotice>正在尋找同好…</LoadingNotice>:
      !query.data.mine.length&&!regular.length?<Link className="btn" to={betaMyMusic} state={{betaFrom:location.pathname+location.search}}>設定我的成分</Link>:
      !regular.length&&!limited.length?<p className="discovery-empty" role="status">目前沒有選擇相同詞條的同好。</p>:<>
        {!total&&<div className="discovery-empty"><p role="status">沒有符合的同好。</p>{q&&<BetaButton variant="quiet" onClick={()=>update('q','')}>清除搜尋</BetaButton>}</div>}
        {found.length>0&&<DiscoveryList label="同好推薦">{rows(found.slice(0,limit))}</DiscoveryList>}
        {sparse.length>0&&limit>found.length&&<><h2>資料較少的同好</h2>
          <DiscoveryList label="資料較少的同好">{rows(sparse.slice(0,Math.max(0,limit-found.length)))}</DiscoveryList></>}
        {total>limit&&<BetaButton variant="quiet" className="discovery-more" onClick={()=>update('take',String(limit+24))}>顯示更多（{limit} / {total}）</BetaButton>}
      </>}
  </div>;
}

function Lookup({viewer,query}:{viewer:Member;query:string}){
  const navigate=useNavigate(),location=useLocation(),active=useRef(true),generation=useRef(0);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{active.current=true;return()=>{active.current=false;generation.current++;};},[]);
  useEffect(()=>{generation.current++;setBusy(false);setError('');},[query]);
  async function find(compare:boolean){
    if(busy)return;
    const attempt=++generation.current;setBusy(true);setError('');
    try{
      const id=compare?(await authHttp(viewer).requestContract('POST /api/v2/music/compare',{body:{query}})).other.id:
        (await authHttp(viewer).requestContract('POST /api/v2/music/profiles/lookup',{body:{query}})).id;
      if(active.current&&generation.current===attempt)void navigate('/beta/people/'+encodeURIComponent(id)+(compare?'?compare=1':''),
        {state:{betaFrom:location.pathname+location.search+location.hash}});
    }catch(failure){if(active.current&&generation.current===attempt)setError(failure instanceof Error?errorText(failure):'查詢失敗，請重試。');}
    finally{if(active.current&&generation.current===attempt)setBusy(false);}
  }
  return <div className="discovery-lookup">
    <BetaButton variant="secondary" disabled={busy} aria-busy={busy} onClick={()=>void find(false)}>查詢 QQ 成分</BetaButton>
    <BetaButton variant="quiet" disabled={busy} onClick={()=>void find(true)}>比較成分</BetaButton>
    {error&&<p role="alert">{error}</p>}
  </div>;
}

function AnimeSuggestions({viewer}:{viewer:Member}){
  const location=useLocation(),[params,setParams]=useSearchParams(),q=params.get('q')??'';
  const {record,run}=useAnimeRecord(viewer,'home');
  const own=useQuery({queryKey:['private',viewer.scope,'anime'],retry:false,refetchOnMount:'always',
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/anime',{signal})});
  const query=useQuery({queryKey:['private',viewer.scope,'anime-matches'],retry:false,refetchOnMount:'always',refetchInterval:30000,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/anime/matches',{signal})});
  const ready=query.isSuccess&&query.isFetchedAfterMount;
  useBetaListPosition(ready,viewer.scope);
  const matches=query.data?.matches??[],rank=useMemo(()=>createMusicSearchRank(matches.map((row,index)=>({id:String(index),name:row.name,
    aliases:[...row.anime.map(entry=>entry.title),...row.songs.flatMap(song=>[song.title,song.artist])]}))),[matches]);
  const rows=matches.map((row,index)=>({row,index,rank:q?rank(String(index),q):0})).filter(row=>Number.isFinite(row.rank)).sort((a,b)=>a.rank-b.rank);
  const requested=Number(params.get('take')),take=Number.isSafeInteger(requested)&&requested>=24?Math.min(requested,10000):24;
  function update(key:string,value:string){const next=new URLSearchParams(params);if(key!=='take')next.delete('take');if(value)next.set(key,value);else next.delete(key);
    setParams(next,{replace:true,preventScrollReset:true,state:location.state});}
  return <div className="beta-discovery">
    <DiscoveryTools q={q} label="搜尋番劇同好" placeholder="稱呼、共同番劇或歌曲" change={value=>update('q',value)}>
      <Link className="quiet" to="/beta/me/anime" state={{betaFrom:location.pathname+location.search}}>我的番劇</Link>
    </DiscoveryTools>
    <DraftFeedback form={record} placement="inline"/>
    {record.value.pending&&!record.busy&&<BetaButton variant="secondary" disabled={record.unavailable} onClick={()=>void run(record.value.pending!,true)}>重試保存</BetaButton>}
    {query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:!ready?<LoadingNotice>正在尋找番劇同好…</LoadingNotice>:
      !query.data.shared?<div className="sheet discovery-sharing">
        <p>開啟分享後可查看共同觀看與會唱的同好，個人紀錄仍會保留。</p>
        {own.error?<Failure error={own.error} retry={()=>void own.refetch()}/>:own.isPending||!own.isFetchedAfterMount?<LoadingNotice>正在讀取分享設定…</LoadingNotice>:own.data&&<BetaCheckbox label="分享觀看與會唱標記" value={own.data.shared}
          disabled={record.locked} onChange={shared=>void run({path:'mine',key:crypto.randomUUID(),input:{command:'sharing',shared,revision:own.data!.revision}})}/>}
      </div>:rows.length?<ul className="sheet discovery-list" aria-label="番劇同好">{rows.slice(0,take).map(({row,index})=><li key={index}>
        <div className="discovery-anime-match">
          <div className="row">{row.musicProfileId?<Link className="quiet" to={'/beta/people/'+encodeURIComponent(row.musicProfileId)}
            state={{betaFrom:location.pathname+location.search}}><strong>{row.name}</strong></Link>:<strong>{row.name}</strong>}
            <small>{row.anime.length} 部共同番劇 · {row.songs.length} 首共同歌曲</small></div>
          {row.anime.slice(0,3).map(entry=><Link key={entry.id} className="quiet" to={'/beta/interests/anime/'+encodeURIComponent(entry.id)}
            state={{betaFrom:location.pathname+location.search}}>{entry.title}<small>{animeStatuses.find(([key])=>key===entry.myStatus)?.[1]} / {animeStatuses.find(([key])=>key===entry.theirStatus)?.[1]}{entry.bothLiked?' · 都喜歡':''}</small></Link>)}
          {row.songs.slice(0,2).map(song=><p key={song.id}>{song.title}<small>我：{song.myLevel==='yes'?'會唱':'部分會'} · 對方：{song.theirLevel==='yes'?'會唱':'部分會'}</small></p>)}
          {(row.anime.length>3||row.songs.length>2)&&<details><summary>更多共同項目</summary>
            {row.anime.slice(3).map(entry=><Link className="quiet" key={entry.id} to={'/beta/interests/anime/'+encodeURIComponent(entry.id)} state={{betaFrom:location.pathname+location.search}}>{entry.title}</Link>)}
            {row.songs.slice(2).map(song=><p key={song.id}>{song.title}</p>)}
          </details>}
        </div>
      </li>)}</ul>:<div className="discovery-empty"><p role="status">{q?'沒有符合的番劇同好。':'目前沒有共同觀看或共同會唱的項目。'}</p>
        {q?<BetaButton variant="quiet" onClick={()=>update('q','')}>清除搜尋</BetaButton>:<Link className="quiet" to="/beta/me/anime" state={{betaFrom:location.pathname+location.search}}>標記我的番劇</Link>}</div>}
    {rows.length>take&&<BetaButton variant="quiet" onClick={()=>update('take',String(take+24))}>顯示更多（{take} / {rows.length}）</BetaButton>}
  </div>;
}

export default function BetaPeople() {
  const location=useLocation(),[params,setParams]=useSearchParams(),anime=params.get('tab')==='anime';
  return <BetaShell legacy={anime?'/people/anime':'/people'}><div className="beta-discovery">
    <div className="row discovery-heading"><h1>同好</h1><BetaSegments label="同好類別" options={['音樂','番劇']} index={anime?1:0} onSelect={index=>{
      const next=new URLSearchParams(params);next.delete('q');next.delete('take');if(index)next.set('tab','anime');else next.delete('tab');
      setParams(next,{replace:true,state:location.state});
    }}/></div>
    {anime?<MemberAccess>{viewer=><AnimeSuggestions key={viewer.scope} viewer={viewer}/>}</MemberAccess>:
      <MusicMemberAccess heading={false}>{viewer=><Suggestions key={viewer.scope+':'+viewer.musicEpoch} viewer={viewer}/>}</MusicMemberAccess>}
  </div></BetaShell>;
}
