import { useParticipantView } from './activity-action-context';
import type { ReactNode, RefObject } from 'react';
import type { FinanceView, Viewer } from '@qgroup/contracts';
import type { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, ReceiptText, RefreshCw } from 'lucide-react';
import { Link, useLocation, useSearchParams } from './router';
import { betaChildState } from './beta-navigation';
import { activityViewQuery } from './beta-activity-navigation';
import { BetaButton } from './beta-ui';
import { scopedHttp } from './http';
import { financeMoney as money } from './finance-details';
import { uiText } from './language';

type Summary=z.infer<typeof FinanceView>['summary'];

export function useActivityLedger(viewer:Viewer,id:string,enabled=true){
  return useQuery({queryKey:['private',viewer.scope,'finance',id],enabled,refetchOnWindowFocus:false,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/finance',{params:{id},signal})});
}

function PersonalAmounts({summary:s}:{summary:Summary}){
  return <>
    {!!s.my_outstanding_cents&&<span>{s.has_records?'待補款':'本次應付'} <strong>{money(s.my_outstanding_cents)}</strong></span>}
    {!!s.my_refund_due_cents&&<span>待收回 <strong>{money(s.my_refund_due_cents)}</strong></span>}
  </>;
}

export function FeeShortcut({viewer,id,published,personId}:{viewer:Viewer;id:string;published:boolean;personId?:string}){
  const location=useLocation(),[params]=useSearchParams();
  const ledger=useActivityLedger(viewer,id,published&&viewer.authenticated);
  const s=published&&!ledger.error?ledger.data?.summary:undefined;
  const review=!useParticipantView()&&s?.can_manage&&s.pending_count;
  // Payers can cover several guests. Only the attendee line is the viewer's share.
  const settlement=useQuery({queryKey:['private',viewer.scope,'settlement',id],
    enabled:published&&viewer.authenticated&&!!personId,staleTime:30000,retry:false,
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/settlement',{params:{id},signal})});
  const bill=settlement.isSuccess&&published?settlement.data.bill:null;
  const share=bill&&(!s||bill.version===s.bill_version)?bill.detail?.people.find(p=>p.id===personId)?.due_cents:undefined;
  const destination=activityViewQuery(params,review?'finance':'settlement');
  if(!published)destination.set('edit','1');
  return <>
    {share!==undefined&&<div className="beta-my-share"><span>本次費用</span><strong>{money(share)}</strong></div>}
    <Link className="beta-fee-shortcut" to={location.pathname+'?'+destination} state={betaChildState(location.state)}>
    <ReceiptText className="icon" aria-hidden/>
    <span>{review?review+' 筆款項待核對':published?'查看費用明細':'準備結算'}</span>
    <ChevronRight className="icon" aria-hidden/>
    </Link>
  </>;
}

export function PersonalSettlement({summary:s}:{summary:Summary}){
  if(!s.detailed||s.my_outstanding_cents===null&&s.my_refund_due_cents===null)return null;
  return <div className="beta-fee-personal">
    {s.my_outstanding_cents||s.my_refund_due_cents?<PersonalAmounts summary={s}/>:<span>目前無待補或待收款項</span>}
  </div>;
}

export function FeeHeader({settlement=false,heading,refresh}:{settlement?:boolean;heading?:RefObject<HTMLHeadingElement|null>;refresh:()=>void}){
  const location=useLocation(),[params,setParams]=useSearchParams();
  const update=settlement?uiText('更新結算'):uiText('更新帳本');
  return <div className="row beta-fee-header">
    {settlement?<h2 ref={heading} tabIndex={-1}>結算</h2>:<BetaButton variant="quiet" onClick={()=>{
      setParams(activityViewQuery(params,'settlement'),{state:betaChildState(location.state),preventScrollReset:true});
    }}>逐人結算</BetaButton>}
    <BetaButton variant="icon" aria-label={update} title={update} onClick={refresh}><RefreshCw className="icon"/></BetaButton>
  </div>;
}

export function FeeSummary({summary:s,children}:{summary:Summary;children?:ReactNode}){
  return <>
    <div className="my-bill-summary">
      <div className="beta-fee-status">{s.state==='closed'?'已結清':s.detailed?'收付核對中':'尚未發布逐人結算'}
        {s.bill_version>0&&<small>第 {s.bill_version} 版</small>}
      </div>
      <PersonalSettlement summary={s}/>
    </div>
    {(s.detailed||s.has_records)&&<dl className="finance-facts beta-fee-facts">
      {s.total_due_cents!==null&&<><dt>應付總額</dt><dd>{money(s.total_due_cents)}</dd></>}
      <dt>店家淨支出</dt><dd>{money(s.cost_cents)}</dd>
      <dt>未退／抵扣訂金</dt><dd>{money(s.deposit_cents)}</dd>
      <dt>保管中的代收資金</dt><dd>{money(s.held_cents)}</dd>
      {s.outstanding_cents!==null&&<><dt>待補款</dt><dd>{money(s.outstanding_cents)}</dd></>}
      {s.refund_due_cents!==null&&<><dt>應退／待償還</dt><dd>{money(s.refund_due_cents)}</dd></>}
    </dl>}
    {children}
  </>;
}
