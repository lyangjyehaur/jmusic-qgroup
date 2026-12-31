import {useLayoutEffect} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {useLocation} from './router';
import {useSession} from './shared';
import type {betaMenu} from './beta-navigation';

// Remember each list in this tab only. Do not replay action presets,
// explicit event links, fragments, or history state from a different account.
type Destination={scope:string;routes:Map<string,string>;interest?:string};
const tabs=new WeakMap<object,Destination>();
const filters=new Set(['tab','q','status','section','rank','sort','take','year','kind','category','offset','minLink','circle','scope','at']);

export function useBetaDestinations(menu:typeof betaMenu){
  const {pathname,search}=useLocation();
  const session=useSession();
  const client=useQueryClient();
  const viewer=session.data;
  const scope=viewer&&session.isSuccess?JSON.stringify([viewer.scope,viewer.authenticated?viewer.musicEpoch:null,window.location.pathname.split('/beta/')[0]]):'';
  const saved=tabs.get(client);
  const previous=scope&&saved?.scope===scope?saved:undefined;
  const category=menu.categories.find(c=>c.to===pathname);
  useLayoutEffect(()=>{
    if(!scope){tabs.delete(client);return;}
    const current=tabs.get(client);
    const state:Destination=current?.scope===scope?current:{scope,routes:new Map()};
    if(category)state.interest=category.to;
    if(category||menu.primary.some(item=>item.to===pathname)){
      const params=new URLSearchParams(search);
      if(!params.has('event')&&pathname!=='/beta/me'){
        for(const name of Array.from(params.keys()))if(!filters.has(name))params.delete(name);
        state.routes.set(pathname,pathname+(params.size?'?'+params:''));
      }
    }
    tabs.set(client,state);
  },[client,scope,pathname,search,category,menu]);
  return (path:string,interest=false)=>{
    const target=interest?(category?.to??menu.categories.find(c=>c.to===previous?.interest)?.to??path):path;
    return target===pathname?target:previous?.routes.get(target)??target;
  };
}
