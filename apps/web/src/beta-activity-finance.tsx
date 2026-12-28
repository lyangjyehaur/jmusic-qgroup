import type { Viewer } from '@qgroup/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from './router';
import { FeeHeader } from './beta-activity-fees';
import { ActivityFinanceContent } from './activity-finance';
import { ActivityActionContext } from './activity-action-context';
import { LegacyLocalGuard } from './legacy-local-guard';
import './beta-finance.css';

export default function BetaActivityFinance({eventId,viewer}:{eventId:string;viewer:Viewer}) {
  const client=useQueryClient(),[params]=useSearchParams();
  return <section className="beta-finance" aria-label="收付款">
    {params.get('preset')!=='report'&&<FeeHeader id={eventId} refresh={()=>void client.invalidateQueries({queryKey:['private',viewer.scope,'finance',eventId]})}/>}
    <ActivityActionContext.Provider value={true}><LegacyLocalGuard><ActivityFinanceContent key={viewer.scope+':'+eventId} viewer={viewer} id={eventId} beta/></LegacyLocalGuard></ActivityActionContext.Provider>
  </section>;
}
