import {forwardRef,useCallback} from 'react';
import * as router from 'react-router-dom';
import {parseGroupPagePath,groupPagePath,isSharedAccountPage} from '@qgroup/domain/group-navigation';
import {useGroupPage} from './group-page-context';
export * from 'react-router-dom';

/** Pages keep their existing local paths. The router owns canonical URLs. */
export function groupPageTo(groupId:string,to:router.To,currentPath='/'):router.To {
 const path=typeof to==='string'?to:to.pathname;
 if(path?.startsWith('/g/')){if(!parseGroupPagePath(path.split(/[?#]/)[0]!))throw Error('不完整的群連結');return to;}
 if(path?.startsWith('/')&&isSharedAccountPage(path.split(/[?#]/)[0]!)){
  if(typeof to==='string'&&path.startsWith('/login?')){const url=new URL(path,'https://navigation.invalid'),back=url.searchParams.get('returnTo');if(back?.startsWith('/')&&!back.startsWith('/g/')&&!isSharedAccountPage(back.split(/[?#]/)[0]!))url.searchParams.set('returnTo',groupPagePath(groupId,back));return url.pathname+url.search+url.hash;}
  return to;
 }
 if(path?.startsWith('/'))return typeof to==='string'?groupPagePath(groupId,to):{...to,pathname:groupPagePath(groupId,path)};
 if(typeof to==='string'&&(to.startsWith('?')||to.startsWith('#')))return groupPagePath(groupId,currentPath)+to;
 if(typeof to!=='string'&&!to.pathname)return {...to,pathname:groupPagePath(groupId,currentPath)};
 return to;
}
export function useLocation(){
 const location=router.useLocation(),page=useGroupPage(),parsed=parseGroupPagePath(location.pathname);
 if(!page||!parsed)return location;
 if(parsed.groupId!==page.client.id)throw Error('頁面的群範圍已變更');
 return {...location,pathname:parsed.path};
}
function usePageTo(to:router.To){const page=useGroupPage(),location=useLocation();return page?groupPageTo(page.client.id,to,location.pathname):to;}
export const Link=forwardRef<HTMLAnchorElement,router.LinkProps>((props,ref)=><router.Link {...props} to={usePageTo(props.to)} ref={ref}/>);
export const NavLink=forwardRef<HTMLAnchorElement,router.NavLinkProps>((props,ref)=><router.NavLink {...props} to={usePageTo(props.to)} ref={ref}/>);
export function Navigate(props:router.NavigateProps){return <router.Navigate {...props} to={usePageTo(props.to)}/>;}
export function useNavigate():router.NavigateFunction {
 const navigate=router.useNavigate(),page=useGroupPage(),location=useLocation();
 return useCallback(((to:router.To|number,options?:router.NavigateOptions)=>typeof to==='number'?navigate(to):navigate(page?groupPageTo(page.client.id,to,location.pathname):to,options)) as router.NavigateFunction,[navigate,page,location.pathname]);
}
export function useHref(to:router.To,options?:{relative?:router.RelativeRoutingType}){return router.useHref(usePageTo(to),options);}
export function useSearchParams(defaultInit?:router.URLSearchParamsInit):[URLSearchParams,router.SetURLSearchParams]{
 const [params]=router.useSearchParams(defaultInit),navigate=useNavigate();
 const set=useCallback<router.SetURLSearchParams>((next,options)=>{const value=typeof next==='function'?next(params):next;return navigate({search:'?'+router.createSearchParams(value).toString()},options);},[navigate,params]);
 return [params,set];
}
