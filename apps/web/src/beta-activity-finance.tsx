import type { Viewer } from '@qgroup/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { ActivityFinanceContent } from './activity-finance';
import { ActivityActionContext } from './activity-action-context';
import { BetaButton } from './beta-ui';
import { LegacyLocalGuard } from './legacy-local-guard';
import { Link } from './router';
import './beta-finance.css';

export default function BetaActivityFinance({eventId,viewer}:{eventId:string;viewer:Viewer}) {
  const client=useQueryClient();
  return <section className="beta-finance" aria-label="收付款">
    <div className="beta-playlist-header"><h2>收付款</h2><div className="beta-workspace-actions">
      <BetaButton variant="icon" aria-label="更新帳本" title="更新帳本" onClick={()=>void client.invalidateQueries({queryKey:['private',viewer.scope,'finance',eventId]})}><RefreshCw className="icon"/></BetaButton>
      <Link className="quiet" to={'/activities/'+encodeURIComponent(eventId)+'/finance'}>舊版帳本</Link>
    </div></div>
    <ActivityActionContext.Provider value={true}><LegacyLocalGuard><ActivityFinanceContent key={viewer.scope+':'+eventId} viewer={viewer} id={eventId} beta/></LegacyLocalGuard></ActivityActionContext.Provider>
  </section>;
}
