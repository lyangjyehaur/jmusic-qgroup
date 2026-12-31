import type { ListedActivity } from '@qgroup/contracts';
import type { z } from 'zod';
import { wallDate } from './activity-schedule';
import { useQuery } from '@tanstack/react-query';
import { Navigation, DoorOpen, ListMusic, ChevronRight, Inbox, ListChecks } from 'lucide-react';
import { activityDisplayTimeParts } from './activity-summary';
import type { useBetaActivityFeed } from './beta-activity-feed';
import { describeBetaTodo } from './beta-operation-navigation';
import { betaActivities } from './beta-navigation';
import { participationStage } from './beta-participation';
import { betaMe } from './beta-personal-navigation';
import { BetaButton } from './beta-ui';
import { scopedHttp } from './http';
import { homeTodos,isBacklog } from './beta-home-todos';
import { usePersonalPlaylist } from './beta-event-connections';
import { songLink } from './beta-duets';
import type { Member } from './member-access';
import { Link } from './router';

import {useTodoReview} from './beta-todo-review';
const source={betaFrom:betaMe};
export function PersonalInbox({viewer}:{viewer:Member}){
  const notices=useQuery({queryKey:['private',viewer.scope,'notification-count'],retry:false,refetchInterval:30000,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/notifications/count',{signal})});
  const unread=notices.isSuccess?notices.data.unreadCount:0;
  return <Link className="quiet beta-personal-inbox" to="/beta/inbox" state={source} aria-label="收件匣"
    aria-description={unread?unread+' 則未讀':undefined}>
    <Inbox className="icon" aria-hidden/>收件匣{unread>0&&<b>{unread>99?'99+':unread}</b>}
  </Link>;
}

function CalendarLeaf({event}:{event:z.infer<typeof ListedActivity>}){
  let day=event.startsAt.slice(0,10);
  try{if(event.timezone&&/(?:Z|[+-]\d\d:\d\d)$/.test(event.startsAt))day=wallDate(event.startsAt,event.timezone).slice(0,10);}catch{/* Keep the supplied local day. */}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return null;
  return <span aria-hidden="true" className="home-calendar"><small>{Number(day.slice(5,7))} 月</small><b>{Number(day.slice(8))}</b></span>;
}

function AgendaLinks({viewer,event}:{viewer:Member;event:z.infer<typeof ListedActivity>}){
  const id=event.id,base=betaActivities+'/'+encodeURIComponent(id);
  const {person,selected,mine,unanswered,canFill}=usePersonalPlaylist(viewer,id);
  const rooms=useQuery({queryKey:['private',viewer.scope,'room-overview',id],enabled:!!person,
    retry:false,staleTime:30000,refetchInterval:60000,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/rooms/overview',{params:{id},signal})});
  const plan=rooms.isSuccess&&person&&rooms.data.has_self?rooms.data:null;
  const room=plan?.rooms.find(r=>r.id===plan.my_room_id&&r.people.some(p=>p.is_me&&p.id===person?.id&&!p.missing));
  const fill=canFill&&participationStage(event)!=='live';
  const map=['today','live'].includes(participationStage(event))&&event.location.trim();
  if(!plan?.rooms.length&&!selected.length&&!map)return null;
  return <div className="home-next-links" data-onsite={!!map||undefined}>
    {map&&<a href={'https://uri.amap.com/search?keyword='+encodeURIComponent(map)} target="_blank" rel="noopener noreferrer" aria-label="在高德地圖搜尋地點"><Navigation className="icon" aria-hidden/>地圖</a>}
    {!!plan?.rooms.length&&<Link to={base+'?view=rooms'} state={source}>
      <DoorOpen className="icon" aria-hidden/><span>{room?(plan.kind==='plan'?'預分 · ':'包間 · ')+room.name+' · '+room.people.filter(p=>!p.missing).length+' 人':'查看分房'}</span>
    </Link>}
    {!!selected.length&&<Link to={songLink(id)+(fill?'&mix=unanswered':mine.length?'&mix=mine':'')} state={source}>
      <ListMusic className="icon" aria-hidden/>{fill?'待填 '+unanswered+' 首':mine.length?'想唱 '+mine.length+' 首':'查看歌單'}
    </Link>}
  </div>;
}

export function PersonalAgenda({viewer,feed,upcoming,ready}:{
  viewer:Member;feed:ReturnType<typeof useBetaActivityFeed>;upcoming:z.infer<typeof ListedActivity>[];ready:boolean;
}){
  const review=useTodoReview(viewer);
  const next=upcoming[0];
  const tasks=useQuery({queryKey:['private',viewer.scope,'inbox-todos',null],retry:false,refetchInterval:30000,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/todos',{query:{event:undefined},signal})});
  const time=next&&activityDisplayTimeParts(next,'compact');
  const stage=next&&participationStage(next);
  const rows=tasks.isSuccess?tasks.data.todos.filter(todo=>!isBacklog(todo)):[];
  const pending=!ready&&!feed.isError;
  if(!review.dialog&&!next&&!rows.length&&!pending&&!tasks.isPending&&!feed.error&&!tasks.error)return null;
  return <section className="sheet beta-agenda" aria-label="我的日程">
    {next&&time&&<Link className="beta-next-event" to={betaActivities+'/'+encodeURIComponent(next.id)} state={source}>
      <CalendarLeaf event={next}/>
      <span className="beta-next-copy">
        <small>{stage==='live'?'進行中':stage==='today'?'今天':stage==='tomorrow'?'明天':'下一場'}
          <span>{next.myRegistration==='waiting'?next.myWaitingPosition?'候補第 '+next.myWaitingPosition+' 位':'候補':next.myRegistration==='tentative'?'待確認':'已報名'}</span>
        </small>
        <strong>{next.title}</strong>
        <span>{time.date}{time.startClock&&' · '+time.startClock}{next.location&&' · '+next.location}</span>
      </span>
      <ChevronRight className="icon" aria-hidden/>
    </Link>}
    {next?.myRegistration==='confirmed'&&<AgendaLinks viewer={viewer} event={next}/>}
    {pending&&<p role="status">正在讀取近期活動…</p>}
    {feed.error&&!(ready&&feed.isFetchNextPageError)&&<BetaButton variant="quiet" onClick={()=>void (feed.isFetchNextPageError?feed.fetchNextPage():feed.refetch())}>重新讀取近期活動</BetaButton>}
    {tasks.isPending&&<p role="status">正在核對待辦…</p>}
    {tasks.error&&<BetaButton variant="quiet" onClick={()=>void tasks.refetch()}>重新讀取待辦</BetaButton>}
    {rows.length>0&&<div className="beta-my-tasks">
      <Link to="/beta/inbox?tab=todo" state={source} className="beta-task-heading">
        <ListChecks className="icon" aria-hidden/>待處理 · {rows.length}<ChevronRight className="icon" aria-hidden/>
      </Link>
      {homeTodos(rows,upcoming).map(({first:todo,count})=>{
        const {label,to:destination,legacy}=describeBetaTodo(todo);
        const grouped=count>1;
        const href=grouped?'/beta/inbox?'+new URLSearchParams({event:todo.eventId,tab:'todo'}):destination;
        return <Link className="beta-task-row" onClick={e=>{if(!grouped)review.open(e,todo);}} key={todo.eventId} to={href} state={source}>
          <span><strong>{label}</strong><small>{todo.title}</small></span>
          {grouped?<small className="task-count">共 {count} 項</small>:legacy&&<small>舊版</small>}<ChevronRight className="icon" aria-hidden/>
        </Link>;
      })}
    </div>}
    {review.dialog}
  </section>;
}
