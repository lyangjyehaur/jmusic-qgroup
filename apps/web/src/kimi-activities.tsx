import './kimi/generated/activity-list.css';
import { activityCategoryLabel } from './activity-categories';
// Adapted from kimi/src/pages/ActivitiesPage.tsx; data and routes are server-backed.
import { useContext, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CalendarPlus, ChevronDown, Clock3, MapPin } from 'lucide-react';
import type { z } from 'zod';
import { ListedActivity, ActivitiesQuery, activityListStatus } from '@qgroup/contracts';
import { Badge, EmptyState, PageHeader, SearchInput, Select, Button } from './kimi-ui';
import { Failure, ErrorNotice, LoadingNotice, WarningNotice, useSession } from './shared';
import { scopedHttp } from './http';
import { ActionLink } from './action-link';
import { ActivityBrowseTabs } from './activity-browse-tabs';
import { activityDisplayTimeParts } from './activity-summary';
import { ActivityNumbers } from './activity-numbers';
import { uiText } from './language';
import { dateFormat } from './date-format';
import { useListPageNavigation } from './list-page-navigation';
import { PageLoading } from './page-loading';
import { InactivePageContext } from './inactive-page';
const statuses = [['all',uiText('全部狀態')],['draft',uiText('草稿')],['open',uiText('報名中')],['full',uiText('已額滿')],['paused',uiText('未開放報名')],['ongoing',uiText('進行中')],['ended',uiText('已結束')],['unformed',uiText('未成團')],['cancelled',uiText('已取消')],['archived',uiText('已歸檔')]] as const;
export function listedActivityStatus(event: z.infer<typeof ListedActivity>) {
  if (event.phase !== 'cancelled' && (event.estimatedOver || event.phase === 'ended')) return event.archived ? 'archived' : 'ended';
  return activityListStatus(event);
}
export function KimiActivityRow({ event, rooms = false }: { event: z.infer<typeof ListedActivity>; rooms?: boolean }) {
  const to=event.lifecycle==='draft'?'/activities/'+encodeURIComponent(event.id)+'/edit':rooms?'/tools/room-lab?eventId='+encodeURIComponent(event.id):'/activities/'+encodeURIComponent(event.id);
  let day='—', month='';
  try { if(event.timezone){const d=new Date(event.startsAt);day=dateFormat({day:'numeric',timeZone:event.timezone}).formatToParts(d).find(p=>p.type==='day')?.value??'—';month=dateFormat({month:'short',timeZone:event.timezone}).format(d);} } catch { /* Preserve original time below. */ }
  const status=listedActivityStatus(event), label=status==='ended'&&event.estimatedOver?uiText('往期'):statuses.find(([value])=>value===status)?.[1]??event.phase;
  const mine=event.myRegistration;
  const time=activityDisplayTimeParts(event,'compact');
  return <article className="activity-row"><div className="activity-date" aria-hidden="true"><strong>{day}</strong><span>{month}</span></div>
    <div className="activity-main"><div className="activity-title-line"><h2><Link className="activity-card-link" to={to}>{event.title}</Link></h2><Badge>{activityCategoryLabel(event.category)}</Badge></div>
      <div className="activity-meta"><span className="activity-card-time"><Clock3 size={14}/><span className="activity-card-time-copy"><span className={!time.startClock?'activity-card-time-unknown':undefined}>{time.date}</span>{' '}<span className="activity-card-time-schedule">{time.startClock&&<span className="activity-card-time-range"><span>{time.startClock}–</span><span>{time.endText}</span></span>}{' '}<span>· {time.duration}</span></span></span></span><span><MapPin size={14}/>{event.location}</span></div>
      {mine&&<div className="my-registration">我的報名 <Badge tone={mine==='confirmed'?'green':'amber'} dot>{mine==='confirmed'?'已報名':mine==='waiting'?'候補':'待確認參加'}</Badge>{mine==='tentative'&&<Link to={'/activities/'+event.id+'/registration?preset=confirm'}>確認參加</Link>}</div>}
    </div><div className="activity-progress"><ActivityNumbers confirmed={event.confirmed} minimumParticipants={event.minimumParticipants} capacity={event.capacity} waiting={event.waiting} formationState={event.actualStartedAt?'formed':event.formationState} finished={['ended','unformed','cancelled','archived'].includes(status)}/>
    <div className="activity-status"><Badge tone={status==='open'?'green':status==='ongoing'?'blue':status==='cancelled'?'red':status==='unformed'?'amber':'neutral'} dot>{label}</Badge>{status==='unformed'&&event.archived&&<small>已歸檔</small>}{status==='unformed'&&!event.archived&&event.phase==='cancelled'&&<small>已取消</small>}{event.visibility!=='public'&&<small>僅邀請可見</small>}</div></div>
    </article>;
}
export function KimiActivitiesPage({ mine = false }: { mine?: boolean }) {
  const navigate=useNavigate();
  const inactive=useContext(InactivePageContext);
  const session=useSession(),viewer=session.data,[params,setParams]=useSearchParams();
  const period=params.get('period')==='history'?'history':'upcoming',rooms=params.get('task')==='rooms';
  const parsed=ActivitiesQuery.safeParse({page:params.get('page')??'1',period,q:params.get('q')??'',status:params.get('status')??'all'});
  const queryValue=parsed.success?parsed.data:null;
  const [toolsOpen,setToolsOpen]=useState(false);
  const [filtersOpen,setFiltersOpen]=useState(params.has('status')&&params.get('status')!=='all');
  const [input,setInput]=useState(params.get('q')??'');useEffect(()=>setInput(params.get('q')??''),[params.get('q')]);
  const list=useQuery({queryKey:['private',viewer?.scope,'kimi-activities',mine,queryValue],staleTime:60000,refetchInterval:inactive?false:60000,enabled:!inactive&&!!viewer&&!!queryValue&&(!mine||viewer.authenticated),queryFn:()=>{
    const http=scopedHttp(viewer!.scope),q=queryValue!;
    return mine?http.requestContract('GET /api/v2/me/activities',{query:{page:q.page,q:q.q,status:q.status}}):http.requestContract('GET /api/v2/activities',{query:q});
  }});
  const change=(patch:Record<string,string>)=>{const next=new URLSearchParams(params);next.delete('page');for(const [key,value] of Object.entries(patch))value?next.set(key,value):next.delete(key);setParams(next);};
  const listRef=useListPageNavigation(queryValue?.page??1,list.isSuccess);
  const resetFilters=()=>change({q:'',status:''});
  const presentation=useRef({scope:viewer?.scope,mine,ready:false,summary:list.data?.summary});
  if(presentation.current.scope!==viewer?.scope||presentation.current.mine!==mine) presentation.current={scope:viewer?.scope,mine,ready:false,summary:undefined};
  if(!list.isPending) presentation.current.ready=true;
  if(list.data?.summary) presentation.current.summary=list.data.summary;
  if (parsed.success && !session.error && (session.isPending || list.isPending && !presentation.current.ready && (!mine || !!viewer?.authenticated))) return <PageLoading message="正在讀取活動…" layout="list"/>;
  return <div className="kimi page activities-page"><PageHeader title={mine?'我的活動':rooms?'選擇活動分析成分':'活動'} actions={<div className="page-actions"><Button variant="ghost" aria-label="更多活動工具" aria-expanded={toolsOpen} aria-controls="activity-more-tools" onClick={()=>setToolsOpen(value=>!value)}>更多工具<ChevronDown size={16} aria-hidden="true" style={{transform:toolsOpen?'rotate(180deg)':undefined}}/></Button><Button onClick={()=>navigate('/activities/new')}><CalendarPlus size={17}/>發起活動</Button></div>}/>
    <div id="activity-more-tools" hidden={!toolsOpen}><nav className="page-actions" style={{flexWrap:'wrap',marginBottom:'var(--app-space-4)'}} aria-label="更多活動工具"><ActionLink to="/time-polls">時間投票</ActionLink><ActionLink to="/activities/participation">參與統計</ActionLink><ActionLink to="/me/activities/drafts">活動草稿</ActionLink></nav></div>
    <div className="list-toolbar"><ActivityBrowseTabs compact value={mine?'mine':period==='history'?'past':'all'} onChange={value=>{if(value==='stats'){navigate('/activities/participation');return;}if(value==='polls'){navigate('/time-polls');return;}const next=new URLSearchParams(params);next.delete('page');next.delete('status');if(value==='past')next.set('period','history');else next.delete('period');if(value==='mine')next.delete('period');const target=value==='mine'?'/me/activities':'/activities';navigateTab(target,next);}}/>
      <form className="filter-row" role="search" onSubmit={event=>{event.preventDefault();change({q:input.trim()});}}><SearchInput value={input} onChange={value=>{setInput(value);if(!value)change({q:''});}} placeholder="搜尋活動或地點"/><Button variant="ghost" className="sr-only" type="submit">搜尋活動</Button><div className="activity-list-filters"><Button variant="ghost" type="button" aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(value=>!value)}>更多篩選</Button><div hidden={!filtersOpen}><Select value={queryValue?.status??'all'} onChange={event=>change({status:event.target.value})} aria-label="篩選活動狀態">{statuses.map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select></div></div></form>
    </div>
    {!parsed.success?<ErrorNotice actions={<><Button variant="secondary" onClick={()=>{const next=new URLSearchParams();if(period==='history')next.set('period','history');setParams(next);}}>重設篩選</Button></>}>活動篩選條件無效。</ErrorNotice>:session.error?<Failure error={session.error} retry={()=>void session.refetch()}/>:mine&&!viewer?.authenticated?<WarningNotice>請先<Link to="/login?returnTo=%2Fme%2Factivities">登入</Link>，再查看我的活動。</WarningNotice>:list.isPending?<LoadingNotice>正在讀取活動…</LoadingNotice>:list.error?<Failure error={list.error} retry={()=>void list.refetch()}/>:<><div className="activity-list-header" aria-hidden="true"><span>活動安排</span><span>報名人數</span><span>狀態</span></div><section ref={listRef} tabIndex={-1} className="activity-list" aria-label="活動列表">{list.data.events.map(event=><KimiActivityRow key={event.id} event={event} rooms={rooms}/>)}{!list.data.events.length&&<EmptyState title="沒有符合的活動" description="可清除搜尋或切換狀態篩選。" action={(queryValue?.q||queryValue?.status!=='all')?<Button variant="secondary" onClick={resetFilters}>清除搜尋與篩選</Button>:undefined}/>}</section><div className="pagination">{list.data.page>1&&<Button variant="secondary" onClick={()=>change({page:String(list.data.page-1)})}>上一頁</Button>}{list.data.hasMore&&<Button variant="secondary" onClick={()=>change({page:String(list.data.page+1)})}>下一頁</Button>}</div></>}
  </div>;
  function navigateTab(target:string,next:URLSearchParams){navigate(target+(next.size?'?'+next:''));}
}
