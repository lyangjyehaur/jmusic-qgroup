import type { Viewer } from '@qgroup/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { ActivityHistoryContent } from './activity-history';
import { BetaButton } from './beta-ui';
import { Link } from './router';
import './beta-history-roster.css';

export default function BetaActivityHistory({eventId,viewer}:{eventId:string;viewer:Viewer}){
  const client=useQueryClient();
  return <section className="beta-activity-history" aria-label="活動歷史">
    <div className="beta-playlist-header"><h2>活動歷史</h2><div className="beta-workspace-actions">
      <BetaButton variant="icon" aria-label="更新活動歷史" title="更新活動歷史" onClick={()=>void client.invalidateQueries({queryKey:['private',viewer.scope,'activity-history',eventId]})}><RefreshCw className="icon"/></BetaButton>
      <Link className="quiet circle" title="舊版歷史" aria-label="舊版歷史" to={'/activities/'+encodeURIComponent(eventId)+'/history'}><ArrowUpRight className="icon" aria-hidden/></Link>
    </div></div>
    <ActivityHistoryContent id={eventId} viewer={viewer} beta/>
  </section>;
}
