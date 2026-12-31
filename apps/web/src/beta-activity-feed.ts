import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { z } from 'zod';
import type { ActivitiesQuery, ActivityView, ListedActivity, Viewer } from '@qgroup/contracts';
import { ApiError } from './api-errors';
import { scopedHttp } from './http';

export const past = (e:ActivityView) => e.archived || e.estimatedOver || ['ended','cancelled'].includes(e.phase);
export const attending = (e:z.infer<typeof ListedActivity>)=>!past(e)&&e.phase!=='draft'&&!!e.myRegistration;

export function useBetaActivityFeed(viewer:Viewer,tab:number,q:string,status:z.infer<typeof ActivitiesQuery>['status'],homeLimit?:number,enabled=true,projection:'list'|'cards'='list'){
  const personal=tab===1||tab===2;
  const home=homeLimit!==undefined;
  const list=useInfiniteQuery({
    queryKey:['private',viewer.scope,'kimi-activities','beta',home?'home':tab,q,status,projection],
    initialPageParam:1,refetchInterval:60000,enabled:enabled&&(!personal||viewer.authenticated),
    queryFn:async({pageParam:page,signal})=>{
      const http=scopedHttp(viewer);
      if(home){
        try{
          return await http.requestContract('GET /api/v2/me/activities',{query:{page,q,status,view:'home'},signal});
        }catch(error){
          // An older server rejects unknown query keys before reading the list.
          if(!(error instanceof ApiError)||![400,422].includes(error.status))throw error;
        }
      }
      if(projection==='cards'&&viewer.authenticated){
        try{
          return personal?await http.requestContract('GET /api/v2/me/activities',{query:{page,q,status,cards:'1'},signal}):
            await http.requestContract('GET /api/v2/activities',{query:{page,q,status,period:tab===3?'history':'upcoming',cards:'1'},signal});
        }catch(error){
          if(!(error instanceof ApiError)||![400,422].includes(error.status))throw error;
        }
      }
      if(personal) return http.requestContract('GET /api/v2/me/activities',{query:{page,q,status},signal});
      return http.requestContract('GET /api/v2/activities',{query:{page,q,status,period:tab===3?'history':'upcoming'},signal});
    },
    getNextPageParam:last=>last.hasMore?last.page+1:undefined,
  });
  // Personal pages also include hosted activities, drafts and old events.
  // Filter the full result, not just the first page of twenty.
  const pages=list.data?.pages;
  const loadMore=homeLimit===undefined||!pages?.[0]?.agenda||
    pages.reduce((n,page)=>n+page.events.length,0)<homeLimit;
  useEffect(()=>{
    if(enabled&&loadMore&&personal&&list.hasNextPage&&!list.isFetching&&!list.isError)void list.fetchNextPage();
  },[enabled,loadMore,personal,list.hasNextPage,list.isFetching,list.isError,list.fetchNextPage]);
  return list;
}
