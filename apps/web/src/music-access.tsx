import { createContext, useContext, useRef, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { Viewer } from '@qgroup/contracts';
import { createWebHttpClient } from './http';
import { loginLink } from './auth';
import { onboardingPath } from './onboarding-path';
import { Failure, useSession } from './shared';
import { ActionLink } from './action-link';
import { PageHeader } from './kimi-ui';
import { PageLoading } from './page-loading';
import './onboarding.css';

export const musicAccessQuery = (viewer: Viewer | undefined) => ({
  queryKey: ['private', viewer?.scope, 'music-access', viewer?.authenticated ? viewer.musicEpoch : null],
  queryFn: () => createWebHttpClient({ context: () => ({ scope: viewer!.scope }) }).requestContract('GET /api/v2/music-access', {}),
  enabled: !!viewer, staleTime: 0, refetchOnMount: 'always' as const,
  refetchOnWindowFocus: 'always' as const, refetchInterval: 30000,
});
export function musicProtectedPage(path: string) {
  return path === '/' || /^\/(?:activities|time-polls|people)(?:\/|$)/.test(path)
    || /^\/me\/(?:activities|participation)(?:\/|$)/.test(path);
}
type Approval = { path: string; scope: string; musicEpoch: number | null };
const CheckedMusicAccess = createContext<Approval | null>(null);
export function MusicAccessBoundary({ children, pending = false, retainedPath, retain = false }: { children: ReactNode; pending?: boolean; retainedPath?: string; retain?: boolean }) {
  const session = useSession(), location = useLocation(), checked = useContext(CheckedMusicAccess);
  const previousApproval = useRef<Approval | null>(null);
  const protectedPage = musicProtectedPage(location.pathname);
  const musicEpoch = session.data?.authenticated ? session.data.musicEpoch : null;
  // A retained page may use another location. Only the identical page and
  // identity can inherit its parent's freshly checked access decision.
  const inherited = !!checked && checked.path === location.pathname && checked.scope === session.data?.scope && checked.musicEpoch === musicEpoch;
  const ownApproval = previousApproval.current;
  const previouslyChecked = retain && !!ownApproval && ownApproval.path === location.pathname && ownApproval.scope === session.data?.scope && ownApproval.musicEpoch === musicEpoch;
  const accessQuery = musicAccessQuery(session.data);
  const policy = useQuery({ ...accessQuery, queryKey: [...accessQuery.queryKey, protectedPage ? location.pathname : retainedPath ?? location.pathname], enabled: !!session.data && protectedPage && !inherited });
  // Keep the provider in the tree when opening an unprotected dialog so its
  // already mounted background is not replaced merely by a wrapper change.
  const render = (content: ReactNode, approval: Approval | null = null) => <CheckedMusicAccess.Provider value={approval}>{content}</CheckedMusicAccess.Provider>;
  if (!protectedPage) return render(pending ? <PageLoading/> : children);
  if (session.isPending) return render(<PageLoading message="正在確認成分門檻…"/>);
  if (session.error || !inherited && policy.error) return render(<div className="kimi page gate-failure"><Failure error={session.error ?? policy.error!} retry={() => { void session.refetch(); void policy.refetch(); }}/></div>);
  if (inherited) { previousApproval.current = checked; return render(pending ? <PageLoading/> : children, checked); }
  if (policy.isPending || !policy.isFetchedAfterMount || !policy.data) {
    // Only an already mounted retained page can remain during its refresh.
    // A new page, scope or epoch has no approval and waits for a fresh read.
    const keepMounted = previouslyChecked && (!policy.data || !policy.data.enabled || policy.data.ready);
    return render(keepMounted && !pending ? children : <PageLoading message="正在確認成分門檻…"/>, keepMounted ? ownApproval : null);
  }
  if (!policy.data.enabled || policy.data.ready) {
    const approval = { path: location.pathname, scope: session.data.scope, musicEpoch };
    previousApproval.current = approval; return render(pending ? <PageLoading/> : children, approval);
  }
  previousApproval.current = null;
  const returnTo = location.pathname + location.search + location.hash, welcome = onboardingPath(returnTo);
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
