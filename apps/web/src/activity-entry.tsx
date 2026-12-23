import { Navigate, useLocation } from './router';
import { legacyNavigation } from '../../../packages/domain/src/legacy-navigation';
import { ErrorNotice } from './shared';
import { Layout } from './layout';
import {useQuery} from '@tanstack/react-query';
import {accountSessionQuery} from './page-session';
import {LegacyGroupEntry,isSharedAccountPage} from './legacy-group-entry';
import {LoadingNotice} from './notices';
import { PanelAccessBoundary } from './panel-access';
import { PageLoading } from './page-loading';
import { isBetaPath } from './beta-navigation';
/** Resolve old entry points before mounting any page or fetching its private data. */
export function LegacyEntryLayout(){
  const session=useQuery(accountSessionQuery);
  const route=useLocation(),entry=legacyNavigation(route.pathname,route.search,route.hash);
  if(entry?.kind==='redirect')return <Navigate replace to={entry.to}/>;
  if(entry?.kind==='invalid')return <main className="main"><ErrorNotice>連結不完整或包含衝突的操作，請重新取得連結。</ErrorNotice></main>;
  if(session.isPending)return isBetaPath(route.pathname) ? <PageLoading message="正在確認入口…"/> : <main className="main"><LoadingNotice>正在確認入口…</LoadingNotice></main>;
  if((session.error&&!isBetaPath(route.pathname))||!session.data)return <main className="main"><ErrorNotice>無法確認網站入口，請重新整理。</ErrorNotice></main>;
  if(session.data.navigationMode==='group_isolated'&&!isSharedAccountPage(route.pathname))return <PanelAccessBoundary><LegacyGroupEntry viewer={session.data}/></PanelAccessBoundary>;
  return <PanelAccessBoundary><Layout/></PanelAccessBoundary>;
}
