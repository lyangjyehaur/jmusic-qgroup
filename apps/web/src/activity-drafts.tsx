import { BetaButton } from './beta-ui';
import { ModePicker } from './beta-compose-fields';
import {useComposeTransfer,useComposeFields,type ComposeSwitch} from './beta-compose-transfer';
import { BetaComposer } from './beta-composer';
import { BetaDialog } from './beta-dialog';
import {pageDraftKey} from './page-binding';
import { BetaQuickArrangementForm, betaQuickFields, betaQuickHasOtherChanges, type BetaQuickEdit } from './beta-quick-arrangement';
import { betaActivities, betaDrafts } from './beta-navigation';
import { invalidateActivityLists } from './activity-list-cache';
import './kimi/generated/activity.css';
import { useOperationMessage } from './operation-message';
import { reportOperationFailure } from './operation-failure';
import { activityCategories } from './activity-categories';
import { errorText, uiText } from './language';
import { useDurableRecord } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { openDraft } from './draft-store';
import { requireLegacyAvailable } from './legacy-local-availability';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Surface, Text } from 'yahha-ui';
import { ArrowLeft, ChevronDown } from 'lucide-react';
import { z } from 'zod';
import { durationOptions } from './beta-extension';
import { ActivityCopy, ActivityArrangementInput, ActivityDraft, ActivityDraftResult, SaveActivityDraft } from '@qgroup/contracts';
import { CreateIntentLookup } from './create-intents';
import { ActivityEditorForm as Form,ActivityEditorDraft as Draft } from './activity-draft-record';
import { ApiError } from './api';
import { scopedHttp } from './http';
import { authHttp } from './auth-session';
import { MemberAccess, type Member } from './member-access';
import { Failure, EmptyNotice, InfoNotice, LoadingNotice, WarningNotice, PageIntro } from './shared';
import { Button, Field, Modal, PageHeader, Select, Switch, Checkbox } from './kimi-ui';
import { ActionLink } from './action-link';
import { eventStartValue, isEarlyTime, schedulePreview, shiftCalendarDate, startCountdownText, wallDate, wallToISO } from './activity-schedule';
import { arrangementShortcut, arrangementShortcuts } from './activity-arrangement-shortcuts';

type Saved = z.infer<typeof ActivityDraft> & {assisted?:boolean};
type Values = z.infer<typeof ActivityArrangementInput>;
const categories=activityCategories;
type FormValue = z.infer<typeof Form>;
type DraftValue = z.infer<typeof Draft>;
const durations:Record<string,string>={'约K':'3','聚餐':'2','运动':'2','出游':'8','游戏':'3','其他':'3'};
const limitText=(value:string,maximum:number)=>Array.from(value).slice(0,maximum).join('');
const creationNotes=(form:Pick<FormValue,'description'|'feePolicy'>)=>[form.description,form.feePolicy?uiText('費用規則：\n')+form.feePolicy:''].filter(Boolean).join('\n\n');
const localTime=(value:string|null,zone:string|null)=>value?wallDate(value,zone):'';
const fromValues=(v:Values):FormValue=>{
  const startsAt=localTime(v.startsAt,v.timezone);
  return {...v,startsAt,eventDate:startsAt.slice(0,10),startTime:startsAt.slice(11),startDayOffset:'0',deadline:localTime(v.deadline,v.timezone),withdrawalDeadline:localTime(v.withdrawalDeadline,v.timezone),capacity:String(v.capacity),minimumParticipants:String(v.minimumParticipants),durationHours:String(v.durationHours),timezone:v.timezone??'',deadlineFollowsEnd:false};
};
const empty=():FormValue=>{
  const eventDate=shiftCalendarDate(wallDate(Date.now(),'Asia/Shanghai').slice(0,10),1),startsAt=eventDate+'T18:00';
  return {title:'',category:'约K',location:'',startsAt,deadline:eventDate+'T21:00:00',capacity:'0',description:'',durationHours:'3',withdrawalDeadline:'',visibility:'public',timezone:'Asia/Shanghai',minimumParticipants:'0',feePolicy:'',botEnabled:true,joinOwner:true,eventDate,startTime:'18:00',startDayOffset:'0',deadlineFollowsEnd:true};
};
const original=(saved:Saved|null):DraftValue=>({id:saved?.id??null,revision:saved?.revision??0,form:saved?fromValues(saved.values):empty(),reason:'',...(!saved?{clientIntent:crypto.randomUUID()}:{})});
function formStart(form:FormValue){return form.eventDate!==undefined&&form.startTime!==undefined?eventStartValue(form.eventDate,form.startTime,form.startDayOffset??'0'):form.startsAt;}
function formEnd(form:FormValue){return wallDate(Date.parse(wallToISO(formStart(form),form.timezone))+Number(form.durationHours)*3600000,form.timezone);}
function inputValues(form:FormValue,creation=false){
  const integer=(value:string)=>/^\d+$/.test(value)?Number(value):NaN;
  const {eventDate,startTime,startDayOffset,deadlineFollowsEnd,...values}=form;
  const description=creation?creationNotes(form):form.description;
  if(Array.from(description).length>3000)throw Error('注意事項最多 3000 字，請縮短後再保存。');
  return (creation?ActivityArrangementInput:SaveActivityDraft.shape.values).parse({...values,description,feePolicy:creation?'':form.feePolicy,startsAt:wallToISO(formStart(form),form.timezone),deadline:wallToISO(form.deadline,form.timezone),withdrawalDeadline:form.withdrawalDeadline?wallToISO(form.withdrawalDeadline,form.timezone):null,timezone:form.timezone.trim()||null,capacity:integer(form.capacity),minimumParticipants:integer(form.minimumParticipants),durationHours:Number(form.durationHours)});
}
export function ActivityDraftsPage(){return <><PageIntro title="活動草稿"/><div className="page-actions"><Link to="/activities">所有活動</Link><Link to="/activities/new">新增活動草稿</Link></div><MemberAccess>{viewer=><DraftList key={viewer.scope} viewer={viewer}/>}</MemberAccess></>;}
function DraftList({viewer}:{viewer:Member}){
  const [search,setSearch]=useSearchParams();const page=Math.max(1,Math.min(10000,Number(search.get('page'))||1));
  const query=useQuery({queryKey:['private',viewer.scope,'activity-drafts',page],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/me/activity-drafts', { query: {page} })});
  return query.isPending?<LoadingNotice>正在讀取活動草稿…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<>{query.data.drafts.length?<div className="event-grid">{query.data.drafts.map(draft=><Surface key={draft.id}><h2><Link to={'/activities/'+encodeURIComponent(draft.id)+'/edit'}>{draft.title}</Link></h2><Text>{draft.isOwner?'由我發起':'發起者：'+draft.ownerName}</Text><Link to={'/activities/'+encodeURIComponent(draft.id)+'/edit'}>{draft.canEdit?'編輯草稿':'查看草稿'}</Link></Surface>)}</div>:<EmptyNotice>沒有可存取的活動草稿。</EmptyNotice>}<div className="pagination">{page>1&&<Button variant="secondary" onClick={()=>setSearch({page:String(page-1)})}>上一頁</Button>}{query.data.hasMore&&<Button variant="secondary" onClick={()=>setSearch({page:String(page+1)})}>下一頁</Button>}</div></>;
}
export function ActivityDraftPage(){
  const {id}=useParams(),[search]=useSearchParams(),copyId=search.get('copyFrom');
  return <div className="kimi page form-page"><PageHeader inlineActions title={id?'活動草稿':copyId?'再辦一次':'發起活動'} back={<Link to="/activities" className="back-link"><ArrowLeft size={18}/><span>所有活動</span></Link>} actions={<ActionLink to="/me/activities/drafts">活動草稿</ActionLink>}/><MemberAccess>{viewer=>id?<Loader key={viewer.scope+':'+id} viewer={viewer} id={id}/>:copyId?<CopyLoader key={viewer.scope+':copy:'+copyId} viewer={viewer} id={copyId}/>:<Editor key={viewer.scope+':new'} viewer={viewer} initial={null}/>}</MemberAccess></div>;
}
function CopyLoader({viewer,id,beta=false}:{viewer:Member;id:string;beta?:boolean}){
  const probe=useQuery({queryKey:['private',viewer.scope,'activity-copy-local',id],queryFn:async()=>{const saved=await openDraft(pageDraftKey(viewer,'qgroup:rebuild:activity-draft:v1:'+viewer.scope+':copy:'+id),viewer.scope);return saved.raw!==null;},refetchOnWindowFocus:false});
  const restorable=probe.data===true;
  const query=useQuery({queryKey:['private',viewer.scope,'activity-copy',id],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/copy-source', { params: { id } }),enabled:probe.isSuccess&&!probe.isFetching&&!restorable,refetchOnWindowFocus:false});
  if(probe.isPending||probe.isFetching)return <LoadingNotice>正在讀取本機原稿…</LoadingNotice>;
  if(probe.error)return <Failure error={probe.error} retry={()=>void probe.refetch()}/>;
  if(restorable)return <Editor viewer={viewer} initial={null} copyId={id} beta={beta}/>;
  return query.isPending?<LoadingNotice>正在讀取原活動安排…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<>{!beta&&<WarningNotice announce>已帶入原安排；請填寫新日期並核對期限、費用及成團條件。</WarningNotice>}<Editor viewer={viewer} initial={null} copy={query.data} beta={beta}/></>;
}
export function ActivityArrangementPage(){
  const {id=''}=useParams(),[search]=useSearchParams(),field=arrangementShortcut(search.get('edit'));
  return <><PageIntro title={field?arrangementShortcuts[field].title:'編輯活動安排'}/><div className="page-actions"><Link to={'/activities/'+encodeURIComponent(id)}>回到活動</Link><Link to={'/activities/'+encodeURIComponent(id)+'/conditions'}>安排版本與確認</Link></div><MemberAccess>{viewer=><Loader key={viewer.scope+':'+id} viewer={viewer} id={id} published/>}</MemberAccess></>;
}
function Loader({viewer,id,published=false,beta=false,quick}:{viewer:Member;id:string;published?:boolean;beta?:boolean;quick?:BetaQuickEdit}){
  const query=useQuery({queryKey:['private',viewer.scope,published?'activity-arrangements':'activity-draft',id],queryFn:()=>(published?scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/arrangements', { params: { id: id } }):scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/draft', { params: { id: id } })),refetchOnWindowFocus:false});
  const fallback=query.isPending?<LoadingNotice>{published?'正在讀取活動安排…':'正在讀取活動草稿…'}</LoadingNotice>:query.error?<><Failure error={query.error} retry={()=>void query.refetch()}/><PendingResult viewer={viewer} id={id} published={published} beta={beta}/></>:null;
  return fallback?quick?<BetaDialog title={betaQuickFields[quick.field].title} closeLabel="關閉快捷修改" returnFocus={quick.returnFocus} onClose={quick.onClose}>{fallback}</BetaDialog>:fallback:<Editor viewer={viewer} initial={query.data!} published={published} beta={beta} quick={quick}/>;
}
function PendingResult({viewer,id,published=false,beta=false}:{viewer:Member;id:string;published?:boolean;beta?:boolean}){
  const navigate=useNavigate(),[message,setMessage]=useOperationMessage(),[completed,setCompleted]=useState(false);
  const storageKey='qgroup:rebuild:activity-draft:'+(published?'arrangements:v1:':'v1:')+viewer.scope+':'+id;
  const record=useDurableRecord({key:storageKey,scope:viewer.scope,seed:()=>({...original(null),id}),parse:raw=>Draft.refine(v=>v.id===id).parse(JSON.parse(raw)),dirty:()=>false,pending:value=>!!value.pending,blocking:false});
  const {active,busy,setBusy}=record,pending=record.value.pending;
  if(record.loading||record.readError)return <DraftFeedback placement={beta?'inline':'floating'} form={{...record,message:message||record.message}}/>;
  if(!pending)return null;
  async function check(){
    if(!pending||!record.begin())return;
    try{const result=await scopedHttp(viewer).requestContract(published?'GET /api/v2/activities/management-results/:requestId':'GET /api/v2/activities/draft-results/:requestId', { params: { requestId: pending.key } });
      if(!active.current)return;
      if(result.state==='completed'&&result.result.id===id&&result.result.removed){if(!await record.retire())return;void navigate(beta?betaDrafts:'/me/activities/drafts',{replace:true});}
      else if(result.state==='completed'&&result.result.id===id&&pending.kind==='publish'){if(!await record.retire())return;void navigate((beta?betaActivities:'/activities')+'/'+encodeURIComponent(id),{replace:true});}
      else {setCompleted(result.state==='completed'&&result.result.id===id);setMessage(result.state==='not_found'?uiText("查不到這次操作的完成紀錄。請恢復活動存取後重試。"):uiText("已保存。活動目前無法以草稿開啟，請開啟活動頁面。"));}
    }catch(error){if(active.current)setMessage(error instanceof Error?errorText(error):uiText("讀取失敗"), 'error');}finally{if(active.current)setBusy(false);}
  }
  const recovery=<><DraftFeedback placement={beta?'inline':'floating'} form={{...record,message:message||record.message}}/>{beta?<BetaButton disabled={busy} aria-busy={busy} onClick={()=>void check()}>{pending.kind==='remove'?'查詢刪除結果':pending.kind==='publish'?'查詢發布結果':'查詢保存結果'}</BetaButton>:<Button loading={busy} onClick={()=>void check()}>{pending.kind==='remove'?'查詢刪除結果':pending.kind==='publish'?'查詢發布結果':'查詢保存結果'}</Button>}{completed&&<Link to={(beta?betaActivities:'/activities')+'/'+encodeURIComponent(id)}>開啟活動，原稿仍保留</Link>}</>;
  return beta?<section className="sheet draft-recovery">{recovery}</section>:<Surface>{recovery}</Surface>;
}
function Comparison({saved,beta=false}:{saved:Saved;beta?:boolean}){
  const v=saved.values;
  const content=<dl className={beta?'beta-comparison':'draft-comparison'}><dt>活動名稱</dt><dd>{v.title}</dd><dt>活動類型</dt><dd>{categories.find(([key])=>key===v.category)?.[1]??v.category}</dd><dt>地點</dt><dd>{v.location}</dd><dt>開始時間</dt><dd>{localTime(v.startsAt,v.timezone)}</dd><dt>報名截止</dt><dd>{localTime(v.deadline,v.timezone)}</dd><dt>持續時間</dt><dd>{v.durationHours} 小時</dd><dt>人數上限／最低成團人數</dt><dd>{v.capacity||'不限'}／{v.minimumParticipants}</dd><dt>退出期限</dt><dd>{localTime(v.withdrawalDeadline,v.timezone)||'依報名截止時間'}</dd><dt>可見性</dt><dd>{v.visibility==='public'?'公開':'邀請可見'}</dd><dt>顯示時區</dt><dd>{v.timezone||'未指定'}</dd><dt>群同步</dt><dd>{v.botEnabled?'開啟':'關閉'}</dd><dt>費用規則</dt><dd>{v.feePolicy||'未填寫'}</dd><dt>活動說明</dt><dd>{v.description||'未填寫'}</dd></dl>;
  return beta?content:<Surface aria-label="目前已保存的活動安排"><h2>目前已保存的活動安排</h2>{content}</Surface>;
}
export function BetaCreate({bridge,copyId}:{bridge?:ComposeSwitch;copyId?:string|null}){
  if(copyId){
    if(copyId.length>80||/^\.{1,2}$|[\/\\]/.test(copyId))return <p role="alert">原活動連結無效。</p>;
    return <MemberAccess>{viewer=><CopyLoader key={viewer.scope+':copy:'+copyId} viewer={viewer} id={copyId} beta/>}</MemberAccess>;
  }
  return <MemberAccess>{viewer=><Editor key={viewer.scope} viewer={viewer} initial={null} beta bridge={bridge}/>}</MemberAccess>;
}
export function BetaDraftEditor({id}:{id:string}){
  return <MemberAccess>{viewer=><Loader key={viewer.scope+':'+id} viewer={viewer} id={id} beta/>}</MemberAccess>;
}
export function BetaArrangementEditor({id}:{id:string}){
  return <MemberAccess>{viewer=><Loader key={viewer.scope+':'+id} viewer={viewer} id={id} published beta/>}</MemberAccess>;
}
export function BetaQuickArrangementEditor({id,viewer,quick}:{id:string;viewer:Member;quick:BetaQuickEdit}){
  return <Loader viewer={viewer} id={id} published beta quick={quick}/>;
}
function Editor({viewer,initial,published=false,copy,copyId,beta=false,quick,bridge}:{bridge?:ComposeSwitch;beta?:boolean;viewer:Member;initial:Saved|null;published?:boolean;copy?:z.infer<typeof ActivityCopy>;copyId?:string;quick?:BetaQuickEdit}){
  const client=useQueryClient(),navigate=useNavigate(),location=useLocation();
  const [search]=useSearchParams(),requestedField=published?arrangementShortcut(search.get('edit')):null;
  const requested=requestedField?arrangementShortcuts[requestedField]:null;
  const [expanded,setExpanded]=useState(false);
  const formRef=useRef<HTMLFormElement>(null),focused=useRef<string|null>(null),comparisonTrigger=useRef<HTMLElement>(null);
  const storageKey='qgroup:rebuild:activity-draft:'+(published?'arrangements:v1:':'v1:')+viewer.scope+':'+(initial?.id??(copyId||copy?'copy:'+(copyId??copy!.id):'new'));
  const seed=():DraftValue=>{if(!copy)return original(initial);const form={...empty(),...copy.values,durationHours:String(copy.values.durationHours),capacity:String(copy.values.capacity),minimumParticipants:String(copy.values.minimumParticipants),timezone:copy.values.timezone??'',botEnabled:copy.values.visibility==='public',startsAt:'',eventDate:'',startTime:'',startDayOffset:'',deadline:''};return {...original(null),form};};
  // A prefilled Beta form is not an edit until the member changes it.
  const [repeatBaseline]=useState(()=>beta&&copy?JSON.stringify(seed().form):null);
  const [saved,setSaved]=useState(initial),[message,setMessage]=useOperationMessage(),[comparison,setComparison]=useState(false),[confirmRemove,setConfirmRemove]=useState(false),[confirmPublish,setConfirmPublish]=useState(false),[destination,setDestination]=useState(''),[completedId,setCompletedId]=useState('');
  const [quickCompleted,setQuickCompleted]=useState(false),quickFinishing=useRef(false);
  const [quickConflict,setQuickConflict]=useState(false);
  const transfer=useComposeTransfer('formal',bridge);
  const record=useDurableRecord({key:storageKey,scope:viewer.scope,seed,parse:raw=>Draft.refine(value=>(!published||!value.pending||value.pending.kind==='save')&&value.id===(initial?.id??null)).parse(JSON.parse(raw)),
    dirty:value=>!!value.reason||JSON.stringify(value.form)!==(repeatBaseline??JSON.stringify(original(saved).form)),pending:value=>!!value.pending,blocking:destination?false:transfer.blocks});
  const {value:draft,replace:setDraft,active,busy,setBusy,readError,persist,dirty}=record;
  const [lookedUp,setLookedUp]=useState<{scope:string;intent:string;id:string;epoch:number}|null>(null);
  const resolvedId=draft.legacySource?.resolvedId??(lookedUp&&lookedUp.scope===viewer.scope&&lookedUp.epoch===record.epoch&&lookedUp.intent===draft.clientIntent?lookedUp.id:undefined);
  const alreadyCreated=!saved&&!!resolvedId;
  const locked=record.locked||saved?.canEdit===false||alreadyCreated;
  useEffect(()=>{if(quick&&quickCompleted&&!busy&&!record.saving&&!dirty&&!record.unavailable&&!quickFinishing.current){quickFinishing.current=true;quick.onSaved();}},[quick,quickCompleted,busy,record.saving,dirty,record.unavailable]);
  useEffect(()=>{if(destination)void navigate(destination,{replace:!initial||beta&&destination===betaDrafts});},[destination,navigate,initial,beta]);
  useEffect(()=>{setConfirmRemove(false);setConfirmPublish(false);},[record.epoch]);
  const [timeCheck,setTimeCheck]=useState(false),[now,setNow]=useState(Date.now());
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),30000);return()=>clearInterval(timer);},[]);
  function edit(patch:Partial<FormValue>,reason?:string){
    if(locked)return;
    const before=draft.form;
    if(patch.category&&before.durationHours===(durations[before.category]??'3'))patch.durationHours=durations[patch.category]??'3';
    if(patch.startTime!==undefined){
      if(patch.startDayOffset===undefined&&isEarlyTime(patch.startTime)&&!isEarlyTime(before.startTime??before.startsAt.slice(11)))patch.startDayOffset='';
      if(!isEarlyTime(patch.startTime))patch.startDayOffset='0';
    }
    if(patch.deadline!==undefined&&patch.deadlineFollowsEnd===undefined)patch.deadlineFollowsEnd=false;
    const next={...before,...patch};
    if(['eventDate','startTime','startDayOffset','durationHours','timezone'].some(key=>key in patch)){
      try{next.startsAt=formStart(next);}catch{next.startsAt='';}
      let follow=before.deadlineFollowsEnd;
      if(follow===undefined){try{follow=!before.deadline||before.deadline===formEnd(before);}catch{follow=!before.deadline;}}
      if(follow){try{next.deadline=formEnd(next);}catch{next.deadline='';}next.deadlineFollowsEnd=true;}
    }
    record.change({...draft,form:next,reason:reason??draft.reason});setMessage('');setConfirmRemove(false);setConfirmPublish(false);setTimeCheck(false);
  }
  async function submit(kind:'save'|'remove'|'publish'='save',timeConfirmed=false){
    if(alreadyCreated||busy||record.unavailable||(!draft.pending&&saved?.canEdit===false))return;
    if(draft.legacySource?.reviewRequired){setMessage(uiText("請先核對目前安排與原稿，再保存或發布。"));return;}
    if(quick&&betaQuickHasOtherChanges(quick.field,draft.form,original(saved).form)){setMessage(uiText('本機原稿還有其他安排的修改，請開啟完整編輯核對後再保存。'),'info');return;}
    let operation=draft.pending;
    if(!operation){
      if(kind==='remove'){
        if(!saved?.canRemove||!confirmRemove)return;
        operation={kind:'remove',key:crypto.randomUUID(),input:{revision:draft.revision,confirm:true}};
      }else{
        try{
          const values=inputValues(draft.form,!saved);
          if(kind==='publish'){
            if(saved&&(!saved.isOwner||!confirmPublish||dirty))return;
            const preview=schedulePreview(new Date(values.startsAt),new Date(Date.parse(values.startsAt)+values.durationHours*3600000),values.timezone);
            if(preview.requiresConfirmation&&!timeConfirmed){setTimeCheck(true);return;}
          }
          if(saved&&kind==='save'&&!SaveActivityDraft.safeParse({revision:draft.revision,values,reason:draft.reason}).success){setMessage(uiText('修改原因最多 200 字，請縮短後再保存。'), 'error');return;}
          operation=saved?(kind==='publish'?{kind:'publish',key:crypto.randomUUID(),input:{revision:draft.revision,confirm:true,acceptConditions:true}}:{kind:'save',key:crypto.randomUUID(),input:{revision:draft.revision,values,reason:draft.reason}}):{kind:'create',key:crypto.randomUUID(),input:{values,clientIntent:draft.clientIntent??crypto.randomUUID(),...(kind==='publish'?{publish:true,confirm:true,acceptConditions:true}:{})}};
        }catch(error){setAdvanced(true);setMessage(error instanceof z.ZodError?uiText("請檢查必填欄位、時間與人數範圍。"):error instanceof Error?errorText(error):uiText("請檢查必填欄位、時間與人數範圍。"), 'error');return;}
      }
    }
    setTimeCheck(false);
    const pending={...draft,...(operation.kind==='create'&&operation.input.clientIntent?{clientIntent:operation.input.clientIntent}:{}),pending:operation};if(!record.begin())return;
    if(!draft.pending){try{await requireLegacyAvailable(viewer.scope,saved?'/activities/'+encodeURIComponent(saved.id)+(published?'/arrangements':'/edit'):'/activities/new');}catch(error){if(active.current){setMessage(error instanceof Error?errorText(error):uiText("尚未送出，請先核對原紀錄。"), 'error');setBusy(false);}return;}}
    if(!await persist(pending)||!active.current){if(active.current)setBusy(false);return;}setDraft(pending);setMessage('');let accepted=operation.kind==='save'&&!!operation.result,recorded=accepted;
    try{
      let result:z.infer<typeof ActivityDraftResult>;
      if(operation.kind==='save'&&operation.result)result=operation.result;
      else if(operation.kind==='create')result=await authHttp(viewer).requestContract('POST /api/v2/activities/drafts', { body: operation.input, requestId: operation.key, requestScope: viewer.scope });
      else if(operation.kind==='remove')result=await authHttp(viewer).requestContract('POST /api/v2/activities/:id/draft/remove', { params: { id: initial?.id??'' }, body: operation.input, requestId: operation.key, requestScope: viewer.scope });
      else if(operation.kind==='publish')result=await authHttp(viewer).requestContract('POST /api/v2/activities/:id/draft/publish', { params: { id: initial?.id??'' }, body: operation.input, requestId: operation.key, requestScope: viewer.scope });
      else result=await authHttp(viewer).requestContract(published?'PUT /api/v2/activities/:id/arrangements':'PUT /api/v2/activities/:id/draft', { params: { id: initial?.id??'' }, body: operation.input, requestId: operation.key, requestScope: viewer.scope });accepted=true;
      if(!active.current)return;
      if(operation.kind==='save'&&!operation.result){
        const committed={...pending,pending:{...operation,result}};
        if(!await persist(committed,false,uiText('活動已保存，但本機未能記錄結果；請重新載入頁面。')))throw Error('storage');
        recorded=true;
        setDraft(committed);
      }
      if(result.removed){if(!await record.retire())throw Error('storage');setDestination(beta?betaDrafts:'/me/activities/drafts');}
      else if(operation.kind==='publish'||(operation.kind==='create'&&operation.input.publish)){if(!await record.retire())throw Error('storage');invalidateActivityLists(client,viewer.scope);setDestination((beta?'/beta':'')+'/activities/'+encodeURIComponent(result.id));}
      else{
        let latest:Saved;
        try{latest=await (published?scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/arrangements', { params: { id: result.id } }):scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/draft', { params: { id: result.id } }));}
        catch(error){
          if(!active.current)return;
          if(error instanceof ApiError&&[404,409].includes(error.status)){setCompletedId(result.id);setMessage(published?uiText('活動安排已保存，但活動讀取失敗。請重新載入頁面。'):uiText("活動已保存，目前已不是草稿。請從活動列表開啟。"));return;}
          throw error;
        }
        if(!active.current)return;
        if(operation.kind==='create'){
          const targetKey='qgroup:rebuild:activity-draft:v1:'+viewer.scope+':'+result.id;if(!await record.retire({key:targetKey,value:original(latest)}))throw Error('storage');setDestination((beta?betaDrafts:'/activities')+'/'+encodeURIComponent(result.id)+'/edit');
        }else{
          const next=original(latest);if(!await persist(next,false,uiText("操作已成功，但本機未能記錄結果；請重新讀取結果。")))throw Error('storage');setDraft(next);setSaved(latest);setComparison(false);setConfirmRemove(false);setConfirmPublish(false);
          client.setQueryData(['private',viewer.scope,published?'activity-arrangements':'activity-draft',result.id],latest);
          setMessage(result.revision===latest.revision?(published?uiText("活動安排已保存。"):uiText("活動草稿已保存。")):(published?uiText("已保存，安排已再次變更；請核對目前安排。"):uiText("已保存，草稿已再次變更；請核對目前安排。")), result.revision===latest.revision ? 'success' : 'info');
          if(quick){if(result.revision===latest.revision)setQuickCompleted(true);else setComparison(true);}
        }
      }
      void client.invalidateQueries({queryKey:['private',viewer.scope,'activity-drafts']});
      void client.invalidateQueries({queryKey:['private',viewer.scope,'activity',result.id]});
      if(published){invalidateActivityLists(client,viewer.scope);void client.invalidateQueries({queryKey:['private',viewer.scope,'activity-conditions',result.id]});void client.invalidateQueries({queryKey:['private',viewer.scope,'activity-roster',result.id]});}
    }catch(error){
      if(!active.current)return;
      if(!accepted&&error instanceof ApiError&&error.status<500&&error.status!==429){const next={...pending,pending:undefined};if(await persist(next))setDraft(next);if(published)setAdvanced(true);if(quick&&error.status===409)setQuickConflict(true);setMessage(errorText(error), 'error');}
      else if(published&&accepted)setMessage(recorded?uiText('活動安排已保存，但未能更新畫面。請按「重新讀取已保存安排」。'):uiText('活動安排已保存，但本機未能記錄結果；請重新載入頁面。'), 'info');
      else reportOperationFailure(setMessage, error, accepted, operation.kind==='remove'?uiText('重試刪除草稿'):operation.kind==='publish'||operation.kind==='create'&&operation.input.publish?uiText('重試發布'):published?uiText('重試保存安排'):uiText('重試保存草稿'));
    }finally{if(active.current)setBusy(false);}
  }
  async function rebase(){
    if(!saved||draft.pending||readError||busy)return;setBusy(true);
    try{const latest=await (published?scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/arrangements', { params: { id: initial?.id??'' } }):scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/draft', { params: { id: initial?.id??'' } }));if(!active.current)return;
      let form=draft.form;
      if(quick&&!draft.legacySource&&!betaQuickHasOtherChanges(quick.field,form,original(saved).form)){
        const current=original(latest).form;
        for(const key of betaQuickFields[quick.field].fields){
          if((key==='deadline'||key==='deadlineFollowsEnd')&&form[key]===original(saved).form[key])continue;
          Object.assign(current,{[key]:form[key]});
        }
        form=current;
      }
      const next={...draft,form,revision:latest.revision,...(draft.legacySource?{legacySource:{...draft.legacySource,reviewRequired:false}}:{})};if(!await persist(next))return;setDraft(next);setSaved(latest);setComparison(true);setConfirmRemove(false);setConfirmPublish(false);setMessage(uiText("已取得目前安排；輸入仍保留，請核對後再保存。"));}
    catch(error){if(active.current)setMessage(error instanceof Error?errorText(error):uiText("讀取失敗"), 'error');}finally{if(active.current)setBusy(false);}
  }
  const f=draft.form;const owner=saved?.isOwner??true;
  const baseline=original(saved).form;
  const otherChanges=!!requested&&Object.entries(f).some(([key,value])=>!requested.fields.includes(key)&&value!==baseline[key as keyof FormValue]);
  const compact=!!requested&&!expanded&&!otherChanges&&!draft.pending&&!draft.legacySource&&(!requested.ownerOnly||owner);
  const show=(field:string)=>!compact||requestedField===field;
  useEffect(()=>{
    if(!requested||record.loading||locked||draft.pending||focused.current===requested.control)return;
    const control=formRef.current?.querySelector<HTMLElement>('#'+requested.control);
    if(control&&!control.matches(':disabled')){control.focus();focused.current=requested.control;}
  },[requested,record.loading,locked,draft.pending]);
  const eventDate=f.eventDate??f.startsAt.slice(0,10),startTime=f.startTime??f.startsAt.slice(11),early=isEarlyTime(startTime);
  let preview:ReturnType<typeof schedulePreview>|null=null,countdown='';
  try{const start=new Date(wallToISO(formStart(f),f.timezone));preview=schedulePreview(start,new Date(+start+Number(f.durationHours)*3600000),f.timezone);countdown=startCountdownText(start,now);}catch{}
  const [advanced,setAdvanced]=useState(requestedField==='capacity'||requestedField==='deadline'||requestedField==='withdrawal');
  const switchForm=useComposeFields(transfer,record,{...f,description:creationNotes(f)},edit);
  if(quick&&saved)return <BetaQuickArrangementForm viewer={viewer} quick={quick} record={record} locked={locked} canEdit={saved.canEdit} edit={edit} submit={()=>submit('save')} rebase={rebase} baseline={baseline}
    comparison={comparison} showRebase={comparison||quickConflict||draft.revision!==saved.revision||!!draft.legacySource?.reviewRequired||!saved.canEdit} preview={preview?.text??''} latestTime={(()=>{try{const v=saved.values;return schedulePreview(new Date(v.startsAt),new Date(Date.parse(v.startsAt)+v.durationHours*3600000),v.timezone).text;}catch{return saved.values.startsAt;}})()} message={message}/>;
  if(beta)return <>
    {bridge&&<ModePicker change={switchForm}/>}
    <BetaComposer repeat={!!(copy||copyId)} record={record} locked={locked} alreadyCreated={alreadyCreated} edit={edit}
      saved={!!saved} published={published} dirty={dirty} owner={owner} onReasonChange={reason=>{record.change({...draft,reason});setMessage('');}}
      notes={saved?f.description:creationNotes(f)} limit={limitText} eventDate={eventDate} startTime={startTime}
      preview={preview} countdown={countdown}
      advanced={advanced} toggleAdvanced={()=>setAdvanced(value=>!value)}
      followEnd={()=>{try{edit({deadline:formEnd(f),deadlineFollowsEnd:true});}catch{setMessage(uiText('請先填寫有效的活動時間。'), 'error');}}}
      submit={submit} actions={!published&&saved&&!draft.pending&&<>
        {saved.isOwner&&<BetaButton variant="secondary" disabled={locked||dirty||!!draft.legacySource?.reviewRequired} onClick={()=>setConfirmPublish(true)}>發布活動</BetaButton>}
        {saved.canRemove?<BetaButton variant="quiet" disabled={locked||!!draft.legacySource?.reviewRequired} onClick={()=>setConfirmRemove(true)}>刪除活動草稿</BetaButton>:saved.isOwner&&saved.removalBlocker&&<p className="hint">{saved.removalBlocker}</p>}
        {!saved.canEdit&&<p className="hint">目前只有查看權限，不能修改活動草稿。</p>}
      </>}>
      {published&&saved?.canEdit===false&&<p className="hint">目前不能修改活動安排；請核對活動狀態與管理權限。</p>}
      {published&&saved&&!dirty&&!draft.pending&&<BetaButton variant="quiet" onClick={()=>{const to=betaActivities+'/'+encodeURIComponent(saved.id);if(location.state?.betaFrom===to)void navigate(-1);else void navigate(to,{replace:true});}}>完成，返回活動</BetaButton>}
      {saved&&saved.canEdit&&!draft.pending&&<BetaButton ref={comparisonTrigger} variant="quiet" disabled={busy||!!readError} onClick={()=>void rebase()}>核對目前安排，保留輸入</BetaButton>}
      {completedId&&<Link className="quiet" to={betaActivities+'/'+encodeURIComponent(completedId)}>開啟活動，原稿仍保留</Link>}
    {!saved&&draft.clientIntent&&!record.loading&&!readError&&<CreateIntentLookup label="查詢活動是否已建立" key={viewer.scope+':'+draft.clientIntent+':'+record.epoch} viewer={viewer} kind="activity" intent={draft.clientIntent} disabled={busy} onExisting={id=>setLookedUp({id,scope:viewer.scope,intent:draft.clientIntent!,epoch:record.epoch})}/>}
    </BetaComposer>
    {comparison&&saved&&<BetaDialog title="目前已保存的活動安排" closeLabel="關閉安排核對" returnFocus={comparisonTrigger} onClose={()=>setComparison(false)}><p>輸入仍保留，請核對後再保存。</p><Comparison saved={saved} beta/></BetaDialog>}
    {confirmRemove&&saved&&!draft.pending&&<BetaDialog title="刪除活動草稿？" closeLabel="關閉刪除確認" locked={busy} onClose={()=>setConfirmRemove(false)} footer={<>
      <BetaButton variant="secondary" disabled={busy} onClick={()=>setConfirmRemove(false)}>保留草稿</BetaButton><BetaButton disabled={locked} onClick={()=>void submit('remove')}>確認刪除</BetaButton>
    </>}><p>這份草稿將不再顯示，保存的紀錄仍會保留。</p>{dirty&&<p>本機尚未保存的修改也會移除。</p>}</BetaDialog>}
    {confirmPublish&&saved&&!draft.pending&&!timeCheck&&<BetaDialog title="發布活動？" closeLabel="關閉發布確認" locked={busy} onClose={()=>setConfirmPublish(false)} footer={<>
      <BetaButton variant="secondary" disabled={busy} onClick={()=>setConfirmPublish(false)}>返回修改</BetaButton><BetaButton disabled={locked||dirty} onClick={()=>void submit('publish')}>確認發布</BetaButton>
    </>}><p>{f.title}</p><p>{preview?.text}</p><p>已核對保存的安排與費用規則，同意以本人報名並發布活動。</p></BetaDialog>}
    {timeCheck&&preview&&<BetaDialog title="核對活動時間" closeLabel="關閉時間確認" onClose={()=>setTimeCheck(false)} locked={busy}
      footer={<><BetaButton disabled={locked} onClick={()=>void submit('publish',true)}>日期無誤，發布活動</BetaButton>
        <BetaButton variant="secondary" disabled={busy} onClick={()=>setTimeCheck(false)}>返回修改</BetaButton></>}>
      <p className="para">{preview.text}</p><p>發布即以本人報名，並接受以上安排與費用規則。</p>
    </BetaDialog>}
  </>;
  return <>
    {compact&&<div className="page-actions"><Text>{saved?.values.title}</Text><Button variant="secondary" onClick={()=>setExpanded(true)}>編輯其他安排</Button></div>}
    {requested&&!expanded&&otherChanges&&<WarningNotice>原稿還有其他未保存的安排，已一併顯示，請核對後保存。</WarningNotice>}
    {saved&&!compact&&<div className="page-actions"><Link to={'/activities/'+encodeURIComponent(saved.id)+'/delegation'}>管理分工</Link></div>}
    {comparison&&saved&&<Comparison saved={saved}/>}
    {draft.legacySource&&<WarningNotice announce>已帶入舊稿；原保存版本：{draft.legacySource.baseRevision??'未記錄'}。{draft.legacySource.reviewRequired?'請先核對目前安排，輸入仍保留。':''}{draft.legacySource.notes.map((note,i)=><Text key={i}>{note.field}：{note.original||'未填'}。{note.message}；請在對應欄位補齊。</Text>)}</WarningNotice>}
    {published&&saved?.canEdit===false&&<WarningNotice>目前不能修改活動安排；請核對活動狀態與管理權限。</WarningNotice>}
    <div className="activity-editor"><form ref={formRef} className="activity-form" noValidate onSubmit={event=>{event.preventDefault();void submit(saved?'save':'publish');}}>
      <fieldset className="activity-form-fields" disabled={locked}><legend className="sr-only">活動安排</legend>
      {(show('location')||show('description'))&&<section className="form-section">{!compact&&<div className="section-heading"><h2>基本資料</h2></div>}<div className="form-grid">
        {!compact&&<Field label="活動名稱" required className="span-2"><input value={f.title} maxLength={120} onChange={e=>edit({title:limitText(e.target.value,60)})}/></Field>}
        {!compact&&<Field label="活動類型"><Select value={f.category} onChange={e=>edit({category:e.target.value})}>{categories.map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select></Field>}
        {show('location')&&<Field label="地點" required className={compact?'span-2':undefined}><input id="activity-location" value={f.location} maxLength={240} onChange={e=>edit({location:limitText(e.target.value,120)})}/></Field>}
        {show('description')&&<Field label="注意事項" className="span-2"><textarea id="activity-description" rows={3} value={saved?f.description:creationNotes(f)} maxLength={8000} onChange={e=>edit(saved?{description:limitText(e.target.value,3000)}:{description:e.target.value,feePolicy:''})}/></Field>}
      </div></section>}
      {show('time')&&<section className="form-section"><div className="section-heading"><h2>時間安排</h2></div><div className="form-grid three-cols">
        <Field label="活動日期" required><input id="activity-date" type="date" value={eventDate} onChange={e=>edit({eventDate:e.target.value,startTime})}/></Field>
        <Field label="開始時間" required><input type="time" step="1" value={startTime} onChange={e=>edit({startTime:e.target.value,eventDate})}/></Field>
        <Field label="持續時間" required><Select value={f.durationHours} onChange={e=>edit({durationHours:e.target.value})}>{durationOptions(f.durationHours,Array.from({length:24},(_,i)=>[String(i+1),(i+1)+uiText(' 小時')] as const)).map(([v,label])=><option key={v} value={v}>{label}</option>)}</Select></Field>
        {early&&<Field label="凌晨屬於哪一晚" required className="span-2"><Select value={f.startDayOffset??'0'} onChange={e=>edit({startDayOffset:e.target.value,eventDate,startTime})}><option value="">請選擇</option><option value="0">當天凌晨（前一晚過後）</option><option value="1">次日凌晨（相約當晚過後）</option></Select></Field>}
      </div>
      <div className="activity-schedule-preview" aria-live="polite">{preview?<><p className="activity-schedule-lines">{preview.text}</p><p>{countdown}</p></>:<p>{early?uiText('請選擇凌晨屬於哪一晚，核對完整開始與結束日期。'):uiText('請填寫有效的活動日期、時間與時長。')}</p>}</div>
      </section>}
      {saved&&show('fee')&&(!!f.feePolicy||!!saved.values.feePolicy||requestedField==='fee')&&<section className="form-section"><Field label="費用規則"><textarea id="activity-fee" rows={2} value={f.feePolicy} maxLength={2000} disabled={!owner||locked} onChange={e=>edit({feePolicy:limitText(e.target.value,1000)})}/></Field></section>}
      {show('capacity')&&<section className="form-section">{!compact&&<div className="section-heading"><h2>報名設定</h2></div>}<div className="form-grid">
        <Field label="人數上限" hint="0 表示不限；滿額後須確認加入候補。"><input id="activity-capacity" type="number" min="0" max="500" step="1" value={f.capacity} onChange={e=>edit({capacity:e.target.value})}/></Field>
        <Field label="最低成團人數" hint="0 表示不設門檻；開始時未達人數會自動取消活動。"><input type="number" min="0" max="500" step="1" value={f.minimumParticipants} onChange={e=>edit({minimumParticipants:e.target.value})}/></Field>
      </div>
      </section>}
      {(!compact||show('time')||show('deadline')||show('withdrawal'))&&<section className={'advanced-section'+(advanced||compact?' open':'')}>{!compact&&<Button variant="ghost" type="button" className="advanced-toggle" aria-expanded={advanced} onClick={()=>setAdvanced(value=>!value)}><span><ChevronDown size={17}/>進階設定</span></Button>}<div hidden={!advanced&&!compact} className="advanced-content form-grid">
        {!compact&&<Field label="可見性"><Select value={f.visibility} disabled={!owner||locked} onChange={e=>edit({visibility:e.target.value as FormValue['visibility'],botEnabled:e.target.value==='public'?f.botEnabled:false})}><option value="public">公開</option><option value="invitation">邀請可見</option></Select></Field>}
        {!compact&&<Switch className="span-2" aria-label={published?'同步到 QQ 群':'發布後同步到 QQ 群'} checked={f.botEnabled} disabled={!owner||f.visibility!=='public'||locked} onChange={e=>edit({botEnabled:e.target.checked})} label={published?'同步到 QQ 群':'發布後同步到 QQ 群'} hint={f.visibility!=='public'?'邀請可見活動不能同步到公開群。':undefined}/>}
        {(show('time')||show('deadline'))&&<Field label="報名截止" hint="預設與活動結束時間一致；可手動提前。"><input id="activity-deadline" type="datetime-local" step="1" value={f.deadline} onChange={e=>edit({deadline:e.target.value})}/></Field>}
        {(show('time')||show('withdrawal')||compact&&requestedField==='deadline'&&!!saved?.assisted)&&<Field label="退出期限" hint="留空依報名截止時間；發起者與管理員可修改。"><input id="activity-withdrawal" type="datetime-local" step="1" value={f.withdrawalDeadline} disabled={!owner||locked} onChange={e=>edit({withdrawalDeadline:e.target.value})}/></Field>}
        {(show('time')||show('deadline'))&&<Button variant="secondary" disabled={locked} onClick={()=>{try{edit({deadline:formEnd(f),deadlineFollowsEnd:true});}catch{setMessage(uiText('請先填寫有效的活動時間。'), 'error');}}}>截止跟隨活動結束</Button>}
        {!compact&&<Field label="活動時區" hint="日期與時間依此時區輸入。"><input value={f.timezone} maxLength={100} placeholder="Asia/Shanghai" onChange={e=>edit({timezone:e.target.value})}/></Field>}
      </div></section>}
      {saved&&<Field label={published?'修改原因（重要安排變更必填）':'修改原因（選填）'} hint={published?'時間、地點、費用等安排變更時填寫；其他參加者需重新確認。最多 200 字。':'最多 200 字。'} className="span-2"><input value={draft.reason} maxLength={400} onChange={e=>{record.change({...draft,reason:limitText(e.target.value,200)});setMessage('');}}/></Field>}
      </fieldset>
      {!saved&&<p className="activity-publish-consent">發布即以本人報名，並接受以上安排與費用規則。</p>}
      <div className="draft-save-bar sticky-save-bar">{(!draft.pending||draft.pending.kind==='save'&&draft.pending.result)&&<Text>{draft.pending?'已保存，等待更新畫面':dirty?'有未保存修改':saved?'目前安排已保存':'尚未發布'}</Text>}
      {!saved&&!draft.pending&&<Button variant="secondary" disabled={locked||!!draft.legacySource?.reviewRequired} onClick={()=>void submit('save')}>建立活動草稿</Button>}
      <Button type="submit" loading={busy} disabled={alreadyCreated||record.unavailable||!!draft.legacySource?.reviewRequired||(!draft.pending&&saved?.canEdit===false)||(!dirty&&!!saved)}>{draft.pending?(draft.pending.kind==='remove'?'重試刪除草稿':draft.pending.kind==='publish'||draft.pending.kind==='create'&&draft.pending.input.publish?'重試發布':published?(draft.pending.kind==='save'&&draft.pending.result?'重新讀取已保存安排':'重試保存安排'):'重試保存草稿'):saved?(published?'保存活動安排':'保存活動草稿'):'發布活動'}</Button>{published&&saved&&!dirty&&!draft.pending&&<Button variant="secondary" onClick={()=>setDestination('/activities/'+encodeURIComponent(saved.id))}>完成，返回活動</Button>}</div>
    </form>{saved&&saved.canEdit&&!draft.pending&&<Button variant="secondary" disabled={busy||!!readError} onClick={()=>void rebase()}>核對目前安排，保留輸入</Button>}
    {!published&&saved&&<><InfoNotice>草稿尚未發布，尚未開放報名。</InfoNotice>{saved.isOwner&&!draft.pending&&<div className="draft-publish"><Checkbox className="consent" checked={confirmPublish} disabled={locked||dirty} onChange={e=>setConfirmPublish(e.target.checked)} label={<><span>已核對保存的安排與費用規則，同意以本人報名並發布活動</span></>} />{dirty&&<Text>請先保存修改，再核對並發布。</Text>}<Button disabled={!!draft.legacySource?.reviewRequired||!confirmPublish||locked||dirty} onClick={()=>void submit('publish')}>發布活動</Button></div>}{saved.canRemove&&!draft.pending?<div className="draft-remove"><Checkbox className="consent" checked={confirmRemove} disabled={busy||!!readError} onChange={e=>setConfirmRemove(e.target.checked)} label={<><span>確認刪除此活動草稿；保存的紀錄仍會保留</span></>} /><Button variant="secondary" disabled={!!draft.legacySource?.reviewRequired||!confirmRemove||busy||!!readError} onClick={()=>void submit('remove')}>刪除活動草稿</Button></div>:saved.isOwner&&saved.removalBlocker&&<WarningNotice>{saved.removalBlocker}</WarningNotice>}</>}
    {completedId&&<Link to={'/activities/'+encodeURIComponent(completedId)}>開啟活動，原稿仍保留</Link>}
    {!saved&&draft.clientIntent&&!record.loading&&!readError&&<CreateIntentLookup key={viewer.scope+':'+draft.clientIntent+':'+record.epoch} viewer={viewer} kind="activity" intent={draft.clientIntent} disabled={busy} onExisting={id=>setLookedUp({id,scope:viewer.scope,intent:draft.clientIntent!,epoch:record.epoch})}/>}
    {timeCheck&&preview&&<Modal title="核對活動時間" onClose={()=>setTimeCheck(false)} footer={<><Button variant="secondary" onClick={()=>setTimeCheck(false)}>返回修改</Button><Button loading={busy} disabled={locked} onClick={()=>void submit('publish',true)}>日期無誤，發布活動</Button></>}><p className="activity-schedule-lines">{preview.text}</p><p>發布即以本人報名，並接受以上安排與費用規則。</p></Modal>}
    <DraftFeedback form={{...record,message:message||record.message}}/>
    </div></>;
}
