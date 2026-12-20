import {pageBinding} from './page-binding';
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from './router';
import { useQuery } from '@tanstack/react-query';
import type { MusicAccess, Viewer } from '@qgroup/contracts';
import type { z } from 'zod';
import { createWebHttpClient } from './http';
import { loginLink } from './auth-session';
import { isBetaPath } from './beta-navigation';
import { onboardingPath } from './onboarding-path';
import { Failure, usePageSessionQuery, useSession } from './shared';
import { ActionLink } from './action-link';
import { PageHeader } from './kimi-ui';
import { PageLoading } from './page-loading';
import './onboarding.css';
const BetaMusicGate = lazy(() => import('./beta-access').then(module => ({ default: module.BetaMusicGate })));

export const musicAccessQuery = (viewer: Viewer | undefined) => ({
  queryKey: ['private', viewer?.scope, 'music-access', viewer?.authenticated ? viewer.musicEpoch : null],
  queryFn: () => (pageBinding(viewer!)?.http??createWebHttpClient({ context: () => ({ scope: viewer!.scope }) })).requestContract('GET /api/v2/music-access', {}),
  enabled: !!viewer, staleTime: 0, refetchOnMount: 'always' as const,
  refetchOnWindowFocus: 'always' as const, refetchInterval: 30000,
});
export function musicProtectedPage(path: string) {
  return path === '/' || /^\/(?:beta\/)?(?:activities|time-polls|people)(?:\/|$)/.test(path)
    || /^\/me\/(?:activities|participation)(?:\/|$)/.test(path);
}
type Approval = { path: string; scope: string; musicEpoch: number | null };
type AccessRead = { path: string; scope?: string; musicEpoch: number | null; pending: boolean; access?: z.infer<typeof MusicAccess>; error: Error | null; retry: () => void };
const CheckedMusicAccess = createContext<Approval | null>(null);
/** Only this small reader remounts per path; retained content keeps its controller. */
function MusicAccessCheck({ path, onRead }: { path: string; onRead: (read: AccessRead) => void }) {
  const sessionQuery=usePageSessionQuery();
  const session=useQuery({...sessionQuery,refetchOnMount:'always'});
  const accessQuery=musicAccessQuery(session.data);
  const legacy=!!session.data&&session.isFetchedAfterMount&&session.data.musicAccess===undefined;
  const fallback=useQuery({...accessQuery,queryKey:[...accessQuery.queryKey,path],enabled:legacy});
  const access=session.data?.musicAccess??fallback.data;
  const pending=session.isPending||!session.isFetchedAfterMount||legacy&&(fallback.isPending||!fallback.isFetchedAfterMount);
  const error=session.error??(legacy?fallback.error:null);
  const retry=useCallback(()=>{void session.refetch();if(legacy)void fallback.refetch();},[session.refetch,fallback.refetch,legacy]);
  useEffect(()=>onRead({path,scope:session.data?.scope,musicEpoch:session.data?.authenticated?session.data.musicEpoch:null,pending,access,error,retry}),[path,session.data,pending,access,error,retry,onRead]);
  return null;
}
export function MusicAccessBoundary({ children, pending = false, retain = false }: { children: ReactNode; pending?: boolean; retain?: boolean }) {
  const session = useSession(), location = useLocation(), checked = useContext(CheckedMusicAccess);
  const [read,setRead]=useState<AccessRead|null>(null);
  const previousApproval = useRef<Approval | null>(null);
  const protectedPage = musicProtectedPage(location.pathname);
  const musicEpoch = session.data?.authenticated ? session.data.musicEpoch : null;
  // A retained page may use another location. Only the identical page and
  // identity can inherit its parent's freshly checked access decision.
  const inherited = !!checked && checked.path === location.pathname && checked.scope === session.data?.scope && checked.musicEpoch === musicEpoch;
  const ownApproval = previousApproval.current;
  const betaApproved = isBetaPath(location.pathname) && !!ownApproval
    && ownApproval.scope === session.data?.scope && ownApproval.musicEpoch === musicEpoch
    && (!session.data?.musicAccess || !session.data.musicAccess.enabled || session.data.musicAccess.ready);
  const previouslyChecked = retain && !!ownApproval && ownApproval.path === location.pathname && ownApproval.scope === session.data?.scope && ownApproval.musicEpoch === musicEpoch;
  const policy=read?.path===location.pathname&&read.scope===session.data?.scope&&read.musicEpoch===musicEpoch?read:undefined;
  // Keep the provider in the tree when opening an unprotected dialog so its
  // already mounted background is not replaced merely by a wrapper change.
  const render = (content: ReactNode, approval: Approval | null = null) => <CheckedMusicAccess.Provider value={approval}>{protectedPage&&!inherited&&<MusicAccessCheck key={location.pathname} path={location.pathname} onRead={setRead}/>}{content}</CheckedMusicAccess.Provider>;
  if (!protectedPage) return render(pending ? <PageLoading/> : children);
  if (session.isPending) return render(<PageLoading message="正在確認成分門檻…"/>);
  if (session.error || !inherited && policy?.error) return render(<div className="kimi page gate-failure"><Failure error={session.error ?? policy!.error!} retry={policy?.retry??(()=>{void session.refetch();})}/></div>);
  if (inherited) { previousApproval.current = checked; return render(pending ? <PageLoading/> : children, checked); }
  if (!policy || policy.pending || !policy.access) {
    // Only an already mounted retained page (or an approved Beta activity
    // navigation under the same identity) remains mounted while revalidating.
    const keepMounted = (previouslyChecked || betaApproved) && (!policy?.access || !policy.access.enabled || policy.access.ready);
    return render(keepMounted && !pending ? children : <PageLoading message="正在確認成分門檻…"/>, keepMounted ? ownApproval : null);
  }
  if (!policy.access.enabled || policy.access.ready) {
    const approval = { path: location.pathname, scope: session.data.scope, musicEpoch };
    previousApproval.current = approval; return render(pending ? <PageLoading/> : children, approval);
  }
  previousApproval.current = null;
  const returnTo = location.pathname + location.search + location.hash, welcome = onboardingPath(returnTo);
  if (isBetaPath(location.pathname)) {
    return render(<Suspense fallback={<PageLoading message="正在載入成分引導…"/>}><BetaMusicGate authenticated={session.data.authenticated} returnTo={returnTo}/></Suspense>);
  }
  return render(<div className="kimi page onboarding-page"><PageHeader title="先填寫成分"/>
    <section className="onboarding-panel" aria-label="成分門檻引導">
      <p>為減少無關人員打擾、維持日音交流與活動秩序，請先填寫成分。</p>
      <p>保存至少一個成分詞條後，才能查看活動、報名及同好資料。</p>
      <ol className="onboarding-steps" aria-label="填寫步驟"><li><span>1</span>登入帳號</li><li><span>2</span>選擇成分詞條</li><li><span>3</span>保存並返回原頁面</li></ol>
      <div className="onboarding-actions"><ActionLink variant="primary" to={session.data.authenticated ? welcome : loginLink(welcome)}>{session.data.authenticated ? '開始填寫成分' : '登入並填寫成分'}</ActionLink>
        {session.data.authenticated && <Link to={'/me/music/recover?' + new URLSearchParams({ from: welcome })}>找回舊成分</Link>}</div>
      <p className="field-hint">QQ 與性別可不填；已有成分可找回並沿用。</p><Link to="/contact">填寫或找回有問題，聯絡管理員</Link>
    </section>
  </div>);
}
