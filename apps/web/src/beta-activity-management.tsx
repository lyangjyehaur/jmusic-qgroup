import { useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ActivityView } from '@qgroup/contracts';
import type { Member } from './member-access';
import { BetaButton } from './beta-ui';
import { betaActivities } from './beta-navigation';
import { lazyPage } from './lazy-page';
import { openDraft } from './draft-store';
import { ActivityLifecycleDraft } from './activity-lifecycle-record';
import { ActivityEditorDraft } from './activity-draft-record';
import { Failure } from './shared';

const CancelActivity=lazyPage(()=>import('./activity-lifecycle').then(module=>({default:module.BetaCancelActivity})),{workspaceStyles:false});

export function BetaActivityManagement({event,viewer,heading}:{event:ActivityView;viewer:Member;heading:RefObject<HTMLHeadingElement|null>}){
  const client=useQueryClient(),[cancel,setCancel]=useState(false),trigger=useRef<HTMLElement>(null),base=betaActivities+'/'+encodeURIComponent(event.id);
  const canEdit=event.capabilities?.canEditArrangements;
  const arrangement=useQuery({queryKey:['private',viewer.scope,'beta-activity-arrangement-local',event.id],enabled:!canEdit,staleTime:0,refetchOnMount:'always',queryFn:async()=>{
    const record=await openDraft('qgroup:rebuild:activity-draft:arrangements:v1:'+viewer.scope+':'+event.id,viewer.scope);
    if(record.raw===null)return 'empty';
    try{const draft=ActivityEditorDraft.safeParse(JSON.parse(record.raw));return !draft.success?'damaged':draft.data.id===event.id&&draft.data.pending?.kind==='save'?'pending':'empty';}catch{return 'damaged';}
  }});
  const localKey=['private',viewer.scope,'beta-activity-lifecycle-local',event.id];
  const local=useQuery({queryKey:localKey,staleTime:0,refetchOnMount:'always',queryFn:async()=>{
    const record=await openDraft('qgroup:rebuild:activity-draft:lifecycle:v1:'+viewer.scope+':'+event.id,viewer.scope);
    if(record.raw===null)return 'empty';
    try{const draft=ActivityLifecycleDraft.safeParse(JSON.parse(record.raw));return !draft.success?'damaged':draft.data.pending?.input.action==='cancel'?'pending':'empty';}
    catch{return 'damaged';}
  }});
  const choice=event.capabilities?.lifecycle.actions.find(item=>item.action==='cancel');
  const canCancel=!!choice&&!choice.blockedReason&&!event.archived;
  const complete=()=>{
    setCancel(false);void client.invalidateQueries({queryKey:localKey});
    requestAnimationFrame(()=>requestAnimationFrame(()=>heading.current?.focus({preventScroll:true})));
  };
  return <>
    {(canEdit||canCancel||local.data==='pending'||local.data==='damaged'||local.error||arrangement.data==='pending'||arrangement.data==='damaged'||arrangement.error)&&<div className="beta-management flex" role="region" aria-label="活動管理">
      {canEdit&&<Link className="quiet" to={base+'/edit'} state={{betaFrom:base}}>編輯活動</Link>}
      {!canEdit&&(arrangement.data==='pending'||arrangement.data==='damaged')&&<Link className="quiet" to={base+'/edit'} state={{betaFrom:base}}>{arrangement.data==='pending'?'重試保存安排':'核對保存原稿'}</Link>}
      {(canCancel||local.data==='pending'||local.data==='damaged')&&<BetaButton ref={trigger} variant="quiet" onClick={()=>setCancel(true)}>{local.data==='pending'?'重試取消活動':local.data==='damaged'?'核對取消原稿':'取消活動'}</BetaButton>}
      {local.error&&<Failure error={local.error} retry={()=>void local.refetch()}/>}
      {arrangement.error&&<Failure error={arrangement.error} retry={()=>void arrangement.refetch()}/>}
    </div>}
    {cancel&&<CancelActivity id={event.id} viewer={viewer} returnFocus={trigger} onClose={()=>setCancel(false)} onComplete={complete}/>}
  </>;
}
