import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { z } from 'zod';
import type { ActivitiesQuery, ActivityView, ListedActivity, Viewer } from '@qgroup/contracts';
import { scopedHttp } from './http';

export const past = (e:ActivityView) => e.archived || e.estimatedOver || ['ended','cancelled'].includes(e.phase);
export const attending = (e:z.infer<typeof ListedActivity>)=>!past(e)&&e.phase!=='draft'&&!!e.myRegistration;

export function useBetaActivityFeed(viewer:Viewer,tab:number,q:string,status:z.infer<typeof ActivitiesQuery>['status']){
  const personal=tab===1||tab===2;
  const list=useInfiniteQuery({
    queryKey:['private',viewer.scope,'kimi-activities','beta',tab,q,status],
    initialPageParam:1,refetchInterval:60000,enabled:!personal||viewer.authenticated,
    queryFn:async({pageParam:page,signal})=>{
      const http=scopedHttp(viewer);
      if(personal) return http.requestContract('GET /api/v2/me/activities',{query:{page,q,status},signal});
      return http.requestContract('GET /api/v2/activities',{query:{page,q,status,period:tab===3?'history':'upcoming'},signal});
    },
    getNextPageParam:last=>last.hasMore?last.page+1:undefined,
  });
  // Personal pages also include hosted activities, drafts and old events.
  // Filter the full result, not just the first page of twenty.
  useEffect(()=>{
    if(personal&&list.hasNextPage&&!list.isFetching&&!list.isError)void list.fetchNextPage();
  },[personal,list.hasNextPage,list.isFetching,list.isError,list.fetchNextPage]);
  return list;
}
