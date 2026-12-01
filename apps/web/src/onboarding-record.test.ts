import { describe, expect, it } from 'vitest';
import { pendingOperations } from './pending-operations';
import { OnboardingDraft } from './onboarding-record';
const draft = { profileId: null, musicEpoch: 0, revision: 0, fieldsRevision: 0, contactRevision: 0,
  name: '本機稱呼', gender: '', genderPublic: false, contactQQ: '', selections: [], returnTo: '/activities', viewStep: 'identity', entryDraft: null };
describe('reviewed welcome draft', () => {
  it('retains the exact pending command key and target revisions', () => {
    const pending = { kind: 'onboarding', key: crypto.randomUUID(), input: { command: 'basics', profileId: null,
      musicEpoch: 0, revision: 8, fieldsRevision: 2, contactRevision: 3, name: '稱呼', gender: '', genderPublic: false, contactQQ: '', confirm: true } };
    expect(OnboardingDraft.parse({ ...draft, pending }).pending).toEqual(pending);
  });
  it('rejects credentials and unsupported commands', () => {
    expect(OnboardingDraft.safeParse({ ...draft, pin: '1234' }).success).toBe(false);
    expect(OnboardingDraft.safeParse({ ...draft, pending: { kind: 'recovery', key: crypto.randomUUID(), input: { pin: '1234' } } }).success).toBe(false);
  });
});

it('inventories only the current account operation and never exposes the stored return URL', () => {
  const scope = 'a'.repeat(64), other = 'b'.repeat(64), requestKey = crypto.randomUUID();
  const rows = new Map([
    ['qgroup:rebuild:music:welcome:v1:' + scope + ':0', JSON.stringify({ ...draft, returnTo: '/activities?invite=private', pending: { kind: 'onboarding', key: requestKey, input: { command: 'finish', revision: 0, musicEpoch: 0 } } })],
    ['qgroup:rebuild:music:welcome:v1:' + other + ':0', '{damaged'],
  ]);
  expect(pendingOperations({ length: rows.size, key: i => [...rows.keys()][i]!, getItem: key => rows.get(key) ?? null }, scope)).toEqual([
    { id: 'qgroup:rebuild:music:welcome:v1:' + scope + ':0', label: '成分引導', to: '/welcome', damaged: false, requestKey },
  ]);
});
