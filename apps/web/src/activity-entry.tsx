import { Navigate, useLocation } from 'react-router-dom';
import { legacyNavigation } from '../../../packages/domain/src/legacy-navigation';
import { ErrorNotice } from './shared';
import { Layout } from './layout';
import { PanelAccessBoundary } from './panel-access';
/** Resolve old entry points before mounting any page or fetching its private data. */
export function LegacyEntryLayout(){
  const route=useLocation(),entry=legacyNavigation(route.pathname,route.search,route.hash);
  if(entry?.kind==='redirect')return <Navigate replace to={entry.to}/>;
  if(entry?.kind==='invalid')return <main className="main"><ErrorNotice>連結不完整或包含衝突的操作，請重新取得連結。</ErrorNotice></main>;
  return <PanelAccessBoundary><Layout/></PanelAccessBoundary>;
}
