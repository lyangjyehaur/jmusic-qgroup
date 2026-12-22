import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useLocation } from './router';
import { useSession, usePageSessionQuery, ErrorNotice, LoadingNotice } from './shared';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from './kimi-ui';
import { createWebHttpClient } from './http';
import { errorText } from './language';
import { announceAccountChange } from './account-session';
import { betaLoginLink, isBetaPath } from './beta-navigation';
import { PageLoading } from './page-loading';
const PanelRestriction = lazy(() => import('./panel-restriction'));
const BetaPanelRestriction = lazy(() => import('./beta-access').then(module => ({ default: module.BetaPanelRestriction })));

/** Unmount every route and its cached page as soon as access is restricted. */
export function PanelAccessBoundary({ children }: { children: ReactNode }) {
  const sessionQuery = usePageSessionQuery();
  const session = useSession(), client = useQueryClient(), location = useLocation();
  const beta = isBetaPath(location.pathname);
  const returnTo=location.pathname+location.search+location.hash;
  const [denied, setDenied] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => {
    const block = (event: Event) => {
      // Group qualification has its own boundary and administrator recovery.
      if (!(event instanceof CustomEvent) || event.detail?.code !== 'ACCOUNT_BLOCKED') return;
      if (event.detail.scope !== undefined && event.detail.scope !== session.data?.scope) return;
      setDenied(true); void client.invalidateQueries({ queryKey: sessionQuery.queryKey });
    };
    window.addEventListener('qgroup:panel-blocked', block);
    return () => window.removeEventListener('qgroup:panel-blocked', block);
  }, [client,session.data?.scope]);
  useEffect(() => {
    if (session.isSuccess && !session.isFetching && !session.data.blocked) setDenied(false);
  }, [session.data,session.dataUpdatedAt,session.isSuccess,session.isFetching]);
  const blocked = denied || !!session.data?.blocked;
  useEffect(() => { if (blocked) client.removeQueries({ queryKey: ['private'] }); }, [blocked, client]);
  if (session.isPending) return beta ? <PageLoading message="正在確認帳號…"/> : <main className="main"><LoadingNotice>正在確認帳號…</LoadingNotice></main>;
  if (!blocked && session.isError && !session.data) return <main className="main"><ErrorNotice>{errorText(session.error)}</ErrorNotice><Button onClick={() => void session.refetch()}>重新確認狀態</Button></main>;
  if (!blocked) return children;
  async function logout() {
    if (!session.data || busy) return;
    setBusy(true); setError('');
    try {
      await createWebHttpClient({ context: () => ({ scope: session.data!.scope, csrf: session.data!.csrf }) }).requestContract('POST /api/v2/auth/logout', { body: { confirm: true } });
      announceAccountChange(true);
      window.location.replace(beta ? betaLoginLink(returnTo) : '/login');
    } catch (failure) { setError(errorText(failure instanceof Error ? failure : Error('登出失敗，請重試'))); } finally { setBusy(false); }
  }
  const Restriction = beta ? BetaPanelRestriction : PanelRestriction;
  return <Suspense fallback={beta ? <PageLoading message="正在載入帳號狀態…"/> : <main className="main"><LoadingNotice>正在載入帳號狀態…</LoadingNotice></main>}>
    <Restriction busy={busy} checking={session.isFetching} canLogout={!!session.data}
      retry={() => { setError(''); void session.refetch(); }} logout={() => void logout()}
      statusError={session.isError ? errorText(session.error) : ''} logoutError={error} />
  </Suspense>;
}
