import { useBetaListPosition } from './beta-list-navigation';
import { musicLevelLabel } from './music-levels';
import { BetaSelect } from './beta-fields';
import { BetaContact } from './beta-contact';
import { useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import type { MusicComparison } from '@qgroup/contracts';
import { Link,useLocation,useParams,useSearchParams } from './router';
import { BetaBack,BetaShell } from './beta-shell';
import { PairSongs,useEventSongs,useConnectionRoster,useAnimeConnections } from './beta-event-connections';
import { animeStatuses } from './beta-anime-library';
import { activityDisplayDate } from './activity-summary';
import { betaPersonalReturn,betaMyAnime } from './beta-personal-navigation';
import { CalendarDays,ChevronRight } from 'lucide-react';
import { BetaSegments,BetaButton } from './beta-ui';
import { betaDiscoveryReturn } from './beta-discovery-navigation';
import { MusicMemberAccess,type Member } from './member-access';
import { Avatar } from './beta-avatar';
import { Failure,LoadingNotice } from './shared';
import { scopedHttp } from './http';
import './beta-discovery.css';
import './beta-discovery-detail.css';
function Degree({level,who}:{level:number|null;who:string}){return <small className="discovery-degree" data-who={who==='我'?'mine':'other'}><span><span className="discovery-sr">{who}：</span>{level?musicLevelLabel(level):"未選擇"}</span><span className="discovery-degree-meter" aria-hidden="true">{[1,2,3,4].map(step=><i key={step} data-filled={level!==null&&step<=level||undefined}/>)}</span></small>;}
type Pick=z.infer<typeof MusicComparison>['mine'][number]|z.infer<typeof MusicComparison>['shared'][number];
function Picks({items,shared=false,side='other'}:{items:Pick[];shared?:boolean;side?:'mine'|'other'}){const location=useLocation();return <ul className="discovery-picks">{items.map(pick=><li key={pick.id}><Link to={'/beta/interests/music/'+encodeURIComponent(pick.id)} state={{betaFrom:location.pathname+location.search+location.hash}}>{pick.name}</Link><div className="discovery-degrees">{(shared||side==='mine')&&<Degree who="我" level={'myLevel' in pick?pick.myLevel:pick.level}/>} {(shared||side==='other')&&<Degree who="對方" level={'theirLevel' in pick?pick.theirLevel:pick.level}/>}</div></li>)}</ul>;}
function SharedSongs({viewer,event,from,profile}:{profile:string;viewer:Member;event:{id:string;title:string;attendeeId:string};from:string}){
  const roster=useConnectionRoster(viewer,event.id);
  const members=roster.isSuccess&&roster.isFetchedAfterMount?roster.data.participants.filter(p=>!p.accessState&&p.status==='confirmed'&&p.attendance!=='absent'&&!p.participationNeedsReview):[];
  const self=members.find(p=>p.isMe);
  const pair=members.find(p=>p.id===event.attendeeId&&p.connection?.profileId===profile);
  const songs=useEventSongs(viewer,event.id,!!roster.data?.hasPlaylist&&!!self&&!!pair);
  if(roster.isError)return <Failure error={roster.error} retry={()=>void roster.refetch()}/>;
  if(!roster.isSuccess||!roster.isFetchedAfterMount)return <LoadingNotice>正在核對同場名單…</LoadingNotice>;
  if(!self||!pair)return null;
  if(!roster.data.hasPlaylist)return <p className="duet-muted">這場活動沒有歌單。</p>;
  if(songs.isError)return <Failure error={songs.error} retry={()=>void songs.refetch()}/>;
  if(!songs.isSuccess)return <LoadingNotice>正在讀取同場歌單…</LoadingNotice>;
  if(!songs.data.enabled||!songs.data.songs.some(s=>s.status==='selected'))return <p className="duet-muted">這場活動尚無歌曲。</p>;
  return <div className="shared-set"><PairSongs data={songs.data} self={self.id} pair={pair.id} from={from}/></div>;
}

const statuses=Object.fromEntries(animeStatuses);
const levels={yes:'會唱',partial:'會部分',no:'不會',unknown:'未標記'};
function Person({viewer,id}:{viewer:Member;id:string}){
  const location=useLocation(),[params,setParams]=useSearchParams(),compare=params.get('compare')==='1';
  const from=location.pathname+location.search+location.hash;
  const shows=params.get('topic')==='anime';
  const anime=useAnimeConnections(viewer);
  const shared=anime.isSuccess&&anime.data.shared?anime.data.matches.find(m=>m.musicProfileId===id):undefined;
  function toggleComparison(){
    const next=new URLSearchParams(params);
    if(compare)next.delete('compare');else next.set('compare','1');
    setParams(next,{replace:true,preventScrollReset:true,state:location.state});
  }
  const profile=useQuery({queryKey:['private',viewer.scope,'member-music',viewer.musicEpoch,id,'exclude-removed','connections'],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/music/profiles/:id',{signal,params:{id},query:{excludeRemoved:'1',connections:'1'}}),refetchOnMount:'always',refetchInterval:30000,gcTime:0});
  const own=useQuery({queryKey:['private',viewer.scope,'music',viewer.musicEpoch],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/music',{signal})});
  const isSelf=own.data?.id===id;
  const comparison=useQuery({queryKey:['private',viewer.scope,'profile-card-comparison',viewer.musicEpoch,id,'exclude-removed'],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/music/profiles/:id/comparison',{signal,params:{id},query:{excludeRemoved:'1'}}),refetchOnMount:'always',refetchInterval:30000,enabled:!!profile.data&&!profile.error&&own.isSuccess&&!isSelf,gcTime:0});
  useBetaListPosition(profile.isSuccess&&profile.isFetchedAfterMount&&(isSelf||comparison.isFetchedAfterMount&&comparison.isSuccess),viewer.scope+':'+viewer.musicEpoch,true);
  if(own.error)return <Failure error={own.error} retry={()=>void own.refetch()}/>;
  if(profile.isPending||!profile.isFetchedAfterMount)return <LoadingNotice>正在讀取成分…</LoadingNotice>;
  if(profile.error)return <Failure error={profile.error} retry={()=>void profile.refetch()}/>;
  const person=profile.data,events=person.sharedActivities??[];
  const upcoming=events.filter(e=>!e.past),past=events.filter(e=>e.past).reverse();
  const source=betaPersonalReturn(location.state?.betaFrom,'');
  const origin=new URLSearchParams(source.split('?')[1]);
  const sourceId=origin.get('event')||origin.get('at');
  const ordered=[...upcoming,...past];
  const event=ordered.find(e=>e.id===params.get('gathering'))??ordered.find(e=>sourceId===e.id||source.split(/[?#]/)[0]==='/beta/activities/'+encodeURIComponent(e.id))??ordered[0];
  return <><section className="sheet"><div className="discovery-detail-heading"><Avatar name={person.name} url={person.avatarUrl} size={60}/><div><h1>{person.name}</h1>{comparison.isFetchedAfterMount&&!comparison.error&&comparison.data&&<p className="discovery-detail-meta">共同音樂 {comparison.data.stats.sharedCount} 項{shared?.anime.length?' · '+shared.anime.length+' 部番劇':''}</p>}</div></div>
    {person.note&&<p className="discovery-detail-note">{person.note}</p>}
    {(person.contactQQ||person.gender)&&<details><summary>成分資料</summary><dl>{person.gender&&<div><dt>性別</dt><dd>{person.gender}</dd></div>}{person.contactQQ&&<div><dt>QQ</dt><dd><BetaContact qq={person.contactQQ}/></dd></div>}</dl></details>}
  </section>
  <div className="connection-grid" data-shared={!!event||undefined}><div>
  {!isSelf&&<section className="sheet"><div className="discovery-section-title">
    <h2>共同喜好</h2>
    <BetaSegments label="共同喜好分類" options={['音樂','番劇']} index={shows?1:0} onSelect={index=>{
      const next=new URLSearchParams(params);
      if(index)next.set('topic','anime');else next.delete('topic');
      setParams(next,{replace:true,preventScrollReset:true,state:location.state});
    }}/>
  </div>
  {shows?anime.isPending?<LoadingNotice>正在讀取共同番劇…</LoadingNotice>:anime.error?<Failure error={anime.error} retry={()=>void anime.refetch()}/>:!anime.data.shared?
    <Link className="quiet" to={betaMyAnime} state={{betaFrom:from}}>開啟番劇分享後查看共同喜好<ChevronRight className="icon"/></Link>:
    !shared?<p className="duet-muted">目前沒有雙方都分享的共同番劇或歌曲。</p>:<>
      <ul className="discovery-picks">{shared.anime.map(item=><li key={item.id}>
        <Link to={'/beta/interests/anime/'+encodeURIComponent(item.id)} state={{betaFrom:from}}>{item.title}</Link>
        <small>我 · {statuses[item.myStatus]}　對方 · {statuses[item.theirStatus]}{item.bothLiked&&' · 都喜歡'}</small>
      </li>)}</ul>
      {!!shared.songs.length&&<><h2>共同會唱</h2><ul className="discovery-picks">{shared.songs.map(s=><li key={s.id}>
        <b>{s.title} · {s.artist}</b><small>我 · {levels[s.myLevel]}　對方 · {levels[s.theirLevel]}</small>
      </li>)}</ul></>}
    </>:<>
    {comparison.isSuccess&&comparison.isFetchedAfterMount&&<BetaButton variant="quiet" aria-expanded={compare} onClick={toggleComparison}>{compare?'收起比較':'比較成分'}</BetaButton>}
  {comparison.isPending||!comparison.isFetchedAfterMount?<LoadingNotice>正在讀取共同喜好…</LoadingNotice>:comparison.error?<Failure error={comparison.error} retry={()=>void comparison.refetch()}/>:<>
    {comparison.data.stats.lowData&&<p className="discovery-detail-meta" role="status">成分資料較少：我 {comparison.data.stats.mineCount} 項，對方 {comparison.data.stats.theirsCount} 項。</p>}
    {comparison.data.shared.length?<><div className="discovery-degrees discovery-columns" aria-hidden="true"><span>我</span><span>對方</span></div><Picks items={compare||params.has('full')?comparison.data.shared:comparison.data.shared.slice(0,5)} shared/>
      {!compare&&comparison.data.shared.length>5&&<BetaButton className="all-picks" variant="quiet" aria-expanded={params.has('full')} onClick={()=>{
        const next=new URLSearchParams(params);
        if(next.has('full'))next.delete('full');else next.set('full','1');
        setParams(next,{replace:true,preventScrollReset:true,state:location.state});
      }}>{params.has('full')?'收起':'全部 '+comparison.data.shared.length+' 項共同音樂'}</BetaButton>}</>:<p role="status">沒有共同選擇的詞條。</p>}
    {compare&&<><p className="duet-muted">音樂匹配度 {comparison.data.stats.matchPercent}%</p><h2>只有我選擇</h2><Picks items={comparison.data.onlyMine} side="mine"/><h2>只有對方選擇</h2><Picks items={comparison.data.onlyTheirs}/></>}
  </>}</>}</section>}
  {(!compare&&!shows||isSelf)&&<section className="sheet"><details><summary>音樂成分 · {person.selections.length} 項</summary><ul className="discovery-picks">{person.selections.map(pick=><li key={pick.entryId}><Link to={'/beta/interests/music/'+encodeURIComponent(pick.entryId)} state={{betaFrom:location.pathname+location.search+location.hash}}>{pick.name}</Link><Degree who={isSelf?'我':'對方'} level={pick.level}/></li>)}</ul></details></section>}
  </div>
  {!isSelf&&event&&<aside>
    <section className="sheet duet-box profile-event">
      <div className="row"><h2>共同活動</h2><small>{ordered.length} 場</small></div>
      {ordered.length>1&&<BetaSelect value={event.id} label="查看同場歌單" disabled={false}
        options={ordered.map(e=>[e.id,activityDisplayDate(e.startsAt,e.timezone)+' · '+e.title] as const)}
        onChange={value=>{
          const next=new URLSearchParams(params);next.set('gathering',value);
          setParams(next,{replace:true,preventScrollReset:true,state:location.state});
        }}/>}
      <Link className="duet-track" to={'/beta/activities/'+encodeURIComponent(event.id)} state={{betaFrom:from}}>
        <CalendarDays className="icon"/><span><b>{ordered.length===1?event.title:'查看活動'}</b>
          <small>{ordered.length===1&&activityDisplayDate(event.startsAt,event.timezone)+' · '}{event.past?'已結束':'已報名'}</small>
        </span><ChevronRight className="icon"/>
      </Link>
      <SharedSongs key={event.id} viewer={viewer} profile={id} event={event} from={from}/>
    </section>
  </aside>}
  </div></>;
}
export default function BetaPerson(){const {id=''}=useParams(),location=useLocation(),back=betaDiscoveryReturn(location.state?.betaFrom,betaPersonalReturn(location.state?.betaFrom,'/beta/people'));return <BetaShell focusPage legacy={'/people/'+encodeURIComponent(id)}><div className="discovery-detail connection-profile"><BetaBack to={back} label={null}>返回</BetaBack><MusicMemberAccess>{viewer=><Person key={viewer.scope+':'+viewer.musicEpoch+':'+id} viewer={viewer} id={id}/>}</MusicMemberAccess></div></BetaShell>;}
