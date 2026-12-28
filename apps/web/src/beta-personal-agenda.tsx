import type { ListedActivity } from '@qgroup/contracts';
import type { z } from 'zod';
import { wallDate } from './activity-schedule';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Inbox, ListChecks } from 'lucide-react';
import { activityDisplayTimeParts } from './activity-summary';
import type { useBetaActivityFeed } from './beta-activity-feed';
import { betaFinanceTodo } from './beta-finance-navigation';
import { betaActivities } from './beta-navigation';
import { participationStage } from './beta-participation';
import { betaMe } from './beta-personal-navigation';
import { betaRosterTodo } from './beta-roster-navigation';
import { BetaButton } from './beta-ui';
import { scopedHttp } from './http';
import { describeTodo } from './inbox-todo';
import type { Member } from './member-access';
import { Link } from './router';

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

export function PersonalAgenda({viewer,feed,next}:{viewer:Member;feed:ReturnType<typeof useBetaActivityFeed>;next?:z.infer<typeof ListedActivity>}){
  const tasks=useQuery({queryKey:['private',viewer.scope,'inbox-todos',null],retry:false,refetchInterval:30000,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/todos',{query:{event:undefined},signal})});
  const time=next&&activityDisplayTimeParts(next,'compact');
  const stage=next&&participationStage(next);
  const rows=tasks.isSuccess?tasks.data.todos:[];
  const pending=feed.isPending||(!feed.isError&&feed.hasNextPage);
  if(!next&&!rows.length&&!pending&&!tasks.isPending&&!feed.error&&!tasks.error)return null;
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
    {pending&&<p role="status">正在讀取近期活動…</p>}
    {feed.error&&<BetaButton variant="quiet" onClick={()=>void (feed.isFetchNextPageError?feed.fetchNextPage():feed.refetch())}>重新讀取近期活動</BetaButton>}
    {tasks.isPending&&<p role="status">正在核對待辦…</p>}
    {tasks.error&&<BetaButton variant="quiet" onClick={()=>void tasks.refetch()}>重新讀取待辦</BetaButton>}
    {rows.length>0&&<div className="beta-my-tasks">
      <Link to="/beta/inbox?tab=todo" state={source} className="beta-task-heading">
        <ListChecks className="icon" aria-hidden/>待辦 · {rows.length}<ChevronRight className="icon" aria-hidden/>
      </Link>
      {rows.slice(0,2).map(todo=>{
        const {label,to}=describeTodo(todo),destination=betaRosterTodo(todo)??betaFinanceTodo(todo)??to;
        return <Link className="beta-task-row" key={todo.eventId+':'+todo.kind} to={destination} state={source}>
          <span><strong>{label}</strong><small>{todo.title}</small></span>
          {!destination.startsWith('/beta/')&&<small>舊版</small>}<ChevronRight className="icon" aria-hidden/>
        </Link>;
      })}
    </div>}
  </section>;
}
