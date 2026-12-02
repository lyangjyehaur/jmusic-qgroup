import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { openDatabase } from '@qgroup/database';
import { fixture } from '../testsupport/fixture';
import { createApp } from './app';
import { getProfile } from './repositories';

const origin = 'https://rebuild.example', cleanups: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of cleanups.splice(0)) await close(); });
async function setup() {
  const db = openDatabase(':memory:'); fixture(db);
  let time = new Date('2026-12-01T12:30:00Z');
  const app = createApp({ db, origin, now: () => time }); await app.ready();
  cleanups.push(async () => { await app.close(); db.close(); });
  const cookie = 'kanban_session=fixture-alice', viewer = (await app.inject({ url: '/api/v2/session', headers: { cookie } })).json();
  const headers = { cookie, origin, 'x-account-scope': viewer.scope, 'x-csrf-token': viewer.csrf };
  const read = async () => (await app.inject({ url: '/api/v2/me/onboarding', headers })).json();
  const write = async (input: object, key = randomUUID()) => app.inject({ method: 'POST', url: '/api/v2/me/onboarding', headers: { ...headers, 'idempotency-key': key }, payload: input });
  const basics = { command: 'basics', musicEpoch: 0, revision: 0, profileId: null, fieldsRevision: 0, contactRevision: 0, name: '小青', contactQQ: '', gender: '', genderPublic: false, confirm: true };
  return { db, app, headers, read, write, basics, setTime: (value: string) => { time = new Date(value); } };
}
it('creates a profile only on explicit basics confirmation, accepts optional blanks and retries exactly once without bot changes', async () => {
  const s = await setup(); expect(await s.read()).toMatchObject({ status: 'new', step: 'identity', profile: null });
  const tables = ['users', 'attendees', 'events', 'finance_entries', 'bot_outbox', 'bot_settings', 'external_identities'];
  const before = tables.map(table => s.db.prepare('SELECT * FROM ' + table).all());
  const directory = mkdtempSync(join(tmpdir(), 'qgroup-welcome-bot-')), path = join(directory, 'copy.sqlite3');
  try {
    await s.db.backup(path); const probe = () => JSON.parse(execFileSync('python3', ['tools/rebuild/probe-auth-bot.py', path], { encoding: 'utf8' })); const bot = probe();
    const start = await s.write({ command: 'progress', step: 'basics', revision: 0, musicEpoch: 0 }); expect(start.statusCode).toBe(200); expect(getProfile(s.db, 'alice')).toBeNull();
    const input = { ...s.basics, revision: start.json().revision }, key = randomUUID();
    const saved = await s.write(input, key); expect(saved.statusCode, saved.body).toBe(200); expect(saved.json()).toMatchObject({ basicsDone: true, status: 'in_progress', step: 'main', fields: { gender: '', genderPublic: false }, contact: { contactQQ: '' } });
    expect((await s.write(input, key)).json()).toEqual(saved.json());
    expect(s.db.prepare('SELECT count(*) n FROM music_profiles WHERE user_id=?').get('alice')).toEqual({ n: 1 });
    expect(tables.map(table => s.db.prepare('SELECT * FROM ' + table).all())).toEqual(before);
    await s.db.backup(path); expect(probe()).toEqual(bot);
    const audit = s.db.prepare("SELECT details_json FROM account_audit WHERE action='music_onboarding'").all() as { details_json: string }[];
    expect(audit.every(row => !/contactQQ|gender|name|returnTo/.test(row.details_json))).toBe(true);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
it('rolls back new profiles and field changes on a contact collision or receipt failure', async () => {
  const s = await setup();
  s.db.exec("INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES('other','bob',0,'before');INSERT INTO music_profile_contacts VALUES('other','123456','self_reported',0,'before');");
  const collision = await s.write({ ...s.basics, name: '不能部分改名', contactQQ: '123456', gender: 'female' });
  expect(collision.statusCode).toBe(409); expect(collision.json().code).toBe('CONTACT_IN_USE'); expect(getProfile(s.db, 'alice')).toBeNull(); expect(s.db.prepare("SELECT nickname FROM users WHERE id='alice'").get()).toEqual({ nickname: '小青' });
  for (const table of ['account_audit', 'request_results', 'music_profile_receipts']) {
    s.db.exec(`CREATE TRIGGER fail_welcome BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT,'synthetic failure'); END`);
    expect((await s.write(s.basics)).statusCode).toBe(500); expect(getProfile(s.db, 'alice')).toBeNull(); s.db.exec('DROP TRIGGER fail_welcome');
  }
});
it('recognizes existing selections as complete, preserves old note/contact and rejects stale fields', async () => {
  const s = await setup();
  s.db.exec("INSERT INTO music_profiles(id,user_id,revision,updated_at) VALUES('existing','alice',4,'before');INSERT INTO music_selections VALUES('existing','sub-2',4,0);INSERT INTO music_profile_fields VALUES('existing','舊稱呼','舊私人留言',12,'custom',0,2,'before');INSERT INTO music_profile_contacts VALUES('existing','123456','legacy',3,'before');");
  expect(await s.read()).toMatchObject({ status: 'completed', step: 'complete', profile: { id: 'existing', selections: [{ entryId: 'sub-2', level: 4 }] } });
  const input = { ...s.basics, profileId: 'existing', fieldsRevision: 2, contactRevision: 3, name: '舊稱呼', gender: 'custom', contactQQ: '123456' };
  const response = await s.write(input); expect(response.statusCode, response.body).toBe(200);
  expect(response.json()).toMatchObject({ fields: { note: '舊私人留言', noteAt: 12, gender: 'custom', genderPublic: false }, contact: { source: 'legacy', contactQQ: '123456' }, profile: { selections: [{ entryId: 'sub-2', level: 4 }] } });
  const stale = await s.write({ ...input, revision: response.json().revision, fieldsRevision: 1 }); expect(stale.json().code).toBe('MUSIC_FIELDS_CHANGED');
});
it('distinguishes explicit skip from unfinished progress and keeps reminders with the account', async () => {
  const s = await setup();
  const first = await s.write({ command: 'reminder', reminder: 'snoozed', revision: 0, musicEpoch: 0 });
  expect(first.json()).toMatchObject({ status: 'new', reminderAfter: '2026-12-08T12:30:00.000Z' });
  const dismissed = await s.write({ command: 'reminder', reminder: 'dismissed', revision: first.json().revision, musicEpoch: 0 }); expect(dismissed.json().reminder).toBe('dismissed');
  const restart = await s.write({ command: 'start', revision: dismissed.json().revision, musicEpoch: 0 }); expect(restart.json()).toMatchObject({ status: 'in_progress', step: 'identity', reminder: 'enabled' });
  const done = await s.write({ command: 'finish', revision: restart.json().revision, musicEpoch: 0 }); expect(done.json().status).toBe('skipped');
  const reopened = await s.write({ command: 'start', revision: done.json().revision, musicEpoch: 0 }); expect(reopened.json()).toMatchObject({ status: 'in_progress', step: 'identity' });
  const otherCookie = 'kanban_session=fixture-bob', viewer = (await s.app.inject({ url: '/api/v2/session', headers: { cookie: otherCookie } })).json();
  expect((await s.app.inject({ url: '/api/v2/me/onboarding', headers: { cookie: otherCookie, 'x-account-scope': viewer.scope } })).json()).toMatchObject({ status: 'new', reminder: 'enabled', revision: 0 });
});
it('requires scope, CSRF, revisions and current epoch and never replaces a pending recovery', async () => {
  const s = await setup();
  expect((await s.app.inject({ url: '/api/v2/me/onboarding' })).statusCode).toBe(401);
  expect((await s.app.inject({ url: '/api/v2/me/onboarding', headers: { cookie: s.headers.cookie, 'x-account-scope': 'wrong' } })).statusCode).toBe(409);
  expect((await s.app.inject({ method: 'POST', url: '/api/v2/me/onboarding', headers: { ...s.headers, 'x-csrf-token': 'wrong', 'idempotency-key': randomUUID() }, payload: s.basics })).statusCode).toBe(403);
  expect((await s.write({ ...s.basics, revision: 4 })).json().code).toBe('ONBOARDING_CHANGED');
  s.db.exec("INSERT INTO music_account_epochs VALUES('alice',1)"); expect((await s.write(s.basics)).json().code).toBe('PROFILE_ERASED');
  expect(await s.read()).toMatchObject({ status: 'new', musicEpoch: 1, reminder: 'enabled' });
});
it('only saved selections satisfy basic completion, while optional data never does', async () => {
  const s = await setup(); const created = await s.write({ ...s.basics, contactQQ: '345678', gender: 'female' }); expect(created.statusCode).toBe(200);
  const complete = await s.write({ command: 'progress', step: 'complete', revision: created.json().revision, musicEpoch: 0 }); expect(complete.json().status).toBe('skipped');
  const state = complete.json();
  const selected = await s.app.inject({ method: 'PUT', url: '/api/v2/me/music', headers: { ...s.headers, 'idempotency-key': randomUUID() }, payload: { profileId: state.profile.id, musicEpoch: 0, revision: state.profile.revision, selections: [{ entryId: 'sub-2', level: 3 }] } }); expect(selected.statusCode).toBe(200);
  expect(await s.read()).toMatchObject({ status: 'completed' });
});

it('welcome basics renames the current roster without changing any registration or payment record', async () => {
  const s = await setup(); const { nicknameFixture } = await import('../testsupport/nickname-fixture'); nicknameFixture(s.db);
  const frozen = ['attendees', 'roster_parties', 'finance_entries', 'settlements'];
  const before = frozen.map(table => s.db.prepare('SELECT * FROM ' + table).all());
  const key = randomUUID(), input = { ...s.basics, name: '歡迎頁新暱稱', gender: 'female' };
  const result = await s.write(input, key); expect(result.statusCode, result.body).toBe(200);
  expect((await s.write(input, key)).json()).toEqual(result.json());
  expect((await s.app.inject({ url: '/api/v2/activities/listen/roster', headers: s.headers })).json().participants).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'self-listen', name: '歡迎頁新暱稱', status: 'confirmed' }),
    expect.objectContaining({ id: 'managed-listen', name: '小白', status: 'waiting' }),
  ]));
  expect((await s.app.inject({ url: '/api/v2/me/profile', headers: s.headers })).json().nickname).toBe('歡迎頁新暱稱');
  expect(frozen.map(table => s.db.prepare('SELECT * FROM ' + table).all())).toEqual(before);
  expect(s.db.prepare('SELECT count(*) n FROM event_audit').get()).toEqual({ n: 5 });
});
