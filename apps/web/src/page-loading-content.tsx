import { Skeleton } from 'yahha-ui';
import { lazy, Suspense, useContext } from 'react';
import { LoaderCircle } from 'lucide-react';
import { BetaSurface } from './beta-dialog';
import { isBetaPath } from './beta-navigation';
import { parseGroupPagePath } from '@qgroup/domain/group-navigation';
import { useLocation } from './router';
import { uiText } from './language';
import { LoadingNotice } from './notices';
import './page-loading.css';
import './beta-loading.css';
import 'virtual:qgroup-vendor-pages.css';
const BetaLoadingShell = lazy(() => import('./beta-shell').then(module => ({ default: module.BetaShell })));

type Layout = 'list' | 'detail' | 'form';
function loadingLayout(path: string): Layout {
  if (/\/(?:new|edit|arrangements|details|contact|profile)(?:\/|$)/.test(path) || path === '/welcome') return 'form';
  if (/^\/(?:activities|time-polls)\/[^/]+/.test(path)) return 'detail';
  return 'list';
}

/** Placeholder geometry only; loading never mounts a form or exposes cached data. */
export function PageLoading({ message = uiText('正在載入頁面…'), layout }: { message?: string; layout?: Layout }) {
  const location = useLocation(), surface = useContext(BetaSurface), group = parseGroupPagePath(location.pathname);
  const pathname = group?.path ?? location.pathname, beta = isBetaPath(pathname);
  const path = beta ? pathname.slice(5) || '/' : pathname;
  const kind = layout ?? (beta && /^\/(?:interests\/(?:music|anime)|people)\/[^/]+/.test(path) ? 'detail' : loadingLayout(path));
  if (beta) {
    const content = <section className={'beta-loading beta-loading-' + kind} aria-label="頁面載入中">
      <div className="beta-loading-status" role="status"><LoaderCircle aria-hidden="true"/>{message}</div>
      <div role="group" aria-label="頁面內容" aria-busy="true">
        <div className="beta-loading-shapes" aria-hidden="true">
          <span className="beta-loading-shape beta-loading-heading"/>
          <span className="beta-loading-shape beta-loading-toolbar"/>
          <div className="beta-loading-items">{Array.from({length:kind === 'form' ? 6 : 3}, (_, index) =>
            <span key={index} className="beta-loading-shape beta-loading-row"/>)}</div>
        </div>
      </div>
    </section>;
    const shell = <div className="beta-app beta-loading-shell"><main>{content}</main></div>;
    return surface ? content : group ? shell : <Suspense fallback={shell}>
      <BetaLoadingShell legacy={path+(/^\/activities\/[^/]+\/share$/.test(path)?location.search+location.hash:'')} focusPage={kind !== 'list'} accountDisabled>{content}</BetaLoadingShell>
    </Suspense>;
  }
  return <section className={'kimi page page-loading page-loading-' + kind} aria-label="頁面載入中">
    <LoadingNotice className="page-loading-status">{message}</LoadingNotice>
    <div className="page-loading-content" role="group" aria-label="頁面內容" aria-busy="true">
    <div className="page-loading-shapes" aria-hidden="true">
      <Skeleton className="page-loading-heading" variant="rect" width="42%" height={32}/>
      {kind === 'list' && <Skeleton variant="rect" width="100%" height={64}/>}
      <Skeleton variant="rect" width="100%" height={44}/>
      <div className={'page-loading-items' + (kind === 'form' ? ' page-loading-fields' : '')}>
        {Array.from({ length: kind === 'form' ? 6 : 3 }, (_, index) => <Skeleton key={index} variant="rect" width="100%" height={kind === 'form' ? 64 : kind === 'detail' ? 132 : 112}/>)}
      </div>
    </div>
    </div>
  </section>;
}
