import type { ReactNode } from 'react';
import type { FinanceView, Viewer } from '@qgroup/contracts';
import type { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, ChevronRight, ReceiptText, RefreshCw } from 'lucide-react';
import { Link, useLocation, useSearchParams } from './router';
import { betaChildState } from './beta-navigation';
import { activityViewQuery } from './beta-activity-navigation';
import { BetaButton, BetaSegments } from './beta-ui';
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
    {!!s.my_outstanding_cents&&<span>待補款 <strong>{money(s.my_outstanding_cents)}</strong></span>}
    {!!s.my_refund_due_cents&&<span>待收回 <strong>{money(s.my_refund_due_cents)}</strong></span>}
  </>;
}

export function FeeShortcut({viewer,id,published}:{viewer:Viewer;id:string;published:boolean}){
  const location=useLocation(),[params]=useSearchParams();
  const ledger=useActivityLedger(viewer,id,published&&viewer.authenticated);
  const s=published&&!ledger.error?ledger.data?.summary:undefined;
  return <Link className="beta-fee-shortcut" to={location.pathname+'?'+activityViewQuery(params,published&&s&&!s.my_outstanding_cents&&!s.my_refund_due_cents&&!s.pending_count?'settlement':'finance')} state={betaChildState(location.state)}>
    <ReceiptText className="icon" aria-hidden/>
    <span>{s&&(s.my_outstanding_cents||s.my_refund_due_cents)?<PersonalAmounts summary={s}/>:s?.pending_count?s.pending_count+' 筆款項待核對':s?.state==='closed'?'已結清 · 查看記錄':published?'查看結算':'查看費用'}</span>
    <ChevronRight className="icon" aria-hidden/>
  </Link>;
}

export function FeeHeader({id,settlement=false,refresh}:{id:string;settlement?:boolean;refresh:()=>void}){
  const location=useLocation(),[params,setParams]=useSearchParams();
  const update=settlement?uiText('更新結算'):uiText('更新帳本'),legacy=settlement?uiText('舊版結算'):uiText('舊版帳本');
  return <div className="row beta-fee-header">
    <BetaSegments label="費用" index={settlement?1:0} options={[uiText('收付款'),uiText('逐人結算')]} onSelect={index=>{
      setParams(activityViewQuery(params,index?'settlement':'finance'),{state:betaChildState(location.state),preventScrollReset:true});
    }}/>
    <div className="row">
      <BetaButton variant="icon" aria-label={update} title={update} onClick={refresh}><RefreshCw className="icon"/></BetaButton>
      <Link className="quiet circle" aria-label={legacy} title={legacy} to={'/activities/'+encodeURIComponent(id)+(settlement?'/settlement':'/finance')}><ArrowUpRight className="icon"/></Link>
    </div>
  </div>;
}

export function FeeSummary({summary:s,children}:{summary:Summary;children?:ReactNode}){
  const personal=s.my_outstanding_cents!==null||s.my_refund_due_cents!==null;
  return <>
    <div className="my-bill-summary">
      <div className="beta-fee-status">{s.state==='closed'?'已結清':s.detailed?'收付核對中':'尚未發布逐人結算'}
        {s.bill_version>0&&<small>第 {s.bill_version} 版</small>}
      </div>
      {s.detailed&&personal&&<div className="beta-fee-personal">{s.my_outstanding_cents||s.my_refund_due_cents?<PersonalAmounts summary={s}/>:<span>我沒有待補或待收款項</span>}</div>}
    </div>
    <dl className="finance-facts beta-fee-facts">
      {s.total_due_cents!==null&&<><dt>應付總額</dt><dd>{money(s.total_due_cents)}</dd></>}
      <dt>店家淨支出</dt><dd>{money(s.cost_cents)}</dd>
      <dt>未退／抵扣訂金</dt><dd>{money(s.deposit_cents)}</dd>
      <dt>保管中的代收資金</dt><dd>{money(s.held_cents)}</dd>
      {s.outstanding_cents!==null&&<><dt>待補款</dt><dd>{money(s.outstanding_cents)}</dd></>}
      {s.refund_due_cents!==null&&<><dt>應退／待償還</dt><dd>{money(s.refund_due_cents)}</dd></>}
    </dl>
    {children}
  </>;
}
