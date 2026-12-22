import './kimi/generated/inbox.css';
import { Badge, Disclosure, PageHeader, Tabs } from './kimi-ui';
import { AlertCircle, ChevronRight } from 'lucide-react';
import { Heading, Surface, Text } from 'yahha-ui';
import { Button } from './kimi-ui';
import { MemberAccess, type Member } from './member-access';
import { Failure, ErrorNotice, InfoNotice, LoadingNotice } from './shared';
import { DraftFeedback } from './draft-feedback';
import { notificationDate, notificationLabel } from './notification-display';
import { uiText } from './language';
import { Link } from './router';
import { describeTodo, useInbox, type InboxTodo } from './inbox-controller';

function TodoList({todos}:{todos:InboxTodo[]}){
  return <ul className="inbox-list notification-list">{todos.map(todo=>{const {to,label}=describeTodo(todo);return <li className="notification-item unread" key={todo.eventId+':'+todo.kind}><Link className="notification-main" to={to}><span className="notification-marker"><AlertCircle size={18}/></span><div><div className="notification-title"><Badge tone="amber">待辦</Badge><Heading level={3}>{label}</Heading></div><p>{todo.title}</p></div><ChevronRight size={18}/></Link></li>;})}</ul>;
}
export function InboxPage(){return <div className="kimi page inbox-page"><PageHeader title="收件匣"/><MemberAccess>{viewer=><Inbox key={viewer.scope} viewer={viewer}/>}</MemberAccess></div>;}

function legacyOperations({inventory,read,results,busy,check,hasLegacy}:ReturnType<typeof useInbox>['localOperations']){
  const originalLink=hasLegacy&&<Link to="/me/legacy-operation-results">舊操作原稿與結果</Link>;
  if(!inventory.error&&!inventory.rows.length)return {hasPending:false,content:<Disclosure title="本機操作與恢復" className="inbox-recovery"><Button variant="secondary" onClick={()=>void read()}>重新檢查本機操作</Button>{originalLink}<Link to="/me/local-history">舊看板本機紀錄</Link></Disclosure>};
  return {hasPending:true,content:<Surface role="region" className="detail inbox-section" aria-label="未完成操作"><Heading level={2}>未完成操作</Heading>{inventory.error?<ErrorNotice>{inventory.error}</ErrorNotice>:inventory.rows.length?<><InfoNotice>此清單包含目前帳號的本機操作及本分頁紀錄。回原頁核對結果後，才可重試。</InfoNotice><ul className="inbox-list">{inventory.rows.map(row=><li key={row.id}><Link to={row.to}>{row.label}</Link>{row.damaged?<Text role="alert">原稿格式損壞，請回原頁保全原稿。</Text>:row.requestKey&&!row.recoveryOnly&&<Button variant="ghost" disabled={!!busy} onClick={()=>void check(row)}>核對結果</Button>}{results[row.id]&&<Text role="status">{results[row.id]}</Text>}</li>)}</ul></>:null}<Button variant="secondary" onClick={()=>void read()}>重新檢查本機操作</Button>{originalLink}</Surface>};
}
function Inbox({viewer}:{viewer:Member}){

  const {event,tab,setTab,localOperations:local,todos,notifications,visibleMessages,unreadIds,record,message,operation,busy,unavailable,locked,mark}=useInbox(viewer);
  const localOperations=legacyOperations(local);
  return <>{event&&<div className="page-actions"><Link to="/inbox">全部待辦</Link><Link to={'/activities/'+encodeURIComponent(event)}>回到活動</Link></div>}
    {localOperations.hasPending&&localOperations.content}
    <Tabs label="收件匣內容" value={tab} onChange={setTab} items={[{value:'all',label:uiText('全部')},{value:'unread',label:uiText('未讀'),count:notifications.data?.pages[0]?.unreadCount},{value:'todo',label:uiText('待辦'),count:todos.data?.todos.length}]}>
    <Surface hidden={tab==='unread'} role="region" className="plain-section inbox-section" aria-label="目前待辦"><Heading level={2}>目前待辦{todos.data?.eventTitle?' · '+todos.data.eventTitle:''}</Heading>{todos.isPending?<LoadingNotice>正在核對待辦…</LoadingNotice>:todos.error?<Failure error={todos.error} retry={()=>void todos.refetch()}/>:todos.data.todos.length?<TodoList todos={todos.data.todos}/>:<Text>目前沒有待辦事項。</Text>}<Button variant="secondary" disabled={todos.isFetching} onClick={()=>void todos.refetch()}>重新核對待辦</Button></Surface>
    <Surface hidden={tab==='todo'} role="region" className="plain-section inbox-section" aria-label="站內通知"><Heading level={2}>站內通知{notifications.data?' · '+notifications.data.pages[0]!.unreadCount+' 未讀':''}</Heading>
      <DraftFeedback form={{...record,message:message||record.message}} navigation={false}/>
      {operation&&<><Button disabled={busy||unavailable} onClick={()=>void mark([])}>重試標記已讀</Button></>}
      {notifications.isPending?<LoadingNotice>正在讀取通知…</LoadingNotice>:notifications.error&&!notifications.data?<Failure error={notifications.error} retry={()=>void notifications.refetch()}/>:<>
        {unreadIds.length>0&&<Button variant="secondary" disabled={locked} onClick={()=>void mark(unreadIds)}>將已載入的通知標為已讀（最多 100 筆）</Button>}
        {!visibleMessages.length?<Text role="status">{tab==='unread'?(notifications.data?.pages[0]?.unreadCount?'已載入的通知沒有未讀項目，可載入更早通知。':'目前沒有未讀通知。'):'尚未收到站內通知。'}</Text>:<ul className="notification-list inbox-list">{visibleMessages.map(n=><li className={'notification-item'+(!n.readAt?' unread':'')} key={n.id}>
          <Link className="notification-main" to={'/activities/'+encodeURIComponent(n.eventId)}><span className="notification-marker" aria-hidden="true">{!n.readAt?<i/>:<span/>}</span><div><div className="notification-title"><Badge>{notificationLabel(n.kind)}</Badge><Heading level={3} className="preserve-lines">{n.message}</Heading></div><small>{n.readAt?'已讀':'未讀'} · <time dateTime={n.createdAt}>{notificationDate(n.createdAt)}</time></small></div><ChevronRight size={18} aria-hidden="true"/></Link>
          {!n.readAt&&<div className="notification-actions"><Button variant="text" size="sm" disabled={locked} onClick={()=>void mark([n.id])}>標為已讀</Button></div>}
        </li>)}</ul>}
        {notifications.error&&<Failure error={notifications.error} retry={()=>void (notifications.isFetchNextPageError?notifications.fetchNextPage():notifications.refetch())}/>}
        {notifications.hasNextPage&&<Button variant="secondary" disabled={notifications.isFetching} onClick={()=>void notifications.fetchNextPage()}>載入更早通知</Button>}
      </>}
    </Surface></Tabs>{!localOperations.hasPending&&localOperations.content}</>;
}
