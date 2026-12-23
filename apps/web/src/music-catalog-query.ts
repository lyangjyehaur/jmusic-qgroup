import { queryOptions } from '@tanstack/react-query';
import { createWebHttpClient } from './http';
import {usePageHttp} from './group-page-context';

// Public catalog reads share a cache; mutations still explicitly invalidate it.
export const musicCatalogQuery = queryOptions({
  queryKey: ['music-catalog'],
  queryFn: ({ signal }) => createWebHttpClient().requestContract('GET /api/v2/music/catalog', { signal }),
  staleTime: 120000,
});
export function useMusicCatalogQuery(excludeRemoved=false){const http=usePageHttp();return {...musicCatalogQuery,queryKey:excludeRemoved?['music-catalog','exclude-removed']:musicCatalogQuery.queryKey,...excludeRemoved?{refetchOnMount:'always' as const,refetchInterval:60000}:{},queryFn:({signal}:{signal:AbortSignal})=>http.requestContract('GET /api/v2/music/catalog',{signal,...excludeRemoved?{query:{excludeRemoved:'1' as const}}:{}})};}
