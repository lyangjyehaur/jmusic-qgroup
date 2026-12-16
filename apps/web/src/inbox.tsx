import {administrationArchiveResolved} from './group-administration-record';
import {legacyArchiveResolved} from './group-legacy-drafts';
import {pageBinding} from './page-binding';
import { reportOperationFailure } from './operation-failure';
import './kimi/generated/inbox.css';
import { useOperationMessage } from './operation-message';
import { Badge, Disclosure, PageHeader, Tabs } from './kimi-ui';
import { AlertCircle, ChevronRight } from 'lucide-react';
import { errorText, uiText } from './language';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from './router';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { Button } from './kimi-ui';
import { z } from 'zod';
import { InboxTodos, MarkNotificationsRead } from '@qgroup/contracts';
import { ApiError } from './api';
import { createWebHttpClient } from './http';
import { authHttp } from './auth-session';
import { MemberAccess, type Member } from './member-access';
import { Failure, ErrorNotice, InfoNotice, LoadingNotice, WarningNotice } from './shared';
import { pendingOperations, type PendingOperation } from './pending-operations';
import { erasureInventory } from './erasure-store';
import { listDurableDrafts, listDurableVersions } from './draft-store';
import { useDurableValue } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { notificationDate, notificationLabel } from './notification-display';
const ReadOperation=z.object({key:z.string().uuid(),input:MarkNotificationsRead}).strict();
const scopedHttp=(viewer:Member)=>(pageBinding(viewer)?.http??createWebHttpClient({context:()=>({scope:viewer.scope})}));
const labels:Record<z.infer<typeof InboxTodos>['todos'][number]['kind'],string>={conditions:uiText("確認變更後的安排"),claims:uiText("核對報名認領"),withdrawal:uiText("處理退出申請"),formation:uiText("決定是否成團"),finish:uiText("確認活動結束／延長"),settlement:uiText("核對並發布結算"),reports:uiText("款項申報待核對"),payment:uiText("我的款項待補"),refund:uiText("我的退款／墊付待收回"),reconcile:uiText("核對收退款與結清")};
const destinations:Record<keyof typeof labels,string>={conditions:'conditions',claims:'claims',withdrawal:'?view=members#participants',formation:'lifecycle?preset=formation',finish:'lifecycle',settlement:'?view=settlement',reports:'finance',payment:'finance',refund:'finance',reconcile:'finance'};
function TodoList({todos}:{todos:z.infer<typeof InboxTodos>['todos']}){
  return <ul className="inbox-list notification-list">{todos.map(todo=>{const suffix=destinations[todo.kind],money=todo.amountCents===undefined?'':' · ¥'+(todo.amountCents/100).toFixed(2),to='/activities/'+encodeURIComponent(todo.eventId)+(suffix.startsWith('?')?'':'/')+suffix;return <li className="notification-item unread" key={todo.eventId+':'+todo.kind}><Link className="notification-main" to={to}><span className="notification-marker"><AlertCircle size={18}/></span><div><div className="notification-title"><Badge tone="amber">待辦</Badge><Heading level={3}>{todo.count?todo.count+' 筆':''}{labels[todo.kind]}{money}</Heading></div><p>{todo.title}</p></div><ChevronRight size={18}/></Link></li>;})}</ul>;
}
export function InboxPage(){return <div className="kimi page inbox-page"><PageHeader title="收件匣"/><MemberAccess>{viewer=><Inbox key={viewer.scope} viewer={viewer}/>}</MemberAccess></div>;}
function usePendingOperations(viewer:Member){
  const [inventory,setInventory]=useState<{rows:PendingOperation[];error:string}>({rows:[],error:''}),[results,setResults]=useState<Record<string,string>>({}),[busy,setBusy]=useState('');const active=useRef(true);
  async function read(){
    try {
      const groupId=pageBinding(viewer)?.client.id;
      const [groupSaved,groupVersions,sharedSaved,sharedVersions,erasures]=await Promise.all([listDurableDrafts(viewer.scope,groupId),listDurableVersions(viewer.scope,groupId),groupId?listDurableDrafts(viewer.scope):[],groupId?listDurableVersions(viewer.scope):[],erasureInventory(viewer.scope,groupId)]), saved=[...groupSaved,...sharedSaved],versions=[...groupVersions,...sharedVersions],values=new Map(saved.map(row=>[row.key,row.raw]));
      const keys=[...values.keys()], durable=pendingOperations({length:keys.length,key:i=>keys[i]??null,getItem:key=>values.get(key)??null},viewer.scope,pageBinding(viewer)?.client.id);
      for(const version of versions){
        if(legacyArchiveResolved(version.key,version.raw,versions))continue;
        if(administrationArchiveResolved(version.key,version.raw,values.get(version.key),viewer.scope))continue;
        const recovered=pendingOperations({length:1,key:()=>version.key,getItem:()=>version.raw},viewer.scope,pageBinding(viewer)?.client.id)[0];
        if(recovered&&!durable.some(row=>row.to===recovered.to&&row.requestKey&&row.requestKey===recovered.requestKey))
          durable.push({...recovered,id:version.id,label:recovered.label+uiText('（保全版本）')});
      }
      const session=pendingOperations(sessionStorage,viewer.scope,pageBinding(viewer)?.client.id).filter(row=>!values.has(row.id));
      if(active.current)setInventory({rows:[...session,...durable,...erasures],error:''});
    }catch{if(active.current)setInventory({rows:[],error:uiText('無法讀取本機保存的操作，請檢查瀏覽器儲存設定後重試。')});}
  }
  useEffect(()=>{active.current=true;const refresh=()=>{void read();};refresh();window.addEventListener('focus',refresh);return()=>{active.current=false;window.removeEventListener('focus',refresh);};},[viewer.scope]);
  async function check(row:PendingOperation){
    if(!row.requestKey||busy)return;setBusy(row.id);setResults(prior=>({...prior,[row.id]:''}));
    try{
      const captured=pageBinding(viewer);if(row.groupId&&row.groupId!==captured?.client.id)throw Error('原操作的群權限已變更，請回原頁核對');
      const receipt=await (row.groupId?captured!.http:createWebHttpClient({context:()=>({scope:viewer.scope,adminScope:row.adminScope||undefined})})).requestContract(!row.groupId&&row.adminScope?'GET /api/v2/admin/operations/:key':'GET /api/v2/me/operations/:key',{params:{key:row.requestKey}});
      if(active.current)setResults(prior=>({...prior,[row.id]:receipt.committed?uiText('此操作編號已有回執，請回原頁核對內容及目前權限。'):uiText('尚未查到此操作編號的回執，請回原頁確認原操作結果。')}));
    }catch(error){if(active.current)setResults(prior=>({...prior,[row.id]:error instanceof ApiError?errorText(error):uiText('無法讀取操作回執，請稍後重試。')}));}
    finally{if(active.current)setBusy('');}
  }
  const originalLink=pageBinding(viewer)&&<Link to="/me/legacy-operation-results">舊操作原稿與結果</Link>;
  if(!inventory.error&&!inventory.rows.length)return {hasPending:false,content:<Disclosure title="本機操作與恢復" className="inbox-recovery"><Button variant="secondary" onClick={()=>void read()}>重新檢查本機操作</Button>{originalLink}<Link to="/me/local-history">舊看板本機紀錄</Link></Disclosure>};
  return {hasPending:true,content:<Surface role="region" className="detail inbox-section" aria-label="未完成操作"><Heading level={2}>未完成操作</Heading>{inventory.error?<ErrorNotice>{inventory.error}</ErrorNotice>:inventory.rows.length?<><InfoNotice>此清單包含目前帳號的本機操作及本分頁紀錄。回原頁核對結果後，才可重試。</InfoNotice><ul className="inbox-list">{inventory.rows.map(row=><li key={row.id}><Link to={row.to}>{row.label}</Link>{row.damaged?<Text role="alert">原稿格式損壞，請回原頁保全原稿。</Text>:row.requestKey&&!row.recoveryOnly&&<Button variant="ghost" disabled={!!busy} onClick={()=>void check(row)}>核對結果</Button>}{results[row.id]&&<Text role="status">{results[row.id]}</Text>}</li>)}</ul></>:null}<Button variant="secondary" onClick={()=>void read()}>重新檢查本機操作</Button>{originalLink}</Surface>};
}
function Inbox({viewer}:{viewer:Member}){
  const [search,setSearch]=useSearchParams(),event=search.get('event'),client=useQueryClient(),storageKey='qgroup:rebuild:notifications-read:v1:'+viewer.scope;
  const record=useDurableValue<z.infer<typeof ReadOperation>|null>({
    key:storageKey,scope:viewer.scope,seed:()=>null,parse:raw=>ReadOperation.nullable().parse(JSON.parse(raw)),dirty:value=>!!value,pending:value=>!!value,
  });
  const {value:operation,replace:setOperation,busy,setBusy,active,locked,unavailable,begin,persist}=record;
  const [message,setMessage]=useOperationMessage();
  const localOperations=usePendingOperations(viewer);
  useEffect(()=>{setMessage('');},[record.epoch]);
  const notifications=useInfiniteQuery({queryKey:['private',viewer.scope,'notifications'],initialPageParam:null as string|null,queryFn:({pageParam})=>scopedHttp(viewer).requestContract('GET /api/v2/me/notifications',{query:{before:pageParam||undefined}}),getNextPageParam:last=>last.nextBefore??undefined});
  const todos=useQuery({queryKey:['private',viewer.scope,'inbox-todos',event],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/me/todos',{query:{event:event||undefined}}),refetchInterval:30000});
  const messages=notifications.data?.pages.flatMap(page=>page.notifications)??[];
  const requestedTab=search.get('tab'),tab=requestedTab==='unread'||requestedTab==='todo'?requestedTab:'all';
  const setTab=(value:string)=>{const next=new URLSearchParams(search);if(value==='all')next.delete('tab');else next.set('tab',value);setSearch(next);};
  const visibleMessages=tab==='unread'?messages.filter(n=>!n.readAt):messages;
  async function mark(ids:string[]){
    const pending=operation??{key:crypto.randomUUID(),input:MarkNotificationsRead.parse({ids})};if(!begin())return;
    setMessage('');let committed=false;
    try{
      if(!await persist(pending,false,uiText("無法保存已讀操作編號，尚未送出。"))||!active.current)return;
      setOperation(pending);
      await authHttp(viewer).requestContract('POST /api/v2/me/notifications/read',{body:pending.input,requestId:pending.key,requestScope:viewer.scope});committed=true;
      if(!active.current||!await persist(null,false,uiText("已讀操作已送出，但無法保存本機確認狀態；請保留原操作並核對結果。")))return;
      setOperation(null);setMessage(uiText("通知已標為已讀；待辦仍按目前狀態計算。"), 'success');
      await client.invalidateQueries({queryKey:['private',viewer.scope,'notifications']});void client.invalidateQueries({queryKey:['private',viewer.scope,'notification-count']});
    }catch(error){
      if(!active.current)return;
      if(!committed&&error instanceof ApiError&&error.status<500&&error.status!==429){if(await persist(null,false,uiText("無法保存拒絕結果；原操作仍保留，請重新核對。")))setOperation(null);setMessage(errorText(error), 'error');}
      else reportOperationFailure(setMessage, error, committed, uiText('確認原已讀操作結果'));
    }finally{if(active.current)setBusy(false);}
  }
  return <>{event&&<div className="page-actions"><Link to="/inbox">全部待辦</Link><Link to={'/activities/'+encodeURIComponent(event)}>回到活動</Link></div>}
    {localOperations.hasPending&&localOperations.content}
    <Tabs label="收件匣內容" value={tab} onChange={setTab} items={[{value:'all',label:uiText('全部')},{value:'unread',label:uiText('未讀'),count:notifications.data?.pages[0]?.unreadCount},{value:'todo',label:uiText('待辦'),count:todos.data?.todos.length}]}>
    <Surface hidden={tab==='unread'} role="region" className="plain-section inbox-section" aria-label="目前待辦"><Heading level={2}>目前待辦{todos.data?.eventTitle?' · '+todos.data.eventTitle:''}</Heading>{todos.isPending?<LoadingNotice>正在核對待辦…</LoadingNotice>:todos.error?<Failure error={todos.error} retry={()=>void todos.refetch()}/>:todos.data.todos.length?<TodoList todos={todos.data.todos}/>:<Text>目前沒有待辦事項。</Text>}<Button variant="secondary" disabled={todos.isFetching} onClick={()=>void todos.refetch()}>重新核對待辦</Button></Surface>
    <Surface hidden={tab==='todo'} role="region" className="plain-section inbox-section" aria-label="站內通知"><Heading level={2}>站內通知{notifications.data?' · '+notifications.data.pages[0]!.unreadCount+' 未讀':''}</Heading>
      <DraftFeedback form={{...record,message:message||record.message}} navigation={false}/>
      {operation&&<WarningNotice announce actions={<><Button disabled={busy||unavailable} onClick={()=>void mark([])}>確認原已讀操作結果</Button></>}>有一筆已讀操作的結果待確認。</WarningNotice>}
      {notifications.isPending?<LoadingNotice>正在讀取通知…</LoadingNotice>:notifications.error&&!notifications.data?<Failure error={notifications.error} retry={()=>void notifications.refetch()}/>:<>
        {messages.some(n=>!n.readAt)&&<Button variant="secondary" disabled={locked} onClick={()=>void mark(messages.filter(n=>!n.readAt).slice(0,100).map(n=>n.id))}>將已載入的通知標為已讀（最多 100 筆）</Button>}
        {!visibleMessages.length?<Text role="status">{tab==='unread'?(notifications.data?.pages[0]?.unreadCount?'已載入的通知沒有未讀項目，可載入更早通知。':'目前沒有未讀通知。'):'尚未收到站內通知。'}</Text>:<ul className="notification-list inbox-list">{visibleMessages.map(n=><li className={'notification-item'+(!n.readAt?' unread':'')} key={n.id}>
          <Link className="notification-main" to={'/activities/'+encodeURIComponent(n.eventId)}><span className="notification-marker" aria-hidden="true">{!n.readAt?<i/>:<span/>}</span><div><div className="notification-title"><Badge>{notificationLabel(n.kind)}</Badge><Heading level={3} className="preserve-lines">{n.message}</Heading></div><small>{n.readAt?'已讀':'未讀'} · <time dateTime={n.createdAt}>{notificationDate(n.createdAt)}</time></small></div><ChevronRight size={18} aria-hidden="true"/></Link>
          {!n.readAt&&<div className="notification-actions"><Button variant="text" size="sm" disabled={locked} onClick={()=>void mark([n.id])}>標為已讀</Button></div>}
        </li>)}</ul>}
        {notifications.error&&<Failure error={notifications.error} retry={()=>void (notifications.isFetchNextPageError?notifications.fetchNextPage():notifications.refetch())}/>}
        {notifications.hasNextPage&&<Button variant="secondary" disabled={notifications.isFetching} onClick={()=>void notifications.fetchNextPage()}>載入更早通知</Button>}
      </>}
    </Surface></Tabs>{!localOperations.hasPending&&localOperations.content}</>;
}
