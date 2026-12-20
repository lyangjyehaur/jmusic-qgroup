import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, openSync, closeSync, fsyncSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { assertDatabaseUsable, type DB } from '@qgroup/database';

export interface GroupNameWebhookConfig { url: string; secret: string; stateFile: string }
export interface GroupNameWebhookSource { assert():void; events():unknown[] }
export function groupNameWebhookConfig(env: NodeJS.ProcessEnv, stateFile: string): GroupNameWebhookConfig | undefined {
  const url = env.REBUILD_GROUP_NAME_WEBHOOK_URL, secret = env.REBUILD_GROUP_NAME_WEBHOOK_SECRET;
  if (url === undefined && secret === undefined) return undefined;
  try {
    const parsed = new URL(url!);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/activity-changed' || !/^[a-f0-9]{64}$/.test(secret ?? '') || !isAbsolute(stateFile)) throw Error();
    return { url: parsed.href, secret: secret!, stateFile };
  } catch { throw Error('Invalid group name webhook configuration'); }
}
export function webhookMAC(secret: string, timestamp: string, body: string, ack = false) {
  return createHmac('sha256', secret).update((ack ? 'ack\n' : '') + timestamp + '\n' + body).digest('hex');
}
interface State { version: 1; fingerprint: string; pendingId: string | null; deliveredAt: string | null }
/** One durable, coalesced invalidation. Business writes never await the network. */
export class GroupNameWebhook {
  private state: State = { version: 1, fingerprint: '', pendingId: null, deliveredAt: null };
  private timer?: ReturnType<typeof setTimeout>;
  private request?: AbortController;
  private closed = false;
  private dirty = false;
  private failures = 0;
  constructor(private db: DB, private config: GroupNameWebhookConfig, private report: (event: string) => void, private fetcher: typeof fetch = fetch, private source?:GroupNameWebhookSource) {
    this.guard();
    try {
      if (existsSync(config.stateFile)) {
        const state = JSON.parse(readFileSync(config.stateFile, 'utf8')) as State;
        if (state.version !== 1 || !/^[a-f0-9]{64}$/.test(state.fingerprint) || state.pendingId !== null && !/^[a-f0-9-]{36}$/.test(state.pendingId) || state.deliveredAt !== null && typeof state.deliveredAt !== 'string') throw Error();
        this.state = state;
      }
    } catch { report('state_recovered'); }
  }
  private guard() { if(this.source)this.source.assert();else assertDatabaseUsable(this.db); }
  observe(force = false) {
    if (this.closed || this.db.inTransaction) return;
    try {
      // Same eligibility as the group-name worker; no people, titles or credentials.
      this.guard();
      const rows = this.source?this.source.events():this.db.prepare("SELECT id,location,starts_at,duration_hours,lifecycle,status,archived_at FROM events WHERE visibility='public' AND lifecycle!='draft' AND status!='deleted' AND bot_enabled=1 ORDER BY id").all();
      const fingerprint = createHash('sha256').update(JSON.stringify(rows)).digest('hex');
      if (force || fingerprint !== this.state.fingerprint) {
        this.state = { ...this.state, fingerprint, pendingId: randomUUID() };
        this.dirty = true;
        this.persist();
      }
      if (this.state.pendingId || this.dirty) this.schedule();
    } catch { this.report('observe_failed'); if (this.state.pendingId || this.dirty) this.schedule(); }
  }
  private persist() {
    const folder = dirname(this.config.stateFile);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const temporary = this.config.stateFile + '.tmp';
    const descriptor = openSync(temporary, 'w', 0o600);
    try { writeFileSync(descriptor, JSON.stringify(this.state) + '\n'); fsyncSync(descriptor); }
    finally { closeSync(descriptor); }
    renameSync(temporary, this.config.stateFile);
    const directory = openSync(folder, 'r');
    try { fsyncSync(directory); } finally { closeSync(directory); }
    this.dirty = false;
  }
  private schedule(delay = 750) {
    if (this.closed || this.timer || this.request) return;
    this.timer = setTimeout(() => { this.timer = undefined; void this.deliver(); }, delay);
    this.timer.unref();
  }
  async deliver() {
    if (this.closed || this.request || !this.state.pendingId) return;
    clearTimeout(this.timer); this.timer = undefined;
    const id = this.state.pendingId, body = JSON.stringify({ version: 1, id }), timestamp = String(Math.floor(Date.now() / 1000));
    const controller = new AbortController(); this.request = controller;
    const timeout = setTimeout(() => controller.abort(), 3000); timeout.unref();
    try {
      this.guard();
      if (this.dirty) this.persist();
      const response = await this.fetcher(this.config.url, { method: 'POST', body, redirect: 'error', signal: controller.signal,
        headers: { 'content-type': 'application/json', 'x-reminder-timestamp': timestamp, 'x-reminder-signature': webhookMAC(this.config.secret, timestamp, body) } });
      const supplied = response.headers.get('x-reminder-ack') ?? '', expected = webhookMAC(this.config.secret, timestamp, body, true);
      // Authenticate ACKs too; HTTP carries no shared key or business data.
      const valid = /^[a-f0-9]{64}$/.test(supplied) && timingSafeEqual(Buffer.from(supplied, 'hex'), Buffer.from(expected, 'hex'));
      await response.body?.cancel();
      if (response.status !== 202 || !valid) throw Error();
      if (this.state.pendingId === id) this.state.pendingId = null;
      this.state.deliveredAt = new Date().toISOString(); this.dirty = true; this.persist();
      this.failures = 0; this.report('delivered');
    } catch {
      // A failed ACK-state write must remain retryable, including in this process.
      if (!this.state.pendingId) { this.state.pendingId = id; this.dirty = true; }
      if (!this.closed) { this.failures++; this.report('delivery_retry'); }
    }
    finally {
      clearTimeout(timeout); this.request = undefined;
      if (this.state.pendingId || this.dirty) this.schedule(this.failures ? Math.min(60000, 1000 * 2 ** Math.min(this.failures - 1, 6)) : 750);
    }
  }
  close() { this.closed = true; clearTimeout(this.timer); this.request?.abort(); }
}
