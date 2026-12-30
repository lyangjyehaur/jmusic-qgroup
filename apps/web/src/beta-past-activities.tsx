import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, History } from 'lucide-react';
import { ActivityLifecycleDraft } from './activity-lifecycle-record';
import { ApiError } from './api';
import { authHttp } from './auth-session';
import { BetaDialog } from './beta-dialog';
import { useBetaActivityFeed } from './beta-activity-feed';
import { wallDate } from './activity-schedule';
import { BetaCheckbox,BetaSelect } from './beta-fields';
import { describeBetaTodo } from './beta-operation-navigation';
import { emptyLedger, guardActivity, type TidyAction } from './beta-organize';
import { BetaButton, BetaSegments } from './beta-ui';
import { assertDraftCurrent, openDraft, retireDraft, saveDraft } from './draft-store';
import { scopedHttp } from './http';
import type { InboxTodo } from './inbox-todo';
import { errorText } from './language';
import type { Member } from './member-access';
import { pageBinding, pageDraftKey } from './page-binding';
import { decodeViewerDraft, encodePageDraft } from './page-draft';
import { Link } from './router';

type Review={item:InboxTodo;revision:number;blocked:string};

async function checkDrafts(viewer:Member,id:string){
  const key=(kind:string)=>'qgroup:rebuild:activity-draft:'+kind+':v1:'+viewer.scope+':'+id;
  const lifecycle=await openDraft(pageDraftKey(viewer,key('lifecycle')),viewer.scope);
  if(lifecycle.raw!==null){
    const draft=decodeViewerDraft(lifecycle.raw,viewer,raw=>ActivityLifecycleDraft.parse(JSON.parse(raw)),v=>!!v.pending);
    if(draft.pending||draft.reason||draft.action&&draft.action!==draft.preset||draft.continueToSettlement||draft.settlementEntry)throw Error('draft');
  }
  const targets=['lifecycle','settlement','finance','arrangements','attendance','rooms','playlist','consent',
    'registration:signup','registration:manage','claims:manage'];
  for(const target of targets){
    const [kind,mode]=target.split(':');
    const original=key(kind!)+(mode?':'+mode:''),current=pageDraftKey(viewer,original);
    // Legacy originals must be reconciled on the activity itself.
    if(original!==current&&(await openDraft(original,viewer.scope)).raw!==null)throw Error('legacy');
    if(kind==='lifecycle')continue;
    const draft=await openDraft(current,viewer.scope);
    if(draft.raw===null)continue;
    const value=decodeViewerDraft(draft.raw,viewer,JSON.parse,v=>!!v?.pending);
    // Several editors persist clean defaults without a 'dirty' flag.
    if(!value||typeof value!=='object'||value.pending||value.dirty||
      (kind==='finance'||kind==='settlement')&&value.dirty!==false)throw Error('draft');
  }
  return lifecycle.handle;
}

async function inspect(viewer:Member,item:InboxTodo,action:TidyAction,checkLocal=true):Promise<Review>{
  const id=item.eventId,params={id},http=scopedHttp(viewer);
  const state=await http.requestContract('GET /api/v2/activities/:id/lifecycle',{params});
  const {todos}=await http.requestContract('GET /api/v2/me/todos',{query:{event:id}});
  let blocked=guardActivity(item,action,todos,state);
  if(!blocked&&checkLocal){
    try{await checkDrafts(viewer,id);}catch{blocked='請先核對本機草稿或未完成操作';}
  }
  if(!blocked&&action==='archive'){
    const view=await http.requestContract('GET /api/v2/activities/:id/finance',{params});
    if(view.id!==id||view.revision!==state.revision||!emptyLedger(view))blocked='請先核對帳務與權限';
  }
  return {item,revision:state.revision,blocked};
}

// Keep the same per-event receipt as the single activity editor. A lost
// response is recovered there, never by replaying the whole selection.
async function applyOne(viewer:Member,review:Review,action:TidyAction,active:()=>boolean){
  const {item,revision}=review,id=item.eventId;
  const fresh=await inspect(viewer,item,action,false);
  if(fresh.blocked||fresh.revision!==revision)return fresh.blocked||'活動已更新';
  const handle=await checkDrafts(viewer,id);
  if(!active())return '操作已中止';
  const reason=action==='archive'?'無需結算':'確認活動已結束';
  const pending={key:crypto.randomUUID(),input:{revision,action,reason,confirm:true as const}};
  const raw=encodePageDraft(JSON.stringify(ActivityLifecycleDraft.parse({revision,action,reason,preset:action,pending})),pageBinding(viewer));
  const saved=await saveDraft(handle,raw);
  await assertDraftCurrent(saved);
  if(!active()){await retireDraft(saved,raw);return '操作已中止';}
  try{
    pageBinding(viewer)?.assertCurrent();
    await authHttp(viewer).requestContract('POST /api/v2/activities/:id/lifecycle',{
      params:{id},body:pending.input,requestId:pending.key,requestScope:viewer.scope});
  }catch(error){
    if(!(error instanceof ApiError)||error.status>=500||error.status===429)throw error;
    await retireDraft(saved,raw);
    return errorText(error);
  }
  await retireDraft(saved,raw);
  return '';
}

function MonthPicker({viewer,rows,busy,month,change}:{viewer:Member;rows:InboxTodo[];busy:boolean;month:string;change:(month:string,dates:Map<string,string>)=>void}){
  const feed=useBetaActivityFeed(viewer,2,'','all');
  const dates=new Map<string,string>();
  for(const page of feed.data?.pages??[])for(const event of page.events){
    let day=event.startsAt.slice(0,10);
    try{if(event.timezone&&/(?:Z|[+-]\d\d:\d\d)$/.test(event.startsAt))day=wallDate(event.startsAt,event.timezone).slice(0,10);}catch{/* Preserve local date. */}
    dates.set(event.id,day);
  }
  const months=[...new Set(rows.map(item=>dates.get(item.eventId)?.slice(0,7)??''))].filter(Boolean).sort().reverse();
  if(feed.error)return <BetaButton variant="quiet" onClick={()=>void feed.refetch()}>重新讀取月份</BetaButton>;
  if(!months.length&&!month)return null;
  return <BetaSelect label="活動月份" value={month} disabled={busy||feed.hasNextPage}
    options={[[ '', '所有月份' ],...months.map(m=>[m,m.replace('-',' 年 ')+' 月'] as const)]}
    onChange={m=>change(m,dates)}/>;
}

export function PastActivities({viewer,rows,from,show,expanded,onRefresh}:{
  viewer:Member;rows:InboxTodo[];from:string;show:boolean;expanded:boolean;onRefresh:()=>void;
}){
  const client=useQueryClient(),mounted=useRef(true),running=useRef(false);
  const [open,setOpen]=useState(expanded),[mode,setMode]=useState<TidyAction|null>(null);
  const [selected,setSelected]=useState<string[]>([]),[review,setReview]=useState<Review[]>([]);
  const [progress,setProgress]=useState(''),[result,setResult]=useState('');
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const finish=rows.filter(row=>row.kind==='finish').reverse();
  const archive=rows.filter(row=>row.kind==='settlement').reverse();
  const action=mode??(finish.length?'finish':'archive');
  const [month,setMonth]=useState(''),[dates,setDates]=useState(new Map<string,string>());
  const section=action==='finish'?finish:archive;
  const list=month?section.filter(row=>dates.get(row.eventId)?.startsWith(month)):section;
  const selectedItems=list.filter(item=>selected.includes(item.eventId));
  const approved=review.filter(row=>!row.blocked);
  const label=action==='finish'?'確認結束':'無需結算並歸檔';
  const busy=!!progress;
  async function prepare(){
    if(running.current||!selectedItems.length)return;
    running.current=true;setResult('');
    const next:Review[]=[];
    try{
      for(const item of selectedItems){
        if(!mounted.current)return;
        setProgress('核對中 '+(next.length+1)+' / '+selectedItems.length);
        try{next.push(await inspect(viewer,item,action));}
        catch{next.push({item,revision:-1,blocked:'無法核對，請回活動查看'});}
      }
      if(mounted.current){setMode(action);setReview(next);}
    }finally{running.current=false;setProgress('');}
  }
  async function submit(){
    if(running.current||!approved.length)return;
    running.current=true;
    let done=0,reason='';
    try{
      for(const row of approved){
        if(!mounted.current)break;
        setProgress('處理中 '+(done+1)+' / '+approved.length);
        try{reason=await applyOne(viewer,row,action,()=>mounted.current);}
        catch{reason='結果待核對，請查看未完成操作';}
        if(reason){reason=row.item.title+' · '+reason;break;}
        done++;
      }
    }finally{
      const kept=review.length-done;
      setResult('已'+(action==='finish'?'結束':'歸檔')+' '+done+' 場'+(kept?'，保留 '+kept+' 場':'')+(reason?'。'+reason:''));
      setSelected([]);setReview([]);setProgress('');running.current=false;
      onRefresh();
      void client.invalidateQueries({queryKey:['private',viewer.scope],predicate:q=>['inbox-todos','kimi-activities','activity','activity-lifecycle','beta-activity-lifecycle-local','notifications','notification-count'].includes(String(q.queryKey[2]))});
    }
  }
  if(!show&&!busy&&!review.length)return null;
  if(!rows.length&&!result&&!busy&&!review.length)return expanded?<p role="status">沒有待整理的過往活動。</p>:null;
  return <section className="sheet beta-past" id="past" aria-label="整理過往活動">
    <BetaButton variant="plain" className="past-toggle" aria-expanded={open} disabled={busy} onClick={()=>setOpen(!open)}>
      <History className="icon"/>過往活動待整理 · {rows.length}<ChevronDown className="icon"/>
    </BetaButton>
    {result&&<p role="status">{result}</p>}
    {open&&!!rows.length&&<>
      <BetaSegments label="整理類別" options={['待結束 '+finish.length,'待結算 '+archive.length]} index={action==='finish'?0:1}
        onSelect={index=>{if(!running.current){setMode(index?'archive':'finish');setMonth('');setSelected([]);setResult('');}}}/>
      <div className="row past-month">
        <MonthPicker viewer={viewer} rows={section} month={month} busy={busy} change={(m,map)=>{setDates(map);setMonth(m);setSelected([]);}}/>
        <BetaButton variant="quiet" disabled={busy||!list.length} onClick={()=>{
          setMode(action);setSelected(selectedItems.length?[]:list.slice(0,10).map(i=>i.eventId));
        }}>{selectedItems.length?'清除選取':list.length>10?'選取前 10 場':'選取全部'}</BetaButton>
      </div>
      {month&&!list.length&&<p role="status">這個月已整理完畢。</p>}
      <div className="row past-action">
        <small>{selectedItems.length===10?'每次最多 10 場':selectedItems.length?'已選 '+selectedItems.length+' 場':'選擇要整理的場次'}</small>
        <BetaButton disabled={busy||!selectedItems.length} onClick={()=>void prepare()}>{busy&&!review.length?progress:label}</BetaButton>
      </div>
      {list.map(item=><div className="past-item" key={item.eventId}>
        <BetaCheckbox label={item.title} value={selected.includes(item.eventId)} disabled={busy||selectedItems.length>=10&&!selected.includes(item.eventId)} onChange={yes=>{setMode(action);setSelected(ids=>yes?[...ids,item.eventId]:ids.filter(id=>id!==item.eventId));}}/>
        <Link className="quiet" to={action==='finish'?'/beta/activities/'+encodeURIComponent(item.eventId):describeBetaTodo(item).to} state={{betaFrom:from}} aria-label={(action==='finish'?'查看活動 ':'準備結算 ')+item.title}>{action==='finish'?'查看':'結算'}<ChevronRight className="icon"/></Link>
      </div>)}
    </>}
    {!!review.length&&<BetaDialog title={label} locked={busy} closeLabel="返回選擇" onClose={()=>setReview([])}
      footer={<BetaButton disabled={busy||!approved.length} onClick={()=>void submit()}>{progress||'確認'+(action==='finish'?'結束':'歸檔')+' '+approved.length+' 場'}</BetaButton>}>
      <p>{action==='finish'?'將逐場結束並通知參加者，不會發布結算。':'只歸檔沒有帳務紀錄的活動。歸檔後需先取消歸檔才能修改。'}</p>
      <ul className="past-review">{review.map(({item,blocked})=><li key={item.eventId}>{item.title}{blocked&&<small>保留 · {blocked}</small>}</li>)}</ul>
    </BetaDialog>}
  </section>;
}
