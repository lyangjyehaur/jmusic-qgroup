import { BetaDialog } from './beta-dialog';
import { ArrangementChanges } from './beta-arrangement-changes';
import { InactivePageContext } from './inactive-page';
import type { OperationMessageSetter } from './operation-message';
import { useReviewState } from './beta-review-state';
import { reportOperationFailure } from './operation-failure';
import './kimi/generated/activity.css';
import { useOperationMessage } from './operation-message';
import { activityCategoryLabel } from './activity-categories';
import { errorText, uiText, displayLocale } from './language';
import { useDurableRecord, useDurableValue } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { useContext, useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { Field, Disclosure, Select, Checkbox } from './kimi-ui';
import { Button } from './beta-compatible-button';
import { BetaSelect } from './beta-fields';
import { BetaButton, BetaTextarea } from './beta-ui';
import { betaChildState } from './beta-navigation';
import { betaConditionsPaging } from './beta-roster-navigation';
import { z } from 'zod';
import { ActivityConditions, RespondActivityConditions, type ConditionVersion, type Viewer } from '@qgroup/contracts';
import { ApiError } from './api';
import { scopedHttp } from './http';
import { authHttp } from './auth-session';
import { type Member } from './member-access';
import { Failure, EmptyNotice, LoadingNotice, WarningNotice, PageIntro, useSession } from './shared';
import { ActivityLocation } from './activity-sharing';
type Conditions=z.infer<typeof ActivityConditions>;
const choices={accepted:uiText("接受"),declined:uiText("暫不同意"),pending:uiText("待確認")};
const Pending=z.object({key:z.string().uuid(),personId:z.string().min(1),input:RespondActivityConditions}).strict();
const Draft=z.object({revision:z.number().int().min(0),conditionsVersion:z.number().int().min(1),personId:z.string(),decision:z.enum(['accepted','declined']),reason:z.string(),pending:Pending.optional()}).strict();
type DraftValue=z.infer<typeof Draft>;
const original=(data:Conditions):DraftValue=>({revision:data.revision,conditionsVersion:data.current.version,personId:'',decision:'accepted',reason:''});
function dateLabel(value:string,zone:string|null){
  if(!/(?:Z|[+-]\d{2}:\d{2})$/.test(value)||!zone)return value.replace('T',' ');
  try{return new Intl.DateTimeFormat(displayLocale(),{dateStyle:'medium',timeStyle:'short',timeZone:zone}).format(new Date(value));}catch{return value;}
}
function Version({value,heading,compact=false}:{compact?:boolean;value:z.infer<typeof ConditionVersion>;heading:string}){
  const a=value.arrangement;
  if(compact)return <section className="sheet task-stack" aria-label={heading}>
    <h2>{heading} · 第 {value.version} 版</h2>
    {value.summary&&<strong>{value.summary}</strong>}
    <div>{dateLabel(a.starts_at,a.timezone)} · {a.duration_hours===null?'時長未定':a.duration_hours+' 小時'}</div>
    <ActivityLocation value={a.location}/>
    {a.fee_policy&&<p className="preserve-lines">費用規則：{a.fee_policy}</p>}
    <details className="task-details"><summary>活動說明與退出期限</summary>
      {a.description&&<p className="preserve-lines">{a.description}</p>}
      <p>退出期限：{dateLabel(a.withdrawal_deadline,a.timezone)}（{a.timezone||'未指定時區'}）</p>
      <p>{activityCategoryLabel(a.category)} · {value.actorName} · {dateLabel(value.createdAt,'Asia/Taipei')}（台北）</p>
    </details>
  </section>;
  return <Surface role="region" aria-label={heading} className="detail"><Heading level={2}>{heading} · 第 {value.version} 版</Heading><Text>{value.summary}</Text>{value.actorName&&<Text tone="muted">{value.actorName} · {dateLabel(value.createdAt,'Asia/Taipei')}（台北）</Text>}<dl><dt>類型</dt><dd>{activityCategoryLabel(a.category)}</dd><dt>時間</dt><dd>{dateLabel(a.starts_at,a.timezone)}（{a.timezone||'未指定時區'}）</dd><dt>持續時間</dt><dd>{a.duration_hours===null?'未設定':a.duration_hours+' 小時'}</dd><dt>地點</dt><dd><ActivityLocation value={a.location}/></dd><dt>退出期限</dt><dd>{dateLabel(a.withdrawal_deadline,a.timezone)}</dd>{a.fee_policy&&<><dt>費用規則</dt><dd className="preserve-lines">{a.fee_policy}</dd></>}{a.description&&<><dt>注意事項</dt><dd className="preserve-lines">{a.description}</dd></>}</dl></Surface>;
}
export function ActivityManagementLink({eventId,viewer}:{eventId:string;viewer:Member}){
  const query=useQuery({queryKey:['private',viewer.scope,'activity-arrangements',eventId],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/arrangements', { params: { id: eventId } })});
  return query.error?<Button variant="ghost" onClick={()=>void query.refetch()}>重試讀取活動管理權限</Button>:query.data?.canEdit?<Link to={'/activities/'+encodeURIComponent(eventId)+'/arrangements'}>編輯活動安排</Link>:null;
}
export function ActivityConditionsPage(){
  const {id=''}=useParams(),session=useSession();
  return <><PageIntro title="安排版本與確認"/><div className="page-actions"><Link to={'/activities/'+encodeURIComponent(id)}>回到活動</Link><Link to={'/activities/'+encodeURIComponent(id)+'/share?kind=conditions'}>分享目前安排</Link></div>{session.error?<Failure error={session.error} retry={()=>void session.refetch()}/>:!session.data?<LoadingNotice>正在確認帳號…</LoadingNotice>:<ActivityConditionsContent key={session.data.scope+':'+id} viewer={session.data} id={id}/>}</>;
}
export function ActivityConditionsContent({viewer,id,beta=false,currentOnly=false}:{viewer:Viewer;id:string;beta?:boolean;currentOnly?:boolean}){
  const client=useQueryClient(),location=useLocation();
  const [search,setSearch]=useSearchParams(),page=currentOnly?1:Math.max(1,Math.min(10000,Number(search.get('page'))||1));
  const query=useQuery({queryKey:['private',viewer.scope,'activity-conditions',id,page],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/conditions', { params: { id: id }, query: { page } }),refetchOnWindowFocus:false});
  if(query.isPending)return <LoadingNotice>正在讀取活動安排…</LoadingNotice>;
  if(query.error)return <Failure error={query.error} retry={()=>void query.refetch()}/>;
  const data=query.data;
  const preferred=currentOnly?'':search.get('person')??'';
  const history=beta?data.history.filter(value=>value.version!==data.current.version):data.history;
  function changePage(next:number){
    if(!beta){setSearch({page:String(next)});return;}
    const query=new URLSearchParams(search);if(next===1)query.delete('page');else query.set('page',String(next));
    setSearch(query,{state:betaChildState(location.state),preventScrollReset:true});
  }
  return <><Version compact={beta} value={data.current} heading={uiText("目前安排")}/>{viewer.authenticated&&<ConsentEditor key={viewer.scope+':'+id+(beta?':'+preferred:'')} viewer={viewer} initial={data} preferred={preferred} beta={beta} update={fresh=>{client.setQueryData<Conditions>(['private',viewer.scope,'activity-conditions',id,page],prior=>prior?{...prior,...(page===fresh.page?fresh:{}),current:fresh.current,revision:fresh.revision,people:fresh.people,canRespond:fresh.canRespond}:prior);}}/>}
    {!currentOnly&&(!beta||history.length>0||page>1||data.hasMore)&&<section aria-label="安排歷史"><Heading level={2}>安排歷史</Heading>{history.map(value=><Disclosure key={value.version}  title={<>第 {value.version} 版 · {value.summary}</>}><Version value={value} heading={uiText("保存的安排")}/></Disclosure>)}{!history.length&&!beta&&<EmptyNotice>尚未發布安排版本。</EmptyNotice>}<div className="pagination">{page>1&&<Button variant="secondary" onClick={()=>changePage(page-1)}>上一頁</Button>}{data.hasMore&&<Button variant="secondary" onClick={()=>changePage(page+1)}>下一頁</Button>}</div></section>}</>;
}
function ConsentEditor({viewer,initial,preferred,update,beta=false}:{viewer:Member;initial:Conditions;preferred:string;update:(data:Conditions)=>void;beta?:boolean}){
  const reasonId=useId();
  const [amending,setAmending]=useState(false);
  const storageKey=consentKey(viewer,initial.id);
  const [data,setData]=useState(initial),[message,setMessage]=useOperationMessage(),[confirm,setConfirm]=useState(false);
  const defaultPerson=(current:Conditions)=>current.people.find(p=>p.id===preferred)?.id??
    (beta&&!preferred&&current.people.length===1?current.people[0]!.id:'');
  const seed=():DraftValue=>({...original(data),personId:defaultPerson(data)});
  const record=useDurableRecord({key:storageKey,scope:viewer.scope,seed,parse:raw=>{
    const value=Draft.parse(JSON.parse(raw));return !value.personId&&!value.reason&&!value.pending&&value.decision==='accepted'?seed():value;
  },needsRestore:raw=>{const value=Draft.parse(JSON.parse(raw));return !!value.personId||!!value.reason||value.decision!=='accepted';},dirty:value=>!!value.personId&&(!beta||value.personId!==defaultPerson(data))||!!value.reason||value.decision!=='accepted',pending:value=>!!value.pending,blocking:beta?({currentLocation,nextLocation})=>!betaConditionsPaging(currentLocation,nextLocation):true});
  useReviewState(record);
  const {value:draft,replace:setDraft,active,busy,setBusy,readError,persist}=record;
  const locked=record.locked,stale=draft.revision!==data.revision||draft.conditionsVersion!==data.current.version;
  useEffect(()=>{setConfirm(false);},[record.epoch]);
  useEffect(()=>{if(beta){setData(initial);setConfirm(false);}},[beta,initial]);
  function edit(patch:Partial<DraftValue>){record.change({...draft,...patch});setConfirm(false);setMessage('');}
  const send=useConsentSender(viewer,data.id,record,setMessage,beta,value=>{setConfirm(false);return value;},fresh=>{
    if(beta){setDraft({...original(fresh),personId:defaultPerson(fresh)});setAmending(false);}
    setData(fresh);setConfirm(false);update(fresh);
  });
  async function rebase(){
    if(locked||!record.begin())return;
    try{const fresh=await readConditions(viewer,data.id);if(!active.current)return;const next={...draft,revision:fresh.revision,conditionsVersion:fresh.current.version};if(!await persist(next))return;setData(fresh);setDraft(next);setConfirm(false);update(fresh);setMessage(uiText("已取得最新安排；選擇與原因仍保留，請重新核對後確認。"));}
    catch(error){if(active.current)setMessage(error instanceof Error?errorText(error):uiText("讀取失敗"), 'error');}finally{if(active.current)setBusy(false);}
  }
  async function submit(){
    if(busy||record.unavailable)return;let operation=draft.pending;
    if(!operation){
      if((!beta&&!confirm)||stale||!data.canRespond||!data.people.some(person=>person.id===draft.personId))return;
      const parsed=RespondActivityConditions.safeParse({revision:draft.revision,conditionsVersion:draft.conditionsVersion,decision:draft.decision,reason:draft.reason});
      if(!parsed.success){setMessage(uiText("暫不同意新安排時請填寫原因（最多 200 字）。"), 'error');return;}
      operation={key:crypto.randomUUID(),personId:draft.personId,input:parsed.data};
    }
    await send(draft,operation);
  }
  // Only prompt for outstanding decisions. A previous reply can still be
  // amended explicitly, and recovery always takes precedence over this view.
  const recovering=record.dirty||record.needsRestore||draft.pending||readError||record.storageError;
  if(beta&&record.loading)return null;
  if(beta&&!recovering&&!amending&&(!data.canRespond||!data.people.length||data.people.every(p=>p.confirmationState==='accepted'))){
    if(!data.people.length)return null;
    return <section className="sheet task-stack" aria-label="回覆狀態">
      <div className="row">
        <div>{data.people.map(p=><div key={p.id}>{p.name} · {p.confirmationState==='accepted'&&p.acceptedVersion?
          '已接受第 '+p.acceptedVersion+' 版':choices[p.confirmationState as keyof typeof choices]??p.confirmationState}</div>)}</div>
        {data.canRespond&&<BetaButton variant="quiet" onClick={()=>setAmending(true)}>修改回覆</BetaButton>}
      </div>
      {!data.canRespond&&<p className="task-hint">活動已結束、取消或歸檔，不能回覆新安排。</p>}
      <DraftFeedback form={{...record,message:message||record.message}} placement="inline"/>
    </section>;
  }
  return <Surface className="detail activity-editor"><Heading level={2}>我的安排確認</Heading>
    {beta&&data.people.length>1?<details className="task-details" open={data.people.length<=3||undefined}><summary>回覆狀態 · {data.people.filter(p=>p.confirmationState==='pending').length} 人待確認</summary>
      {data.people.map((person,index)=><BetaButton variant="quiet" key={person.id} disabled={locked||!data.canRespond} onClick={()=>edit({personId:person.id})}>
        {index+1}. <span>{person.name} · {choices[person.confirmationState as keyof typeof choices]??person.confirmationState} · 已接受版本 {person.acceptedVersion??'無'}</span>
      </BetaButton>)}
    </details>:data.people.length?<ul>{data.people.map(person=><li key={person.id}>{person.name} · {choices[person.confirmationState as keyof typeof choices]??person.confirmationState} · 已接受版本 {person.acceptedVersion??'無'}</li>)}</ul>:<EmptyNotice>目前沒有由此帳號管理的有效報名。</EmptyNotice>}
    {!data.canRespond&&<WarningNotice>活動已結束、取消或歸檔，不能回覆新安排。</WarningNotice>}
    {stale&&!draft.pending&&<WarningNotice announce>原稿對應的安排或名單已有更新，請先核對最新安排。</WarningNotice>}
    <form className="form-layout" noValidate onSubmit={event=>{event.preventDefault();void submit();}}><fieldset className="form-fields form-fields-paired" disabled={locked||!data.canRespond}><legend className="sr-only">逐人確認安排</legend>
      {beta?<>
        {(data.people.length!==1||data.people[0]?.id!==draft.personId)&&<div className="beta-condition-field form-span-full"><span>報名者</span><BetaSelect label="報名者" value={draft.personId} disabled={locked||!data.canRespond} onChange={personId=>edit({personId})} options={[
          ['','請選擇'],...data.people.map((person,index)=>[person.id,(index+1)+'. '+person.name] as const),...(draft.personId&&!data.people.some(person=>person.id===draft.personId)?[[draft.personId,'原報名目前不可操作'] as const]:[]),
        ]}/></div>}
        <div className="task-actions form-span-full" role="group" aria-label="決定">
          {(['accepted','declined'] as const).map(decision=><BetaButton key={decision} variant="plain"
            disabled={locked||!data.canRespond} aria-pressed={draft.decision===decision}
            onClick={()=>edit({decision})}>{decision==='accepted'?'接受新安排':'暫不同意新安排'}</BetaButton>)}
        </div>
        <details className="task-details form-span-full" open={draft.decision==='declined'||!!draft.reason||undefined}>
          <summary>{draft.decision==='declined'?'不同意原因（必填）':'補充原因（選填）'}</summary>
          <BetaTextarea id={reasonId} aria-label="原因（暫不同意時必填）" rows={2} maxLength={400} value={draft.reason} disabled={locked||!data.canRespond} onChange={event=>edit({reason:event.target.value})}/>
        </details>
      </>:<>
        <Field label="報名者"><Select id="condition-person" value={draft.personId} onChange={event=>edit({personId:event.target.value})}><option value="">請選擇</option>{data.people.map((person,index)=><option key={person.id} value={person.id}>{index+1}. {person.name}</option>)}{draft.personId&&!data.people.some(person=>person.id===draft.personId)&&<option value={draft.personId}>原報名目前不可操作</option>}</Select></Field>
        <Field label="決定"><Select id="condition-decision" value={draft.decision} onChange={event=>edit({decision:event.target.value as DraftValue['decision']})}><option value="accepted">接受新安排</option><option value="declined">暫不同意新安排</option></Select></Field>
        <Field className="form-span-full" label="原因（暫不同意時必填）"><textarea id="condition-reason" rows={3} maxLength={400} value={draft.reason} onChange={event=>edit({reason:event.target.value})}/></Field>
      </>}
      {(!beta||draft.decision==='declined')&&<Text>暫不同意會保留原報名與原接受版本，通知發起者協調；不自動退出或增加費用責任。</Text>}
      {!beta&&<Checkbox className="consent" disabled={stale} checked={confirm} onChange={event=>setConfirm(event.target.checked)} label={<><span>已核對第 {draft.conditionsVersion} 版安排，確認提交此人的決定</span></>} />}
    </fieldset><div className="form-actions">{!draft.pending&&(!beta||stale||!!message)&&<Button type="button" variant="secondary" disabled={locked} onClick={()=>void rebase()}>核對最新安排，保留輸入</Button>}<Button type="submit" loading={busy} disabled={!!readError||(!draft.pending&&((!beta&&!confirm)||stale||!data.canRespond||!data.people.some(p=>p.id===draft.personId)||record.unavailable))}>{draft.pending?'重試安排回覆':!beta?'提交安排確認':draft.decision==='accepted'?'確認接受第 '+draft.conditionsVersion+' 版安排':'送出暫不同意回覆'}</Button></div></form>

    <DraftFeedback form={{...record,message:message||record.message}} placement={beta?'inline':'floating'}/>
  </Surface>;
}

const consentKey=(viewer:Member,id:string)=>'qgroup:rebuild:activity-draft:consent:v1:'+viewer.scope+':'+id;
const readConditions=(viewer:Member,id:string)=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/conditions',{params:{id}});

// Both entry points persist the exact same request before sending it. A
// pending reply can also be recovered from the full arrangement page.
function useConsentSender(viewer:Member,id:string,record:ReturnType<typeof useDurableValue<DraftValue>>,
  setMessage:OperationMessageSetter,beta:boolean,rejected:(value:DraftValue)=>DraftValue,saved:(fresh:Conditions)=>void){
  const client=useQueryClient();
  const {persist,active,replace:setDraft,setBusy}=record;
  return async (draft:DraftValue,operation:z.infer<typeof Pending>)=>{
    if(!record.begin())return;
    const pending={...draft,pending:operation};
    if(!await persist(pending)||!active.current){
      if(active.current)setBusy(false);
      return;
    }
    setDraft(pending);setMessage('');
    let accepted=false;
    try{
      await authHttp(viewer).requestContract('POST /api/v2/activities/:id/attendees/:personId/conditions',
        {params:{id,personId:operation.personId},body:operation.input,requestId:operation.key,requestScope:viewer.scope});
      accepted=true;
      const fresh=await readConditions(viewer,id);
      if(!active.current)return;
      const next=original(fresh);
      if(!await persist(next,false,uiText('操作已成功，但本機未能記錄結果；請重新讀取結果。')))throw Error('storage');
      if(!active.current)return;
      setDraft(next);saved(fresh);
      await Promise.all(['activity-registration','activity-roster','activity'].map(key=>client.invalidateQueries({queryKey:['private',viewer.scope,key,id]})));
      if(beta)await Promise.all(['activity-history','inbox-todos','notification-count'].map(key=>client.invalidateQueries({queryKey:['private',viewer.scope,key,...(key==='activity-history'?[id]:[])]})));
      if(active.current)setMessage(uiText("安排確認已保存。"), 'success');
    }catch(error){
      if(!active.current)return;
      if(!accepted&&error instanceof ApiError&&error.status<500&&error.status!==429){
        const next=rejected({...pending,pending:undefined});
        if(await persist(next))setDraft(next);
        setMessage(errorText(error),'error');
      }else reportOperationFailure(setMessage, error, accepted, uiText('重試安排回覆'));
    }finally{if(active.current)setBusy(false);}
  }
}

type ReviewProps={
  viewer:Member;id:string;personId:string;version:number;title:string;
  href:string;leaveLabel:string;onLeave?:()=>void;deferred:boolean;defer:()=>void;
};

export function ArrangementReview({viewer,id,personId,version,title,href,leaveLabel,onLeave,deferred,defer}:ReviewProps){
  const client=useQueryClient(),location=useLocation();
  const inactive=useContext(InactivePageContext);
  const trigger=useRef<HTMLButtonElement>(null);
  const [open,setOpen]=useState(false),[refresh,setRefresh]=useState(false);
  const [message,setMessage]=useOperationMessage();
  const queryKey=['private',viewer.scope,'activity-conditions',id,1];
  const query=useQuery({queryKey,queryFn:()=>readConditions(viewer,id),
    enabled:!inactive,refetchOnMount:'always',refetchOnWindowFocus:false});
  const data=query.data,person=data?.people.find(p=>p.id===personId);
  // Registration owns the route blocker. This sheet does not edit a separate
  // draft and must never overwrite a pending decision for another person.
  const record=useDurableValue<DraftValue>({
    key:consentKey(viewer,id),scope:viewer.scope,
    seed:()=>({revision:0,conditionsVersion:version,personId:'',decision:'accepted',reason:''}),
    parse:raw=>Draft.parse(JSON.parse(raw)),pending:v=>!!v.pending,
    dirty:v=>!!v.personId||!!v.reason||v.decision!=='accepted',
  });
  const pending=record.value.pending;
  const retry=pending?.personId===personId&&pending.input.conditionsVersion===version&&pending.input.decision==='accepted'&&!pending.input.reason;
  const protectedDraft=record.unavailable||!!record.storageError||!!(pending&&!retry);
  const canReview=!!data?.canRespond&&data.current.version===version&&person?.confirmationState==='pending';
  const ready=canReview&&!query.error&&!query.isFetching&&!record.loading;
  const offered=useRef(false);
  useEffect(()=>{
    if(inactive||offered.current||!ready||deferred)return;
    offered.current=true;
    if(!protectedDraft&&!document.querySelector('[role="dialog"],[role="alertdialog"]'))setOpen(true);
  },[inactive,ready,protectedDraft,deferred]);
  const send=useConsentSender(viewer,id,record,setMessage,true,value=>{
    // There are no editable fields in the quick reply. Do not let the
    // rejected selection look like an unfinished reply to the next version.
    setRefresh(true);
    return {...value,personId:''};
  },fresh=>{
    setOpen(false);
    setMessage(uiText('已確認新安排。'),'success');
    client.setQueryData(queryKey,fresh);
  });
  function accept(){
    if(!ready||!data||protectedDraft||record.busy||refresh)return;
    if(pending){if(retry)void send(record.value,pending);return;}
    const draft={...original(data),personId};
    const input=RespondActivityConditions.parse({revision:data.revision,conditionsVersion:version,decision:'accepted',reason:''});
    void send(draft,{personId,input,key:crypto.randomUUID()});
  }
  async function reload(){
    const results=await Promise.all([query.refetch(),...['activity','activity-registration','activity-roster'].map(key=>
      client.invalidateQueries({queryKey:['private',viewer.scope,key,id]}))]);
    if(!results[0].error){setRefresh(false);setMessage('');}
  }
  const full=<Link className="quiet" to={href} state={betaChildState(location.state)}>查看完整安排與回覆</Link>;
  if(inactive)return null;
  if(!open&&(protectedDraft||!canReview||!!query.error))return <Link className="btn big" to={href} state={betaChildState(location.state)}>
    {record.dirty||record.readError?'繼續上次安排回覆':'確認新安排'}
  </Link>;
  return <>
    <BetaButton ref={trigger} className="big" disabled={record.busy} onClick={()=>setOpen(true)}>確認新安排</BetaButton>
    {open&&<BetaDialog title="活動安排有變更" closeLabel="稍後再確認" className="beta-review-dialog"
      returnFocus={trigger} locked={record.busy} onClose={()=>{defer();setOpen(false);}}
      footer={protectedDraft?full:refresh||!canReview||query.error?
        <BetaButton disabled={query.isFetching||record.busy} onClick={()=>void reload()}>重新核對最新安排</BetaButton>:
        <>
          <BetaButton disabled={!ready||record.busy} onClick={accept}>{retry?'重試安排回覆':'確認新安排'}</BetaButton>
          {!pending&&onLeave&&<BetaButton variant="quiet" className="discard" disabled={!ready||record.busy} onClick={onLeave}>{leaveLabel}</BetaButton>}
        </>}>
      <strong>{title}</strong>
      {canReview&&data&&person?<ArrangementChanges data={data} acceptedVersion={person.acceptedVersion}/>:
        <p role="status">安排或報名狀態已更新，請重新核對。</p>}
      {data&&data.people.length>1&&<p className="task-hint">僅處理 {person?.name} 的報名，同行需分別回覆。</p>}
      {pending&&<p className="task-hint">上次回覆結果尚未確認。</p>}
      {(message||record.storageError||record.readError)&&<p role="alert">{record.storageError||record.readError||message}</p>}
      {!protectedDraft&&!record.busy&&full}
    </BetaDialog>}
  </>;
}
