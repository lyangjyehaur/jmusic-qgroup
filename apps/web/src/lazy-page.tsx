import {createElement,lazy,Suspense,type ComponentType,type ComponentProps} from 'react';
import {PageLoading} from './page-loading';
import {memoizePageLoad} from './page-preload';
import {withRecoverablePageStyles} from './page-styles';

/** A page loads inside its existing layout, guard and workspace. Provider
 * state and navigation stay mounted while the page bundle is downloading. */
// ComponentType's parameter is only a generic constraint; the returned page
// keeps each imported component's exact required and optional props.
export function lazyPage<PageType extends ComponentType<any>>(load:()=>Promise<{default:PageType}>,options:{workspaceStyles?:boolean}={}){
  const preload=memoizePageLoad(options.workspaceStyles===false?load:withRecoverablePageStyles(async()=>{const [,,page]=await Promise.all([import('./kimi/generated/workspace.css'),import('virtual:qgroup-vendor-pages.css'),load()]);return page;}));
  const Page=lazy(preload);
  function LoadingPage(props:ComponentProps<PageType>){
    return <Suspense fallback={<PageLoading/>}>{createElement(Page,props)}</Suspense>;
  }
  return Object.assign(LoadingPage,{preload});
}
