import { describe, expect, it } from 'vitest';
import { groupPagePath, groupAPIPath, parseGroupPagePath, chooseGroupPage } from './group-navigation';
const a = 'g_' + 'a'.repeat(32), b = 'g_' + 'b'.repeat(32);
describe('canonical group paths', () => {
  it('uses the explicit group for page and API URLs', () => {
    expect(groupPagePath(a, '/activities/event-a?tab=rooms#form')).toBe('/g/' + a + '/activities/event-a?tab=rooms#form');
    expect(groupAPIPath(b, '/music/entries')).toBe('/api/v2/groups/' + b + '/music/entries');
    expect(parseGroupPagePath('/g/' + a + '/activities')).toEqual({ groupId: a, path: '/activities' });
    expect(parseGroupPagePath('/activities')).toBeNull();
    for (const path of ['https://other.test', '//other.test', '/a/../b', '/a\\b', '/%2e%2e/b', '/%5cb']) expect(() => groupPagePath(a, path)).toThrow();
    expect(() => groupAPIPath(a, '/activities#token')).toThrow();
  });
  it('uses only currently authorized group choices', () => {
    expect(chooseGroupPage([{ id: a }], b)).toBe('/g/' + a + '/activities');
    expect(chooseGroupPage([{ id: a }, { id: b }], b)).toBe('/g/' + b + '/activities');
    expect(chooseGroupPage([{ id: a }, { id: b }], 'revoked')).toBe('/groups');
    expect(chooseGroupPage([])).toBe('/groups');
  });
});
