import { useState } from 'react';
import { Check, CheckCheck, ChevronRight, History, RefreshCw } from 'lucide-react';
import { useBetaListPosition } from './beta-list-navigation';
import {groupTodos,personalTodo,isBacklog} from './beta-home-todos';
import { betaActivities } from './beta-navigation';
import { BetaPersonalPage } from './beta-personal-page';
import { BetaButton, BetaSegments } from './beta-ui';
import { DraftFeedback } from './draft-feedback';
import { useInbox } from './inbox-controller';
import { useTodoReview } from './beta-todo-review';
import { noticeTimeline } from './beta-organize';
import { PastActivities } from './beta-past-activities';
import type { InboxTodo } from './inbox-todo';
import type { Member } from './member-access';
import { notificationLabel } from './notification-display';
import { Link, useLocation } from './router';
import { Failure, LoadingNotice } from './shared';
import './beta-inbox.css';
import { betaOperationDestination,describeBetaTodo } from './beta-operation-navigation';
import { betaNotificationDestination } from './beta-notification-navigation';

type Inbox = ReturnType<typeof useInbox>;

const count = (n?:number) => n ? ' ' + n : '';
const activity = (id:string) => betaActivities + '/' + encodeURIComponent(id);

export default function BetaInbox() {
  const { search } = useLocation();
  return <BetaPersonalPage title="收件匣" legacy={'/inbox'+search}>
    {viewer => <InboxContent viewer={viewer}/>}
  </BetaPersonalPage>;
}

function InboxContent({viewer}:{viewer:Member}) {
  const location = useLocation();
  const inbox = useInbox(viewer, {replace:true, state:location.state});
  const {event, tab, setTab, localOperations, todos, notifications} = inbox;
  const [showRecovery,setRecovery] = useState(false);
  const from = location.pathname + location.search + location.hash;
  const pending = localOperations.hasPending;
  const rows=todos.data?.todos??[];
  const active=event?rows:rows.filter(todo=>!isBacklog(todo));
  const backlog=event?[]:rows.filter(isBacklog);
  const pastFirst=!event&&tab==='todo'&&location.hash==='#past';
  const review=useTodoReview(viewer);
  const tasks=(tab==='todo'||event&&tab==='all')&&<Todos open={review.open} todos={todos} rows={active} from={from} hasPast={!!backlog.length}/>;
  useBetaListPosition((tab==='todo'||!notifications.isPending)&&(tab==='unread'||!todos.isPending),viewer.scope);
  return <div className="beta-inbox">
    <div className="row">
      <BetaSegments label="收件匣內容" options={[
        '通知'+count(notifications.data?.pages[0]?.unreadCount), '待處理'+count(active.length),
      ]} index={tab==='todo'?1:0} onSelect={index=>setTab(index?'todo':'all')}/>
      {!pending&&<BetaButton variant="icon" aria-label="本機操作與恢復" title="本機操作與恢復"
        aria-expanded={showRecovery} aria-controls="inbox-recovery" onClick={()=>setRecovery(!showRecovery)}>
        <History className="icon" aria-hidden="true"/>
      </BetaButton>}
    </div>
    <section aria-label={pending?'未完成操作':'本機操作與恢復'} id="inbox-recovery" hidden={!pending&&!showRecovery}>
      <Recovery local={localOperations} from={from}/>
    </section>
    {event&&<div className="row">
      <Link className="quiet" to="/beta/inbox?tab=todo" replace state={location.state}>全部待辦</Link>
      <Link className="quiet" to={activity(event)} state={{betaFrom:from}}>回到活動</Link>
    </div>}
    {!pastFirst&&tasks}
    <PastActivities onRefresh={()=>void localOperations.read()} viewer={viewer} rows={backlog} from={from} show={tab==='todo'&&!event} expanded={location.hash==='#past'}/>
    {review.dialog}
    {pastFirst&&tasks}
    {tab!=='todo'&&<Notices inbox={inbox} from={from}/>}
  </div>;
}

function Recovery({local,from}:{local:Inbox['localOperations'];from:string}) {
  const {inventory,read,check,busy,results,hasLegacy,hasPending} = local;
  return <>
    <h2>{hasPending?'未完成操作':'本機操作與恢復'}</h2>
    {inventory.error&&<p role="alert">{inventory.error}</p>}
    {inventory.rows.length>0&&<>
      <p className="inbox-hint">本機保存的操作請先回原頁核對結果，再決定是否重試。</p>
      <ul className="sheet personal-list">
        {inventory.rows.map(row=><li className="personal-row" key={row.id}>
          <div className="personal-copy">
            <Link to={betaOperationDestination(row)} state={{betaFrom:from}}>{row.label}<ChevronRight className="icon" aria-hidden="true"/></Link>
            {row.damaged&&<small role="alert">原稿格式損壞，請回原頁保全原稿。</small>}
            {results[row.id]&&<small role="status">{results[row.id]}</small>}
          </div>
          {!row.damaged&&row.requestKey&&!row.recoveryOnly&&
            <BetaButton variant="quiet" disabled={!!busy} onClick={()=>void check(row)}>核對結果</BetaButton>}
        </li>)}
      </ul>
    </>}
    <div className="inbox-actions">
      <BetaButton variant="quiet" onClick={()=>void read()}>重新檢查本機操作</BetaButton>
      {hasLegacy&&<Link className="quiet" to="/me/legacy-operation-results">舊操作原稿與結果</Link>}
      <Link className="quiet" to="/me/local-history">舊看板本機紀錄</Link>
    </div>
  </>;
}

function Todos({todos,rows,from,hasPast,open}:{open:ReturnType<typeof useTodoReview>['open'];todos:Inbox['todos'];rows:InboxTodo[];from:string;hasPast:boolean}) {
  const visible=groupTodos(rows);
  return <section aria-label="目前待辦">
    <div className="row">
      <h2>{hasPast?'需要處理':'目前待辦'}</h2>
      <BetaButton variant="icon" aria-label="重新核對待辦" title="重新核對待辦" disabled={todos.isFetching} onClick={()=>void todos.refetch()}>
        <RefreshCw className="icon" aria-hidden="true"/>
      </BetaButton>
    </div>
    {todos.isPending?<LoadingNotice>正在核對待辦…</LoadingNotice>:
      todos.error?<Failure error={todos.error} retry={()=>void todos.refetch()}/>:
      rows.length?<div className="task-groups">{visible.map(items=><section className="sheet personal-list" key={items[0]!.eventId}>
        <h3><Link to={activity(items[0]!.eventId)} state={{betaFrom:from}}>{items[0]!.title}<ChevronRight className="icon" aria-hidden/></Link></h3>
        <ul>{items.map(todo=>{
        const {to:destination,label}=describeBetaTodo(todo);
        return <li key={todo.eventId+':'+todo.kind}>
          <Link className="personal-row" onClick={e=>open(e,todo)} to={destination} state={{betaFrom:from}}>
            <small data-own={personalTodo(todo.kind)||undefined}>{personalTodo(todo.kind)?'本人':'管理'}</small>
            <span className="personal-copy">{label}</span>
            <ChevronRight className="icon" aria-hidden="true"/>
          </Link>
        </li>;
      })}</ul></section>)}</div>:<p className="inbox-hint" role="status">目前沒有待辦事項。</p>}
  </section>;
}

function Notices({inbox,from}:{inbox:Inbox;from:string}) {
  const {notifications,visibleMessages,unreadIds,tab,mark,record,message,operation,locked,busy,unavailable} = inbox;
  const [expanded,setExpanded]=useState<Set<string>>(new Set());
  const olderUnread = notifications.data?.pages[0]?.unreadCount;
  return <section aria-label="站內通知">
    <div className="row">
      <BetaButton variant="quiet" className="unread-filter" aria-pressed={tab==='unread'}
        onClick={()=>inbox.setTab(tab==='unread'?'all':'unread')}>未讀{count(olderUnread)}</BetaButton>
      {!operation&&unreadIds.length>0&&<BetaButton variant="quiet" disabled={locked} onClick={()=>void mark(unreadIds)}>
        <CheckCheck className="icon" aria-hidden="true"/>標記 {unreadIds.length} 則已讀
      </BetaButton>}
    </div>
    <DraftFeedback form={{...record,message:message||record.message}} placement="inline" navigation={false}/>
    {operation&&<BetaButton variant="secondary" disabled={busy||unavailable} onClick={()=>void mark([])}>重試標記已讀</BetaButton>}
    {notifications.isPending?<LoadingNotice>正在讀取通知…</LoadingNotice>:notifications.error&&!notifications.data?
      <Failure error={notifications.error} retry={()=>void notifications.refetch()}/>:<>
      {visibleMessages.length?<ul className="sheet personal-list inbox-timeline">
        {noticeTimeline(visibleMessages).map(({item:n,heading,continued,time,group,size})=><li key={n.id} hidden={group!==String(n.id)&&!expanded.has(group)}>
          {heading&&<h3>{heading}</h3>}
          <div className="personal-row" data-continued={continued||undefined} data-unread={!n.readAt||undefined}>
          <Link className="personal-copy" to={betaNotificationDestination(n.eventId,n.kind)} state={{betaFrom:from}}>
            <small>{notificationLabel(n.kind)} · <time dateTime={n.createdAt}>{time}</time>
              <span className="sr-only">{n.readAt?'已讀':'未讀'}</span>
            </small>
            <span className="inbox-message">{n.message}</span>
          </Link>
          {!n.readAt&&<BetaButton variant="icon" aria-label="標為已讀" title="標為已讀" disabled={locked} onClick={()=>void mark([n.id])}>
            <Check className="icon" aria-hidden="true"/>
          </BetaButton>}
          </div>
          {size>1&&<BetaButton className="notice-fold" variant="quiet" aria-expanded={expanded.has(group)}
            onClick={()=>setExpanded(prior=>{const next=new Set(prior);if(next.has(group))next.delete(group);else next.add(group);return next;})}>
            {expanded.has(group)?'收起更新':'另有 '+(size-1)+' 則更新'}
          </BetaButton>}
        </li>)}
      </ul>:<p className="sheet personal-empty" role="status">
        {tab==='unread'?(olderUnread?'已載入的通知沒有未讀項目，可載入更早通知。':'目前沒有未讀通知。'):'尚未收到站內通知。'}
      </p>}
      {notifications.error&&<Failure error={notifications.error} retry={()=>void (notifications.isFetchNextPageError?notifications.fetchNextPage():notifications.refetch())}/>}
      {notifications.hasNextPage&&<BetaButton className="inbox-more" variant="secondary" disabled={notifications.isFetching}
        onClick={()=>void notifications.fetchNextPage()}>載入更早通知</BetaButton>}
    </>}
  </section>;
}
