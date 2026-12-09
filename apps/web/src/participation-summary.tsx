import { Link } from './router';
import { useContext } from 'react';
import { InactivePageContext } from './inactive-page';
import { useQuery } from '@tanstack/react-query';
import { scopedHttp } from './http';
import { Failure, LoadingNotice } from './shared';
import { OverviewStats } from './overview-stats';
import { uiText } from './language';
import type { Viewer } from '@qgroup/contracts';

export function ParticipationSummary({ viewer }: { viewer: Viewer }) {
  const inactive = useContext(InactivePageContext);
  const query = useQuery({ queryKey: ['private', viewer.scope, 'my-participation', { period: 'all', category: 'all', page: 1 }], enabled: !inactive, staleTime: 60000, refetchInterval: inactive ? false : 60000,
    queryFn: ({ signal }) => scopedHttp(viewer).requestContract('GET /api/v2/me/participation', { signal }) });
  return <section className="participation-me-summary" aria-label="我的參與統計"><div className="section-title-row"><h2>參與統計</h2><Link className="text-link" to="/me/participation">參加紀錄</Link></div>{query.isPending ? <LoadingNotice>正在讀取參加次數…</LoadingNotice> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : <OverviewStats label="我的參加次數" items={[{ label: uiText('累計參加'), value: query.data.count }]} />}</section>;
}
