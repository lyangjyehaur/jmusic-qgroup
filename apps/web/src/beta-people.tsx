import { useNextGathering } from './beta-interest-connections';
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
  const next=useNextGathering(viewer);
  const event=params.get('event')||next?.id||'',only=!!event&&(params.has('event')?params.get('scope')!=='all':params.get('scope')==='event');
  const back=betaPersonalReturn(location.state?.betaFrom,'/beta/activities/'+encodeURIComponent(event));
  const roster=useConnectionRoster(viewer,only?event:'');
  const ids=new Set(roster.isSuccess?roster.data.participants.filter(p=>p.status==='confirmed'&&p.attendance!=='absent').map(p=>p.connection?.profileId):[]);
  const anime=useAnimeConnections(viewer);

  const q=params.get('q')??'';
  const take=Number(params.get('take')),limit=Number.isSafeInteger(take)&&take>=24?Math.min(take,10000) :24;
  function update(key:string,value:string){const next=new URLSearchParams(params);if(key!=='take')next.delete('take');if(value)next.set(key,value);else next.delete(key);setParams(next,{replace:true,preventScrollReset:true,state:location.state});}
  function clear(){update('q','');input.current?.focus();}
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
    <div className="row">
      <h1>同好</h1>
      <BetaSelect label="推薦排序" value={sort} disabled={false}
        options={[['rare','共同項優先'],['familiar','熟悉度優先']]} onChange={value=>change(value==='familiar'?'familiar':'rare')}/>
    </div>
    {event&&<BetaSegments label="同好範圍" options={['全部',params.has('event')?'這場活動':'下一場活動']} index={only?1:0} onSelect={i=>update('scope',params.has('event')?(i?'':'all'):(i?'event':''))}/>}
    <div className="discovery-search"><Search className="icon" aria-hidden="true"/>
      <BetaInput ref={input} type="search" aria-label="搜尋同好" placeholder="稱呼或共同喜好" value={q} onChange={event=>update('q',event.target.value)}
        onKeyDown={event=>{if(event.key==='Escape'&&!event.nativeEvent.isComposing&&q){event.preventDefault();clear();}}}/>
      {q&&<BetaButton variant="icon" aria-label="清除搜尋" onClick={clear}><X className="icon"/></BetaButton>}
    </div>
    {only&&roster.error?<Failure error={roster.error} retry={()=>void roster.refetch()}/>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:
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
