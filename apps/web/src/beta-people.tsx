import { useQuery } from '@tanstack/react-query';
import './beta-access.css';
import { Link, useLocation } from './router';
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
  const query=useQuery({queryKey:['private',viewer.scope,'music-matches',viewer.musicEpoch,sort],
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/music/matches',{signal,query:{sort}}),
    refetchOnMount:'always'});
  const ready=query.isSuccess&&query.isFetchedAfterMount;
  useBetaListPosition(ready,viewer.scope);
  const {matches=[],sparseMatches=[]}=query.data??{};
  const rows=(items:typeof matches)=>items.map(({member,shared,stats})=>
    <DiscoveryRow key={member.id} to={'/people/'+encodeURIComponent(member.id)}
      art={<Avatar name={member.name} url={member.avatarUrl} size={44}/>}
      title={member.name} detail={shared.slice(0,3).map(pick=>pick.name).join(' · ')}
      aside={'共同 '+stats.sharedCount+' 項'}/>);
  return <div className="beta-discovery">
    <div className="row">
      <h1>同好</h1>
      <BetaSelect label="推薦排序" value={sort} disabled={false}
        options={[['rare','共同項優先'],['familiar','熟悉度優先']]} onChange={change}/>
    </div>
    {query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:
      !ready?<LoadingNotice>正在尋找同好…</LoadingNotice>:
      !query.data.mine.length?<Link className="btn" to={betaMyMusic} state={{betaFrom:location.pathname+location.search}}>設定我的成分</Link>:
      !matches.length&&!sparseMatches.length?<p className="discovery-empty" role="status">目前沒有選擇相同詞條的同好。</p>:<>
        {matches.length>0&&<DiscoveryList label="同好推薦">{rows(matches)}</DiscoveryList>}
        {sparseMatches.length>0&&<><h2>資料較少的同好</h2>
          <DiscoveryList label="資料較少的同好">{rows(sparseMatches)}</DiscoveryList></>}
      </>}
  </div>;
}

export default function BetaPeople() {
  return <BetaShell legacy="/people"><MusicMemberAccess>
    {viewer=><Suggestions key={viewer.scope+':'+viewer.musicEpoch} viewer={viewer}/>}
  </MusicMemberAccess></BetaShell>;
}
