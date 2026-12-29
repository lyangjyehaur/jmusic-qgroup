import { reportOperationFailure } from './operation-failure';
import { invalidateActivityLists } from './activity-list-cache';
import './kimi/generated/activity.css';
import { useOperationMessage } from './operation-message';
import { errorText, uiText, displayLocale } from './language';
import { useDurableRecord } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { useEffect, useState, type RefObject } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { Button, Field, Disclosure, Select, Checkbox } from './kimi-ui';
import { z } from 'zod';
import { ActivityLifecycle, ActivityLifecycleAction, ChangeActivityLifecycle } from '@qgroup/contracts';
import { ApiError } from './api';
import { scopedHttp } from './http';
import { authHttp } from './auth-session';
import { useActivityAction } from './activity-action-context';
import { MemberAccess, type Member } from './member-access';
import { Failure, InfoNotice, LoadingNotice, WarningNotice, PageIntro } from './shared';
import { activityLifecycleLabels as labels, activityLifecycleTitle } from './activity-lifecycle-entry';
import { ActivityLifecycleDraft as Draft } from './activity-lifecycle-record';
import { BetaDialog } from './beta-dialog';
import { BetaButton, BetaTextarea } from './beta-ui';
import { betaLifecycleDraftMatches, legacyLifecycleRecoveryPath, type BetaLifecycleAction } from './beta-activity-lifecycle';

type State=z.infer<typeof ActivityLifecycle>;
type Action=z.infer<typeof ActivityLifecycleAction>;
const phases:Record<string,string>={draft:uiText("草稿"),scheduled:uiText("已排定"),ongoing:uiText("實際進行中"),ended:uiText("實際已結束"),cancelled:uiText("已取消")};
const hints:Record<Action,string>={pause:uiText("保留原名單與候補；暫停接收報名。"),resume:uiText("依原候補順序分配可用名額。"),formation:uiText("通知參加者與協辦；不改動報名或費用。"),start:uiText("記錄現在為實際開始時間，並通知參加者與協辦。"),finish:uiText("記錄現在為實際結束時間，關閉報名並通知參加者核對結算。"),cancel:uiText("原名單與帳務保留，通知參加者與協辦；費用以公布的結算為準。"),archive:uiText("將活動放入往期與歸檔，保留名單與帳務。"),unarchive:uiText("恢復活動的管理入口，不會重新開放報名。"),remove:uiText("移除後無法從活動列表開啟；取消尚未送出的通知，保留操作記錄。")};
type DraftValue=z.infer<typeof Draft>;
const empty=(data:State):DraftValue=>({revision:data.revision,action:'',reason:''});
export function ActivityLifecyclePage(){
  const {id=''}=useParams(),[search]=useSearchParams(),embedded=useActivityAction();
  return <><PageIntro title={activityLifecycleTitle(search.get('preset'),search.get('next'))}/>{!embedded&&<div className="page-actions"><Link to={'/activities/'+encodeURIComponent(id)}>回到活動</Link><Link to="/activities">所有活動</Link></div>}<MemberAccess>{viewer=><Loader key={viewer.scope+':'+id+':'+(search.get('preset')??'')+':'+(search.get('next')??'')} viewer={viewer} id={id}/>}</MemberAccess></>;
}
function Loader({viewer,id}:{viewer:Member;id:string}){
  const query=useQuery({queryKey:['private',viewer.scope,'activity-lifecycle',id],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/lifecycle', { params: { id: id } }),refetchOnWindowFocus:false});
  return query.isPending?<LoadingNotice>正在讀取活動狀態…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<Editor viewer={viewer} initial={query.data}/>;
}
type BetaCancellation={onClose:()=>void;onComplete:()=>void;returnFocus:RefObject<HTMLElement|null>};
type BetaLifecycle=BetaCancellation&{onExtend?:()=>void;action:BetaLifecycleAction;finishThenSettle?:boolean;settleFirst?:boolean};
const betaTitle=(beta:BetaLifecycle)=>beta.action==='finish'?(beta.settleFirst?uiText('結束並結算'):uiText('結束活動')):labels[beta.action];
const betaCloseLabel=(action:BetaLifecycleAction)=>action==='cancel'?'關閉取消確認':action==='finish'?'關閉結束確認':'關閉'+labels[action];
export function BetaCancelActivity(props:{viewer:Member;id:string}&BetaCancellation){
  return <BetaChangeActivityLifecycle {...props} action="cancel"/>;
}
export function BetaChangeActivityLifecycle({viewer,id,...beta}:{viewer:Member;id:string}&BetaLifecycle){
  const query=useQuery({queryKey:['private',viewer.scope,'activity-lifecycle',id],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/lifecycle',{params:{id}}),refetchOnWindowFocus:false,refetchOnMount:'always',staleTime:0});
  if(query.isPending||query.isFetching||query.error)return <BetaDialog title={betaTitle(beta)} closeLabel={betaCloseLabel(beta.action)} returnFocus={beta.returnFocus} onClose={beta.onClose}>
    {query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<LoadingNotice>正在讀取活動狀態…</LoadingNotice>}
  </BetaDialog>;
  return <Editor viewer={viewer} initial={query.data} beta={beta}/>;
}
function time(value:string|null){return value?new Intl.DateTimeFormat(displayLocale(),{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Taipei'}).format(new Date(value))+'（台北）':uiText('尚未記錄');}
function LifecycleSummary({data}:{data:State}){
  return <dl><dt>目前狀態</dt><dd>{data.removed?'已移除':phases[data.lifecycle]??data.lifecycle}{data.archivedAt?' · 已歸檔':''}</dd><dt>報名開關</dt><dd>{data.registrationOpen?'開啟（仍受截止時間限制）':'關閉'}</dd><dt>成團</dt><dd>{data.formationState==='unformed'?'未成團，已取消':data.formationState==='confirmed'?'已確認':data.formationState==='formed'||data.actualStartedAt?'已成團':'尚未確認'}</dd><dt>實際開始</dt><dd>{time(data.actualStartedAt)}</dd><dt>實際結束</dt><dd>{time(data.actualEndedAt)}</dd>{data.cancellationReason&&<><dt>取消原因</dt><dd className="preserve-lines">{data.cancellationReason}</dd></>}</dl>;
}
function Editor({viewer,initial,beta}:{viewer:Member;initial:State;beta?:BetaLifecycle}){
  const [search]=useSearchParams(),navigate=useNavigate(),location=useLocation();
  const parsedPreset=ActivityLifecycleAction.safeParse(search.get('preset')),preset=beta?beta.action:parsedPreset.success?parsedPreset.data:undefined;
  const [nextSettlement,setNextSettlement]=useState(!!beta?.finishThenSettle);
  const follow=preset==='finish'&&(beta?nextSettlement:search.get('next')==='settlement');
  const client=useQueryClient(),storageKey='qgroup:rebuild:activity-draft:lifecycle:v1:'+viewer.scope+':'+initial.id;
  const [data,setData]=useState(initial),[message,setMessage]=useOperationMessage(),[confirm,setConfirm]=useState(false),[completedAction,setCompletedAction]=useState<Action|null>(null);
  const seed=():DraftValue=>({...empty(data),...(preset?{action:preset,preset,...(follow?{finishThenSettle:true,...(beta?{settlementEntry:'beta' as const}:{})}:{})}:{})});
  // The stored preset is a baseline, not user input. A different route may only
  // replace a clean placeholder; edited or uncertain operations remain intact.
  const dirty=(value:DraftValue)=>!!value.reason||!!value.action&&value.action!==value.preset;
  const record=useDurableRecord({key:storageKey,scope:viewer.scope,seed,parse:raw=>{
    const value=Draft.parse(JSON.parse(raw));
    if(value.pending)return {...value,revision:value.pending.input.revision,action:value.pending.input.action,reason:value.pending.input.reason};
    return value.finishThenSettle||value.continueToSettlement||value.settlementEntry?value:!dirty(value)?seed():value;
  },dirty,pending:value=>!!value.pending});
  const {value:draft,replace:setDraft,active,busy,setBusy,readError,persist}=record;
  const matchesBeta=!beta||betaLifecycleDraftMatches(draft,beta.action,follow);
  useEffect(()=>{if(beta&&record.needsRestore&&!record.loading&&!readError&&matchesBeta)record.restore();},[beta,record.needsRestore,record.loading,readError,matchesBeta]);
  const continuing=matchesBeta&&!!draft.continueToSettlement&&!draft.pending&&!record.unavailable;
  const direct=!!preset&&draft.action===preset;
  const finishThenSettle=draft.finishThenSettle??(follow&&draft.action==='finish');
  const directLabel=draft.action==='finish'&&finishThenSettle?uiText('確認結束並前往結算'):draft.action==='formation'?labels.formation:draft.action?uiText('確認')+labels[draft.action]:uiText('提交狀態變更');
  const settlement=useQuery({queryKey:['private',viewer.scope,'settlement',data.id],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/settlement',{params:{id:data.id}}),enabled:continuing,staleTime:0});
  useEffect(()=>{
    if(continuing&&settlement.data?.can_manage&&!settlement.error&&!settlement.isFetching&&!busy&&!record.saving&&!record.unavailable&&record.blocker.state==='unblocked'){
      const query=new URLSearchParams(search);for(const field of ['version','assets','preset','person','page','mode'])query.delete(field);query.set('view','settlement');query.set('edit','1');
      void navigate(beta?'/beta/activities/'+encodeURIComponent(data.id)+'?'+query:'/activities/'+encodeURIComponent(data.id)+'/settlement/edit',{replace:true,state:location.state});
    }
  },[continuing,settlement.data,settlement.error,settlement.isFetching,busy,record.saving,record.unavailable,record.blocker.state,navigate,data.id,beta,search,location.state]);
  useEffect(()=>{
    if(completedAction&&!busy&&!record.saving&&!record.dirty&&!record.unavailable&&record.blocker.state==='unblocked'){
      if(beta)beta.onComplete();else void navigate('/activities/'+encodeURIComponent(data.id),{replace:true});
    }
  },[completedAction,busy,record.saving,record.dirty,record.unavailable,record.blocker.state,navigate,data.id,beta]);
  const locked=record.locked,stale=draft.revision!==data.revision;
  const choice=data.actions.find(item=>item.action===draft.action),available=!!choice&&!choice.blockedReason&&!data.removed;
  useEffect(()=>{setConfirm(false);},[record.epoch]);
  function edit(patch:Partial<DraftValue>){record.change({...draft,...patch});setConfirm(false);setMessage('');}
  async function latest(){return scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/lifecycle', { params: { id: data.id } });}
  function update(fresh:State){setData(fresh);client.setQueryData(['private',viewer.scope,'activity-lifecycle',data.id],fresh);}
  async function rebase(){
    if(locked||!record.begin())return;
    try{const fresh=await latest();if(!active.current)return;const next={...draft,revision:fresh.revision};if(!await persist(next))return;update(fresh);setDraft(next);setConfirm(false);setMessage(uiText("已取得最新狀態；操作與原因仍保留，請重新核對後確認。"));}
    catch(error){if(active.current)setMessage(error instanceof Error?errorText(error):uiText("讀取失敗"), 'error');}finally{if(active.current)setBusy(false);}
  }
  async function submit(continueAfter=finishThenSettle){
    if(busy||record.unavailable||!matchesBeta||continuing)return;let operation=draft.pending;
    if(!operation){
      if((!direct&&!confirm)||!available||stale)return;
      const parsed=ChangeActivityLifecycle.safeParse({revision:draft.revision,action:draft.action,reason:draft.reason,confirm:true});
      if(!parsed.success){setMessage(uiText("請選擇操作，原因最多 200 字。"), 'error');return;}
      if(choice?.requiresReason&&!parsed.data.reason){setMessage(uiText("此操作必須填寫原因。"), 'error');return;}
      operation={key:crypto.randomUUID(),input:parsed.data};
    }
    // Save the destination with this request so a retry cannot change the hand-off.
    const choosing=beta&&operation.input.action==='finish'&&!draft.pending;
    const pending:DraftValue={...draft,...(choosing?{
      finishThenSettle:continueAfter||undefined,settlementEntry:continueAfter?'beta':undefined
    }:{}),pending:operation};
    if(!record.begin())return;
    if(!await persist(pending)||!active.current){if(active.current)setBusy(false);return;}
    if(choosing)setNextSettlement(continueAfter);
    setDraft(pending);setMessage('');let accepted=false;
    try{
      const result=await authHttp(viewer).requestContract('POST /api/v2/activities/:id/lifecycle', { params: { id: data.id }, body: operation.input, requestId: operation.key, requestScope: viewer.scope });accepted=true;
      const fresh=await latest();if(!active.current)return;const next={...empty(fresh),...(continueAfter&&operation.input.action==='finish'?{continueToSettlement:true,...(pending.settlementEntry?{settlementEntry:pending.settlementEntry}:{})}:{})};if(!await persist(next,false,uiText("操作已成功，但本機未能記錄結果；請重新讀取結果。")))throw Error('storage');setDraft(next);update(fresh);setConfirm(false);setMessage(result.removed?uiText("活動已移除。"):direct&&!next.continueToSettlement?(operation.input.action==='cancel'?uiText('活動已取消。'):operation.input.action==='pause'?uiText('已暫停報名。'):operation.input.action==='resume'?uiText('已恢復報名。'):labels[operation.input.action]+uiText('已完成。')):uiText("活動狀態已保存。"), 'success');
      invalidateActivityLists(client,viewer.scope);for(const key of ['activity','activity-roster','activity-attendance','activity-registration','activity-arrangements','activity-conditions','activity-history','settlement'])void client.invalidateQueries({queryKey:['private',viewer.scope,key,data.id]});
      if(direct&&!next.continueToSettlement)setCompletedAction(operation.input.action);
    }catch(error){
      if(!active.current)return;
      if(!accepted&&error instanceof ApiError&&error.status<500&&error.status!==429){const next={...pending,pending:undefined};if(await persist(next))setDraft(next);setConfirm(false);setMessage(errorText(error), 'error');}
      else reportOperationFailure(setMessage, error, accepted, uiText('重試狀態變更'));
    }finally{if(active.current)setBusy(false);}
  }
  if(beta){
    const other=!!(draft.action||draft.continueToSettlement)&&!matchesBeta;
    const action=beta.action;
    const reasonRequired=choice?.requiresReason??action==='cancel';
    // canLeave drains queued local edits. A close during autosave must not be lost.
    const close=async()=>{if(await record.canLeave())beta.onClose();};
    if(continuing)return <BetaDialog title="活動已結束" closeLabel="關閉結算接續" returnFocus={beta.returnFocus} locked={busy||record.loading} onClose={()=>void close()} footer={<BetaButton variant="secondary" disabled={busy||record.loading} onClick={()=>void close()}>返回活動</BetaButton>}>
      <p>{data.title}</p>{settlement.error?<Failure error={settlement.error} retry={()=>void settlement.refetch()}/>:settlement.isPending||settlement.isFetching?<LoadingNotice>正在確認結算權限…</LoadingNotice>:!settlement.data.can_manage&&<p>由發起者或指定結算人核對並發布結算。</p>}
      <Link className="quiet" to={'/beta/activities/'+encodeURIComponent(data.id)+'?view=settlement'} state={location.state}>查看活動結算</Link><DraftFeedback placement="inline" form={{...record,message:message||record.message}}/>
    </BetaDialog>;
    const finish=action==='finish'&&!other&&!draft.pending&&available;
    const disabled=busy||record.unavailable||!draft.pending&&(!available||stale);
    const reason=<BetaTextarea aria-label={reasonRequired?'原因（必填）':'原因（選填）'} rows={3} maxLength={200} value={draft.reason} disabled={locked||data.removed} onChange={event=>edit({reason:event.target.value})}/>;
    return <BetaDialog className="beta-state-dialog" title={betaTitle(beta)} closeLabel={betaCloseLabel(action)} returnFocus={beta.returnFocus} locked={busy||record.loading} onClose={()=>void close()} footer={<>
      {finish?<div className="beta-finish-options">
        {beta.settleFirst?<BetaButton disabled={disabled} onClick={()=>void submit(true)}>確認結束並前往結算</BetaButton>:<>
          <BetaButton disabled={disabled} onClick={()=>void submit(false)}>確認結束活動</BetaButton>
          <BetaButton variant="secondary" disabled={disabled} onClick={()=>void submit(true)}>確認結束並前往結算</BetaButton>
        </>}
        <BetaButton variant="quiet" disabled={busy||record.loading} onClick={()=>void close()}>返回活動</BetaButton>
      </div>:<>
        <BetaButton variant="secondary" disabled={busy||record.loading} onClick={()=>void close()}>返回活動</BetaButton>
        {!other&&(data.actions.length>0||draft.pending)&&<BetaButton className={action==='cancel'?'beta-cancel-submit':undefined} disabled={disabled} aria-busy={busy} onClick={()=>void submit()}>{draft.pending?'重試'+(follow?'結束並前往結算':labels[action]):action==='formation'?labels[action]:'確認'+betaTitle(beta)}</BetaButton>}
      </>}
    </>}>
      <strong className="beta-state-activity">{data.title}</strong>
      {(stale||message||!available)&&<p>目前狀態：{data.removed?'已移除':phases[data.lifecycle]??data.lifecycle}{data.archivedAt?' · 已歸檔':''} · 報名{data.registrationOpen?'開啟':'關閉'}</p>}
      <p>{hints[action]}{action==='finish'&&'帳單需另行確認發布。'}</p>
      {other?<p>已保留另一項未完成操作：{labels[(draft.action||'finish') as Action]}。{draft.settlementEntry==='beta'?(draft.pending?'請返回活動核對「結束並前往結算」。':draft.continueToSettlement?'請返回活動繼續前往結算。':'請從「結束活動」核對原稿。'):<Link className="quiet" to={legacyLifecycleRecoveryPath(data.id,draft)}>核對原操作（舊版）</Link>}</p>:<>
        {!data.actions.length&&!draft.pending&&<p>目前帳號沒有活動狀態管理權限。</p>}
        {choice?.blockedReason&&<p role="alert">{choice.blockedReason}</p>}
        {!choice&&data.actions.length>0&&!draft.pending&&<p role="alert">目前不能{labels[action]}，請核對最新狀態。</p>}
        {stale&&!draft.pending&&<p role="alert">活動或名單已有更新，請先核對最新狀態。</p>}
        {finish&&beta.onExtend&&<BetaButton variant="quiet" disabled={locked} onClick={async()=>{if(await record.canLeave())beta.onExtend?.();}}>活動還在進行？延長時間</BetaButton>}
        {reasonRequired?<label className="beta-cancel-reason">原因（必填）{reason}</label>:
          <details className="task-details" open={!!draft.reason||undefined}><summary>補充原因（選填）</summary>{reason}</details>}
        {!draft.pending&&!data.removed&&(stale||message||!available)&&<BetaButton variant="quiet" disabled={locked} onClick={()=>void rebase()}>核對最新狀態，保留輸入</BetaButton>}
      </>}
      <DraftFeedback placement="inline" form={{...record,message:message||record.message}}/>
    </BetaDialog>;
  }
  const reasonField=<Field label={<>原因{choice?.requiresReason?'（必填）':'（選填）'}</>}><textarea id="lifecycle-reason" rows={3} maxLength={200} value={draft.reason} onChange={event=>edit({reason:event.target.value})}/></Field>;
  if(continuing)return <Surface className="detail activity-editor"><Heading level={2}>{data.title}</Heading><Text>活動已結束。</Text>{settlement.error?<Failure error={settlement.error} retry={()=>void settlement.refetch()}/>:settlement.isPending?<LoadingNotice>正在確認結算權限…</LoadingNotice>:!settlement.data.can_manage&&<Text>由發起者或指定結算人核對並發布結算。</Text>}<Link to={'/activities/'+encodeURIComponent(data.id)+'/settlement'}>查看活動結算</Link><DraftFeedback form={{...record,message:message||record.message}}/></Surface>;
  return <Surface className="detail activity-editor"><Heading level={2}>{data.title}</Heading>
    {preset&&draft.action&&draft.action!==preset&&<WarningNotice announce>已保留另一項未完成操作：{labels[draft.action]}。請先核對原操作，或捨棄未送出的草稿。</WarningNotice>}
    {direct?<><Text>{data.removed?'已移除':phases[data.lifecycle]??data.lifecycle}{data.archivedAt?' · 已歸檔':''}</Text><Disclosure title="查看目前活動狀態"><LifecycleSummary data={data}/></Disclosure></>:<LifecycleSummary data={data}/>}
    {data.removed&&<InfoNotice announce>活動已移除，記錄仍保留。<Link to="/activities">回到活動列表</Link></InfoNotice>}
    {!data.actions.length&&<InfoNotice>目前帳號沒有活動狀態管理權限。</InfoNotice>}
    {stale&&!draft.pending&&<WarningNotice announce>活動或名單已有更新，請先核對最新狀態。</WarningNotice>}
    {(data.actions.length>0||draft.pending)&&<form className="form-layout" noValidate onSubmit={event=>{event.preventDefault();void submit();}}><fieldset className="form-fields" disabled={locked||data.removed}><legend className="sr-only">變更活動狀態</legend>
      {!direct&&<Field label="操作"><Select id="lifecycle-action" value={draft.action} onChange={event=>edit({action:event.target.value as DraftValue['action']})}><option value="">請選擇</option>{data.actions.map(item=><option key={item.action} value={item.action}>{labels[item.action]}</option>)}{draft.action&&!choice&&<option value={draft.action}>{labels[draft.action]}（目前不可操作）</option>}</Select></Field>}
      {draft.action&&<Text>{hints[draft.action]}</Text>}{choice?.blockedReason&&<WarningNotice>{choice.blockedReason}</WarningNotice>}
      {direct&&!choice?.requiresReason?<Disclosure title="補充原因（選填）">{reasonField}</Disclosure>:reasonField}
      {!direct&&<Checkbox className="consent" disabled={!available||stale} checked={confirm} onChange={event=>setConfirm(event.target.checked)} label={<><span>已核對目前狀態，{draft.action==='formation'?labels.formation:uiText('確認')+(draft.action?labels[draft.action]:uiText('此操作'))}</span></>} />}
    </fieldset><div className="activity-lifecycle-submit"><Button type="submit" variant={direct&&draft.action==='cancel'?'danger':'primary'} loading={busy} disabled={!!readError||(!draft.pending&&((!direct&&!confirm)||!available||stale))}>{draft.pending?'重試狀態變更':direct?directLabel:'提交狀態變更'}</Button></div></form>}
    {(stale||!direct)&&!draft.pending&&!data.removed&&<Button variant="secondary" disabled={locked} onClick={()=>void rebase()}>核對最新狀態，保留輸入</Button>}
    <DraftFeedback form={{...record,message:message||record.message}}/>
  </Surface>;
}
