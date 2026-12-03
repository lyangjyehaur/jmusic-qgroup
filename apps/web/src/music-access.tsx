import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { Viewer } from '@qgroup/contracts';
import { createWebHttpClient } from './http';
import { loginLink } from './auth';
import { onboardingPath } from './onboarding-path';
import { Failure, Notice, useSession } from './shared';
import { ActionLink } from './action-link';
import { PageHeader } from './kimi-ui';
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
export function MusicAccessBoundary({ children }: { children: ReactNode }) {
  const session = useSession(), location = useLocation(), policy = useQuery(musicAccessQuery(session.data));
  if (!musicProtectedPage(location.pathname)) return children;
  if (session.isPending || policy.isPending || !policy.isFetchedAfterMount) return <Notice>正在確認成分門檻…</Notice>;
  if (session.error || policy.error) return <Failure error={session.error ?? policy.error!} retry={() => { void session.refetch(); void policy.refetch(); }}/>;
  if (!policy.data.enabled || policy.data.ready) return children;
  const returnTo = location.pathname + location.search + location.hash, welcome = onboardingPath(returnTo);
  return <div className="kimi page onboarding-page"><PageHeader title="先填寫成分"/>
    <section className="onboarding-panel" aria-label="成分門檻引導">
      <p>為減少無關人員打擾、維持日音交流與活動秩序，請先填寫成分。</p>
      <p>保存至少一個成分詞條後，才能查看活動、報名及同好資料。</p>
      <ol className="onboarding-steps" aria-label="填寫步驟"><li><span>1</span>登入帳號</li><li><span>2</span>選擇成分詞條</li><li><span>3</span>保存並返回原頁面</li></ol>
      <div className="onboarding-actions"><ActionLink variant="primary" to={session.data.authenticated ? welcome : loginLink(welcome)}>{session.data.authenticated ? '開始填寫成分' : '登入並填寫成分'}</ActionLink>
        {session.data.authenticated && <Link to={'/me/music/recover?' + new URLSearchParams({ from: welcome })}>找回舊成分</Link>}</div>
      <p className="field-hint">QQ 與性別可不填；已有成分可找回並沿用。</p><Link to="/contact">填寫或找回有問題，聯絡管理員</Link>
    </section>
  </div>;
}
