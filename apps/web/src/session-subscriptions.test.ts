import { describe, expect, it } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import type { Viewer } from '@qgroup/contracts';
import { selectSessionScope, selectShellIdentity } from './session-chrome';

const member: Viewer = {
  authenticated: true, scope: 'account-a', csrf: 'token-a', nickname: '測試帳號',
  administrator: false, musicEpoch: 0, qqEnabled: false, privacyVersion: 'test',
  privacyAccepted: true, nameRegistrationEnabled: true,
  qq: { bound: false, nickname: '', avatarUrl: '', unionidBound: false, needsReauth: false },
};

describe('session subscription slices', () => {
  it('security refreshes leave identity subscribers untouched, while visible account changes notify them', () => {
    const client = new QueryClient();
    client.setQueryData(['session'], member);
    const identity = new QueryObserver(client, { queryKey: ['session'], enabled: false, select: selectShellIdentity, notifyOnChangeProps: ['data'] });
    const scope = new QueryObserver(client, { queryKey: ['session'], enabled: false, select: selectSessionScope, notifyOnChangeProps: ['data'] });
    let identityChanges = 0, scopeChanges = 0;
    const unsubIdentity = identity.subscribe(() => identityChanges++), unsubScope = scope.subscribe(() => scopeChanges++);
    try {
      const previous = identity.getCurrentResult().data;
      client.setQueryData(['session'], { ...member, csrf: 'token-b', administrator: true, musicEpoch: 1, qq: { ...member.qq, needsReauth: true } });
      expect(identity.getCurrentResult().data).toBe(previous);
      expect([identityChanges, scopeChanges]).toEqual([0, 0]);
      client.setQueryData(['session'], { ...member, nickname: '新稱呼' });
      expect(identity.getCurrentResult().data?.nickname).toBe('新稱呼');
      expect([identityChanges, scopeChanges]).toEqual([1, 0]);
      client.setQueryData(['session'], { ...member, scope: 'account-b', qq: { ...member.qq, avatarUrl: '/new-avatar' } });
      expect(identity.getCurrentResult().data?.avatarUrl).toBe('/new-avatar');
      expect(scope.getCurrentResult().data).toBe('account-b');
      expect([identityChanges, scopeChanges]).toEqual([2, 1]);
    } finally { unsubIdentity(); unsubScope(); client.clear(); }
  });
  it('guest identity never carries member nickname or avatar', () => {
    expect(selectShellIdentity({ ...member, authenticated: false })).toMatchObject({ authenticated: false, nickname: '訪客', avatarUrl: undefined });
  });
});
