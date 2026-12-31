import { expect, test } from 'vitest';
import { betaOperationDestination, describeBetaTodo } from './beta-operation-navigation';
import { betaActivityLegacyDestination } from './beta-notification-navigation';
import type { InboxTodo } from './inbox-todo';

const destinations: Record<InboxTodo['kind'], readonly [string, boolean]> = {
  planDates: ['/beta/activities/e%2Ff', false],
  planTimes: ['/beta/activities/e%2Ff', false],
  conditions: ['/beta/activities/e%2Ff?view=roster&mode=conditions', false],
  withdrawal: ['/beta/activities/e%2Ff?view=roster', false],
  settlement: ['/beta/activities/e%2Ff?view=settlement&edit=1', false],
  reports: ['/beta/activities/e%2Ff?view=finance', false],
  payment: ['/beta/activities/e%2Ff?view=settlement', false],
  refund: ['/beta/activities/e%2Ff?view=settlement', false],
  reconcile: ['/beta/activities/e%2Ff?view=finance', false],
  claims: ['/beta/activities/e%2Ff/claims', false],
  formation: ['/beta/activities/e%2Ff?preset=formation', false],
  finish: ['/beta/activities/e%2Ff?preset=finish', false],
};

test.each(Object.entries(destinations))('home and inbox keep the destination and version for %s', (kind, [to, legacy]) => {
  const todo = { eventId: 'e/f', title: '同一場活動', kind: kind as InboxTodo['kind'] };
  expect(describeBetaTodo(todo)).toMatchObject({ to, legacy });
  expect(todo).toEqual({ eventId: 'e/f', title: '同一場活動', kind });
});

test('the shared link keeps the authoritative count, amount and label', () => {
  expect(describeBetaTodo({ eventId: 'e', title: '活動', kind: 'payment', count: 2, amountCents: 1234 })).toEqual({
    to: '/beta/activities/e?view=settlement', legacy: false, label: '2 筆我的款項待補 · ¥12.34',
  });
});

test.each([
  ['/activities/e/registration?person=p%2F2&preset=withdraw&page=2#participants', '/beta/activities/e?person=p%2F2&preset=withdraw&page=2&view=roster#participants'],
  ['/activities/e/settlement/edit?version=3#review', '/beta/activities/e?version=3&view=settlement&edit=1#review'],
  ['/activities/e/finance?preset=report#finance-operation', '/beta/activities/e?preset=report&view=finance#finance-operation'],
])('a normal saved operation keeps its exact target and can switch back to %s', (to, expected) => {
  const destination = betaOperationDestination({ to });
  expect(destination).toBe(expected);
  const url = new URL(destination, 'https://local.invalid');
  expect(betaActivityLegacyDestination(url.pathname, url.search, url.hash)).toBe(to);
});

test('a saved operation keeps its explicit group instead of acquiring the current group', () => {
  const group = '/g/g_' + 'a'.repeat(32);
  expect(betaOperationDestination({ to: group + '/activities/e/conditions?person=p%2F2&page=2#previous' }))
    .toBe(group + '/beta/activities/e?person=p%2F2&page=2&view=roster&mode=conditions#previous');
});

test.each([
  '/activities/e/registration?person=p&requestKey=original#participants',
  '/activities/e/settlement/edit?requestKey=original',
  '/me/legacy-operation-results/original?requestKey=original',
])('a recovery-only record retains the original reader %s', to => {
  expect(betaOperationDestination({ to, recoveryOnly: true })).toBe(to);
});

test.each([
  '/activities/e/lifecycle?preset=finish&next=settlement',
  '/activities/e/delegation?token=original',
  '/activities/e/conditions/callback?token=original',
  '/me/local-history',
  'https://example.com/activities/e/finance',
])('unreviewed operations and callbacks retain their reader %s', to => {
  expect(betaOperationDestination({ to })).toBe(to);
});
