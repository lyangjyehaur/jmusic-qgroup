import Database from 'better-sqlite3';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '@qgroup/database';
import { fixture } from '../../api/testsupport/fixture';
import { loadBotConfig } from './config';
import { MemberObservation } from './member-observation';
import { QQBotAPI } from './api';
import { createBotObserver, type LogFields } from './observability';
import type { GatewayDispatch } from './gateway';
const cleanup: (() => void)[] = [];
afterEach(() => { for (const close of cleanup.splice(0).reverse()) close(); });
const NOW = new Date('2026-12-15T12:00:00Z'), seconds = Math.floor(NOW.getTime() / 1000);
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'official-members-')), path = join(root, 'site.sqlite3');
  const site = openDatabase(path); fixture(site);
  const config = loadBotConfig({ QQBOT_APP_ID: 'synthetic-bot', QQBOT_APP_SECRET: 'BOT-SECRET', KANBAN_DB: path, KANBAN_BOT_GROUP: 'PRIVATE-GROUP', KANBAN_BOT_LOG_DIR: join(root, 'logs'), KANBAN_BOT_MEMBER_OBSERVE: '1', KANBAN_BOT_BOUND_QQ_APP_ID: '12345' });
  const logs: LogFields[] = [], observer = createBotObserver(row => logs.push(row));
  const store = new MemberObservation(config, observer, () => NOW);
  cleanup.push(() => { store.close(); site.close(); rmSync(root, { recursive: true, force: true }); });
  const read = () => new Database(store.path, { readonly: true });
  const event = (type: string, s: number, extra: Record<string, unknown> = {}, id?: string): GatewayDispatch => ({ op: 0, t: type, s, ...(id ? { id } : {}), d: { group_openid: 'PRIVATE-GROUP', member_openid: 'PRIVATE-MEMBER', timestamp: seconds, ...extra } });
  const message = (s: number, extra: Record<string, unknown> = {}) => event('GROUP_MESSAGE_CREATE', s, { id: 'private-message-' + s, timestamp: NOW.toISOString(), content: 'PRIVATE BODY', author: { member_openid: 'PRIVATE-MEMBER', union_openid: 'PRIVATE-OPENID', username: 'PRIVATE NAME' }, ...extra });
  return { root, site, config, logs, observer, store, read, event, message };
}
describe('official membership observation without panel enforcement', () => {
  it('creates private independent storage and keeps site identity, blacklist and outbox unchanged', () => {
    const s = setup(), before = s.site.prepare('SELECT * FROM users').all();
    s.site.exec("INSERT INTO panel_blacklist(user_id,blocked,revision,updated_at) VALUES('alice',1,1,'before')");
    const blacklist = s.site.prepare('SELECT * FROM panel_blacklist').all();
    s.store.record(s.message(1)); s.store.record(s.event('GROUP_MEMBER_REMOVE', 2));
    expect(statSync(s.store.path).mode & 0o777).toBe(0o600);
    expect(statSync(join(s.config.logDirectory, 'membership-observation')).mode & 0o777).toBe(0o700);
    expect(s.store.snapshot()).toMatchObject({ enforcement: false, source: { gap: 1, reconciliation_required: 1 } });
    expect(s.site.prepare('SELECT * FROM users').all()).toEqual(before);
    expect(s.site.prepare('SELECT * FROM panel_blacklist').all()).toEqual(blacklist);
    expect(s.site.prepare('SELECT count(*) n FROM bot_outbox').get()).toEqual({ n: 0 });
  });
  it('saves an unregistered applicant using apply_at but never treats an application as admission', () => {
    const s = setup();
    s.store.record(s.event('GROUP_JOIN_REQUEST', 1, { timestamp: undefined, apply_at: NOW.toISOString(), join_request_id: 'request-token', union_openid: 'PRIVATE-OPENID', auto_approved: { strategy_id: 'synthetic' }, verify_info: { verify_message: 'PRIVATE ANSWER' } }));
    expect(s.store.snapshot()).toMatchObject({ identities: { total: 1, pending: 1, matched: 0 }, events: [{ event_type: 'GROUP_JOIN_REQUEST', outcome: 'recorded' }] });
    const db = s.read(); try { expect(db.prepare('SELECT * FROM observation_members').all()).toEqual([]); } finally { db.close(); }
    s.site.exec("INSERT INTO external_identities VALUES('qq','12345','PRIVATE-OPENID','alice','synthetic','before')");
    expect(s.store.snapshot().identities).toMatchObject({ matched: 1, pending: 0 });
    expect(JSON.stringify(s.store.snapshot())).not.toMatch(/PRIVATE-OPENID|PRIVATE-GROUP|PRIVATE-MEMBER|PRIVATE ANSWER/);
  });
  it('matches the explicitly bound QQ OpenID scope and never UnionID or another APPID', () => {
    const s = setup(); s.store.record(s.message(1));
    s.site.exec("INSERT INTO external_identities VALUES('qq','54321','PRIVATE-OPENID','alice','synthetic','before'); INSERT INTO external_unionids VALUES('qq','54321','PRIVATE-OPENID','PRIVATE-OPENID','before')");
    expect(s.store.snapshot().identities).toMatchObject({ matched: 0, pending: 1 });
    s.site.exec("INSERT INTO external_identities VALUES('qq','12345','PRIVATE-OPENID','bob','synthetic','before')");
    expect(s.store.snapshot().identities).toMatchObject({ matched: 1, pending: 0 });
  });
  it('preserves departure before first registration and rejects stale messages and same-time joins', () => {
    const s = setup(); s.store.record(s.message(1));
    s.store.record(s.event('GROUP_MEMBER_REMOVE', 2));
    s.store.record(s.event('GROUP_MEMBER_ADD', 3));
    s.store.record(s.message(4, { timestamp: new Date(NOW.getTime() - 1000).toISOString() }));
    s.site.exec("INSERT INTO external_identities VALUES('qq','12345','PRIVATE-OPENID','alice','synthetic','before')");
    const db = s.read(); try {
      expect(db.prepare('SELECT present,event_at FROM observation_members').get()).toEqual({ present: 0, event_at: NOW.toISOString() });
      expect(s.store.snapshot().identities.matched).toBe(1);
      s.store.record(s.event('GROUP_MEMBER_ADD', 5, { timestamp: seconds + 1 }));
      expect(db.prepare('SELECT present FROM observation_members').get()).toEqual({ present: 1 });
    } finally { db.close(); }
  });
  it('persists duplicate receipts across restart without refreshing membership', () => {
    const s = setup(), input = s.event('GROUP_MEMBER_REMOVE', 1, {}, 'private-event');
    s.store.record(input); s.store.record({ ...input, s: 2 });
    expect(s.store.snapshot().events).toMatchObject([{ receipts: 2 }]); s.store.close();
    const restarted = new MemberObservation(s.config, s.observer, () => new Date(NOW.getTime() + 1000)); cleanup.push(() => restarted.close());
    restarted.record({ ...input, s: 5 }); expect(restarted.snapshot().events).toMatchObject([{ receipts: 3, event_at: NOW.toISOString() }]);
    expect(restarted.snapshot().source).toMatchObject({ gap: 1, connected: 0, reconciliation_required: 1 });
  });
  it('records invalid events and does not infer member_openid from author.id or user_openid', () => {
    const s = setup();
    s.store.record(s.message(1, { author: { id: 'PRIVATE-MEMBER', union_openid: 'PRIVATE-OPENID' } }));
    s.store.record(s.event('GROUP_MEMBER_REMOVE', 2, { member_openid: null, user_openid: 'PRIVATE-MEMBER' }));
    s.store.record(s.event('GROUP_MEMBER_ADD', 3, { timestamp: 'not-a-time' }));
    s.store.record(s.event('GROUP_MEMBER_ADD', 4, { group_openid: 'other-group' }));
    expect(s.store.snapshot().events.map(row => (row as { reason: string }).reason)).toEqual(['group_not_selected', 'invalid_timestamp', 'missing_member_openid', 'missing_member_openid']);
    expect(s.store.snapshot().identities.total).toBe(0);
    expect(JSON.stringify(s.logs)).not.toMatch(/PRIVATE-MEMBER|PRIVATE-GROUP|PRIVATE-OPENID|PRIVATE BODY|PRIVATE NAME/);
  });
  it('retains mapping conflicts instead of silently transferring a member to another site identity', () => {
    const s = setup(); s.store.record(s.message(1));
    s.store.record(s.message(2, { author: { member_openid: 'PRIVATE-MEMBER', union_openid: 'OTHER-OPENID' } }));
    expect(s.store.snapshot()).toMatchObject({ identities: { total: 1, conflicts: 1, matched: 0 }, events: [{ outcome: 'identity_conflict' }, { outcome: 'recorded' }] });
    const db = s.read(); try { expect(db.prepare('SELECT subject FROM observation_identities').get()).toEqual({ subject: 'PRIVATE-OPENID' }); } finally { db.close(); }
  });
  it('records a conflicting duplicate without replacing the first event or membership state', () => {
    const s = setup(); s.store.record(s.event('GROUP_MEMBER_REMOVE', 1, {}, 'fixed-event'));
    s.store.record(s.event('GROUP_MEMBER_REMOVE', 2, { member_openid: 'another-member', timestamp: seconds + 1 }, 'fixed-event'));
    expect(s.store.snapshot().events).toMatchObject([{ receipts: 2, conflicting_receipts: 1, event_at: NOW.toISOString() }]);
    const db = s.read(); try { expect(db.prepare('SELECT count(*) n FROM observation_members').get()).toEqual({ n: 1 }); } finally { db.close(); }
    expect(s.logs.some(row => row.outcome === 'conflicting_duplicate')).toBe(true);
  });
  it('tracks sequences for ignored traffic without storing its body and marks gaps after restart/disconnection', () => {
    const s = setup(); s.store.record({ op: 0, t: 'READY', s: 1, d: { session_id: 'PRIVATE-SESSION' } });
    s.store.record(s.message(2, { author: {} })); s.store.record(s.event('GROUP_MEMBER_ADD', 4));
    s.store.state({ connected: false, sequence: 4, last_ack: null, last_ready: null, reconnects: 1 });
    expect(s.store.snapshot()).toMatchObject({ source: { sequence: null, gap: 1, reconciliation_required: 1 }, events: [{ event_type: 'GROUP_MEMBER_ADD' }] });
    const files = [s.store.path, s.store.path + '-wal'];
    for (const path of files) expect(readFileSync(path).includes(Buffer.from('PRIVATE BODY'))).toBe(false);
    expect(JSON.stringify(s.logs)).not.toContain('PRIVATE-SESSION');
  });
  it('accepts RFC3339 fractional precision supplied by the platform', () => {
    const s = setup(); s.store.record(s.message(1, { timestamp: '2026-12-15T12:00:00.123456789Z' }));
    expect(s.store.snapshot().events).toMatchObject([{ event_at: '2026-12-15T12:00:00.123Z', outcome: 'recorded' }]);
  });
  it('reports a bounded storage failure and preserves the missing-event indication when storage recovers', () => {
    const s = setup(), lock = new Database(s.store.path); lock.exec('BEGIN IMMEDIATE');
    const started = performance.now();
    try { expect(() => s.store.record(s.event('GROUP_MEMBER_REMOVE', 1))).not.toThrow(); }
    finally { lock.exec('ROLLBACK'); lock.close(); }
    expect(performance.now() - started).toBeLessThan(1000);
    expect(s.logs.some(row => row.event === 'membership_observation_unavailable')).toBe(true);
    s.store.record(s.event('GROUP_MEMBER_ADD', 2));
    expect(s.store.snapshot().source).toMatchObject({ failures: 1, gap: 1, reconciliation_required: 1 });
  });
  it('provides a bounded read-only Python query with pending/registered identities and safe pagination', () => {
    const s = setup(); s.store.record(s.message(1)); s.store.record(s.event('GROUP_MEMBER_REMOVE', 2));
    const output = execFileSync('python3', ['deploy/inspect_official_group_events.py', '--database', s.store.path, '--site-database', s.config.database, '--limit', '1'], { encoding: 'utf8', env: { PATH: process.env.PATH, PYTHONDONTWRITEBYTECODE: '1' } });
    expect(JSON.parse(output)).toMatchObject({ read_only: true, enforcement: false, identities: { pending: 1, matched: 0 }, next_before: 2, events: [{ event_type: 'GROUP_MEMBER_REMOVE' }] });
    expect(output).not.toMatch(/PRIVATE-OPENID|PRIVATE-GROUP|PRIVATE-MEMBER|PRIVATE BODY/);
    expect(() => s.store.snapshot(201)).toThrow();
  });
  it('rejects scope changes and symlink storage without consuming existing identity evidence', () => {
    const s = setup(); s.store.record(s.message(1)); s.store.close();
    expect(() => new MemberObservation({ ...s.config, boundQQAppId: '67890' }, s.observer)).toThrow('scope changed');
    const preserved = new MemberObservation(s.config, s.observer, () => NOW);
    try { expect(preserved.snapshot().identities.total).toBe(1); } finally { preserved.close(); }
    // A final observation directory symlink is never followed.
    const root = mkdtempSync(join(tmpdir(), 'official-member-alias-')); cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    symlinkSync(join(s.config.logDirectory, 'membership-observation'), join(root, 'membership-observation'));
    expect(() => new MemberObservation({ ...s.config, logDirectory: root }, s.observer)).toThrow();
  });
  it('does not reset preserved membership evidence when scope metadata is missing', () => {
    const s = setup(); s.store.record(s.message(1)); s.store.close();
    const db = new Database(s.store.path); db.exec('DELETE FROM observation_meta'); db.close();
    expect(() => new MemberObservation(s.config, s.observer, () => NOW)).toThrow('scope metadata missing');
    const preserved = s.read(); try { expect(preserved.prepare('SELECT count(*) n FROM observation_identities').get()).toEqual({ n: 1 }); } finally { preserved.close(); }
  });
  it('probes only two GET endpoints using the existing token and stores safe permission failures', async () => {
    const s = setup(), requests: { method: string; url: string; payload: unknown }[] = [];
    const api = new QQBotAPI(s.config, { request: async (method, url, payload) => {
      requests.push({ method, url, payload });
      if (url.endsWith('/app/getAppAccessToken')) return { status: 200, data: { access_token: 'PRIVATE-TOKEN', expires_in: 7200 } };
      if (url.endsWith('/bot_state')) return { status: 200, data: { code: 11253, message: 'PRIVATE API TEXT' } };
      return { status: 200, data: { members: [{ member_openid: 'PRIVATE-MEMBER', union_openid: 'PRIVATE-OPENID' }], next_cursor: 'PRIVATE-CURSOR' } };
    } }); cleanup.push(() => api.close());
    await api.token(); await s.store.probe(api, new AbortController().signal);
    expect(requests.filter(r => r.method === 'POST')).toHaveLength(1);
    expect(requests.filter(r => r.method === 'GET').map(r => [r.url.split('/').at(-1), r.payload])).toEqual([['bot_state', null], ['members', null]]);
    expect(s.store.snapshot().probes).toMatchObject([{ kind: 'bot_state', ok: 0, api_code: 11253, role: 'unknown' }, { kind: 'members', ok: 1, members: 1, has_next_page: 1 }]);
    expect(s.store.snapshot().identities.total).toBe(0);
    expect(JSON.stringify(s.logs)).not.toMatch(/PRIVATE-TOKEN|PRIVATE-CURSOR|PRIVATE-OPENID|PRIVATE API TEXT/);
  });
});
