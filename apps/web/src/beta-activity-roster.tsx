import type { Viewer } from '@qgroup/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { ActivityRegistrationContent } from './activity-registration';
import { ActivityAttendanceContent } from './activity-attendance';
import { ActivityConditionsContent } from './activity-conditions';
import { ActivityActionContext } from './activity-action-context';
import { BetaButton, BetaSegments } from './beta-ui';
import { betaChildState, betaLoginLink } from './beta-navigation';
import { LegacyLocalGuard } from './legacy-local-guard';
import { Link, useLocation, useSearchParams } from './router';
import { uiText } from './language';
import './beta-history-roster.css';

const modes=['manage','signup','attendance','conditions'] as const;
export default function BetaActivityRoster({eventId,viewer}:{eventId:string;viewer:Viewer}){
  const [search,setSearch]=useSearchParams(),location=useLocation(),client=useQueryClient();
  const mode=modes.find(value=>value===search.get('mode'))??'manage';
  const key=mode==='conditions'?'activity-conditions':mode==='attendance'?'activity-attendance':'activity-registration';
  const base='/activities/'+encodeURIComponent(eventId);
  const legacy=base+(mode==='manage'?'/registration':mode==='signup'?'/signup':mode==='conditions'?'/conditions':'/attendance')+(mode==='conditions'&&search.get('person')?'?'+new URLSearchParams({person:search.get('person')!}):'');
  return <section className="beta-activity-roster" aria-label="名冊管理">
    <div className="beta-playlist-header"><h2>名冊管理</h2><div className="beta-workspace-actions">
      {viewer.authenticated&&<BetaButton variant="icon" aria-label="更新名冊" title="更新名冊" onClick={()=>void client.invalidateQueries({queryKey:['private',viewer.scope,key,eventId]})}><RefreshCw className="icon"/></BetaButton>}
      <Link className="quiet" to={legacy}>{mode==='conditions'?'舊版安排確認':'舊版名冊操作'}</Link>
    </div></div>
    <BetaSegments label="名冊操作" options={[uiText('管理報名'),uiText('新增本人／同行'),uiText('現場出席'),uiText('安排確認')]} index={modes.indexOf(mode)} onSelect={index=>{
      const next=new URLSearchParams(search);next.delete('person');next.delete('preset');next.delete('page');
      if(modes[index]==='manage')next.delete('mode');else next.set('mode',modes[index]!);
      setSearch(next,{state:betaChildState(location.state),preventScrollReset:true});
    }}/>
    {mode==='conditions'?<LegacyLocalGuard><ActivityConditionsContent key={viewer.scope+eventId+mode} viewer={viewer} id={eventId} beta/></LegacyLocalGuard>:viewer.authenticated?<ActivityActionContext.Provider value={true}><LegacyLocalGuard>
      {mode==='attendance'?<ActivityAttendanceContent key={viewer.scope+eventId+mode} viewer={viewer} id={eventId} beta/>:
        <ActivityRegistrationContent key={viewer.scope+eventId+mode} viewer={viewer} id={eventId} manage={mode==='manage'} stayOnComplete/>}
    </LegacyLocalGuard></ActivityActionContext.Provider>:<Link className="quiet" to={betaLoginLink(location.pathname+location.search+location.hash)}>登入管理本人或有權操作的報名</Link>}
    {viewer.authenticated&&<div className="beta-roster-other-actions"><Link className="quiet" to={base+'/invitations'}>補報名邀請（舊版）</Link><Link className="quiet" to={base+'/claims'}>代報認領（舊版）</Link><Link className="quiet" to={base+'/delegation'}>管理分工（舊版）</Link></div>}
  </section>;
}
