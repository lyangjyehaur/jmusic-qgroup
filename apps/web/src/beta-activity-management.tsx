import { betaQuickFields, type BetaQuickField } from './beta-quick-arrangement';
import { DoorOpen, Archive, ArchiveRestore, Ban, CircleCheck, Flag, Pause, Pencil, Play, Trash2, UsersRound } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Link, useLocation, useSearchParams } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ActivityView } from '@qgroup/contracts';
import type { Member } from './member-access';
import { BetaActions } from './beta-compatible-workspace';
import { BetaButton } from './beta-ui';
import { betaActivities, betaChildState } from './beta-navigation';
import { useRoomOverview } from './beta-my-arrangements';
import { participationStage } from './beta-participation';
import { activityViewQuery } from './beta-activity-navigation';
import { lazyPage } from './lazy-page';
import { openPageDraft } from './group-legacy-drafts';
import { pageDraftKey } from './page-binding';
import { decodeViewerDraft } from './page-draft';
import { useGroupPage } from './group-page-context';
import { ActivityLifecycleDraft } from './activity-lifecycle-record';
import { ActivityEditorDraft } from './activity-draft-record';
import { Failure } from './shared';
import { activityLifecycleLabels as labels } from './activity-lifecycle-labels';
import { betaLifecycleAction, betaLifecycleMenuActions, betaLifecycleDraftMatches, legacyLifecycleRecoveryPath, type BetaLifecycleAction } from './beta-activity-lifecycle';

const icons={pause:Pause,resume:Play,formation:UsersRound,start:CircleCheck,finish:Flag,archive:Archive,unarchive:ArchiveRestore,cancel:Ban,remove:Trash2};
const ChangeLifecycle=lazyPage(()=>import('./activity-lifecycle').then(module=>({default:module.BetaChangeActivityLifecycle})),{workspaceStyles:false});

export function BetaActivityManagement({event,viewer,heading,onQuickEdit}:{onQuickEdit:(field:BetaQuickField)=>void;event:ActivityView;viewer:Member;heading:RefObject<HTMLHeadingElement|null>}){
  const onExtend=()=>onQuickEdit('extend');
  const client=useQueryClient(),[operation,setOperation]=useState<{action:BetaLifecycleAction;finishThenSettle?:boolean;settleFirst?:boolean}|null>(null),trigger=useRef<HTMLElement>(null),base=betaActivities+'/'+encodeURIComponent(event.id);
  const canEdit=event.capabilities?.canEditArrangements,page=useGroupPage()??undefined;
  const arrangement=useQuery({queryKey:['private',viewer.scope,'beta-activity-arrangement-local',event.id],enabled:!canEdit,staleTime:0,refetchOnMount:'always',queryFn:async()=>{
    const parse=(raw:string)=>ActivityEditorDraft.parse(JSON.parse(raw));
    const record=await openPageDraft(pageDraftKey(viewer,'qgroup:rebuild:activity-draft:arrangements:v1:'+viewer.scope+':'+event.id),viewer.scope,page,parse,draft=>!!draft.pending,page?.session?.scope??null);
    if(record.raw===null)return 'empty';
    try{const draft=decodeViewerDraft(record.raw,viewer,parse,draft=>!!draft.pending);return draft.id===event.id&&draft.pending?.kind==='save'?'pending':'empty';}catch{return 'damaged';}
  }});
  const localKey=['private',viewer.scope,'beta-activity-lifecycle-local',event.id];
  const local=useQuery({queryKey:localKey,staleTime:0,refetchOnMount:'always',queryFn:async()=>{
    const parse=(raw:string)=>ActivityLifecycleDraft.parse(JSON.parse(raw));
    const record=await openPageDraft(pageDraftKey(viewer,'qgroup:rebuild:activity-draft:lifecycle:v1:'+viewer.scope+':'+event.id),viewer.scope,page,parse,draft=>!!draft.pending,page?.session?.scope??null);
    if(record.raw===null)return {kind:'empty' as const};
    try{const draft=decodeViewerDraft(record.raw,viewer,parse,draft=>!!draft.pending);return draft.pending||draft.continueToSettlement||draft.settlementEntry?{kind:'pending' as const,draft:{...draft,action:draft.pending?.input.action??draft.action}}:{kind:'empty' as const};}
    catch{return {kind:'damaged' as const};}
  }});
  const choice=event.capabilities?.lifecycle.actions.find(item=>item.action==='cancel');
  const canCancel=!!choice&&!choice.blockedReason&&!event.archived;
  const pending=local.data?.kind==='pending'?local.data.draft:null;
  const recoverSettlement=!!pending&&betaLifecycleDraftMatches(pending,'finish',true);
  const pendingAction=pending&&betaLifecycleAction(pending.action);
  const recoveryAction=recoverSettlement?'finish':pendingAction&&betaLifecycleDraftMatches(pending!,pendingAction)?pendingAction:local.data?.kind==='damaged'?'cancel':null;
  const recoveryLabel=recoverSettlement?(pending?.continueToSettlement?'繼續前往結算':pending?.pending?'重試結束並前往結算':'結束並前往結算'):recoveryAction?'重試'+labels[recoveryAction]:'';
  // A saved next-step preference stays in the finish dialog. Only an unresolved
  // request or a completed hand-off needs a separate recovery button.
  const actions=event.capabilities?betaLifecycleMenuActions(event.capabilities.lifecycle).filter(item=>
    (item.action!=='cancel'||canCancel&&recoveryAction!=='cancel')&&!(item.action===recoveryAction&&(pending?.pending||pending?.continueToSettlement))):[];
  const resumingChoice=recoverSettlement&&!pending?.pending&&!pending?.continueToSettlement&&actions.some(item=>item.action==='finish');
  const stage=participationStage(event);
  const live=stage==='live'||stage==='elapsed';
  const attendance=event.capabilities?.attendance;
  const rollCall=live&&!!attendance?.canObserve;
  const onsite=stage==='live'||stage==='today';
  const rooms=useRoomOverview(viewer,event.id,onsite);
  const editRooms=onsite&&rooms.isSuccess&&rooms.data.can_manage;
  const extend=stage==='elapsed'&&canEdit;
  const finish=live?actions.find(item=>item.action==='finish'):undefined;
  const menu=actions.filter(item=>item!==finish);
  function actionButton(item:typeof actions[number],inline=false){
    const action=betaLifecycleAction(item.action);
    if(!action)return null;
    const Icon=icons[action];
    return <BetaButton key={action} variant="quiet" onClick={e=>{
      trigger.current=inline?e.currentTarget:document.getElementById('beta-management-trigger');
      setOperation({action,finishThenSettle:action==='finish'&&resumingChoice});
    }}>{!inline&&<Icon className="icon" aria-hidden/>}{action==='finish'?'結束活動':labels[action]}</BetaButton>;
  }
  const [params,setParams]=useSearchParams(),location=useLocation();
  const attendanceQuery=activityViewQuery(params,'roster');
  attendanceQuery.set('mode','attendance');
  const roomQuery=activityViewQuery(params,'rooms');
  roomQuery.set('edit','1');
  const preset=params.get('preset');
  // Consume the deep link once. Opening the existing review never submits it.
  useEffect(()=>{
    if((preset!=='finish'&&preset!=='formation')||local.isFetching||!local.isFetchedAfterMount)return;
    const next=new URLSearchParams(params);
    next.delete('preset');
    setParams(next,{replace:true,state:location.state,preventScrollReset:true});
    if(!local.isSuccess||operation)return;
    trigger.current=document.getElementById('beta-management-trigger')??heading.current;
    setOperation({action:preset,finishThenSettle:preset==='finish'&&recoverSettlement});
  },[preset,local.isFetching,local.isFetchedAfterMount,local.isSuccess]);
  const remove=event.capabilities?.lifecycle.actions.find(item=>item.action==='remove'&&!item.blockedReason);
  const complete=()=>{
    // The triggering action may disappear when the phase changes. Give the
    // dialog and the refreshed detail the same focus destination.
    trigger.current=heading.current;
    void client.invalidateQueries({queryKey:['private',viewer.scope,'inbox-todos']});
    setOperation(null);void client.invalidateQueries({queryKey:localKey});
    requestAnimationFrame(()=>requestAnimationFrame(()=>heading.current?.focus({preventScroll:true})));
  };
  const close=()=>{setOperation(null);void client.invalidateQueries({queryKey:localKey});};
  const hasMenu=!!(canEdit||menu.length||remove||editRooms||finish);
  const secondaryRollCall=stage==='elapsed'&&hasMenu;
  const attendanceLink=rollCall&&<Link className="quiet beta-roll-call" to={base+'?'+attendanceQuery} state={betaChildState(location.state)}>
    <UsersRound className="icon" aria-hidden/>點名
  </Link>;
  const adjust=editRooms&&<Link className="quiet" to={base+'?'+roomQuery} state={betaChildState(location.state)}>
    <DoorOpen className="icon" aria-hidden/>調整分房
  </Link>;
  const settle=stage==='elapsed'&&finish&&event.capabilities?.canManageSettlement;
  const endAndSettle=settle&&<BetaButton variant="quiet" className="beta-roll-call" onClick={e=>{
    trigger.current=e.currentTarget;
    setOperation({action:'finish',settleFirst:true,finishThenSettle:resumingChoice});
  }}>結束並結算</BetaButton>;
  const highlight=endAndSettle||(!secondaryRollCall&&attendanceLink)||adjust;
  return <>
    {(rollCall||hasMenu||pending||recoveryAction||local.error||arrangement.data==='pending'||arrangement.data==='damaged'||arrangement.error)&&<div className="beta-management flex" role="region" aria-label="活動管理">
      {highlight}
      {!highlight&&finish&&actionButton(finish,true)}
      {hasMenu&&<BetaActions id="beta-management-trigger" caption="管理" label="更多活動操作">
        {highlight!==attendanceLink&&attendanceLink}
        {highlight!==adjust&&adjust}
        {highlight&&finish&&actionButton(finish)}
        {extend&&<BetaButton variant="quiet" onClick={onExtend}>延長活動</BetaButton>}
        {!onsite&&canEdit&&<div className="beta-edit-grid">
          {(['title','time','location','description'] as const).map(field=><BetaButton key={field} variant="quiet"
            onClick={()=>onQuickEdit(field)}>{betaQuickFields[field].title}</BetaButton>)}
        </div>}
        {stage==='live'&&canEdit&&<BetaButton variant="quiet" onClick={onExtend}>延長活動</BetaButton>}
        {canEdit&&<Link className="quiet" data-return-focus="beta-management-trigger" to={base+'/edit'} state={{betaFrom:base}}><Pencil className="icon" aria-hidden/>編輯活動</Link>}
        {menu.filter(item=>item.action!=='cancel').map(item=>actionButton(item))}
        {(remove||actions.some(item=>item.action==='cancel'))&&<div className="beta-management-danger">
          {menu.filter(item=>item.action==='cancel').map(item=>actionButton(item))}
          {remove&&<Link className="quiet" to={'/activities/'+encodeURIComponent(event.id)+'/lifecycle?preset=remove'}><Trash2 className="icon" aria-hidden/>移除活動（舊版）</Link>}
        </div>}
      </BetaActions>}
      {!canEdit&&(arrangement.data==='pending'||arrangement.data==='damaged')&&<Link className="quiet" to={base+'/edit'} state={{betaFrom:base}}>{arrangement.data==='pending'?'重試保存安排':'核對保存原稿'}</Link>}
      {recoveryAction&&!resumingChoice&&<BetaButton variant="quiet" onClick={e=>{trigger.current=e.currentTarget;setOperation({action:recoveryAction,finishThenSettle:recoverSettlement});}}>{local.data?.kind==='pending'?recoveryLabel:'核對狀態原稿'}</BetaButton>}
      {pending&&!recoveryAction&&<Link className="quiet" to={legacyLifecycleRecoveryPath(event.id,pending)}>核對原操作（舊版）</Link>}
      {local.error&&<Failure error={local.error} retry={()=>void local.refetch()}/>}
      {arrangement.error&&<Failure error={arrangement.error} retry={()=>void arrangement.refetch()}/>}
    </div>}
    {operation&&<ChangeLifecycle key={operation.action+':'+!!operation.finishThenSettle} {...operation} id={event.id} viewer={viewer} returnFocus={trigger} onClose={close} onExtend={canEdit?()=>{close();onExtend();}:undefined} onComplete={complete}/>}
  </>;
}
