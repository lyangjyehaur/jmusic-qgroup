import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Failure, LoadingNotice, useSession } from './shared';
import { markModuleLoadError } from './module-load-error';

type GuardProps = { children: ReactNode };

/** Keep recovery editors out of the initial bundle. Related new editors remain
 * unmounted until the original guard has loaded and reconciled local records. */
export function LegacyLocalGuard({ children }: GuardProps) {
  const session = useSession(), route = useLocation();
  if (session.isPending) return <LoadingNotice>正在確認帳號…</LoadingNotice>;
  if (session.error) return <Failure error={session.error} retry={() => void session.refetch()} />;
  if (!session.data.authenticated) return children;
  return <LoadGuard key={session.data.scope + ':' + route.pathname}>{children}</LoadGuard>;
}

function LoadGuard({ children }: GuardProps) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ Guard?: ComponentType<GuardProps>; error?: Error }>({});
  useEffect(() => {
    let active = true;
    void import('./legacy-local').then(
      module => { if (active) setResult({ Guard: module.LegacyLocalGuard }); },
      cause => { if (active) setResult({ error: markModuleLoadError(new Error('舊本機紀錄檢查未能載入，請重新載入。',{cause})) }); },
    );
    return () => { active = false; };
  }, [attempt]);
  if (result.error) return <Failure error={result.error} retry={() => { setResult({}); setAttempt(value => value + 1); }} />;
  const Guard = result.Guard;
  return Guard ? <Guard>{children}</Guard> : <LoadingNotice>正在核對舊本機紀錄…</LoadingNotice>;
}
