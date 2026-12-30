import { Disc3,MonitorPlay } from 'lucide-react';
import { useGatherings } from './beta-interest-connections';
import { useConnectionRoster,useAnimeConnections } from './beta-event-connections';
import { BetaBack } from './beta-shell';
import { betaPersonalReturn } from './beta-personal-navigation';
import { useMemo, useRef } from 'react';
import { createMusicSearchRank } from '@qgroup/domain';
import { Search, X } from 'lucide-react';
import { BetaButton, BetaInput, BetaSegments } from './beta-ui';
import { useQuery } from '@tanstack/react-query';
import './beta-access.css';
import { Link, useLocation, useSearchParams } from './router';
import { Avatar } from './beta-avatar';
import { BetaShell } from './beta-shell';
import { DiscoveryList, DiscoveryRow } from './beta-discovery';
import { BetaSelect } from './beta-fields';
import { betaMyMusic } from './beta-personal-navigation';
import { useBetaListPosition } from './beta-list-navigation';
import { scopedHttp } from './http';
import { MusicMemberAccess, type Member } from './member-access';
import { useMusicMatchSort } from './music-match-sort';
import { Failure, LoadingNotice } from './shared';

function Suggestions({viewer}:{viewer:Member}) {
  const location=useLocation();
  const {sort,change}=useMusicMatchSort();
  const [params,setParams]=useSearchParams(),input=useRef<HTMLInputElement>(null);
  const {feed,upcoming,recent}=useGatherings(viewer);
  const explicit=params.get('event'),scope=params.get('scope');
  const choices=scope==='recent'?recent:upcoming;
  const event=explicit||choices.find(e=>e.id===params.get('at'))?.id||choices[0]?.id||'';
  const only=explicit?scope!=='all':scope==='recent'||scope==='event';
  const back=betaPersonalReturn(location.state?.betaFrom,'/beta/activities/'+encodeURIComponent(event));
  const roster=useConnectionRoster(viewer,only?event:'');
  const present=roster.isSuccess&&roster.isFetchedAfterMount?roster.data.participants.filter(p=>p.status==='confirmed'&&p.attendance!=='absent'&&!p.accessState&&!p.participationNeedsReview):[];
  const ids=new Set(present.some(p=>p.isMe)?present.map(p=>p.connection?.profileId):[]);
  const anime=useAnimeConnections(viewer);

  const q=params.get('q')??'';
  const take=Number(params.get('take')),limit=Number.isSafeInteger(take)&&take>=24?Math.min(take,10000) :24;
  function update(key:string,value:string){const next=new URLSearchParams(params);if(key!=='take')next.delete('take');
    if(key==='scope'&&!explicit){
      const first=value==='recent'?recent[0]:value==='event'?upcoming[0]:undefined;
      if(first)next.set('at',first.id);else next.delete('at');
    }
    if(value)next.set(key,value);else next.delete(key);setParams(next,{replace:true,preventScrollReset:true,state:location.state});}
  function clear(){update('q','');input.current?.focus();}
  const query=useQuery({queryKey:['private',viewer.scope,'music-matches',viewer.musicEpoch,sort,'exclude-removed','connections'],
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/music/matches',{signal,query:{sort,excludeRemoved:'1',connections:'1'}}),
    refetchOnMount:'always',refetchInterval:30000});
  const pendingScope=only&&!explicit&&(feed.isPending||feed.hasNextPage);
  const ready=query.isSuccess&&query.isFetchedAfterMount&&!pendingScope&&(!only||!event||roster.isSuccess&&roster.isFetchedAfterMount);
  useBetaListPosition(ready,viewer.scope);
  const {matches=[],sparseMatches=[]}=query.data??{};
  const {regular,limited,rank}=useMemo(()=>{
    const sharedShows=anime.isSuccess&&anime.data.shared?anime.data.matches:[];
    const shows=new Map(sharedShows.map(person=>[person.musicProfileId,person.anime]));
    const known=new Set([...matches,...sparseMatches].map(row=>row.member.id));
    const project=({member,shared,stats,upcoming}:typeof matches[number])=>{
      const titles=shows.get(member.id)?.map(item=>item.title)??[];
      return {id:member.id,name:member.name,avatar:member.avatarUrl,upcoming,count:stats.sharedCount+titles.length,
        aliases:[...shared.map(pick=>pick.name),...titles],music:shared.map(pick=>pick.name),titles};
    };
    const regular=matches.map(project),limited=sparseMatches.map(project);
    for(const person of sharedShows){
      const id=person.musicProfileId;
      if(!id||known.has(id)||!person.anime.length)continue;
      regular.push({id,name:person.name,avatar:undefined,upcoming:undefined,count:person.anime.length,music:[],titles:person.anime.map(item=>item.title),aliases:person.anime.map(item=>item.title)});
    }
    return {regular,limited,rank:createMusicSearchRank([...regular,...limited])};
  },[matches,sparseMatches,anime.data,anime.isSuccess]);
  const filter=(items:typeof regular)=>items.filter(row=>!only||ids.has(row.id)).map(row=>({row,rank:q?rank(row.id,q):0}))
    .filter(value=>Number.isFinite(value.rank)).sort((a,b)=>a.rank-b.rank).map(value=>value.row);
  const found=filter(regular),sparse=filter(limited),total=found.length+sparse.length;
  const rows=(items:typeof regular)=>items.map(({id,name,avatar,count,music,titles,upcoming})=>
    <DiscoveryRow key={id} to={'/beta/people/'+encodeURIComponent(id)}
      art={<Avatar name={name} url={avatar} size={44}/>}
      title={name} detail={<span className="peer-topics">
        {!!music.length&&<span><Disc3 aria-hidden="true"/>{music.slice(0,titles.length?1:2).join(' · ')}</span>}
        {!!titles.length&&<span><MonitorPlay aria-hidden="true"/>{titles.slice(0,music.length?1:2).join(' · ')}</span>}
      </span>}
      aside={<>共同 {count} 項{upcoming&&<span className="duet-upcoming">即將同場</span>}</>}/>);
  return <div className="beta-discovery">
    {explicit&&<BetaBack to={back} label={null}>{back.startsWith('/beta/interests/')?'返回興趣':'返回活動'}</BetaBack>}
    <div className="row">
      <h1>同好</h1>
      <BetaSelect label="推薦排序" value={sort} disabled={false}
        options={[['rare','共同項優先'],['familiar','熟悉度優先']]} onChange={value=>change(value==='familiar'?'familiar':'rare')}/>
    </div>
    {explicit?<BetaSegments label="同好範圍" options={['全部','這場活動']} index={only?1:0} onSelect={i=>update('scope',i?'':'all')}/>:
      (!!upcoming.length||!!recent.length||only)&&<BetaSegments label="同好範圍" options={['全部','即將同場','最近同場']} index={!only?0:scope==='recent'?2:1}
        onSelect={i=>update('scope',i===2?'recent':i?'event':'')}/>}
    {only&&!explicit&&!!event&&<div className="peer-event"><BetaSelect label="同場活動" disabled={choices.length===1}
      options={choices.map(e=>[e.id,e.startsAt.slice(5,10)+' · '+e.title] as const)} value={event} onChange={id=>update('at',id)}/>
      <Link className="peer-event-link" to={'/beta/activities/'+encodeURIComponent(event)} state={{betaFrom:location.pathname+location.search}}>查看活動</Link></div>}
    {!only&&<nav className="peer-links" aria-label="社群工具">
      <Link to="/beta/interests/music?section=community" state={{betaFrom:location.pathname+location.search}}>找搭子</Link>
      <Link to="/beta/interests/music?section=community&tab=circles" state={{betaFrom:location.pathname+location.search}}>同好圈子</Link>
    </nav>}
    <div className="discovery-search"><Search className="icon" aria-hidden="true"/>
      <BetaInput ref={input} type="search" aria-label="搜尋同好" placeholder="稱呼或共同喜好" value={q} onChange={event=>update('q',event.target.value)}
        onKeyDown={event=>{if(event.key==='Escape'&&!event.nativeEvent.isComposing&&q){event.preventDefault();clear();}}}/>
      {q&&<BetaButton variant="icon" aria-label="清除搜尋" onClick={clear}><X className="icon"/></BetaButton>}
    </div>
    {only&&!explicit&&feed.error?<Failure error={feed.error} retry={()=>void feed.refetch()}/>:
      pendingScope?<LoadingNotice>正在核對同場活動…</LoadingNotice>:only&&!event?<p className="discovery-empty" role="status">沒有符合的活動。</p>:only&&roster.error?<Failure error={roster.error} retry={()=>void roster.refetch()}/>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:
      !ready?<LoadingNotice>正在尋找同好…</LoadingNotice>:
      !query.data.mine.length&&!regular.length?<Link className="btn" to={betaMyMusic} state={{betaFrom:location.pathname+location.search}}>設定我的成分</Link>:
      !regular.length&&!limited.length?<p className="discovery-empty" role="status">目前沒有選擇相同詞條的同好。</p>:<>
        {!total&&<p className="discovery-empty" role="status">沒有符合的同好。</p>}
        {found.length>0&&<DiscoveryList label="同好推薦">{rows(found.slice(0,limit))}</DiscoveryList>}
        {sparse.length>0&&limit>found.length&&<><h2>資料較少的同好</h2>
          <DiscoveryList label="資料較少的同好">{rows(sparse.slice(0,Math.max(0,limit-found.length)))}</DiscoveryList></>}
        {total>limit&&<BetaButton variant="quiet" className="discovery-more" onClick={()=>update('take',String(limit+24))}>顯示更多（{limit} / {total}）</BetaButton>}
      </>}
  </div>;
}

export default function BetaPeople() {
  return <BetaShell legacy="/people"><MusicMemberAccess>
    {viewer=><Suggestions key={viewer.scope+':'+viewer.musicEpoch} viewer={viewer}/>}
  </MusicMemberAccess></BetaShell>;
}
