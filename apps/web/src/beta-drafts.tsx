import { Link, useParams, useSearchParams, useLocation } from './router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, FilePenLine, Plus } from 'lucide-react';
import { BetaBack, BetaShell } from './beta-shell';
import { BetaButton } from './beta-ui';
import { betaActivities, betaDrafts, betaChildState } from './beta-navigation';
import { useBetaListPosition } from './beta-list-navigation';
import { BetaDraftEditor } from './activity-drafts';
import { ActivityEditorDraft } from './activity-draft-record';
import { openDraft } from './draft-store';
import { MemberAccess, type Member } from './member-access';
import { scopedHttp } from './http';
import { Failure, LoadingNotice } from './shared';
import { LegacyLocalGuard } from './legacy-local-guard';
import { uiText } from './language';
import './beta-activities.css';

function DraftList({viewer}:{viewer:Member}){
  const location=useLocation(),[params,setParams]=useSearchParams(),page=Math.max(1,Math.min(10000,Number(params.get('page'))||1));
  const query=useQuery({queryKey:['private',viewer.scope,'activity-drafts',page],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/me/activity-drafts',{query:{page}})});
  const local=useQuery({queryKey:['private',viewer.scope,'beta-local-activity-draft'],staleTime:0,refetchOnMount:'always',queryFn:async()=>{
    const draft=await openDraft('qgroup:rebuild:activity-draft:v1:'+viewer.scope+':new',viewer.scope);
    if(draft.raw===null)return null;
    try{return ActivityEditorDraft.parse(JSON.parse(draft.raw)).form.title.trim()||uiText('未命名活動');}
    catch{return uiText('本機原稿（需核對）');}
  }});
  useBetaListPosition(query.isSuccess&&local.isSuccess&&!local.isFetching,viewer.scope);
  const changePage=(value:number)=>{const next=new URLSearchParams(params);if(value===1)next.delete('page');else next.set('page',String(value));setParams(next,{state:betaChildState(location.state)});};
  return <>
    {local.error?<Failure error={local.error} retry={()=>void local.refetch()}/>:local.data&&<div className="draft-list"><Link className="draft-row" to={betaActivities+'/new'} state={{betaFrom:betaDrafts}}>
      <FilePenLine className="icon"/><span className="draft-copy"><b>{local.data}</b><small>本機草稿 · 繼續編輯</small></span><ChevronRight className="icon"/>
    </Link></div>}
    {query.isPending?<LoadingNotice>正在讀取活動草稿…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<>
      {query.data.drafts.length?<div className="draft-list">{query.data.drafts.map(draft=><Link key={draft.id} className="draft-row" to={betaDrafts+'/'+encodeURIComponent(draft.id)+'/edit'} state={{betaFrom:betaDrafts}}>
        <FilePenLine className="icon"/><span className="draft-copy"><b>{draft.title}</b><small>{draft.isOwner?'由我發起':uiText('發起者：')+draft.ownerName} · {draft.canEdit?'繼續編輯':'查看草稿'}</small></span><ChevronRight className="icon"/>
      </Link>)}</div>:<div className="blank">沒有可存取的活動草稿。</div>}
      <div className="draft-pages">{page>1&&<BetaButton variant="quiet" onClick={()=>changePage(page-1)}>上一頁</BetaButton>}{query.data.hasMore&&<BetaButton variant="quiet" onClick={()=>changePage(page+1)}>下一頁</BetaButton>}</div>
    </>}
  </>;
}

export default function BetaDrafts(){
  const {id}=useParams(),from=useLocation().state?.betaFrom,fromCreate=from===betaActivities+'/new';
  return <BetaShell focusPage={!!id} legacy={id?'/activities/'+encodeURIComponent(id)+'/edit':'/me/activities/drafts'} actions={!id&&<Link className="btn" to={betaActivities+'/new'} state={{betaFrom:betaDrafts}}><Plus className="icon"/>發起活動</Link>}>
    {id?<div className="compose"><BetaBack to={betaDrafts} label="活動草稿">活動草稿</BetaBack><LegacyLocalGuard><BetaDraftEditor id={id}/></LegacyLocalGuard></div>:<>
      <BetaBack to={fromCreate||from==='/beta/me'?from:betaActivities} label={null}>
        {fromCreate?'返回發起活動':from==='/beta/me'?'我的':'活動列表'}
      </BetaBack><h1>活動草稿</h1>
      <MemberAccess>{viewer=><DraftList key={viewer.scope} viewer={viewer}/>}</MemberAccess>
    </>}
  </BetaShell>;
}
