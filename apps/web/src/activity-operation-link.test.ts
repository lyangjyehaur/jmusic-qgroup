import { describe, expect, it } from 'vitest';
import { activityOperationReturn } from './activity-operation-link';

describe('activity operation return boundary', () => {
  const base = '/activities/one', scope = 'member-a', musicEpoch = 4;
  const saved = { base, scope, musicEpoch, path: base + '?view=manage&invite=retained#navigation' };
  it('retains the complete local source', () => {
    expect(activityOperationReturn(saved, base, scope, musicEpoch)).toBe(saved.path);
  });
  it.each([undefined, null, '', {}, { ...saved, path: 1 }, { ...saved, path: 'https://example.com' },
    { ...saved, path: '//example.com' }, { ...saved, path: '/activities/one/../two' },
    { ...saved, path: '/activities/one/registration' }, { ...saved, path: '/activities/one-other' },
    { ...saved, base: '/activities/two' }, { ...saved, scope: 'member-b' }, { ...saved, musicEpoch: 5 },
  ])('rejects malformed, external, other activity or stale identity state %j', value => {
    expect(activityOperationReturn(value, base, scope, musicEpoch)).toBeNull();
  });
});
