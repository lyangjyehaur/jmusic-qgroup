import { activityViewQuery } from './beta-activity-navigation';
import { betaLifecycleMenuActions } from './beta-activity-lifecycle';
import { BetaDialog } from './beta-dialog';
import { useBetaReturn } from './beta-return';
import { BetaActions } from './beta-compatible-workspace';
import type { ActivityView, Viewer } from '@qgroup/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { ActivityRegistrationContent } from './activity-registration';
import { ActivityAttendanceContent } from './activity-attendance';
import { ActivityConditionsContent } from './activity-conditions';
import { ActivityActionContext } from './activity-action-context';
import { BetaButton, BetaSegments } from './beta-ui';
import { activityTask, betaChildState, betaLoginLink } from './beta-navigation';
import { LegacyLocalGuard } from './legacy-local-guard';
import { Link, useLocation, useSearchParams } from './router';
import { uiText } from './language';
import './beta-history-roster.css';

const modes=['manage','signup','attendance','conditions'] as const;
export default function BetaActivityRoster({eventId,viewer,capabilities:caps}:{eventId:string;viewer:Viewer;capabilities?:ActivityView['capabilities']}){
  const [search,setSearch]=useSearchParams(),location=useLocation(),client=useQueryClient();
  const mode=modes.find(value=>value===search.get('mode'))??'manage';
  const key=mode==='conditions'?'activity-conditions':mode==='attendance'?'activity-attendance':'activity-registration';
  const base='/activities/'+encodeURIComponent(eventId);
  const legacy=base+(mode==='manage'?'/registration':mode==='signup'?'/signup':mode==='conditions'?'/conditions':'/attendance')+(mode==='conditions'&&search.get('person')?'?'+new URLSearchParams({person:search.get('person')!}):'');
  const manager=caps?.isOwner||caps?.myScopes.includes('roster');
  const attendance=caps?.attendance.canAdd||caps?.attendance.canObserve||caps?.isOwner||caps?.myScopes.includes('attendance');
  const panel=location.state?.rosterPanel===eventId&&location.state.rosterSearch===location.search;
  const close=useBetaReturn(panel?location.state.betaFrom:'/beta'+base);
  if(panel&&viewer.authenticated&&(mode==='manage'||mode==='signup'))return <BetaDialog
    className="beta-roster-sheet" title={mode==='signup'?'新增報名':search.get('preset')==='approve'?'處理退出申請':'管理報名'}
    closeLabel="返回參加人員" onClose={close}>
    <div className="beta-party-page"><section className="beta-activity-roster">
      <ActivityActionContext.Provider value={true}><LegacyLocalGuard>
        <ActivityRegistrationContent viewer={viewer} id={eventId} manage={mode==='manage'} personal={!manager} stayOnComplete onDone={close}/>
      </LegacyLocalGuard></ActivityActionContext.Provider>
    </section></div>
  </BetaDialog>;
  const focused=viewer.authenticated&&search.has('preset')&&!!activityTask(location);
  const finish=mode==='attendance'&&caps&&betaLifecycleMenuActions(caps.lifecycle).some(item=>item.action==='finish');
  const finishQuery=activityViewQuery(search,'overview');
  finishQuery.set('preset','finish');
  const options=modes.filter(value=>value!=='conditions'&&(value!=='attendance'||attendance||mode==='attendance'));
  const labels={manage:manager?uiText('管理報名'):uiText('修改報名'),signup:uiText('新增報名'),attendance:uiText('現場出席'),conditions:uiText('安排確認')};
  return <section className="beta-activity-roster" aria-label={mode==='conditions'?'活動安排':'名冊管理'}>
    {!focused&&<div className="row beta-roster-tools">
      {mode==='conditions'?<Link className="quiet" to={'/beta'+base+'/share?kind=conditions'}
        state={{...betaChildState(location.state),betaShareFrom:location.pathname+location.search+location.hash}}>分享目前安排</Link>:viewer.authenticated?<BetaSegments label="名冊操作" options={options.map(item=>labels[item])} index={options.indexOf(mode)} onSelect={index=>{
        const next=new URLSearchParams(search);next.delete('person');next.delete('preset');next.delete('page');
        if(options[index]==='manage')next.delete('mode');else next.set('mode',options[index]!);
        setSearch(next,{state:betaChildState(location.state),preventScrollReset:true});
      }}/>:<h2>{labels[mode]}</h2>}
      <BetaActions label="其他名冊操作">
        {viewer.authenticated&&<BetaButton variant="quiet" onClick={()=>void client.invalidateQueries({queryKey:['private',viewer.scope,key,eventId]})}><RefreshCw className="icon"/>更新名冊</BetaButton>}
        <Link className="quiet" to={legacy}>{mode==='conditions'?'舊版安排確認':'舊版名冊操作'}</Link>
        {viewer.authenticated&&mode!=='conditions'&&<>
          {manager&&<Link className="quiet" to={'/beta'+base+'/invitations'} state={{betaFrom:location.pathname+location.search}}>補報名邀請</Link>}
          <Link className="quiet" to={'/beta'+base+'/claims'} state={{betaFrom:location.pathname+location.search}}>代報認領</Link>
          {(caps?.isOwner||!!caps?.myScopes.length)&&<Link className="quiet" to={base+'/delegation'}>管理分工（舊版）</Link>}
        </>}
      </BetaActions>
    </div>}
    {mode==='conditions'?<LegacyLocalGuard><ActivityConditionsContent key={viewer.scope+eventId+mode} viewer={viewer} id={eventId} beta/></LegacyLocalGuard>:viewer.authenticated?<ActivityActionContext.Provider value={true}><LegacyLocalGuard>
      {mode==='attendance'?<ActivityAttendanceContent key={viewer.scope+eventId+mode} viewer={viewer} id={eventId} beta finishLink={finish?'/beta'+base+'?'+finishQuery:undefined}/>:
        <ActivityRegistrationContent key={viewer.scope+eventId+mode} viewer={viewer} id={eventId} manage={mode==='manage'} personal={!manager} stayOnComplete/>}
    </LegacyLocalGuard></ActivityActionContext.Provider>:<Link className="quiet" to={betaLoginLink(location.pathname+location.search+location.hash)}>登入管理本人或有權操作的報名</Link>}
  </section>;
}
