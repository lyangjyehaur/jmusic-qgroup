import type {MouseEventHandler} from 'react';
import {useQuery} from '@tanstack/react-query';
import type {Viewer} from '@qgroup/contracts';
import {ArrowRight,ChevronRight,Mic2,Music2} from 'lucide-react';
import {Link,useLocation} from './router';
import {scopedHttp} from './http';
import {duets,songLink,type Playlist} from './beta-duets';
import {Avatar} from './beta-avatar';
import './beta-connections.css';

export function useEventSongs(viewer:Viewer,id:string,enabled:boolean){
 return useQuery({queryKey:['private',viewer.scope,'playlist',id],enabled:viewer.authenticated&&enabled,
  queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/playlist',{params:{id},signal}),
  staleTime:15000,retry:false,refetchInterval:60000});
}

export function PairSongs({data,self,pair,from,remember}:{remember?:MouseEventHandler;data:Playlist;self:string;pair:string;from:string}){
 const list=duets(data,self,pair);
 if(!data.enabled||!data.songs.some(s=>s.status==='selected'))return null;
 return <section className="duet-box">
  <div className="row"><h3>這場可以一起唱</h3><small>{list.length} 首</small></div>
  {list.length?<>{list.slice(0,2).map(s=><Link key={s.id} className="duet-track" onClick={remember} to={songLink(data.id,{pair,track:s.id})} state={{betaFrom:from}}>
    <span className="duet-cover"/><span><b>{s.title}</b><small>{s.artist}</small></span><ChevronRight className="icon"/>
   </Link>)}
   <Link className="btn" onClick={remember} to={songLink(data.id,{pair})} state={{betaFrom:from}}>查看兩人的歌單<ArrowRight className="icon"/></Link>
  </>:<p className="duet-muted">還沒有兩人都標記會唱的歌。</p>}
 </section>;
}

export function EventConnections({viewer,id,people,hasPlaylist}:{viewer:Viewer;id:string;hasPlaylist:boolean;people:{id:string;isMe:boolean;name:string;avatarUrl:string;status:string;connection?:{shared:string[]}}[]}){
 const location=useLocation(),self=people.find(p=>p.isMe&&p.status==='confirmed');
 const query=useEventSongs(viewer,id,!!self&&hasPlaylist);
 const data=hasPlaylist&&query.isSuccess&&query.data?.enabled?query.data:null;
 const selected=data?.songs.filter(s=>s.status==='selected')??[];
 const list=data&&self?duets(data,self.id):[];
 const peers=people.filter(p=>p.status==='confirmed'&&p.connection?.shared.length);
 const from=location.pathname+location.search;
 if(!self||(!selected.length&&!peers.length))return null;
 const state={betaFrom:from};
 return <div className="event-connections">
  {!!selected.length&&<Link className="sheet mobile-song-link" to={songLink(id,{together:!!list.length})} state={state}><Music2 className="icon"/><b>活動歌單</b><small>{list.length?list.length+' 首可一起唱':selected.length+' 首'}</small><ChevronRight className="icon"/></Link>}
  {!!selected.length&&<section className="sheet duet-box">
   <Link to={songLink(id)} className="row duet-head" state={state}><h2><Music2 className="icon"/>活動歌單</h2><small>{selected.length} 首 <ChevronRight className="icon"/></small></Link>
   {list.slice(0,2).map(s=><Link className="duet-track" key={s.id} to={songLink(id,{track:s.id,together:true})} state={state}>
    <span className="duet-cover"/><span><b>{s.title}</b><small>{s.artist}</small></span><ChevronRight className="icon"/>
   </Link>)}
   {list.length?<Link to={songLink(id,{together:true})} className="btn" state={state}><Mic2 className="icon"/>一起唱 · {list.length} 首</Link>:
    null}
  </section>}
  {!!peers.length&&<Link className="sheet duet-peers" to={'/beta/people?'+new URLSearchParams({event:id})} state={state}>
    <span className="faces">{peers.slice(0,3).map(p=><Avatar key={p.id} name={p.name} url={p.avatarUrl} size={26}/>)}</span>
    <b>這場的同好</b><ChevronRight className="icon"/>
  </Link>}
 </div>;
}

export function useConnectionRoster(viewer:Viewer,id:string){
 return useQuery({queryKey:['private',viewer.scope,'activity-roster',id,'access','connections',viewer.authenticated?viewer.musicEpoch:0],
  enabled:!!id,staleTime:0,gcTime:0,retry:false,refetchInterval:60000,
  queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/roster',{params:{id},query:{includeAccess:'1',...(viewer.authenticated?{connections:'1' as const}:{})},signal})});
}

export function useAnimeConnections(viewer:Viewer,enabled=true){
 return useQuery({queryKey:['private',viewer.scope,'anime-matches','connections',viewer.authenticated?viewer.musicEpoch:0],
  enabled:viewer.authenticated&&enabled,refetchInterval:30000,gcTime:0,retry:false,
  queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/anime/matches',{signal,query:{excludeRemoved:'1'}})});
}

// Both personal sections share the authorized roster and song query. Never
// substitute a managed guest's answers for the member's own replies.
export function usePersonalPlaylist(viewer:Viewer,id:string){
 const roster=useConnectionRoster(viewer,id);
 const person=roster.isSuccess?roster.data.participants.find(p=>p.isMe&&p.status==='confirmed'&&!p.participationNeedsReview&&!p.accessState):undefined;
 const enabled=!!person&&!!roster.data?.hasPlaylist;
 const query=useEventSongs(viewer,id,enabled);
 const data=enabled&&query.isSuccess&&query.data.enabled?query.data:null;
 const canReply=!!data?.people.some(p=>p.id===person?.id&&p.canReply);
 const selected=data?.songs.filter(s=>s.status==='selected')??[];
 const replies=selected.map(s=>s.replies.find(r=>r.attendeeId===person?.id));
 const mine=selected.filter((_,i)=>replies[i]?.wants);
 const known=replies.filter(r=>r?.level==='yes').length;
 const unanswered=replies.filter(r=>!r||r.level==='unknown').length;
 const canFill=canReply&&!data?.locked&&!data?.blocker&&unanswered>0;
 return {person,selected,mine,known,unanswered,canFill,canReply};
}

export function MyEventSongs({viewer,id,title}:{viewer:Viewer;id:string;title:string}){
 const {selected,mine,known,unanswered,canFill,canReply}=usePersonalPlaylist(viewer,id);
 if(!selected.length)return null;
 const state={betaFrom:'/beta/me'},to=songLink(id);
 return <div className="duet-box my-duets">
  <Link className="row duet-head" to={to} state={state}><b>{title}</b><small>{selected.length} 首 <ChevronRight className="icon"/></small></Link>
  {canReply&&<div className="home-song-links" role="group" aria-label={title+'的歌曲回覆'}>
    {known>0&&<Link to={to+'&mix=known'} state={state}>會唱 {known}</Link>}
    {mine.length>0&&<Link to={to+'&mix=mine'} state={state}>想唱 {mine.length}</Link>}
    {canFill&&<Link className="pending-songs" to={to+'&mix=unanswered'} state={state}>待填 {unanswered}</Link>}
  </div>}
  {canReply&&mine.slice(0,2).map(s=><Link key={s.id} className="duet-track" to={songLink(id,{track:s.id})+'&mix=mine'} state={state}>
    <span className="duet-cover"/><span><b>{s.title}</b><small>{s.artist}</small></span><ChevronRight className="icon"/>
  </Link>)}
 </div>;
}
