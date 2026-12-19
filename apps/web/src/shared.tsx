import { type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from './beta-compatible-button';

import { createWebHttpClient } from './http';
import { errorText } from './language';
import { PageHeader, type PageHeaderProps } from './page-header';
import { onboardingPath } from './onboarding-path';
import { ErrorNotice } from './notices';
import { isModuleLoadError } from './module-load-error';
export { InfoNotice, EmptyNotice, WarningNotice, ErrorNotice, LoadingNotice } from './notices';
export { EmbeddedPageContext } from './page-context';
export const sessionQuery = { queryKey: ['session'], queryFn: () => createWebHttpClient().requestContract('GET /api/v2/session', {}), staleTime: 60000, refetchOnWindowFocus: 'always' as const, refetchOnReconnect: 'always' as const, refetchInterval: false as const };
export const useSession = () => useQuery(sessionQuery);
export function Failure({ error, retry }: { error: Error; retry: () => void }) {
  const needsMusic = 'code' in error && error.code === 'MUSIC_ACCESS_REQUIRED';
  const returnTo = typeof window === 'undefined' ? '/activities' : window.location.pathname + window.location.search + window.location.hash;
  return <ErrorNotice className="failure" actions={<>{needsMusic && <a className="button button-primary" href={onboardingPath(returnTo)}>填寫成分</a>}{isModuleLoadError(error)?<a className="button button-secondary" href={returnTo} onClick={event=>{
    if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();window.location.reload();
  }}>重新載入</a>:<Button variant="secondary" onClick={retry}>重新讀取</Button>}</>}>{errorText(error)}</ErrorNotice>;
}
export function PageIntro({ children, description, ...props }: PageHeaderProps & { children?: ReactNode }) {
  return <PageHeader {...props} description={description ?? children}/>;
}
