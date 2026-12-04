import { expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { invalidateActivityLists } from './activity-list-cache';

it('invalidates all activity list variants after a confirmed change without touching another account or editor', () => {
  const client = new QueryClient();
  const affected = [
    ['activities', 1], ['private', 'alice', 'kimi-activities', false, { page: 2 }],
    ['private', 'alice', 'kimi-activities', true, { status: 'open' }],
    ...['my-activities', 'participation', 'my-participation', 'participation-records', 'inbox-todos'].map(key => ['private', 'alice', key, 1]),
  ];
  const untouched = [['private', 'bob', 'kimi-activities', false, {}], ['private', 'alice', 'activity-registration', 'event']];
  for (const key of [...affected, ...untouched]) client.setQueryData(key, { saved: true });
  invalidateActivityLists(client, 'alice');
  for (const key of affected) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  for (const key of untouched) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  client.clear();
});
