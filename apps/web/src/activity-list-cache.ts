import type { QueryClient } from '@tanstack/react-query';

/** All filter/page variants become stale after a confirmed activity change.
 * Retained inactive pages refetch on return; unrelated account data is untouched. */
export function invalidateActivityLists(client: QueryClient, scope: string) {
  void client.invalidateQueries({ queryKey: ['activities'] });
  for (const key of ['kimi-activities', 'my-activities', 'participation', 'my-participation', 'participation-records', 'inbox-todos']) {
    void client.invalidateQueries({ queryKey: ['private', scope, key] });
  }
}
