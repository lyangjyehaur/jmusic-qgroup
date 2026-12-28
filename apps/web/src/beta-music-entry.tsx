import { useBetaListPosition } from './beta-list-navigation';
import { MemberContact } from './beta-contact';
import { BetaButton } from './beta-ui';
import { useQuery } from '@tanstack/react-query';
import { Link,useLocation,useParams,useSearchParams } from './router';
import { BetaBack,BetaShell } from './beta-shell';
import { DiscoveryList,DiscoveryRow } from './beta-discovery';
import { betaDiscoveryReturn } from './beta-discovery-navigation';
import { betaMyMusic } from './beta-personal-navigation';
import { MusicTranslation,MusicNameDetails } from './music-name-display';
import { categoryLabel } from './music-category';
import { useMusicCatalogQuery } from './music-catalog-query';
import { MusicMemberAccess,type Member } from './member-access';
import { Avatar } from './beta-avatar';
import { Failure,LoadingNotice } from './shared';
import { scopedHttp } from './http';
import './beta-discovery-detail.css';
import {EntryChoice} from './beta-entry-choice';
function Members({viewer,id}:{viewer:Member;id:string}){
  const query=useQuery({queryKey:['private',viewer.scope,'music-entry-members',viewer.musicEpoch,id,'exclude-removed'],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/music/entries/:id/members',{signal,params:{id},query:{excludeRemoved:'1'}}),refetchOnMount:'always',gcTime:0});
  const location=useLocation(),[params,setParams]=useSearchParams();
  const batch=24, requested=Number(params.get('take'));
  const take=Number.isSafeInteger(requested)&&requested>=batch?requested:batch;
  function more(){
    const next=new URLSearchParams(params);
    next.set('take',String(take+batch));
    setParams(next,{replace:true,state:location.state,preventScrollReset:true});
  }
  useBetaListPosition(query.isSuccess&&query.isFetchedAfterMount,viewer.scope+':'+viewer.musicEpoch);
  if(query.isPending||!query.isFetchedAfterMount)return <LoadingNotice>正在讀取選取者…</LoadingNotice>;
  if(query.error)return <Failure error={query.error} retry={()=>void query.refetch()}/>;
  const {members}=query.data;
  if(!members.length)return <p role="status">尚無人選用此詞條。</p>;
  return <>
    <DiscoveryList label="同樣喜歡的成員">
      {members.slice(0,take).map(member=><DiscoveryRow key={member.id} to={'/beta/people/'+encodeURIComponent(member.id)}
        art={<Avatar name={member.name} url={member.avatarUrl} size={40}/>} title={member.name} detail={null}
        action={member.contactQQ&&<MemberContact name={member.name} qq={member.contactQQ}/>}/>)}
    </DiscoveryList>
    {members.length>take&&<BetaButton className="discovery-more" variant="quiet" onClick={more}>顯示更多（還有 {members.length-take} 人）</BetaButton>}
  </>;
}
export default function BetaMusicEntry(){
  const {id=''}=useParams(),location=useLocation(),back=betaDiscoveryReturn(location.state?.betaFrom,'/beta/interests/music');
  const query=useQuery({...useMusicCatalogQuery(true),refetchOnMount:'always'}),entry=query.data?.entries.find(value=>value.id===id),from=location.pathname+location.search+location.hash;
  return <BetaShell legacy={'/music/entries/'+encodeURIComponent(id)} focusPage><div className="discovery-detail">
    <BetaBack to={back} label={null}>返回</BetaBack>
    {query.isPending?<LoadingNotice>正在讀取詞條…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:!entry?<p role="status">這個詞條不存在或已刪除。</p>:<>
      <section className="sheet"><div className="discovery-detail-heading"><span className="discovery-record" data-tone={(entry.category.codePointAt(0)??0)%5} aria-hidden="true"/><div><h1>{entry.name}</h1><MusicTranslation entry={entry}/><p className="discovery-detail-meta">{entry.kind==='main'?'領域':categoryLabel(entry.category)} · {entry.count} 人</p></div></div>
        <EntryChoice entry={entry} entries={query.data!.entries}/>
        <div className="discovery-detail-actions"><Link className="quiet" to={betaMyMusic+'?'+new URLSearchParams({returnTo:from})} state={{betaFrom:from}}>編輯我的成分</Link></div>
        {(entry.creatorName||entry.aliases.length||entry.names)&&<details><summary>詞條資料</summary><dl><MusicNameDetails entry={entry}/>{entry.creatorName&&<div><dt>建立者</dt><dd>{entry.creatorName}</dd></div>}</dl></details>}
      </section>
      <section className="sheet"><h2>同樣喜歡的成員</h2><MusicMemberAccess purpose="查看選取者">{viewer=><Members key={viewer.scope+':'+viewer.musicEpoch+':'+id} viewer={viewer} id={id}/>}</MusicMemberAccess></section>
    </>}
  </div></BetaShell>;
}
