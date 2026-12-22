import {administrationArchiveResolved} from './group-administration-record';
import {legacyArchiveResolved} from './group-legacy-drafts';
import {pageBinding} from './page-binding';
import { reportOperationFailure } from './operation-failure';
import { useOperationMessage } from './operation-message';
import { errorText, uiText } from './language';
import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { InboxTodos, MarkNotificationsRead } from '@qgroup/contracts';
import { ApiError } from './api';
import { createWebHttpClient } from './http';
import { authHttp } from './auth-session';
import { pendingOperations, type PendingOperation } from './pending-operations';
import { erasureInventory } from './erasure-store';
import { listDurableDrafts, listDurableVersions } from './draft-store';
import { useDurableValue } from './durable-record';
import { useSearchParams, type NavigateOptions } from './router';
import type { Member } from './member-access';

const ReadOperation=z.object({key:z.string().uuid(),input:MarkNotificationsRead}).strict();
const scopedHttp=(viewer:Member)=>(pageBinding(viewer)?.http??createWebHttpClient({context:()=>({scope:viewer.scope})}));
const labels:Record<z.infer<typeof InboxTodos>['todos'][number]['kind'],string>={conditions:uiText("確認變更後的安排"),claims:uiText("核對報名認領"),withdrawal:uiText("處理退出申請"),formation:uiText("決定是否成團"),finish:uiText("確認活動結束／延長"),settlement:uiText("核對並發布結算"),reports:uiText("款項申報待核對"),payment:uiText("我的款項待補"),refund:uiText("我的退款／墊付待收回"),reconcile:uiText("核對收退款與結清")};
const destinations:Record<keyof typeof labels,string>={conditions:'conditions',claims:'claims',withdrawal:'?view=members#participants',formation:'lifecycle?preset=formation',finish:'lifecycle',settlement:'?view=settlement',reports:'finance',payment:'finance',refund:'finance',reconcile:'finance'};

export type InboxTodo = z.infer<typeof InboxTodos>['todos'][number];

export function describeTodo(todo:InboxTodo) {
  const suffix=destinations[todo.kind];
  const money=todo.amountCents===undefined?'':' · ¥'+(todo.amountCents/100).toFixed(2);
  return {
    to:'/activities/'+encodeURIComponent(todo.eventId)+(suffix.startsWith('?')?'':'/')+suffix,
    label:(todo.count?todo.count+' 筆':'')+labels[todo.kind]+money,
  };
}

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
      if(active.current)setResults(prior=>({...prior,[row.id]:receipt.committed?uiText('操作已完成，請回原頁查看結果。'):uiText('沒有查到完成紀錄，請回到操作頁重試。')}));
    }catch(error){if(active.current)setResults(prior=>({...prior,[row.id]:error instanceof ApiError?errorText(error):uiText('操作結果讀取失敗，請稍後重試。')}));}
    finally{if(active.current)setBusy('');}
  }

  return {hasPending:!!inventory.error||!!inventory.rows.length, inventory, read, busy, check, results, hasLegacy:!!pageBinding(viewer)};
}

export function useInbox(viewer:Member, tabNavigation?:NavigateOptions) {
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
  const setTab=(value:string)=>{const next=new URLSearchParams(search);if(value==='all')next.delete('tab');else next.set('tab',value);setSearch(next,tabNavigation);};
  const visibleMessages=tab==='unread'?messages.filter(n=>!n.readAt):messages;
  async function mark(ids:string[]){
    const pending=operation??{key:crypto.randomUUID(),input:MarkNotificationsRead.parse({ids})};if(!begin())return;
    setMessage('');let committed=false;
    try{
      if(!await persist(pending,false,uiText("無法保存已讀操作編號，尚未送出。"))||!active.current)return;
      setOperation(pending);
      await authHttp(viewer).requestContract('POST /api/v2/me/notifications/read',{body:pending.input,requestId:pending.key,requestScope:viewer.scope});committed=true;
      if(!active.current||!await persist(null,false,uiText("已標記已讀，但本機記錄失敗。請重新載入頁面。")))return;
      setOperation(null);setMessage(uiText("通知已標為已讀；待辦仍按目前狀態計算。"), 'success');
      await client.invalidateQueries({queryKey:['private',viewer.scope,'notifications']});void client.invalidateQueries({queryKey:['private',viewer.scope,'notification-count']});
    }catch(error){
      if(!active.current)return;
      if(!committed&&error instanceof ApiError&&error.status<500&&error.status!==429){if(await persist(null,false,uiText("操作失敗，本機記錄也未能更新。請重新載入頁面。")))setOperation(null);setMessage(errorText(error), 'error');}
      else reportOperationFailure(setMessage, error, committed, uiText('重試標記已讀'));
    }finally{if(active.current)setBusy(false);}
  }

  return {event,tab,setTab,localOperations,todos,notifications,visibleMessages,
    unreadIds:messages.filter(n=>!n.readAt).slice(0,100).map(n=>n.id),
    record,message,operation,busy,unavailable,locked,mark};
}
