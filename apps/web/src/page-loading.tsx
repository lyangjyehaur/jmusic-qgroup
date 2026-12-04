import { Skeleton } from 'yahha-ui';
import { useLocation } from 'react-router-dom';
import { uiText } from './language';
import './page-loading.css';

type Layout = 'list' | 'detail' | 'form';
function loadingLayout(path: string): Layout {
  if (/\/(?:new|edit|arrangements|details|contact|profile)(?:\/|$)/.test(path) || path === '/welcome') return 'form';
  if (/^\/(?:activities|time-polls)\/[^/]+/.test(path)) return 'detail';
  return 'list';
}

/** Placeholder geometry only; loading never mounts a form or exposes cached data. */
export function PageLoading({ message = uiText('正在載入頁面…'), layout }: { message?: string; layout?: Layout }) {
  const location = useLocation(), kind = layout ?? loadingLayout(location.pathname);
  return <section className={'kimi page page-loading page-loading-' + kind} aria-busy="true" aria-label="頁面載入中">
    <p className="page-loading-status" role="status">{message}</p>
    <div className="page-loading-shapes" aria-hidden="true">
      <Skeleton className="page-loading-heading" variant="rect" width="42%" height={32}/>
      {kind === 'list' && <Skeleton variant="rect" width="100%" height={64}/>}
      <Skeleton variant="rect" width="100%" height={44}/>
      <div className={'page-loading-items' + (kind === 'form' ? ' page-loading-fields' : '')}>
        {Array.from({ length: kind === 'form' ? 6 : 3 }, (_, index) => <Skeleton key={index} variant="rect" width="100%" height={kind === 'form' ? 64 : kind === 'detail' ? 132 : 112}/>)}
      </div>
    </div>
  </section>;
}
