import { useParticipantView } from './activity-action-context';
import { activityViewQuery } from './beta-activity-navigation';
import { betaLifecycleMenuActions } from './beta-activity-lifecycle';
import { BetaDialog } from './beta-dialog';
import { useRegistrationReturn } from './beta-companion-return';
import { BetaActions } from './beta-compatible-workspace';
import type { ActivityView, Viewer } from '@qgroup/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { ActivityRegistrationContent } from './activity-registration';
import { ActivityAttendanceContent } from './activity-attendance';
import { ActivityConditionsContent } from './activity-conditions';
import { ActivityActionContext } from './activity-action-context';
import { BetaButton } from './beta-ui';
import { betaChildState, betaLoginLink } from './beta-navigation';
import { LegacyLocalGuard } from './legacy-local-guard';
import { Link, useLocation, useSearchParams } from './router';
import { betaRosterIntent } from './beta-roster-navigation';
import './beta-history-roster.css';

export default function BetaActivityRoster({eventId,viewer,capabilities:caps}:{eventId:string;viewer:Viewer;capabilities?:ActivityView['capabilities']}){
  const [search]=useSearchParams(),location=useLocation(),client=useQueryClient();
  const participant=useParticipantView();
  const mode=betaRosterIntent(search),preset=search.get('preset');
  const base='/activities/'+encodeURIComponent(eventId);
  const close=useRegistrationReturn(eventId);
  const login=<Link className="btn" to={betaLoginLink(location.pathname+location.search+location.hash)}>登入後繼續</Link>;
  if(mode==='manage'||mode==='signup'){
    const title=mode==='signup'?(preset==='tentative'?'我的報名':preset==='party'&&location.state?.rosterPanel!==eventId?'新增同行':'新增報名'):
      preset==='approve'||preset==='reject'?'處理退出申請':preset==='withdraw'?'退出報名':'管理報名';
    return <BetaDialog className="beta-roster-sheet" title={title} closeLabel="返回參加人員" onClose={close}>
      <div className="beta-party-page"><section className="beta-activity-roster">
        {viewer.authenticated?<ActivityActionContext.Provider value={true}><LegacyLocalGuard>
          <ActivityRegistrationContent viewer={viewer} id={eventId} manage={mode==='manage'} stayOnComplete onDone={close}/>
        </LegacyLocalGuard></ActivityActionContext.Provider>:login}
      </section></div>
    </BetaDialog>;
  }
  if(mode!=='conditions'&&mode!=='attendance')return null;
  const conditions=mode==='conditions';
  if(!conditions&&participant)return <p role="status">核對出席請先在頭像選單開啟管理模式。</p>;
  const legacy=base+'/conditions'+(search.get('person')?'?'+new URLSearchParams({person:search.get('person')!}):'');
  const finish=caps&&betaLifecycleMenuActions(caps.lifecycle).some(item=>item.action==='finish');
  const finishQuery=activityViewQuery(search,'overview');
  finishQuery.set('preset','finish');
  return <section className="beta-activity-roster" aria-label={conditions?'活動安排':'核對出席'}>
    {conditions&&!(viewer.authenticated&&search.has('preset'))&&<div className="row beta-roster-tools">
      <Link className="quiet" to={'/beta'+base+'/share?kind=conditions'}
        state={{...betaChildState(location.state),betaShareFrom:location.pathname+location.search+location.hash}}>分享目前安排</Link>
      <BetaActions label="其他名冊操作">
        {viewer.authenticated&&<BetaButton variant="quiet" onClick={()=>void client.invalidateQueries({queryKey:['private',viewer.scope,'activity-conditions',eventId]})}><RefreshCw className="icon"/>更新名冊</BetaButton>}
        <Link className="quiet" to={legacy}>舊版安排確認</Link>
      </BetaActions>
    </div>}
    {conditions?<LegacyLocalGuard><ActivityConditionsContent key={viewer.scope+eventId+mode} viewer={viewer} id={eventId} beta/></LegacyLocalGuard>:viewer.authenticated?<ActivityActionContext.Provider value={true}><LegacyLocalGuard>
      <ActivityAttendanceContent key={viewer.scope+eventId+mode} viewer={viewer} id={eventId} beta finishLink={finish?'/beta'+base+'?'+finishQuery:undefined}/>
    </LegacyLocalGuard></ActivityActionContext.Provider>:login}
  </section>;
}
