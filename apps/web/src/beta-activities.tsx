import { ParticipantView, useParticipantView } from './activity-action-context';
import { useActivityMode } from './beta-management-mode';
import { BetaButton, BetaInput, BetaSegments } from './beta-ui';
import { PlanningCreate, PlanningDetail } from './beta-plans';
import { PlanCards } from './beta-plan-results';
import { usePlans } from './beta-planning';
import { ListLiveLink } from './beta-list-tools';
import { BetaSelect } from './beta-fields';
import { useGroupPage } from './group-page-context';
import { betaPersonalReturn } from './beta-personal-navigation';
import { cardFaces } from './beta-card-faces';
import { Avatar } from './beta-avatar';
import { BetaRoster } from './beta-roster';
import { BetaBack, BetaShell } from './beta-shell';
import { activityTask, isJoinPage, betaActivities as base, betaDrafts, betaLoginLink, betaChildState } from './beta-navigation';
import './beta-activities.css';
import './beta-activity-stages.css';
import './beta-tasks.css';
import './beta-access.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { closedActivity, participationStage } from './beta-participation';
import { betaRosterIntent } from './beta-roster-navigation';
import { MyArrangements } from './beta-my-arrangements';
import { Share2,Wallet, Navigation } from 'lucide-react';
import { FeeShortcut } from './beta-activity-fees';
import { RepeatActivity } from './beta-repeat';
import { ActivityNavigation } from './beta-activity-navigation';
import { BetaWorkspaceLoader } from './beta-workspace-loader';
import './beta-activity-workspace.css';
import { Link, useLocation, useHref, useNavigate, useParams, useSearchParams, useViewTransitionState } from './router';
import { hasBetaListPosition, useBetaListPosition } from './beta-list-navigation';
import { attending, past, useBetaActivityFeed } from './beta-activity-feed';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Check, ChevronDown, ChevronRight, MapPin, Plus, SlidersHorizontal, Search, X, MicVocal, Utensils, Dumbbell, Compass, Gamepad2, Calendar, Pencil, UsersRound } from 'lucide-react';
import type { z } from 'zod';
import type { ActivitiesQuery, ActivityRoster, ActivityView, ListedActivity, Viewer } from '@qgroup/contracts';
import { scopedHttp } from './http';
import { Failure, LoadingNotice, useSession } from './shared';
import { activityDisplayTimeParts } from './activity-summary';
import { wallDate } from './activity-schedule';
import { activityCategoryLabel } from './activity-categories';
import { useActivityDetailRefresh } from './activity-detail-refresh';
import { BetaRegistration } from './activity-registration';
import { BetaCreate, BetaQuickArrangementEditor } from './activity-drafts';
import { betaQuickFields, type BetaQuickField } from './beta-quick-arrangement';
import { LegacyLocalGuard } from './legacy-local-guard';
import { uiText } from './language';
import { BetaActivityManagement } from './beta-activity-management';
import { betaActivityLegacyDestination } from './beta-notification-navigation';

type Event = z.infer<typeof ListedActivity>;
type Status = z.infer<typeof ActivitiesQuery>['status'];
const statusLabels:readonly (readonly [Status,string])[]=[
  ['all','全部狀態'],['open','報名中'],['full','已額滿'],['paused','未開放報名'],['ongoing','進行中'],
  ['ended','已結束或超時'],['unformed','未成團'],['cancelled','已取消'],['archived','已歸檔'],
];
const statusOptions=(tab:number)=>statusLabels.filter(([status],index)=>status==='all'||tab===2||(tab===3?index>=5:index<5));
type Participants = z.infer<typeof ActivityRoster>['participants'];
const full = (e:ActivityView) => e.waiting>0 || (e.capacity>0 && e.confirmed>=e.capacity);
const count = (e:ActivityView) => e.confirmed+(e.capacity?' / '+e.capacity:'')+uiText(' 人參加');
const motion = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const categoryIcons=new Map([
  ['约K',MicVocal],['聚餐',Utensils],['运动',Dumbbell],['出游',Compass],['游戏',Gamepad2],
]);

function CardCategory({category}:{category:string}){
  const Icon=categoryIcons.get(category)??Calendar;
  return <span className="category"><Icon className="icon" aria-hidden="true"/>{activityCategoryLabel(category)||uiText('其他')}</span>;
}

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

function Faces({people,detail,total}:{people:Participants|undefined;detail:ActivityView|undefined;total:number}) {
  const faces=people&&detail?cardFaces(people,detail.capabilities?.ownerName,detail.ownerAvatarUrl):null;
  if(!total)return null;
  return <span className="faces" aria-hidden="true">{Array.from({length:Math.min(total,4)},(_,index)=>{
    if(faces?.length===0&&index===0)return <span key="group" className="avatar face-slot"><UsersRound size={14}/></span>;
    const person=faces?.[index];
    return person?<Avatar key={person.id} size={23} name={person.name} url={person.avatarUrl}/>:
      <span key={'slot'+index} className="avatar face-slot" data-empty={!!faces||undefined}/>;
  })}</span>;
}
function Badge({event:e,closed}:{event:Event;closed:ReturnType<typeof closedActivity>}) {
  if(closed)return <span className="badge">{closed.badge}</span>;
  if(e.myConfirmationState==='pending')return <span className="badge warn">確認新安排</span>;
  if(e.myRegistration==='waiting')return <span className="badge warn">{e.myWaitingPosition?'候補第 '+e.myWaitingPosition+' 位':'候補'}</span>;
  if(e.phase==='ongoing'&&e.myRegistration!=='tentative')return <span className="badge live"><i/>進行中</span>;
  if(e.myRegistration==='confirmed')return <span className="badge yes"><Check className="icon"/>已報名</span>;
  if(e.myRegistration==='tentative')return <span className="badge warn">待確認</span>;
  if(!e.registrationOpen)return <span className="badge">報名截止</span>;
  if(full(e))return <span className="badge warn">已滿額</span>;
  if(e.capacity && e.capacity-e.confirmed<=3)return <span className="badge warn">還有 {e.capacity-e.confirmed} 個名額</span>;
  return null;
}

// Only visible cards need the member-only metadata. Share the authorized
// detail and roster caches so opening a card doesn't start another waterfall.
function useEvent(viewer:Viewer,id:string,visible=true,refreshRoster=false) {
  const http=scopedHttp(viewer);
  const detail=useQuery({queryKey:['private',viewer.scope,'activity',id],enabled:visible,staleTime:30000,
    queryFn:({signal})=>http.requestContract('GET /api/v2/activities/:id',{params:{id},signal})});
  const roster=useQuery({queryKey:['private',viewer.scope,'activity-roster',id],enabled:visible,staleTime:30000,refetchInterval:refreshRoster?60000:false,
    queryFn:({signal})=>http.requestContract('GET /api/v2/activities/:id/roster',{params:{id},signal})});
  return {detail,roster};
}
// All cards share a single viewport observer. Unmounting the last card
// releases its targets, including after a filter or account change.
const cardListeners=new Map<Element,(near:boolean)=>void>();
let cardObserver:IntersectionObserver|undefined;
function watchCard(node:Element,change:(near:boolean)=>void){
  if(typeof IntersectionObserver==='undefined'){change(true);return;}
  cardObserver??=new IntersectionObserver(entries=>{
    for(const entry of entries)cardListeners.get(entry.target)?.(entry.isIntersecting);
  },{rootMargin:'130px'});
  cardListeners.set(node,change);
  cardObserver.observe(node);
  return ()=>{
    cardListeners.delete(node);
    cardObserver?.unobserve(node);
    if(!cardListeners.size){cardObserver?.disconnect();cardObserver=undefined;}
  };
}
// Cap the stagger at the first few cards, including on days with many events.
const entranceDelay=(index:number)=>index<5?index*26+'ms':undefined;

function Card({event:e,viewer,range,delay}:{event:Event;viewer:Viewer;range:string;delay?:string}) {
  const node=useRef<HTMLAnchorElement>(null),[visible,setVisible]=useState(false);
  useEffect(()=>{
    if(viewer.authenticated&&node.current)return watchCard(node.current,setVisible);
  },[viewer.authenticated]);
  const {detail,roster}=useEvent(viewer,e.id,visible && viewer.authenticated);
  const owner=detail.data?.capabilities?.ownerName;
  const closed=closedActivity(e);
  const action=closed?(closed.record?uiText('活動紀錄'):uiText('查看詳情')):
    e.myConfirmationState==='pending'?uiText('查看變更'):e.myRegistration==='confirmed'?uiText('我的安排'):
    e.myRegistration||!e.registrationOpen?uiText('查看詳情'):full(e)?uiText('加入候補'):uiText('報名');
  const url=base+'/'+encodeURIComponent(e.id),href=useHref(url),moving=useViewTransitionState(href);
  return <Link ref={node} to={url} viewTransition={motion()} state={{betaFrom:base}}
    style={delay?{animationDelay:delay}:undefined}
    className={'card'+(past(e)?' past':'')+(moving?' moving':'')+(delay?' snap':'')}>
    <div className="row card-head">
      <div className="time"><CardCategory category={e.category}/><span>{range}</span></div>
      <Badge event={e} closed={closed}/>
    </div>
    <h2>{e.title}</h2>
    {viewer.authenticated && <div className="meta host">{owner ? <><Avatar size={18} url={detail.data?.ownerAvatarUrl} name={owner}/><span>{owner} 發起</span></>:!detail.isError&&<span className="host-slot" aria-hidden="true"/>}</div>}
    <div className="meta"><MapPin className="icon"/><span>{e.location||'地點待定'}</span></div>
    <div className="row bottom"><span className="flex">
      {!detail.isError&&!roster.isError&&<Faces people={roster.data?.participants} detail={detail.data} total={e.confirmed}/>}
      <span className="count">{count(e)}</span>
    </span>
      <span className="action">{action}<ChevronRight className="icon"/></span>
    </div>
  </Link>;
}

function groupEvents(pages:readonly {events:Event[]}[],mine:boolean,hosted:boolean) {
  const events=new Map<string,Event>();
  for(const page of pages)for(const e of page.events){
    if(hosted?e.isOrganizer&&e.phase!=='draft':!mine||attending(e))events.set(e.id,e);
  }
  const ordered=Array.from(events.values());
  if(mine)ordered.sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
  const groups=new Map<string,{event:Event;day:ReturnType<typeof calendar>;index:number}[]>();
  for(const [index,event] of ordered.entries()){
    const day=calendar(event),date=day.date;
    if(!groups.has(date))groups.set(date,[]);
    groups.get(date)!.push({event,day,index});
  }
  return groups;
}

function Timeline({viewer,tab,q,status,onClear,plans}:{viewer:Viewer;tab:number;q:string;status:Status;onClear:()=>void;plans:ReturnType<typeof usePlans>}) {
  const mine=tab===1,hosted=tab===2,personal=mine||hosted,location=useLocation();
  const list=useBetaActivityFeed(viewer,tab,q,status);
  const filter=new URLSearchParams(location.search).get('status');
  const only=viewer.authenticated&&!mine&&(filter==='answered'&&tab===0||filter==='survey'||filter==='interest'||filter==='poll')?filter:undefined;
  const rounds=mine||status!=='all'||filter==='formal'?[]:plans.data?.pages.flatMap(page=>page.plans)??[];
  const planningOnly=!!only&&plans.data?.pages[0]?.enabled!==false;
  // Reuse the same wall time in the day heading and the card. Refresh today
  // on the minute refetch, even when React Query shares the previous data.
  const groups=useMemo(()=>groupEvents(list.data?.pages??[],mine,hosted),[list.data,list.dataUpdatedAt,mine,hosted]);
  const ready=!!list.data&&(mine||!viewer.authenticated||!plans.isPending);
  const returning=useBetaListPosition(ready,viewer.scope);
  if(personal&&!viewer.authenticated)return <Link className="quiet" to={betaLoginLink(base+location.search+location.hash)}>{hosted?'登入查看我發起的活動':'登入查看已報名活動'}</Link>;
  if(list.isPending)return <div className="timeline-loading"><LoadingNotice>正在讀取活動…</LoadingNotice></div>;
  if(hosted&&list.data?.pages.some(page=>page.events.some(event=>event.isOrganizer===undefined)))return <div className="blank">目前版本尚未提供發起者資訊。<Link className="quiet" to="/me/activities">查看舊版我的活動</Link></div>;
  return <>
    {!mine&&plans.error&&(plans.data||only)&&<Failure error={plans.error} retry={()=>void plans.refetch()}/>}
    <PlanCards plans={rounds} more={plans.hasNextPage} loading={plans.isFetching} load={()=>void plans.fetchNextPage()}/>
    {planningOnly&&plans.isPending&&<LoadingNotice>正在讀取調查…</LoadingNotice>}
    {planningOnly&&plans.isSuccess&&!rounds.length&&<div className="blank">沒有符合的調查<BetaButton variant="quiet" onClick={onClear}>清除篩選</BetaButton></div>}
    {!planningOnly&&Array.from(groups,([date,items])=>{
      const {day:d,index}=items[0]!;
      const delay=returning?undefined:entranceDelay(index);
      return <section key={tab+date} className="slot">
        <div className={'day'+(d.today?' today':'')+(delay?' snap':'')} style={delay?{animationDelay:delay}:undefined}><b>{d.today?'今天':d.label}</b><small>{d.today?d.label+' · ':''}{d.week}</small></div>
        <div className="stack">{items.map(({event,day,index})=>
          <Card key={event.id} event={event} range={day.range} viewer={viewer} delay={returning?undefined:entranceDelay(index)}/>)}</div>
      </section>;
    })}
    {planningOnly?null:list.error?<Failure error={list.error} retry={()=>void (list.isFetchNextPageError?list.fetchNextPage():list.refetch())}/>:
      list.hasNextPage?<BetaButton variant="quiet" className="more-events" disabled={list.isFetching} onClick={()=>void list.fetchNextPage()}>{list.isFetching?'正在讀取…':'更多活動'}</BetaButton>:
      !groups.size&&!rounds.length&&<div className="blank">{q||status!=='all'?<><p>找不到符合的活動</p><BetaButton variant="quiet" onClick={onClear}>清除篩選</BetaButton></>:hosted?'你還沒有發起活動':mine?'你還沒有報名近期活動':'目前沒有活動'}</div>}
  </>;
}

function Description({title,text,action,fold=false}:{title:string;text:string;action?:React.ReactNode;fold?:boolean}) {
  const [expanded,setExpanded]=useState(false);
  if(!text&&!action)return null;
  if(fold&&text)return <section className="desc">
    <div className="beta-quick-heading">
      <BetaButton variant="plain" className="beta-fold" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{title}<ChevronDown className="icon" aria-hidden/></BetaButton>
      {action}
    </div>
    {expanded&&<p className="para">{text}</p>}
  </section>;
  const long=text.length>100||text.split('\n').length>4;
  return <section className="desc">{action?<div className="beta-quick-heading"><h2>{title}</h2>{action}</div>:<h2>{title}</h2>}
    {text&&<p className={'para'+(long&&!expanded?' clamped':'')}>{text}</p>}
    {long&&<BetaButton variant="plain" className="read-more" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'收起':'展開全部'}<ChevronDown className="icon"/></BetaButton>}
  </section>;
}
function Back({label}:{label:React.ReactNode}) {
  const from=betaPersonalReturn(useLocation().state?.betaFrom,base);
  if(/^\/beta\/activities\/[^/]+\?view=join$/.test(from))return <BetaBack to={from} label={label}>返回報名</BetaBack>;
  if(/^\/beta\/people(?:[?#]|$)/.test(from))return <BetaBack to={from} label={label}>同好</BetaBack>;
  if(/^\/beta\/(?:people|activities)\//.test(from))return <BetaBack to={from} label={label}>返回</BetaBack>;
  if(/^\/beta\/me\/participation(?:[?#]|$)/.test(from))return <BetaBack to={from} label={label}>參加紀錄</BetaBack>;
  if(from==='/beta/me')return <BetaBack to={from} label={label}>我的</BetaBack>;
  if(/^\/beta\/inbox(?:[?#]|$)/.test(from))return <BetaBack to={from} label={label}>收件匣</BetaBack>;
  return <BetaBack to={base} label={label}>活動列表</BetaBack>;
}
type DetailProps={covered?:boolean;id:string;viewer:Viewer;history?:React.ReactNode};
function Detail(props:DetailProps) {
  const {participant}=useActivityMode(props.viewer,props.id);
  return <ParticipantView.Provider value={participant}><ActivityDetail {...props}/></ParticipantView.Provider>;
}
function ActivityDetail({id,viewer,history,covered=false}:DetailProps) {
  const participant=useParticipantView();
  const {detail,roster}=useEvent(viewer,id,true,true);
  const [params]=useSearchParams(),location=useLocation();
  const requestedView=covered?null:params.get('view');
  const intent=covered?null:betaRosterIntent(params);
  const panel=intent==='manage'||intent==='signup';
  const view=panel||intent==='participants'?'overview':requestedView==='rooms'||requestedView==='songs'||requestedView==='settlement'||requestedView==='finance'||requestedView==='history'||requestedView==='roster'?requestedView:'overview';
  const heading=useRef<HTMLHeadingElement>(null);
  const [quickField,setQuickField]=useState<BetaQuickField|null>(null),quickTrigger=useRef<HTMLElement>(null);
  useBetaListPosition(!!detail.data,viewer.scope,true);
  useActivityDetailRefresh(id,viewer.scope,viewer.authenticated,true);
  const href=useHref(base+'/'+encodeURIComponent(id)),moving=useViewTransitionState(href);
  const focused=intent==='attendance'||(viewer.authenticated&&params.has('preset')&&(intent==='conditions'||view==='finance'))?activityTask(location):'';
  useEffect(()=>{if(focused)window.scrollTo(0,0);},[focused]);
  const event=detail.data;
  if(!event)return <><Back label="活動詳情"/>{detail.error?<Failure error={detail.error} retry={()=>void detail.refetch()}/>:<LoadingNotice>正在讀取活動…</LoadingNotice>}</>;
  const d=calendar(event),owner=event.capabilities?.ownerName;
  const caps=participant?undefined:event.capabilities;
  const hasSettlement=event.capabilities?.hasSettlement;
  function shortcut(field:BetaQuickField){return !onsite&&caps?.canEditArrangements&&viewer.authenticated?<BetaButton variant="icon" className="beta-quick-trigger" aria-label={betaQuickFields[field].title} title={betaQuickFields[field].title}
    onClick={e=>{quickTrigger.current=e.currentTarget;setQuickField(field);}}><Pencil className="icon"/></BetaButton>:null;}
  function closeQuick(){setQuickField(null);if(!quickTrigger.current?.isConnected)requestAnimationFrame(()=>heading.current?.focus({preventScroll:true}));}
  async function savedQuick(){await Promise.all([detail.refetch(),roster.refetch()]);closeQuick();}
  const stage=participationStage(event),closed=closedActivity(event);
  const onsite=stage==='today'||stage==='live';
  const record=closed?.record;
  const fold=onsite||!!closed;
  const self=roster.isSuccess?roster.data.participants.find(p=>p.isMe):undefined;
  const showFee=viewer.authenticated&&(hasSettlement||caps?.canManageSettlement&&['ended','cancelled'].includes(event.lifecycle));
  if(isJoinPage(location)&&viewer.authenticated){
    const places=event.capacity-event.confirmed;
    return <div className="beta-join">
      <section className="sheet rsvp" aria-label="活動報名">
        <div className="row join-top">
          <CardCategory category={event.category}/>
          {!closed&&event.registrationOpen&&(full(event)?<span className="badge warn">已滿額</span>:
            !!event.capacity&&<span className="badge yes">剩 {places} 位</span>)}
        </div>
        <h1>{event.title}</h1>
        <div className="join-line"><CalendarDays className="icon"/><span>{d.label}（{d.week.slice(-1)}） {d.range}</span></div>
        <div className="join-line"><MapPin className="icon"/>{event.location||'地點待定'}</div>
        {event.feePolicy&&<div className="join-line"><Wallet className="icon"/><span className="join-fee">{event.feePolicy}</span></div>}
        <div aria-live="polite">
          {detail.error?<Failure error={detail.error} retry={()=>void detail.refetch()}/>:
            closed?<p>{closed.title}{event.cancellationReason&&' · '+event.cancellationReason}</p>:
            <BetaRegistration join viewer={viewer} event={event} waiting={full(event)} self={self}/>}
        </div>
      </section>
      <Link className="quiet join-detail" state={{betaFrom:location.pathname+location.search}} to={base+'/'+encodeURIComponent(id)}>查看活動詳情<ChevronRight className="icon"/></Link>
    </div>;
  }
  if(focused)return <div className="beta-party-page beta-focused-task">
    {intent==='attendance'?<BetaBack to={base+'/'+encodeURIComponent(id)} label={null}>返回活動</BetaBack>:
      <BetaBack to={betaPersonalReturn(location.state?.betaFrom,base+'/'+encodeURIComponent(id))} label={null}>{location.state?.betaFrom?'返回':'查看活動'}</BetaBack>}
    <h1>{focused}</h1>
    <div className="beta-party-event"><strong>{event.title}</strong><span>{d.label} · {d.range}{event.location&&' · '+event.location}</span></div>
    <BetaWorkspaceLoader key={viewer.scope+id+focused} kind={view==='finance'?'finance':'roster'} people={roster.data?.participants} capabilities={caps} eventId={id} viewer={viewer}/>
  </div>;
  return <><Back label={<span className="beta-detail-tools">
    <span>{activityCategoryLabel(event.category)}</span>
    {view==='overview'&&!record&&!onsite&&<Link className="quiet" aria-label="分享活動" to={base+'/'+encodeURIComponent(id)+'/share'}
      state={{...betaChildState(location.state),betaShareFrom:location.pathname+location.search+location.hash}}>
      <Share2 className="icon" aria-hidden/>分享
    </Link>}
  </span>}/>
    {view!=='overview'&&<div className="beta-workspace-context"><h1>{event.title}</h1><p>{d.label} · {d.range}</p></div>}
    <ActivityNavigation view={view} share={onsite||record?base+'/'+encodeURIComponent(id)+'/share':undefined} showFees={!!(hasSettlement||caps?.canManageSettlement)} repeatId={viewer.authenticated&&event.phase!=='draft'?id:undefined}>
    {view==='overview'&&<div className="beta-detail" data-stage={stage}>
      <div className="beta-info-column">
      <section className={'sheet info'+(moving?' moving':'')}><div className="beta-quick-heading beta-quick-title"><h1 ref={heading} tabIndex={-1}>{event.title}</h1>{shortcut('title')}</div>
        <div className="detailrow"><span className="tile"><CalendarDays className="icon"/></span><div className="beta-quick-copy"><b>{d.label} · {d.week}</b><small>{d.range}</small></div>
          {['live','today','tomorrow'].includes(stage)&&<span className="beta-timing" data-live={stage==='live'}>{stage==='live'?'進行中':stage==='today'?'今天':'明天'}</span>}
          {shortcut('time')}</div>
        <div className="detailrow"><span className="tile"><MapPin className="icon"/></span><b className="beta-quick-copy">{event.location||'地點待定'}</b>
          {onsite&&event.location.trim()&&<a className="quiet beta-map" target="_blank" rel="noopener noreferrer" aria-label="在高德地圖搜尋地點"
            href={'https://uri.amap.com/search?keyword='+encodeURIComponent(event.location.trim())}><Navigation className="icon" aria-hidden/>地圖</a>}
          {shortcut('location')}</div>
        <div className="beta-host-line">
          {owner&&<div className="detailrow"><Avatar size={36} url={event.ownerAvatarUrl} name={owner}/><div><b>{owner}</b><small>發起者</small></div></div>}
          {stage==='elapsed'&&closed&&<h2 className="beta-elapsed" aria-live="polite">{closed.title}</h2>}
          {!participant&&viewer.authenticated&&<BetaActivityManagement onExtend={()=>{quickTrigger.current=heading.current;setQuickField('extend');}} event={event} viewer={viewer} heading={heading}/>}
        </div>
        {!record&&event.feePolicy&&<><div className="divider"/><Description fold={!!closed||onsite&&self?.status==='confirmed'} title="費用" text={event.feePolicy}/></>}
        {record&&(event.description||event.feePolicy)&&<details className="beta-original-info">
          <summary>活動資訊<ChevronDown className="icon" aria-hidden/></summary>
          {event.description&&<Description title="活動說明" text={event.description}/>}
          {event.feePolicy&&<Description title="原費用約定" text={event.feePolicy}/>}
        </details>}
        {history}
      </section>
      {!record&&(event.description||!onsite&&caps?.canEditArrangements)&&<div className="sheet beta-description">
        <Description fold={fold} title="活動說明" text={event.description} action={shortcut('description')}/>
      </div>}
      </div>
      <aside className="side">
        {(!panel&&!covered||closed||detail.error||showFee)&&(stage!=='elapsed'||detail.error||showFee)&&<section className="sheet rsvp" aria-live="polite">
          {detail.error?<Failure error={detail.error} retry={()=>void detail.refetch()}/>:
           closed?<>{stage!=='elapsed'&&<h2>{closed.title}</h2>}{event.cancellationReason&&<p>{event.cancellationReason}</p>}</>:
           panel||covered?null:viewer.authenticated?<BetaRegistration event={event} viewer={viewer} waiting={full(event)} self={self}/>:
           <Link className="btn big" to={betaLoginLink(base+'/'+encodeURIComponent(id))}>登入報名</Link>}
          {showFee&&<FeeShortcut viewer={viewer} id={id} published={!!hasSettlement} personId={record?self?.id:undefined}/>}
          {record&&viewer.authenticated&&roster.isSuccess&&<MyArrangements record personId={self?.id} viewer={viewer} event={event} hasPlaylist={self?.status==='confirmed'||!!caps?.isOwner}/>}
        </section>}
        {roster.error?<section className="sheet"><Failure error={roster.error} retry={()=>void roster.refetch()}/></section>:roster.data?<BetaRoster open={!past(event)&&event.phase!=='draft'} capabilities={caps} key={viewer.scope+id} id={id} viewer={viewer} people={roster.data.participants} count={count(event)}/>:<section className="sheet"><h2>{count(event)}</h2></section>}
      </aside>
    </div>}
    {panel&&<BetaWorkspaceLoader key={viewer.scope+id+location.search} kind="roster" capabilities={caps} eventId={id} viewer={viewer}/>}
    {view==='rooms'&&<BetaWorkspaceLoader key={viewer.scope+id+'rooms'} kind="rooms" people={roster.data?.participants} eventId={id} viewer={viewer}/>}
    {view==='songs'&&<div className="beta-playlist"><BetaWorkspaceLoader key={viewer.scope+id+'songs'} kind="songs" phase={event.lifecycle==='ended'||event.archived?'ended':event.phase} people={roster.data?.participants} eventId={id} viewer={viewer}/></div>}
    {(view==='settlement'||view==='finance'||view==='history'||view==='roster')&&<BetaWorkspaceLoader key={viewer.scope+id+view} kind={view} capabilities={caps} eventId={id} viewer={viewer}/>}
    </ActivityNavigation>{!participant&&quickField&&viewer.authenticated&&<BetaQuickArrangementEditor key={viewer.scope+id+quickField} id={id} viewer={viewer}
      quick={{field:quickField,hasParticipants:event.confirmed+event.waiting+event.tentative>0,returnFocus:quickTrigger,onClose:closeQuick,onSaved:()=>void savedQuick()}}/>}</>;
}

export default function BetaActivities({create=false,overlay}:{create?:boolean;overlay?:React.ReactNode}) {
  const group=useGroupPage();
  const {id}=useParams(),session=useSession(),viewer=session.data;
  const [params]=useSearchParams(),location=useLocation(),navigate=useNavigate();
  const setParams=useCallback((next:URLSearchParams,options:{replace?:boolean;preventScrollReset?:boolean})=>
    navigate({search:next.toString()?'?'+next.toString():'',hash:location.hash},{...options,state:location.state}),[navigate,location.hash,location.state]);
  const tab=params.get('tab')==='mine'?1:params.get('tab')==='hosted'?2:params.get('tab')==='past'?3:0;
  const list=!id&&!create,q=params.get('q')?.slice(0,100)??'';
  const status=statusOptions(tab).find(([value])=>value===params.get('status'))?.[0]??'all';
  const selected=params.get('status');
  const plans=usePlans(viewer,tab===2?'hosted':tab===3?'past':tab===0&&selected==='answered'?'answered':'active',q.trim(),
    selected==='interest'||selected==='poll'?selected:undefined,list&&tab!==1);
  const available=plans.data?.pages[0]?.enabled;
  const options:readonly (readonly [string,string])[]=available&&tab!==1?
    [...statusOptions(tab),['survey','意向調查'],...(tab===0?[['answered','我回覆的'] as const]:[]),['formal','正式報名']]:statusOptions(tab);
  const filter=options.find(([value])=>value===(selected==='interest'||selected==='poll'?'survey':selected))?.[0]??'all';
  const [input,setInput]=useState(q);
  const [expanded,setSearchOpen]=useState(!!q);
  // Returning via Share can remount the detail without the original query.
  // Include the search row in the first list layout, before restoring the card.
  const searchOpen=expanded||!!q;
  function openSearch(){
    setSearchOpen(true);
    field.current?.focus();
  }
  const field=useRef<HTMLInputElement>(null),trigger=useRef<HTMLElement>(null);
  useEffect(()=>{setInput(q);if(q)setSearchOpen(true);},[q]);
  useEffect(()=>{
    if(!list||input===q)return;
    const timer=setTimeout(()=>{
      const next=new URLSearchParams(params);
      if(input)next.set('q',input);else next.delete('q');
      setParams(next,{replace:true,preventScrollReset:true});
    },220);
    return ()=>clearTimeout(timer);
  },[input,q,list,params,setParams]);
  function closeSearch(){
    setInput('');setSearchOpen(false);trigger.current?.focus({preventScroll:true});
    const next=new URLSearchParams(params);next.delete('q');setParams(next,{replace:true,preventScrollReset:true});
  }
  function clearFilters(){
    setInput('');openSearch();
    const next=new URLSearchParams(params);next.delete('q');next.delete('status');setParams(next,{replace:true,preventScrollReset:true});
  }
  useEffect(()=>{
    if(!list)return;
    const shortcut=(e:KeyboardEvent)=>{
      if(e.isComposing||e.defaultPrevented||document.querySelector('.beta-app [role=dialog],.beta-app [role=menu],.beta-app [role=listbox]'))return;
      if(e.key==='Escape'&&document.activeElement===field.current){closeSearch();return;}
      const editing=document.activeElement?.closest('input,textarea,[contenteditable=true],[role=combobox],[role=listbox]');
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'||e.key==='/'&&!editing){
        e.preventDefault();openSearch();
      }
    };
    window.addEventListener('keydown',shortcut);return ()=>window.removeEventListener('keydown',shortcut);
  });
  if(!viewer)return session.error?<Failure error={session.error} retry={()=>void session.refetch()}/>:null;
  const copyId=create?params.get('copyFrom'):null;
  const from=betaPersonalReturn(location.state?.betaFrom,base);
  const fromForm=from.split(/[?#]/)[0]===base+'/new';
  const fromEvent=copyId&&from.split(/[?#]/)[0]===base+'/'+encodeURIComponent(copyId);
  const drafts=from===betaDrafts;
  const legacyCreate=copyId?'/activities/new?'+new URLSearchParams({copyFrom:copyId}):location.pathname.slice(5);
  return <BetaShell legacyInMenu={(list||isJoinPage(location)||(new URLSearchParams(location.search).has('preset')&&!!activityTask(location)))&&viewer.authenticated} focusPage={!list} legacy={id&&isJoinPage(location)?'/activities/'+encodeURIComponent(id)+'/signup':id?betaActivityLegacyDestination(location.pathname,location.search,location.hash):legacyCreate} actions={list&&
    <div className="flex beta-list-actions">
      {!group&&viewer.liveEnabled&&<ListLiveLink viewer={viewer}/>}
      <Link className="btn beta-create-link" aria-label="發起活動" viewTransition={motion()} state={{betaFrom:base}} to={base+'/new'}><Plus className="icon"/><span>發起活動</span></Link>
    </div>}>
      {create?<div className="compose">
        {copyId?<BetaBack to={fromEvent||fromForm?from:base} label={null}>{fromEvent?'返回活動':fromForm?'發起活動':'活動列表'}</BetaBack>:
          <BetaBack to={drafts?betaDrafts:base} label={<div className="repeat-actions">
            {viewer.authenticated&&!params.has('plan')&&<RepeatActivity viewer={viewer}/>}
            {!drafts&&<Link className="quiet" to={betaDrafts} state={{betaFrom:base+'/new'}}>活動草稿</Link>}
          </div>}>{drafts?'活動草稿':'活動列表'}</BetaBack>}
        <LegacyLocalGuard><PlanningCreate key={viewer.scope+':'+(copyId??'')} viewer={viewer}>
          {bridge=><BetaCreate bridge={bridge} copyId={copyId}/>}
        </PlanningCreate></LegacyLocalGuard>
      </div>:
        id?/^plan-[a-f0-9]{16}$/.test(id)?<PlanningDetail key={viewer.scope+id} viewer={viewer} id={id} formal={history=><Detail covered={!!overlay} id={id} viewer={viewer} history={history}/>}/>:<Detail covered={!!overlay} key={viewer.scope+id} id={id} viewer={viewer}/>:<>
          {location.state?.betaFrom==='/beta/me'&&<BetaBack to="/beta/me" label={null}>我的</BetaBack>}
          <div className="row heading activity-heading">
            <h1>活動</h1>
            <BetaSegments label="活動範圍" options={[uiText('近期'),uiText('已報名'),uiText('我發起的'),uiText('往期')]} index={tab} onSelect={i=>{
              const next=new URLSearchParams(params);
              if(i)next.set('tab',['','mine','hosted','past'][i]!);else next.delete('tab');
              if(filter==='answered'&&i!==0||i===1&&filter!==status||!statusOptions(i).some(([value])=>value===status))next.delete('status');
              setParams(next,{replace:true});
            }}/>
            <div className="activity-filters" data-filtered={filter!=='all'||undefined}>
              <BetaButton ref={trigger} variant="icon" aria-label="搜尋活動" title={searchOpen?"關閉搜尋":"搜尋活動"} aria-expanded={searchOpen}
                aria-controls={searchOpen?'beta-list-search':undefined} onClick={()=>searchOpen?closeSearch():openSearch()}>
                <Search className="icon" aria-hidden/>
              </BetaButton>
              <BetaSelect label="篩選活動狀態" value={filter} options={options} disabled={false} icon={<SlidersHorizontal className="icon" aria-hidden/>} onChange={value=>{
                const next=new URLSearchParams(params);if(value==='all')next.delete('status');else next.set('status',value);
                setParams(next,{replace:true,preventScrollReset:true});
              }}/>
            </div>
          </div>
          {searchOpen&&<div className="activity-search" id="beta-list-search">
            <Search className="icon" aria-hidden/>
            <BetaInput type="search" ref={field} autoFocus={!q||!hasBetaListPosition(viewer.scope,location.key)} value={input} onChange={e=>setInput(e.target.value)} maxLength={100}
              placeholder="搜尋活動或地點" aria-label="搜尋活動或地點"/>
            <BetaButton variant="icon" aria-label={input?'清除搜尋':'關閉搜尋'} onClick={()=>{
              if(!input)return closeSearch();
              setInput('');field.current?.focus();
            }}><X className="icon"/></BetaButton>
          </div>}
          {filter!=='all'&&<BetaButton className="beta-clear-status" variant="quiet" aria-label={uiText('清除狀態篩選')+' · '+options.find(([value])=>value===filter)?.[1]} onClick={()=>{
            const next=new URLSearchParams(params);next.delete('status');
            trigger.current?.parentElement?.querySelector<HTMLElement>('[role=combobox]')?.focus({preventScroll:true});
            setParams(next,{replace:true,preventScrollReset:true});
          }}>{options.find(([value])=>value===filter)?.[1]}<X className="icon" aria-hidden/></BetaButton>}
          {tab===2&&<div className="hosted-actions"><Link className="quiet" to="/beta/inbox?tab=todo#past" state={{betaFrom:base+location.search}}>整理過往活動<ChevronRight className="icon"/></Link><Link className="quiet" to={betaDrafts} state={{betaFrom:base}}>活動草稿<ChevronRight className="icon"/></Link></div>}
          <Timeline viewer={viewer} plans={plans} tab={tab} q={q.trim()} status={status} onClear={clearFilters}/>
        </>}
    {overlay}
  </BetaShell>;
}
