import { RegistrationRecovery } from './activity-registration';
import { EventConnections,PairSongs,useEventSongs,useConnectionRoster } from './beta-event-connections';
import {returningToClaimLink} from './beta-list-navigation';
import { BetaActions } from './beta-compatible-workspace';
import { BetaButton, BetaInput } from './beta-ui';
import { type MouseEvent, useEffect, useRef, useState, type RefObject } from 'react';
import { Link, useLocation, useNavigate } from './router';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Headphones, Plus, UserRoundPen } from 'lucide-react';
import type { z } from 'zod';
import type { ActivityRoster, ActivityView, Viewer } from '@qgroup/contracts';
import { betaLoginLink, betaChildState } from './beta-navigation';
import { betaRosterDestination, betaRosterIntent } from './beta-roster-navigation';
import { BetaDialog } from './beta-dialog';
import { scopedHttp } from './http';
import { musicLevelLabel } from './music-levels';
import { MusicLevelIcon } from './beta-music-level-icon';
import { Avatar } from './beta-avatar';
import { onboardingPath } from './onboarding-path';
import { useBetaReturn } from './beta-return';
import { betaMyMusic, betaPersonalReturn } from './beta-personal-navigation';

type Participant=z.infer<typeof ActivityRoster>['participants'][number];
type Member=Extract<Viewer,{authenticated:true}>;
const needsReview=(person:Participant)=>!!(person.accessState||person.participationNeedsReview);
const musicBlocked=(person:Participant)=>person.isGuest||(person.musicAccessBlocked??needsReview(person));
const accessLabels={removed:'已退群',restricted:'無看板權限',pending:'群資格待確認',unavailable:'暫時無法核對資格'};
function participantFromHash(hash:string) {
  if(!hash.startsWith('#participant-'))return null;
  try{return decodeURIComponent(hash.slice('#participant-'.length))||null;}catch{return null;}
}

function MusicDegree({level,who}:{level:number|undefined;who:'我'|'對方'}) {
  return <small className="music-degree" data-who={who==='我'?'me':'other'}>
    <span className="sr-only">{who}：</span>
    {level!==undefined&&<span className="music-degree-meter"><MusicLevelIcon level={level}/></span>}
    <span>{level===undefined?'未選擇':musicLevelLabel(level)}</span>
  </small>;
}

function MusicPreview({self,person,viewer,id,from,close,returnFocus}:{self?:string;person:Participant;viewer:Member;id:string;from:string;close:()=>void;returnFocus:RefObject<HTMLElement|null>}) {
  const location=useLocation(),navigate=useNavigate();
  const returnTo=from.replace(/#.*$/,'')+'#participant-'+encodeURIComponent(person.id);
  function remember(event:MouseEvent){
    if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){
      void navigate(returnTo,{replace:true,state:location.state,preventScrollReset:true});
    }
  }
  const sharedHeading=useRef<HTMLHeadingElement>(null);
  const music=useQuery({
    queryKey:['private',viewer.scope,'attendee-music',id,person.id,viewer.musicEpoch],
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/attendees/:attendeeId/music',
      {params:{id,attendeeId:person.id},signal}),
    refetchOnMount:'always',gcTime:0,retry:false,
  });
  const data=music.data;
  const ready=!music.isError&&!music.isFetching&&data?.state==='ready'?data:null;
  const connected=!!ready&&!!person.connection&&person.connection.profileId===ready.profileId;
  const playlist=useEventSongs(viewer,id,!!self&&connected&&person.status==='confirmed');
  const shared=ready&&!ready.isSelf?ready.picks.filter(pick=>pick.shared):[];
  const rest=ready?.picks.filter(pick=>ready.isSelf||!pick.shared)??[];
  const mine=useQuery({
    queryKey:['private',viewer.scope,'music',viewer.musicEpoch],
    queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/me/music',{signal}),
    enabled:shared.length>0,refetchOnMount:'always',staleTime:0,gcTime:0,retry:false,
  });
  const mineReady=mine.isFetchedAfterMount&&!mine.isFetching&&!mine.isError;
  const myLevels=new Map<string,number>(mineReady?mine.data?.selections.map(pick=>[pick.entryId,pick.level])??[]:[]);
  const picks=(items:typeof rest,common=false)=><ul className="music-picks">{items.map(pick=>
    <li key={pick.entryId} className={common?'music-pick-shared':undefined}><span className="music-pick-name">{pick.name}</span>
      {common?<div className="music-pick-levels">
        {mineReady?<MusicDegree who="我" level={myLevels.get(pick.entryId)}/>:<span className="music-degree-pending" aria-hidden="true">—</span>}
        <MusicDegree who="對方" level={pick.level}/>
      </div>:<MusicDegree who={ready?.isSelf?'我':'對方'} level={pick.level}/>}
    </li>)}</ul>;
  return <BetaDialog className={connected?'duet-preview':undefined} title="音樂成分" closeLabel="關閉成分" onClose={close} returnFocus={returnFocus} heading={
    <div className="music-person flex"><Avatar name={person.name} url={person.avatarUrl} size={46}/>
      <div><b>{person.name}</b>{connected&&<p>共同喜好 {shared.length} 項</p>}{ready?.name&&ready.name!==person.name&&<p>{ready.name}</p>}</div>
    </div>}>
    {music.isFetching||music.isPending?<p role="status">正在讀取成分…</p>:music.isError?
      <><p role="alert">無法讀取成分，請重試。</p><BetaButton variant="secondary" onClick={()=>void music.refetch()}>重新讀取</BetaButton></>:
      data?.state==='viewer_unlinked'?<><p>先保存自己的成分，就能查看彼此的共同喜好。</p>
        <Link className="btn" to={onboardingPath(returnTo)} onClick={event=>{
          if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
          event.preventDefault();
          // Preserve the participant on the existing history entry, including browser Back.
          void navigate(returnTo,{replace:true,state:location.state,preventScrollReset:true});
          void navigate(onboardingPath(returnTo),{state:{betaFrom:returnTo,betaRosterReturn:viewer.scope}});
        }}>保存成分</Link></>:
      data?.state==='unlinked'?<p>這位報名者尚未關聯成分。</p>:
      ready&&!ready.picks.length?<p>尚未選擇詞條。</p>:
      <div className="music-scroll" tabIndex={0} aria-label="成分清單">
        {shared.length>0&&<section className="shared-picks">
          <div className="music-section-heading music-comparison-heading">
            <h3 className="flex" ref={sharedHeading} tabIndex={-1}><Headphones className="icon"/>{connected?'共同音樂':<>共同喜好 <span className="music-pick-count">· {shared.length}</span></>}</h3>
            <div className="music-comparison-labels" aria-hidden="true"><span>我</span><span>對方</span></div>
          </div>
          {mine.isError?<><p role="alert">無法讀取我的喜好程度。</p><BetaButton variant="quiet" onClick={()=>{
            sharedHeading.current?.focus({preventScroll:true});void mine.refetch();
          }}>重新讀取我的程度</BetaButton></>:
            !mineReady&&<p role="status">正在讀取我的喜好程度…</p>}
          {picks(connected?shared.slice(0,3):shared,true)}
        </section>}
        {connected&&self&&person.status==='confirmed'&&playlist.isSuccess&&<PairSongs data={playlist.data} self={self} pair={person.id} from={returnTo} remember={remember}/>}
        {!connected&&rest.length>0&&<section>
          <div className="music-section-heading"><h3>{shared.length?'其他喜好':'音樂喜好'} <span className="music-pick-count">· {rest.length}</span></h3>
            <span className="music-single-label" aria-hidden="true">{ready?.isSelf?'我':'對方'}</span>
          </div>{picks(rest)}</section>}
      </div>}
    {connected&&<Link className="quiet duet-full" onClick={remember} to={'/beta/people/'+encodeURIComponent(ready.profileId)} state={{betaFrom:returnTo}}>查看完整成分<ChevronRight className="icon"/></Link>}
    {ready?.isSelf && <Link className="quiet" to={betaMyMusic+'?'+new URLSearchParams({returnTo})}>編輯我的成分</Link>}
  </BetaDialog>;
}

export function BetaRoster({id,people:registered,viewer,count,capabilities,open}:{open:boolean;capabilities:ActivityView['capabilities'];id:string;people:Participant[];viewer:Viewer;count:string}) {
  // Qualification supplements the displayed list; room/payment consumers retain
  // their original roster, and a stale response cannot reorder or remove people.
  const access=useConnectionRoster(viewer,id);
  const qualified=new Map(access.data?.participants.map(person=>[person.id,person]));
  const people=registered.map(person=>{const current=qualified.get(person.id);return current?{...person,connection:access.isSuccess&&current.status===person.status&&!needsReview(current)?current.connection:undefined,accessState:current.accessState,participationNeedsReview:current.participationNeedsReview,musicAccessBlocked:current.musicAccessBlocked}:person;});
  const location=useLocation(),navigate=useNavigate(),requested=participantFromHash(location.hash);
  const params=new URLSearchParams(location.search);
  const intent=betaRosterIntent(params);
  const managing=intent==='manage'&&location.state?.rosterPanel===id?params.get('person'):null;
  const returning=location.hash==='#participants'||!!requested||intent==='participants';
  const [expanded,setExpanded]=useState(returning||returningToClaimLink(viewer.scope,location.key));
  const [selected,setSelected]=useState<string|null>(()=>viewer.authenticated&&people.some(p=>p.id===requested&&!musicBlocked(p))?requested:null);
  const root=useRef<HTMLElement>(null);
  const participantTrigger=useRef<HTMLElement|null>(null);
  const manageTrigger=useRef<HTMLAnchorElement|null>(null);
  const from=location.pathname+location.search+'#participants';
  const person=people.find(p=>p.id===selected&&!musicBlocked(p));
  useEffect(()=>{
    if(managing)return;
    // Returning to #participants must not scroll past the edited row or focus a previous music preview.
    const trigger=manageTrigger.current;
    if(trigger){
      manageTrigger.current=null;
      const frame=requestAnimationFrame(()=>{
        const target=trigger.isConnected?trigger:root.current;
        target?.focus({preventScroll:true});
        target?.scrollIntoView({block:'nearest'});
      });
      return ()=>cancelAnimationFrame(frame);
    }
    if(returning){
      setExpanded(true);
      (requested?participantTrigger.current:root.current)?.scrollIntoView({block:requested?'nearest':'start'});
    }
  },[returning,managing,requested]);
  useEffect(()=>{if(selected&&!person){setSelected(null);root.current?.focus({preventScroll:true});}},[person,selected]);
  const origin=betaPersonalReturn(location.state?.betaFrom,'');
  const back=useBetaReturn(origin);
  function closePreview(){
    if(requested&&origin.startsWith(location.pathname+'?')){
      const song=new URL(origin,'https://local.invalid').searchParams;
      if(song.get('view')==='songs'&&song.has('track')){back();return;}
    }
    setSelected(null);
    if(requested)void navigate(from,{replace:true,state:location.state,preventScrollReset:true});
  }
  const [filter,setFilter]=useState('');
  const base='/beta/activities/'+encodeURIComponent(id);
  const panelLink=(to:string)=>({to,preventScrollReset:true,state:{
    betaFrom:location.pathname+location.search+location.hash,rosterPanel:id,rosterSearch:to.slice(to.indexOf('?'))
  }});
  const previewSize=4;
  const query=filter.trim().toLowerCase();
  const manager=capabilities?.isOwner||capabilities?.myScopes.includes('roster');
  const canManage=manager&&viewer.authenticated;
  const canAttend=canManage||capabilities?.attendance.canAdd||capabilities?.attendance.canObserve||capabilities?.myScopes.includes('attendance');
  const delegated=!!capabilities?.myScopes.length;
  const pending=(p:Participant)=>canManage&&p.withdrawalRequested;
  const visible=expanded?people.filter(p=>!query||p.name.toLowerCase().includes(query)||p.managerName.toLowerCase().includes(query)):
    people.filter((p,i)=>i<previewSize||pending(p));
  const waiting=people.filter(p=>p.status==='waiting').length;
  return <>
    <section className="sheet beta-roster"  id="participants" ref={root} tabIndex={-1} aria-label="報名列表">
    <div className="row"><h2>{people.length?count:'還沒有人報名'}</h2>
      {!!waiting&&<small>{waiting} 人候補</small>}
      {viewer.authenticated&&<div className="flex beta-roster-tools-inline">
        {canManage&&open&&<Link className="quiet" aria-haspopup="dialog" aria-label="新增報名" {...panelLink(betaRosterDestination('/activities/'+encodeURIComponent(id)+'/signup?preset=party'))}>
          <Plus className="icon" aria-hidden/>新增
        </Link>}
        <BetaActions id="participant-tools" label="更多名單操作">
          {canAttend&&<Link className="quiet" to={base+'?view=roster&mode=attendance'} state={betaChildState(location.state)}>核對出席</Link>}
          {canManage&&<Link className="quiet" aria-haspopup="dialog" preventScrollReset to={base+'/invitations'} state={{betaFrom:location.pathname+location.search+location.hash}}>補報名邀請</Link>}
          <Link className="quiet" aria-haspopup="dialog" preventScrollReset to={base+'/claims'} state={{betaFrom:location.pathname+location.search+location.hash}}>代報認領</Link>
          {(canManage||delegated)&&<Link className="quiet" to={'/activities/'+encodeURIComponent(id)+'/delegation'}>管理分工（舊版）</Link>}
        </BetaActions>
      </div>}
    </div>
    {viewer.authenticated&&intent!=='signup'&&intent!=='manage'&&<>
      <RegistrationRecovery viewer={viewer} id={id} mode="manage" link={panelLink}/>
      <RegistrationRecovery viewer={viewer} id={id} mode="signup" link={panelLink}/>
    </>}
    {canManage&&expanded&&people.length>8&&<BetaInput type="search" value={filter} aria-label="搜尋參加人員" placeholder="搜尋姓名或代報人" onChange={e=>setFilter(e.target.value)}/>}
    {expanded&&query&&!visible.length&&<p>找不到符合的人員。</p>}
    {access.isError&&<p role="status">無法核對群資格。<BetaButton variant="quiet" onClick={()=>void access.refetch()}>重新核對</BetaButton></p>}
    {!!people.length&&<ul aria-label="參加人員">{visible.map(p=>{
      const showAction=viewer.authenticated&&(canManage||p.managedByMe);
      const withdrawal=pending(p);
      const content=<><Avatar name={p.name} url={p.avatarUrl} size={38}/>
        <span id={'participant-'+p.id} className="participant-copy">
          <span className="participant-name"><b>{p.name}</b>{p.isMe&&<small>我</small>}</span>
          {p.status!=='confirmed'&&<small className="participant-state">{p.status==='waiting'?'候補第 '+p.waitingPosition+' 位':'待確認'}</small>}
          {needsReview(p)&&<small className="participant-access">{viewer.authenticated&&p.accessState?accessLabels[p.accessState]:'參與需確認'}</small>}
          {withdrawal&&<small className="participant-request">申請退出</small>}
          {p.isGuest&&<small>{p.managerName} 代報</small>}
          {p.confirmationState==='pending'&&<small className="participant-state">安排待確認</small>}
          {p.confirmationState==='declined'&&<small className="participant-state">暫不同意新安排</small>}
          {!withdrawal&&!p.note&&!p.isGuest&&p.status==='confirmed'&&!['pending','declined'].includes(p.confirmationState)&&!!p.connection?.shared.length&&<small className="duet-clue">都喜歡 {p.connection.shared.join(' · ')}</small>}
          {p.note&&<span className="participant-note">{p.note}</span>}
        </span>
        {!showAction&&!musicBlocked(p)&&<span className="music-affordance"><ChevronRight className="icon"/></span>}
      </>;
      const target=betaRosterDestination('/activities/'+encodeURIComponent(id)+'/registration?'+new URLSearchParams({person:p.id,...(withdrawal?{preset:'approve'}:{})}));
      const profile=musicBlocked(p)?<div className="person-link">{content}</div>:viewer.authenticated?
        <BetaButton ref={node=>{if(node&&p.id===selected)participantTrigger.current=node;}} variant="plain" className="person-link" aria-describedby={'participant-'+p.id} aria-label={'查看 '+p.name+' 的成分'} aria-haspopup="dialog" onClick={()=>setSelected(p.id)}>{content}</BetaButton>:
        <Link className="person-link" aria-describedby={'participant-'+p.id} aria-label={'登入查看 '+p.name+' 的成分'} to={betaLoginLink(from)}>{content}</Link>;
      return <li key={p.id}><div className="beta-participant-row">
        {profile}
        {showAction&&<Link className={withdrawal?'participant-manage':'participant-manage quiet circle'} title={withdrawal?undefined:'編輯報名'}
          ref={node=>{if(node&&p.id===managing)manageTrigger.current=node;}}
          aria-label={withdrawal?'處理 '+p.name+' 的退出申請':'管理 '+p.name+' 的報名'} aria-haspopup="dialog"
          {...panelLink(target)}>
          {withdrawal?<span>處理</span>:<UserRoundPen className="icon" aria-hidden/>}
        </Link>}
        </div>
        {viewer.authenticated&&p.managedByMe&&p.isGuest&&<Link className="quiet participant-conditions"
          aria-haspopup="dialog" preventScrollReset to={'/beta/activities/'+encodeURIComponent(id)+'/claims?'+new URLSearchParams({person:p.id})}
          state={{betaFrom:location.pathname+location.search+location.hash}}>邀請本人認領</Link>}
        {viewer.authenticated&&p.managedByMe&&!p.isMe&&['pending','declined'].includes(p.confirmationState)&&<Link className="quiet participant-conditions" aria-label={'核對 '+p.name+' 的安排'} to={betaRosterDestination('/activities/'+encodeURIComponent(id)+'/conditions?'+new URLSearchParams({person:p.id}))} state={betaChildState(location.state)}>{p.confirmationState==='pending'?'確認新安排':'核對安排'}</Link>}
        </li>;
    })}</ul>}
    {(expanded||visible.length<people.length)&&<BetaButton variant="quiet" className="roster-more" aria-expanded={expanded} onClick={()=>{setExpanded(v=>!v);setFilter('');}}>
      {expanded?'收起名單':'查看全部 '+people.length+' 人'}<ChevronDown className="icon"/></BetaButton>}
    {person&&viewer.authenticated&&<MusicPreview self={access.isSuccess&&access.data.hasPlaylist?people.find(p=>p.isMe&&p.status==='confirmed'&&!needsReview(p))?.id:undefined} key={person.id+':'+viewer.musicEpoch} person={person} viewer={viewer} id={id} from={from} close={closePreview} returnFocus={participantTrigger}/>}
  </section>
    <EventConnections id={id} people={people.filter(p=>!needsReview(p))}/>
  </>;
}
