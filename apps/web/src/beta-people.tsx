import { useMemo, useRef } from 'react';
import { createMusicSearchRank } from '@qgroup/domain';
import { Search, X } from 'lucide-react';
import { BetaButton, BetaInput } from './beta-ui';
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
  const q=params.get('q')??'';
  const take=Number(params.get('take')),limit=Number.isSafeInteger(take)&&take>=24?Math.min(take,10000) :24;
  function update(key:string,value:string){const next=new URLSearchParams(params);if(key!=='take')next.delete('take');if(value)next.set(key,value);else next.delete(key);setParams(next,{replace:true,preventScrollReset:true});}
  function clear(){update('q','');input.current?.focus();}
  const query=useQuery({queryKey:['private',viewer.scope,'music-matches',viewer.musicEpoch,sort,'exclude-removed'],
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/music/matches',{signal,query:{sort,excludeRemoved:'1'}}),
    refetchOnMount:'always',refetchInterval:30000});
  const ready=query.isSuccess&&query.isFetchedAfterMount;
  useBetaListPosition(ready,viewer.scope);
  const {matches=[],sparseMatches=[]}=query.data??{};
  const rank=useMemo(()=>createMusicSearchRank([...matches,...sparseMatches].map(row=>({id:row.member.id,name:row.member.name,aliases:row.shared.map(pick=>pick.name)}))),[matches,sparseMatches]);
  const filter=(items:typeof matches)=>items.map(row=>({row,rank:q?rank(row.member.id,q):0})).filter(value=>Number.isFinite(value.rank)).sort((a,b)=>a.rank-b.rank).map(value=>value.row);
  const found=filter(matches),sparse=filter(sparseMatches),total=found.length+sparse.length;
  const rows=(items:typeof matches)=>items.map(({member,shared,stats})=>
    <DiscoveryRow key={member.id} to={'/beta/people/'+encodeURIComponent(member.id)}
      art={<Avatar name={member.name} url={member.avatarUrl} size={44}/>}
      title={member.name} detail={shared.slice(0,3).map(pick=>pick.name).join(' · ')}
      aside={'共同 '+stats.sharedCount+' 項'}/>);
  return <div className="beta-discovery">
    <div className="row">
      <h1>同好</h1>
      <BetaSelect label="推薦排序" value={sort} disabled={false}
        options={[['rare','共同項優先'],['familiar','熟悉度優先']]} onChange={value=>change(value==='familiar'?'familiar':'rare')}/>
    </div>
    <div className="discovery-search"><Search className="icon" aria-hidden="true"/>
      <BetaInput ref={input} type="search" aria-label="搜尋同好" placeholder="稱呼或共同喜好" value={q} onChange={event=>update('q',event.target.value)}
        onKeyDown={event=>{if(event.key==='Escape'&&!event.nativeEvent.isComposing&&q){event.preventDefault();clear();}}}/>
      {q&&<BetaButton variant="icon" aria-label="清除搜尋" onClick={clear}><X className="icon"/></BetaButton>}
    </div>
    {query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:
      !ready?<LoadingNotice>正在尋找同好…</LoadingNotice>:
      !query.data.mine.length?<Link className="btn" to={betaMyMusic} state={{betaFrom:location.pathname+location.search}}>設定我的成分</Link>:
      !matches.length&&!sparseMatches.length?<p className="discovery-empty" role="status">目前沒有選擇相同詞條的同好。</p>:<>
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
