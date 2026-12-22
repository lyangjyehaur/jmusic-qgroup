import { lazy, Suspense } from 'react';
import { uiText } from './language';
import { LoadingNotice } from './notices';

const LoadingPage = lazy(() => import('./page-loading-content').then(module => ({ default: module.PageLoading })));

/** Loading styles download only when a route or access check needs them. */
export function PageLoading({ message = uiText('正在載入頁面…'), layout }: { message?: string; layout?: 'list' | 'detail' | 'form' }) {
  return <Suspense fallback={<LoadingNotice>{message}</LoadingNotice>}><LoadingPage message={message} layout={layout}/></Suspense>;
}
