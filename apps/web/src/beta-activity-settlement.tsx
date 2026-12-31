import { useParticipantView } from './activity-action-context';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SaveSettlement, type ActivityView, type Viewer } from '@qgroup/contracts';
import { z } from 'zod';
import { FeeHeader, PersonalSettlement, useActivityLedger } from './beta-activity-fees';
import { ActivitySettlementEditorContent, SettlementBillView } from './activity-settlement';
import { SettlementEditorRecord } from './settlement-editor-record';
import { BetaDialog } from './beta-dialog';
import { BetaButton } from './beta-ui';
import { LegacyLocalGuard } from './legacy-local-guard';
import { scopedHttp } from './http';
import { Link, useLocation, useSearchParams } from './router';
import { Failure, LoadingNotice } from './shared';
import { PaymentAssetImage } from './payment-image';
import { paymentKindLabels } from './payment-code-library';
import { betaSettlementVersion } from './beta-finance-navigation';
import { openPageDraft } from './group-legacy-drafts';
import { pageDraftKey } from './page-binding';
import { decodeViewerDraft } from './page-draft';
import { useGroupPage } from './group-page-context';
import { useDurableValue } from './durable-record';
import { ActivityLifecycleDraft } from './activity-lifecycle-record';
import { betaLifecycleDraftMatches } from './beta-activity-lifecycle';
import './beta-finance.css';

const CompactDraft=z.object({dirty:z.boolean(),pending:z.object({key:z.string().uuid(),input:SaveSettlement}).strict()}).strict();

export default function BetaActivitySettlement({eventId:id,viewer,capabilities}:{eventId:string;viewer:Viewer;capabilities?:ActivityView['capabilities']}) {
  const client=useQueryClient(),[search,setSearch]=useSearchParams(),location=useLocation(),page=useGroupPage()??undefined;
  const participant=useParticipantView();
  const version=betaSettlementVersion(search.get('version')),base='/beta/activities/'+encodeURIComponent(id);
  const current=useQuery({queryKey:['private',viewer.scope,'settlement',id],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/settlement',{params:{id},signal})});
  const history=useQuery({queryKey:['private',viewer.scope,'settlement-history',id],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/settlement/history',{params:{id},signal})});
  const selected=useQuery({queryKey:['private',viewer.scope,'settlement-version',id,version],enabled:typeof version==='number',queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/settlement/history/:version',{params:{id,version:String(version)},signal})});
  const localKey=['private',viewer.scope,'beta-settlement-local',id];
  const local=useQuery({queryKey:localKey,enabled:viewer.authenticated,staleTime:0,refetchOnMount:'always',queryFn:async()=>{
    const parse=(raw:string)=>{const value=JSON.parse(raw);return value?.value===undefined?CompactDraft.parse(value):SettlementEditorRecord.parse(value);};
    const record=await openPageDraft(pageDraftKey(viewer,'qgroup:rebuild:activity-draft:settlement:v1:'+viewer.scope+':'+id),viewer.scope,page,parse,draft=>!!draft.pending,page?.session?.scope??null);
    if(record.raw===null)return false;
    try{const draft=decodeViewerDraft(record.raw,viewer,parse,draft=>!!draft.pending);return draft.dirty||!!draft.pending;}
    catch{return true;}
  }});
  const [extra,setExtra]=useState<NonNullable<typeof history.data>['revisions']>([]),[cursor,setCursor]=useState<number|null|undefined>(),[loadingMore,setLoadingMore]=useState(false),[moreError,setMoreError]=useState<Error|null>(null);
  const active=useRef(true);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  useEffect(()=>{setExtra([]);setCursor(undefined);},[history.dataUpdatedAt]);
  const next=cursor===undefined?history.data?.next_before:cursor;
  async function more(){
    if(!next||loadingMore)return;
    setLoadingMore(true);setMoreError(null);
    try{const fresh=await scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/settlement/history',{params:{id},query:{before:next}});
      if(active.current){setExtra(rows=>[...rows,...fresh.revisions.filter(row=>!rows.some(old=>old.version===row.version))]);setCursor(fresh.next_before);}}
    catch(error){if(active.current)setMoreError(error instanceof Error?error:Error('結算歷史讀取失敗'));}
    finally{if(active.current)setLoadingMore(false);}
  }
  function select(value:number|null,assets=false){
    const query=new URLSearchParams(search);query.delete('edit');
    if(value===null)query.delete('version');else query.set('version',String(value));
    if(assets)query.set('assets','1');else query.delete('assets');
    setSearch(query,{state:location.state,preventScrollReset:true});
  }
  const [editing,setEditing]=useState(search.get('edit')==='1'&&viewer.authenticated),[busy,setBusy]=useState(false),[closing,setClosing]=useState(false);
  const heading=useRef<HTMLHeadingElement>(null),trigger=useRef<HTMLElement|null>(null),returnToTrigger=useRef(false),closeHandler=useRef<(()=>Promise<boolean|undefined>)|null>(null);
  function closed(complete=false){
    setEditing(false);void client.invalidateQueries({queryKey:localKey});
    const query=new URLSearchParams(search);query.delete('edit');
    if(complete){query.delete('version');query.delete('assets');returnToTrigger.current=false;}
    requestAnimationFrame(()=>{
      if(complete||search.has('edit'))setSearch(query,{replace:true,state:location.state,preventScrollReset:true});
      if(!returnToTrigger.current||!trigger.current?.isConnected)heading.current?.focus({preventScroll:true});
    });
  }
  async function close(){if(closing||busy)return;setClosing(true);try{if(!closeHandler.current||await closeHandler.current())closed();}finally{if(active.current)setClosing(false);}}
  const bill=version===null?current.data?.bill:selected.data;
  const showAssets=search.get('assets')==='1';
  const assetsQuery=new URLSearchParams(search);assetsQuery.delete('edit');assetsQuery.delete('preset');assetsQuery.set('view','settlement');assetsQuery.set('assets','1');if(bill)assetsQuery.set('version',String(bill.version));
  const financeQuery=new URLSearchParams(search);for(const field of ['version','assets','edit','preset'])financeQuery.delete(field);financeQuery.set('view','finance');
  const versions=[...(history.data?.revisions??[]),...extra].filter((row,index,rows)=>rows.findIndex(other=>other.version===row.version)===index);
  const unpublished=version===null&&!!current.data&&!current.data.bill;
  // The live ledger is never a source of amounts for historical bills.
  const live=version===null&&!showAssets&&viewer.authenticated;
  const ledger=useActivityLedger(viewer,id,live);
  const summary=live&&!ledger.error&&ledger.data?.summary.bill_version===bill?.version?ledger.data?.summary:undefined;
  const financeHref=base+'?'+financeQuery;
  const showLedger=!!(!participant&&current.data?.can_manage||live&&(ledger.error||ledger.data?.summary.has_records));
  const pastVersions=versions.filter(row=>row.version!==current.data?.bill?.version);
  const preparing=capabilities&&!['ended','cancelled'].includes(capabilities.lifecycle.lifecycle);
  const action=!participant&&viewer.authenticated&&(current.data?.can_manage||local.data||local.error)&&<div className="beta-fee-edit">
    {local.data&&<p role="status">有未完成的結算原稿</p>}
    {preparing&&current.data?.can_manage&&<p>活動結束或取消後才能發布結算。</p>}
    <BetaButton variant={bill?'quiet':'primary'} ref={trigger} onClick={()=>{returnToTrigger.current=true;setBusy(false);setEditing(true);}}>
      {current.data?.can_manage?(preparing?'準備結算原稿':'核對並發布結算'):'核對結算原稿'}
    </BetaButton>
  </div>;
  return <section className="beta-finance beta-settlement" aria-label="結算">
    <FeeHeader heading={heading} settlement refresh={()=>void Promise.all([current.refetch(),history.refetch(),viewer.authenticated&&local.refetch(),live&&ledger.refetch(),typeof version==='number'&&selected.refetch()])}/>
    {local.error&&<Failure error={local.error} retry={()=>void local.refetch()}/>}
    {viewer.authenticated&&<SettlementContinuation id={id} viewer={viewer} ready={!!current.data&&!current.isFetching&&!current.error}/>}
    {current.isPending?<LoadingNotice>正在讀取結算…</LoadingNotice>:current.error?<Failure error={current.error} retry={()=>void current.refetch()}/>:version===false?<p role="alert">結算版本格式不正確，請重新選擇。</p>:selected.error?<Failure error={selected.error} retry={()=>void selected.refetch()}/>:typeof version==='number'&&selected.isPending?<LoadingNotice>正在讀取版本…</LoadingNotice>:bill?<>
      {showAssets?<><BetaButton variant="quiet" onClick={()=>select(bill.version)}>回到第 {bill.version} 版結算</BetaButton><Assets key={viewer.scope+':'+id+':'+bill.version} id={id} version={bill.version} viewer={viewer}/></>:<SettlementBillView bill={bill} id={id} assetsHref={base+'?'+assetsQuery} overview={summary&&<PersonalSettlement summary={summary}/>}/>}
    </>:<section className="sheet ledger-summary">
      <p>尚未發布逐人結算</p>
      {action}
    </section>}
    {live&&ledger.error&&<Failure error={ledger.error} retry={()=>void ledger.refetch()}/>}
    {(!unpublished||current.error)&&action}
    {showLedger&&<Link className="quiet beta-ledger-link" to={financeHref} state={location.state}>
      {!participant&&summary?.pending_count?summary.pending_count+' 筆款項待核對':'收付款帳本'}
    </Link>}
    {history.isPending?<LoadingNotice>正在讀取結算歷史…</LoadingNotice>:history.error?<Failure error={history.error} retry={()=>void history.refetch()}/>:(pastVersions.length>0||!!next||version!==null||showAssets)&&<section aria-label="結算歷史" className="sheet beta-bill-history"><h3>結算歷史</h3><div className="beta-bill-versions">
      <BetaButton variant="quiet" aria-pressed={version===null&&!showAssets} onClick={()=>select(null)}>最新版本</BetaButton>
      {pastVersions.map(row=><BetaButton key={row.version} variant="quiet" aria-pressed={version===row.version&&!showAssets} onClick={()=>select(row.version)}>第 {row.version} 版 · {row.total_amount} 元</BetaButton>)}
      {next&&<BetaButton variant="quiet" disabled={loadingMore} onClick={()=>void more()}>載入較早版本</BetaButton>}
    </div>{moreError&&<Failure error={moreError} retry={()=>void more()}/>}</section>}
    {!participant&&editing&&viewer.authenticated&&<BetaDialog title="核對逐人結算" className="beta-finance-editor-dialog" closeLabel="關閉結算核對" locked={busy||closing} returnFocus={returnToTrigger.current?trigger:heading} onClose={()=>void close()}>
      <LegacyLocalGuard><ActivitySettlementEditorContent id={id} viewer={viewer} onCloseDraft={()=>void close()} onLoading={setBusy} closeHandler={closeHandler} onComplete={()=>closed(true)}/></LegacyLocalGuard>
    </BetaDialog>}
  </section>;
}

// Consume only a completed Beta continuation, after its destination has mounted.
// Pending requests and legacy drafts retain their original recovery entry.
function SettlementContinuation({id,viewer,ready}:{id:string;viewer:Viewer;ready:boolean}){
  const seed=()=>({revision:0,action:'' as const,reason:''});
  const record=useDurableValue<z.infer<typeof ActivityLifecycleDraft>>({key:'qgroup:rebuild:activity-draft:lifecycle:v1:'+viewer.scope+':'+id,scope:viewer.scope,seed,parse:raw=>ActivityLifecycleDraft.parse(JSON.parse(raw)),dirty:()=>false,pending:value=>!!value.pending});
  const attempted=useRef(false);
  const {value,loading,unavailable,busy,saving,storageError}=record;
  useEffect(()=>{
    if(!ready||loading||unavailable||busy||saving||storageError||value.pending||!value.continueToSettlement||!betaLifecycleDraftMatches(value,'finish',true)||!record.begin())return;
    attempted.current=true;
    const next={...seed(),revision:value.revision};
    void record.persist(next,true,'已開啟結算，但本機未能記錄接續結果；返回活動後仍可繼續。').then(saved=>{if(saved&&record.active.current)record.replace(next);}).finally(()=>{if(record.active.current)record.setBusy(false);});
  },[ready,loading,unavailable,busy,saving,storageError,value]);
  return attempted.current&&(record.readError||storageError)?<p role="alert">{record.readError||storageError}</p>:null;
}

function Assets({id,version,viewer}:{id:string;version:number;viewer:Viewer}){
  const location=useLocation();
  const query=useQuery({queryKey:['private',viewer.scope,'settlement-assets',id,version],queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/settlement/history/:version/assets',{params:{id,version:String(version)},signal})});
  if(query.isPending)return <LoadingNotice>正在讀取結算原圖…</LoadingNotice>;
  if(query.error)return <Failure error={query.error} retry={()=>void query.refetch()}/>;
  return <section className="sheet beta-bill-assets" aria-label={'第 '+version+' 版結算原圖'}><h3>第 {version} 版原圖</h3>
    {!query.data.codes.length&&!query.data.receipts.length&&<p className="beta-workspace-note">本版未附收款碼或消費憑證。</p>}
    {query.data.codes.map(code=><div key={code.kind}><h4>{paymentKindLabels[code.kind]}收款碼{code.name?' · '+code.name:''}</h4><PaymentAssetImage url={code.url} scope={viewer.scope} label={paymentKindLabels[code.kind]+'收款碼'}/>{query.data.can_save&&viewer.authenticated&&<Link className="quiet" to={'/beta/me/payment-codes?'+new URLSearchParams({event:id,version:String(version),kind:code.kind})} state={{betaFrom:location.pathname+location.search+location.hash}}>保存到我的收款碼</Link>}</div>)}
    {query.data.receipts.map(receipt=><div key={receipt.item_id}><h4>{receipt.name}</h4><PaymentAssetImage url={receipt.url} scope={viewer.scope} label={'消費憑證 · '+receipt.name} filename="receipt.png"/></div>)}
  </section>;
}
