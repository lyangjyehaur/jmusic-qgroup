import {useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {ChevronRight} from 'lucide-react';
import {attending,useBetaActivityFeed} from './beta-activity-feed';
import {useAnimeConnections,useConnectionRoster} from './beta-event-connections';
import {BetaButton} from './beta-ui';
import {BetaDialog} from './beta-dialog';
import {Link,useLocation} from './router';
import type {Member} from './member-access';
import {Avatar} from './beta-avatar';
import {scopedHttp} from './http';

export function useGatherings(viewer:Member){
 const feed=useBetaActivityFeed(viewer,1,'','all');
 const all=feed.isSuccess&&!feed.hasNextPage?feed.data.pages.flatMap(p=>p.events).filter(e=>e.myRegistration==='confirmed'&&e.phase!=='cancelled'&&e.phase!=='draft'):[];
 all.sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
 return {feed,upcoming:all.filter(attending),recent:all.filter(e=>!attending(e)).reverse()};
}
export function useNextGathering(viewer:Member){
 const feed=useBetaActivityFeed(viewer,1,'','all',1);
 if(!feed.isSuccess)return;
 const agenda=feed.data.pages[0]?.agenda;
 // A partial home agenda may contain only drafts or tentative places.
 // If this server has no home view, wait for the original paged list.
 if(!agenda&&feed.hasNextPage)return;
 return (agenda??feed.data.pages.flatMap(p=>p.events)).filter(e=>attending(e)&&e.myRegistration==='confirmed')
  .sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt))[0];
}

export function InterestConnections({viewer,topic}:{viewer:Member;topic:'music'|'anime'}){
 const next=useNextGathering(viewer);
 const roster=useConnectionRoster(viewer,next?.id??'');
 const present=roster.isSuccess&&roster.isFetchedAfterMount?roster.data.participants.filter(p=>!p.accessState&&!p.participationNeedsReview&&p.status==='confirmed'&&p.attendance!=='absent'):[];
 const participants=present.some(p=>p.isMe)?present.filter(p=>!p.isMe&&p.connection):[];
 const enabled=!!participants.length;
 const music=useQuery({queryKey:['private',viewer.scope,'music-matches',viewer.musicEpoch,'rare','exclude-removed','connections'],
   enabled:enabled&&topic==='music',gcTime:0,retry:false,refetchInterval:30000,
   queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/music/matches',{signal,query:{sort:'rare',excludeRemoved:'1',connections:'1'}})});
 const anime=useAnimeConnections(viewer,enabled&&topic==='anime');
 const location=useLocation(),trigger=useRef<HTMLElement|null>(null);
 const [choice,setChoice]=useState(''),[all,setAll]=useState(false);
 if(!next||!enabled)return null;
 const people=new Map(participants.map(p=>[p.connection!.profileId,p]));
 const items=new Map<string,{id:string;title:string;peers:typeof participants}>();
 function add(profile:string|null,id:string,title:string){
  const person=profile&&people.get(profile);
  if(!person)return;
  const row=items.get(id)??{id,title,peers:[]};
  row.peers.push(person);items.set(id,row);
 }
 if(topic==='music'&&music.isSuccess){
  for(const row of [...music.data.matches,...music.data.sparseMatches]){
   for(const pick of row.shared)add(row.member.id,pick.id,pick.name);
  }
 }
 if(topic==='anime'&&anime.isSuccess&&anime.data.shared){
  for(const row of anime.data.matches)for(const show of row.anime)add(row.musicProfileId,show.id,show.title);
 }
 if(!items.size)return null;
 const list=[...items.values()].sort((a,b)=>b.peers.length-a.peers.length);
 const selected=items.get(choice);
 const state={betaFrom:location.pathname+location.search+location.hash};
 return <section className="sheet duet-box interest-connections">
  <div className="row"><h2>同場喜好</h2><Link className="peer-match" state={state} to={'/beta/people?'+new URLSearchParams({event:next.id})}>{next.title}<ChevronRight className="icon"/></Link></div>
  {list.slice(0,all?list.length:2).map(item=><BetaButton key={item.id} variant="plain" className="duet-track" aria-haspopup="dialog"
   onClick={event=>{trigger.current=event.currentTarget;setChoice(item.id);}}>
   <span className="faces">{item.peers.slice(0,3).map(p=><Avatar key={p.id} name={p.name} url={p.avatarUrl} size={26}/>)}</span>
   <span><b>{item.title}</b><small>{item.peers.length} 位同場同好</small></span><ChevronRight className="icon"/>
  </BetaButton>)}
  {list.length>2&&<BetaButton variant="quiet" aria-expanded={all} onClick={()=>setAll(!all)}>{all?'收起':'查看全部 '+list.length+' 項'}</BetaButton>}
  {selected&&<BetaDialog title={selected.title} closeLabel="關閉同場同好" returnFocus={trigger} onClose={()=>setChoice('')}>
   <Link className="quiet" to={'/beta/interests/'+topic+'/'+encodeURIComponent(selected.id)} state={state}>查看{topic==='music'?'音樂詞條':'番劇'}<ChevronRight className="icon"/></Link>
   <p>這場也喜歡的人 · {selected.peers.length} 人</p>
   {selected.peers.map(p=><Link className="duet-track" key={p.id} to={'/beta/people/'+encodeURIComponent(p.connection!.profileId)} state={state}>
    <Avatar name={p.name} url={p.avatarUrl} size={36}/><span>{p.name}</span><ChevronRight className="icon"/>
   </Link>)}
  </BetaDialog>}
 </section>;
}
