import { z } from 'zod';

export const SearchQuery = z.object({
  q: z.string().trim().min(1).max(100),
  group: z.enum(['all', 'activities', 'music', 'people']).default('all'),
  page: z.coerce.number().int().min(1).max(10000).default(1),
}).strict().refine(value => value.group !== 'all' || value.page === 1, '全部結果只提供第一頁；請選擇分類繼續查看');
