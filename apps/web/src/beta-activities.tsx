import { BetaSurface } from './beta-dialog';
import './beta-activities.css';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams, useViewTransitionState } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowLeft, CalendarDays, Check, ChevronDown, ChevronRight, MapPin, Plus, Search, X } from 'lucide-react';
import type { z } from 'zod';
import type { ActivityRoster, ActivityView, ListedActivity, Viewer } from '@qgroup/contracts';
import { scopedHttp } from './http';
import { Failure, LoadingNotice, useSession } from './shared';
import { activityDisplayTimeParts } from './activity-summary';
import { wallDate } from './activity-schedule';
import { activityCategoryLabel } from './activity-categories';
import { useActivityDetailRefresh } from './activity-detail-refresh';
import { BetaRegistration } from './activity-registration';
import { BetaCreate } from './activity-drafts';
import { LegacyLocalGuard } from './legacy-local-guard';
import { loginLink } from './auth-session';
import { uiText } from './language';

const base = '/beta/activities';
type Event = z.infer<typeof ListedActivity>;
type Participants = z.infer<typeof ActivityRoster>['participants'];
const past = (e:ActivityView) => e.archived || e.estimatedOver || ['ended','cancelled'].includes(e.phase);
const full = (e:ActivityView) => e.waiting>0 || (e.capacity>0 && e.confirmed>=e.capacity);
const count = (e:ActivityView) => e.confirmed+(e.capacity?' / '+e.capacity:'')+uiText(' 人參加');
const motion = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function calendar(event:ActivityView) {
  let date=event.startsAt.slice(0,10), today=wallDate(Date.now()).slice(0,10);
  try {
    if(event.timezone && /(?:Z|[+-]\d\d:\d\d)$/.test(event.startsAt)) {
      date=wallDate(event.startsAt,event.timezone).slice(0,10);
      today=wallDate(Date.now(),event.timezone).slice(0,10);
    }
  } catch { /* Preserve the original calendar day for imported times. */ }
  const label=(date.slice(0,4)===today.slice(0,4)?'':date.slice(0,4)+'年')+
    Number(date.slice(5,7))+'月'+Number(date.slice(8,10))+'日';
  const week='星期'+'日一二三四五六'[new Date(date+'T12:00:00Z').getUTCDay()];
  const time=activityDisplayTimeParts(event,'compact');
  return {date,label,week,today:date===today,range:time.startClock?time.startClock+' – '+time.endText:time.date+' · '+time.duration};
}

function Avatar({name,url,size}:{name:string;url?:string;size:number}) {
  const [failed,setFailed]=useState('');
  const style={'--d':size+'px','--t':((name.codePointAt(0)??0)*109+28)%360} as CSSProperties;
  return <span className="avatar" aria-hidden="true" style={style}>{Array.from(name)[0]}
    {url && failed!==url && <img src={url} alt="" decoding="async" loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(url)}/>}
  </span>;
}
function Faces({people,large=false}:{people:Participants;large?:boolean}) {
  const confirmed=people.filter(p=>p.status==='confirmed').sort((a,b)=>Number(b.isMe)-Number(a.isMe));
  return confirmed.length?<span className="faces">{confirmed.slice(0,large?6:4).map(p=>
    <Avatar key={p.id} size={large?30:23} name={p.name} url={p.avatarUrl}/>)}</span>:null;
}
function Badge({event:e}:{event:Event}) {
  if(past(e))return <span className="badge">{e.phase==='cancelled'?'已取消':'已結束'}</span>;
  if(e.myRegistration==='waiting')return <span className="badge warn">{e.myWaitingPosition?'候補第 '+e.myWaitingPosition+' 位':'候補'}</span>;
  if(e.myRegistration==='confirmed')return <span className="badge yes"><Check className="icon"/>已報名</span>;
  if(e.myRegistration==='tentative')return <span className="badge warn">待確認</span>;
  if(e.phase==='ongoing')return <span className="badge live"><i/>進行中</span>;
  if(!e.registrationOpen)return <span className="badge">報名截止</span>;
  if(full(e))return <span className="badge warn">已滿額</span>;
  if(e.capacity && e.capacity-e.confirmed<=3)return <span className="badge warn">還有 {e.capacity-e.confirmed} 個名額</span>;
  return null;
}

// Only visible cards need the member-only metadata. Share the authorized
// detail and roster caches so opening a card doesn't start another waterfall.
function useEvent(viewer:Viewer,id:string,visible=true) {
  const http=scopedHttp(viewer.scope);
  const detail=useQuery({queryKey:['private',viewer.scope,'activity',id],enabled:visible,staleTime:30000,
    queryFn:({signal})=>http.requestContract('GET /api/v2/activities/:id',{params:{id},signal})});
  const roster=useQuery({queryKey:['private',viewer.scope,'activity-roster',id],enabled:visible,staleTime:30000,
    queryFn:({signal})=>http.requestContract('GET /api/v2/activities/:id/roster',{params:{id},signal})});
  return {detail,roster};
}
function Card({event:e,viewer}:{event:Event;viewer:Viewer}) {
  const node=useRef<HTMLAnchorElement>(null),[visible,setVisible]=useState(false);
  useEffect(()=>{
    const observer=new IntersectionObserver(([entry])=>setVisible(!!entry?.isIntersecting),{rootMargin:'130px'});
    observer.observe(node.current!);
    return ()=>observer.disconnect();
  },[]);
  const {detail,roster}=useEvent(viewer,e.id,visible && viewer.authenticated);
  const owner=detail.data?.capabilities?.ownerName;
  const url=base+'/'+encodeURIComponent(e.id),moving=useViewTransitionState(url);
  return <Link ref={node} to={url} viewTransition={motion()} state={{betaList:true}}
    className={'card'+(past(e)?' past':'')+(moving?' moving':'')}>
    <div className="row"><span className="time">{calendar(e).range}</span><Badge event={e}/></div>
    <h2>{e.title}</h2>
    {viewer.authenticated && <div className="meta host">{owner && <><Avatar size={18} url={detail.data?.ownerAvatarUrl} name={owner}/><span>{owner} 發起</span></>}</div>}
    <div className="meta"><MapPin className="icon"/><span>{e.location||'地點待定'}</span></div>
    <div className="row bottom"><span className="flex"><Faces people={roster.data?.participants??[]}/><span className="count">{count(e)}</span></span>
      <span className="action">{past(e)||e.myRegistration||!e.registrationOpen?'查看詳情':full(e)?'加入候補':'報名'}<ChevronRight className="icon"/></span>
    </div>
  </Link>;
}

function Timeline({viewer,tab,q}:{viewer:Viewer;tab:number;q:string}) {
  const mine=tab===1,location=useLocation();
  const list=useInfiniteQuery({
    queryKey:['private',viewer.scope,'kimi-activities','beta',tab,q],
    initialPageParam:1,refetchInterval:60000,enabled:!mine||viewer.authenticated,
    queryFn:async({pageParam:page,signal})=>{
      const http=scopedHttp(viewer.scope);
      if(mine) return http.requestContract('GET /api/v2/me/activities',{query:{page,q,status:'all'},signal});
      return http.requestContract('GET /api/v2/activities',{query:{page,q,status:'all',period:tab===2?'history':'upcoming'},signal});
    },
    getNextPageParam:last=>last.hasMore?last.page+1:undefined,
  });
  // Personal pages also include hosted activities, drafts and old events.
  // Filter the full result, not just the first page of twenty.
  useEffect(()=>{
    if(mine&&list.hasNextPage&&!list.isFetching&&!list.isError)void list.fetchNextPage();
  },[mine,list.hasNextPage,list.isFetching,list.isError,list.fetchNextPage]);
  const ready=!!list.data;
  useLayoutEffect(()=>{
    if(!ready)return;
    const saved=positions.get(location.key);
    if(saved!==undefined)window.scrollTo(0,saved);
    return ()=>{ if(positions.size>40)positions.clear(); positions.set(location.key,window.scrollY); };
  },[ready,location.key]);
  if(mine&&!viewer.authenticated)return <Link className="quiet" to={loginLink(base+location.search)}>登入查看已報名活動</Link>;
  if(list.isPending)return <LoadingNotice>正在讀取活動…</LoadingNotice>;
  const events=new Map<string,Event>();
  for(const page of list.data?.pages??[])for(const e of page.events){
    if(!mine||(!past(e)&&e.phase!=='draft'&&e.myRegistration))events.set(e.id,e);
  }
  const ordered=Array.from(events.values());
  if(mine)ordered.sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
  const groups=new Map<string,Event[]>();
  for(const event of ordered){
    const {date}=calendar(event);
    if(!groups.has(date))groups.set(date,[]);
    groups.get(date)!.push(event);
  }
  return <>
    {Array.from(groups,([date,items],i)=>{
      const d=calendar(items[0]!);
      return <section key={tab+date} className="slot snap" style={{'--i':i} as CSSProperties}>
        <div className={'day'+(d.today?' today':'')}><b>{d.today?'今天':d.label}</b><small>{d.today?d.label+' · ':''}{d.week}</small></div>
        <div className="stack">{items.map(e=><Card key={e.id} event={e} viewer={viewer}/>)}</div>
      </section>;
    })}
    {list.error?<Failure error={list.error} retry={()=>void (list.isFetchNextPageError?list.fetchNextPage():list.refetch())}/>:
      list.hasNextPage?<button className="quiet more-events" disabled={list.isFetching} onClick={()=>void list.fetchNextPage()}>{list.isFetching?'正在讀取…':'更多活動'}</button>:
      !events.size&&<div className="blank">{q?'找不到符合的活動':mine?'你還沒有報名近期活動':'目前沒有活動'}</div>}
  </>;
}
const positions=new Map<string,number>();

function Description({title,text}:{title:string;text:string}) {
  const [expanded,setExpanded]=useState(false);
  if(!text)return null;
  const long=text.length>100||text.split('\n').length>4;
  return <section className="desc"><h2>{title}</h2>
    <p className={'para'+(long&&!expanded?' clamped':'')}>{text}</p>
    {long&&<button className="read-more" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'收起':'展開全部'}<ChevronDown className="icon"/></button>}
  </section>;
}
function Roster({event,people}:{event:ActivityView;people:Participants}) {
  if(!people.length)return <h2>還沒有人報名</h2>;
  return <details className="roster"><summary>{count(event)}{event.waiting?' · '+event.waiting+' 人候補':''}<ChevronDown className="icon"/><Faces people={people} large/></summary>
    <ul className="members">{people.map(p=><li key={p.id}><Avatar name={p.name} url={p.avatarUrl} size={32}/><span>{p.name}{p.isMe?'（我）':''}</span>
      <small>{p.status==='waiting'?'候補 '+(p.waitingPosition??''):p.status==='tentative'?'待確認':''}</small></li>)}</ul>
  </details>;
}
function Back({label}:{label:React.ReactNode}) {
  const navigate=useNavigate(),location=useLocation();
  return <div className="row top"><button className="quiet" onClick={()=>{
    if(location.state?.betaList)void navigate(-1);
    else void navigate(base,{replace:true});
  }}><ArrowLeft className="icon"/>活動列表</button><small>{label}</small></div>;
}
function Detail({id,viewer}:{id:string;viewer:Viewer}) {
  const {detail,roster}=useEvent(viewer,id);
  useActivityDetailRefresh(id,viewer.scope,viewer.authenticated,true);
  const moving=useViewTransitionState(base+'/'+encodeURIComponent(id));
  const event=detail.data;
  if(!event)return <><Back label="活動詳情"/>{detail.error?<Failure error={detail.error} retry={()=>void detail.refetch()}/>:<LoadingNotice>正在讀取活動…</LoadingNotice>}</>;
  const d=calendar(event),owner=event.capabilities?.ownerName;
  return <><Back label={activityCategoryLabel(event.category)}/>
    <div className="beta-detail">
      <section className={'sheet info'+(moving?' moving':'')}><h1>{event.title}</h1>
        <div className="detailrow"><span className="tile"><CalendarDays className="icon"/></span><div><b>{d.label} · {d.week}</b><small>{d.range}</small></div></div>
        <div className="detailrow"><span className="tile"><MapPin className="icon"/></span><b>{event.location||'地點待定'}</b></div>
        {owner&&<div className="detailrow"><Avatar size={40} url={event.ownerAvatarUrl} name={owner}/><div><b>{owner}</b><small>發起者</small></div></div>}
        {(event.description||event.feePolicy)&&<div className="divider"/>}
        <Description title="費用" text={event.feePolicy}/><Description title="活動說明" text={event.description}/>
      </section>
      <aside className="side">
        <section className="sheet rsvp" aria-live="polite">
          {detail.error?<Failure error={detail.error} retry={()=>void detail.refetch()}/>:
           past(event)||event.phase==='draft'?<><h2>{event.phase==='cancelled'?'活動已取消':event.phase==='draft'?'活動草稿':'活動已結束'}</h2><p>{event.cancellationReason||'報名已關閉。'}</p></>:
           viewer.authenticated?<BetaRegistration event={event} viewer={viewer} waiting={full(event)} self={roster.data?.participants.find(p=>p.isMe)}/>:
           <Link className="btn big" to={loginLink(base+'/'+encodeURIComponent(id))}>登入報名</Link>}
        </section>
        <section className="sheet">{roster.error?<Failure error={roster.error} retry={()=>void roster.refetch()}/>:roster.data?<Roster event={event} people={roster.data.participants}/>:<h2>{count(event)}</h2>}</section>
      </aside>
    </div></>;
}

export default function BetaActivities({create=false}:{create?:boolean}) {
  const {id}=useParams(),session=useSession(),viewer=session.data;
  const [params,setParams]=useSearchParams(),location=useLocation();
  const tab=params.get('tab')==='mine'?1:params.get('tab')==='past'?2:0;
  const list=!id&&!create,q=params.get('q')?.slice(0,100)??'';
  const [searching,setSearching]=useState(!!q),[input,setInput]=useState(q);
  const field=useRef<HTMLInputElement>(null),main=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    if(!list)window.scrollTo(0,0);
    main.current?.focus({preventScroll:true});
  },[location.pathname,list]);
  useEffect(()=>{setInput(q);if(q)setSearching(true);},[q]);
  useEffect(()=>{
    if(!list||!searching||input===q)return;
    const timer=setTimeout(()=>{
      const next=new URLSearchParams(params);
      if(input)next.set('q',input);else next.delete('q');
      setParams(next,{replace:true,preventScrollReset:true});
    },220);
    return ()=>clearTimeout(timer);
  },[input,q,list,searching,params,setParams]);
  function closeSearch(){
    setSearching(false);setInput('');
    const next=new URLSearchParams(params);next.delete('q');setParams(next,{replace:true});
  }
  useEffect(()=>{
    if(!list)return;
    const shortcut=(e:KeyboardEvent)=>{
      if(e.isComposing||e.defaultPrevented)return;
      if(e.key==='Escape'&&searching){closeSearch();return;}
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'||e.key==='/'&&document.activeElement!==field.current){
        e.preventDefault();setSearching(true);field.current?.focus();
      }
    };
    window.addEventListener('keydown',shortcut);return ()=>window.removeEventListener('keydown',shortcut);
  });
  if(!viewer)return session.error?<Failure error={session.error} retry={()=>void session.refetch()}/>:null;
  return <BetaSurface.Provider value={true}><div className="beta-app">
    <header className="row beta-header">
      <div className="flex"><Link className="beta-brand" to={base}><svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><g transform="rotate(-14 16 16)" fill="currentColor"><rect x="2" y="11" width="4.2" height="11" rx="2.1"/><rect x="8" y="5" width="4.2" height="23" rx="2.1"/><rect x="14" y="1" width="4.2" height="30" rx="2.1"/><rect x="20" y="7" width="4.2" height="19" rx="2.1"/><rect x="26" y="12" width="4.2" height="9" rx="2.1"/></g></svg>群聚</Link>
        <span className="tag">Beta · <Link title="切換至舊版" to={location.pathname.slice(5)}>舊版</Link></span></div>
      {list&&<div className="flex"><button className="quiet circle" aria-label="搜尋活動" aria-expanded={searching} onClick={()=>searching?closeSearch():setSearching(true)}><Search className="icon"/></button>
        <Link className="btn" state={{betaList:true}} to={base+'/new'}><Plus className="icon"/>發起活動</Link></div>}
    </header>
    <main id="main" ref={main} tabIndex={-1} key={location.pathname} className={list?'':'nav-in'}>
      {create?<div className="compose"><Back label={<Link className="quiet" to="/me/activities/drafts">活動草稿</Link>}/><LegacyLocalGuard><BetaCreate/></LegacyLocalGuard></div>:
        id?<Detail key={viewer.scope+id} id={id} viewer={viewer}/>:<>
          <div className="row heading"><h1>活動</h1><div className="segments" role="group" aria-label="活動範圍">
            <div className="switch" style={{transform:'translateX('+tab*100+'%)'}}/>
            {[uiText('近期'),uiText('已報名'),uiText('往期')].map((label,i)=><button key={label} aria-pressed={tab===i} onClick={()=>{
              const next=new URLSearchParams(params);
              if(i)next.set('tab',i===1?'mine':'past');else next.delete('tab');
              setParams(next,{replace:true});
            }}>{label}</button>)}
          </div></div>
          {searching&&<div className="find"><Search className="icon"/><input type="search" ref={field} autoFocus value={input} onChange={e=>setInput(e.target.value)} maxLength={100} placeholder="搜尋活動或地點" aria-label="搜尋活動或地點"/>
            <button className="quiet circle" aria-label="關閉搜尋" onClick={closeSearch}><X className="icon"/></button></div>}
          <Timeline viewer={viewer} tab={tab} q={q.trim()}/>
        </>}
    </main>
  </div></BetaSurface.Provider>;
}
