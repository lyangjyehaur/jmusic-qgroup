import { queryOptions } from '@tanstack/react-query';
import { createWebHttpClient } from './http';

// Public catalog reads share a cache; mutations still explicitly invalidate it.
export const musicCatalogQuery = queryOptions({
  queryKey: ['music-catalog'],
  queryFn: ({ signal }) => createWebHttpClient().requestContract('GET /api/v2/music/catalog', { signal }),
  staleTime: 120000,
});
