import Database from 'better-sqlite3';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertDatabaseUsable, assertGroupSchema, requireBotGroup } from '@qgroup/database';
import type { BotConfig } from './config';
import type { GatewayDispatch, GatewayState } from './gateway';
import { object, validPlatformId, validReplyToken } from './protocol';
import type { BotObserver } from './observability';
import type { QQBotAPI } from './api';
import { originalMaintenanceGroup } from './maintenance-original';

const TYPES = new Set(['GROUP_MEMBER_ADD', 'GROUP_MEMBER_REMOVE', 'GROUP_JOIN_REQUEST']);
const MESSAGES = new Set(['GROUP_MESSAGE_CREATE', 'GROUP_AT_MESSAGE_CREATE']);
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const schema = `
CREATE TABLE IF NOT EXISTS observation_meta(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,app_id TEXT NOT NULL,client_id TEXT NOT NULL,group_ref TEXT NOT NULL,salt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS observation_source(id INTEGER PRIMARY KEY CHECK(id=1),epoch TEXT NOT NULL,sequence INTEGER,connected INTEGER NOT NULL,gap INTEGER NOT NULL,reconciliation_required INTEGER NOT NULL,updated_at TEXT NOT NULL,failures INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS observation_events(id INTEGER PRIMARY KEY AUTOINCREMENT,event_key TEXT NOT NULL UNIQUE,payload_hash TEXT NOT NULL,event_type TEXT NOT NULL,group_ref TEXT,member_ref TEXT,event_at TEXT,first_at TEXT NOT NULL,last_at TEXT NOT NULL,receipts INTEGER NOT NULL,conflicting_receipts INTEGER NOT NULL DEFAULT 0,outcome TEXT NOT NULL,reason TEXT NOT NULL,identity_present INTEGER NOT NULL,epoch TEXT NOT NULL,sequence INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS observation_event_time ON observation_events(id DESC);
CREATE TABLE IF NOT EXISTS observation_members(group_ref TEXT NOT NULL,member_ref TEXT NOT NULL,present INTEGER NOT NULL,event_at TEXT NOT NULL,PRIMARY KEY(group_ref,member_ref));
CREATE TABLE IF NOT EXISTS observation_identities(group_ref TEXT NOT NULL,member_ref TEXT NOT NULL,subject TEXT NOT NULL,first_at TEXT NOT NULL,last_at TEXT NOT NULL,conflict INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(group_ref,member_ref));
CREATE TABLE IF NOT EXISTS observation_probes(kind TEXT PRIMARY KEY,ok INTEGER NOT NULL,api_code INTEGER,http_status INTEGER NOT NULL,role TEXT NOT NULL,members INTEGER NOT NULL,identities INTEGER NOT NULL,has_next_page INTEGER NOT NULL,checked_at TEXT NOT NULL);
`;

/** Private, independent observation store. It never migrates the site database,
 * sends QQ requests, creates accounts or grants/revokes panel access. */
export class MemberObservation {
  readonly path: string;
  readonly #db: Database.Database;
  readonly #salt: string;
  readonly #group: string;
  readonly #client: string;
  readonly #epoch = randomUUID();
  #missed = false;
  #healthy = false;
  #authoritySince = '';
  readonly statusPath: string;
  #closed = false;
  #connected: boolean | undefined;
  constructor(readonly config: BotConfig, readonly observer: BotObserver, readonly now = () => new Date()) {
    this.config = Object.freeze({ ...config });
    if (!config.memberObservation || !validPlatformId(config.appId) || !validPlatformId(config.group) || !/^\d+$/.test(config.boundQQAppId ?? '')) throw Error('Invalid membership observation configuration');
    this.#client = config.boundQQAppId!;
    const directory = join(config.logDirectory, 'membership-observation');
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const stat = lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o077) || stat.uid !== process.getuid?.()) throw Error('Membership observation directory must be private');
    this.path = join(directory, 'events.sqlite3');
    this.statusPath = join(directory, 'status.json');
    this.#authoritySince = this.now().toISOString();
    const fd = openSync(this.path, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW, 0o600);
    try {
      const file = fstatSync(fd);
      if (!file.isFile() || file.nlink !== 1 || (file.mode & 0o077) || file.uid !== process.getuid?.()) throw Error('Membership observation file must be private');
    } finally { closeSync(fd); }
    this.#db = new Database(this.path, { fileMustExist: true });
    try {
      // A different database is never adopted as an observation store.
      const tables = this.#db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[];
      if (tables.some(t => !['observation_meta', 'observation_source', 'observation_events', 'observation_members', 'observation_identities', 'observation_probes'].includes(t.name))) throw Error('Unexpected membership observation schema');
      const meta = tables.some(t => t.name === 'observation_meta') ? this.#db.prepare('SELECT * FROM observation_meta WHERE id=1').get() as { version: number; app_id: string; client_id: string; group_ref: string; salt: string } | undefined : undefined;
      if (tables.length && !meta) throw Error('Membership observation scope metadata missing');
      this.#salt = meta?.salt ?? randomBytes(32).toString('hex');
      this.#group = this.#ref(config.group);
      if (meta && (meta.version !== 1 || meta.app_id !== config.appId || meta.client_id !== this.#client || meta.group_ref !== this.#group || !/^[a-f0-9]{64}$/.test(meta.salt))) throw Error('Membership observation scope changed');
      this.#db.pragma('busy_timeout = 100');
      this.#db.pragma('journal_mode = WAL');
      this.#db.pragma('synchronous = FULL');
      this.#db.exec(schema);
      this.#db.transaction(() => {
        if (!meta) this.#db.prepare('INSERT INTO observation_meta VALUES(1,1,?,?,?,?)').run(config.appId, this.#client, this.#group, this.#salt);
        // A restarted observer has no authoritative whole-group baseline.
        this.#db.prepare('INSERT INTO observation_source VALUES(1,?,NULL,0,1,1,?,0) ON CONFLICT(id) DO UPDATE SET epoch=excluded.epoch,sequence=NULL,connected=0,gap=1,reconciliation_required=1,updated_at=excluded.updated_at').run(this.#epoch, this.now().toISOString());
      }).immediate();
      this.#healthy = true;
      this.heartbeat();
      observer.event('membership_observation_ready', { group_ref: this.#group, enforcement: false, reconciliation_required: true });
    } catch (error) { this.#db.close(); throw error; }
  }
  #ref(value: string) { return createHmac('sha256', this.#salt).update(JSON.stringify([this.config.appId, this.#client, value])).digest('hex').slice(0, 24); }
  #member(group: string, member: string) { return this.#ref(JSON.stringify([group, member])); }
  #timestamp(value: unknown) {
    const n = typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value * 1000 :
      typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
    return Number.isFinite(n) && n > 0 && n <= this.now().getTime() + 30000 ? new Date(n).toISOString() : null;
  }
  #subject(value: unknown) { return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value) ? value : ''; }
  /** A pending marker fences readers before an event changes durable state.
   * Heartbeats refresh this separate private status without clearing any gap. */
  #publish(healthy: boolean) {
    let stage: string | undefined;
    try {
      const source = this.#db.prepare('SELECT epoch,sequence,connected FROM observation_source WHERE id=1').get() as { epoch: string; sequence: number | null; connected: number };
      try { const stat = lstatSync(this.statusPath); if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.uid !== process.getuid?.() || stat.mode & 0o077) throw Error('Unsafe observation status'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      stage = this.statusPath + '.' + randomUUID() + '.tmp';
      writeFileSync(stage, JSON.stringify({ version: 1, ...source, healthy, authoritySince: this.#authoritySince, updatedAt: this.now().toISOString() }), { flag: 'wx', mode: 0o600 });
      const fd = openSync(stage, constants.O_RDONLY | constants.O_NOFOLLOW);
      try { fsyncSync(fd); } finally { closeSync(fd); }
      renameSync(stage, this.statusPath); stage = undefined;
      const directory = openSync(join(this.config.logDirectory,'membership-observation'), constants.O_RDONLY | constants.O_NOFOLLOW);
      try { fsyncSync(directory); } finally { closeSync(directory); }
      return true;
    } catch { this.observer.event('membership_observation_unavailable', { operation: 'publish_status' }); return false; }
    finally { if (stage) try { unlinkSync(stage); } catch { /* A failed marker remains private. */ } }
  }
  heartbeat() { if (!this.#closed) this.#publish(this.#healthy && !this.#missed); }
  state(state: GatewayState) {
    if (this.#closed || this.#connected === state.connected) return;
    try {
      if (!this.#publish(false)) throw Error('Cannot fence connection change');
      this.#authoritySince = this.now().toISOString();
      if (!state.connected) this.#db.prepare('UPDATE observation_source SET epoch=?,sequence=NULL WHERE id=1').run(randomUUID());
      this.#db.prepare('UPDATE observation_source SET connected=?,gap=CASE WHEN ?=0 THEN 1 ELSE gap END,reconciliation_required=1,updated_at=? WHERE id=1').run(Number(state.connected), Number(state.connected), this.now().toISOString());
      this.#connected = state.connected;
      this.heartbeat();
    } catch { this.#missed = true; this.#healthy = false; this.#publish(false); this.observer.event('membership_observation_unavailable', { operation: 'state' }); }
  }
  /** Called before command filtering and before Gateway advances its sequence.
   * Failure is observable and never disables existing bot replies/outbox. */
  record(event: GatewayDispatch) {
    if (this.#closed) return;
    try { if (!this.#publish(false)) throw Error('Cannot fence membership update'); this.#record(event); this.#healthy = true; this.heartbeat(); }
    catch {
      this.#missed = true;
      this.#healthy = false;
      this.#publish(false);
      this.observer.event('membership_observation_unavailable', { operation: 'receive', event_type: TYPES.has(event.t) ? event.t : 'other', sequence: event.s });
    }
  }
  #record(event: GatewayDispatch) {
    const payload = object(event.d) ? event.d : {}, author = object(payload.author) ? payload.author : {};
    const membership = TYPES.has(event.t), message = MESSAGES.has(event.t);
    const rawGroup = validPlatformId(payload.group_openid) ? payload.group_openid : '';
    // author.id/user_openid are deliberately not aliases for member_openid.
    const rawMember = membership ? payload.member_openid : author.member_openid;
    const member = validPlatformId(rawMember) ? rawMember : '';
    const subject = this.#subject(membership ? payload.union_openid : author.union_openid);
    const groupRef = rawGroup ? this.#ref(rawGroup) : null, memberRef = rawGroup && member ? this.#member(rawGroup, member) : null;
    const timestamp = this.#timestamp(event.t === 'GROUP_JOIN_REQUEST' ? payload.apply_at : payload.timestamp), stamp = this.now().toISOString();
    // Ordinary messages without a cross-application identity need no history row.
    const history = membership || message && !!subject && rawGroup === this.config.group;
    let receipt: Record<string, unknown> | undefined;
    this.#db.transaction(() => {
      const source = this.#db.prepare('SELECT epoch,sequence,gap FROM observation_source WHERE id=1').get() as { epoch: string; sequence: number | null; gap: number };
      const freshSession = event.t === 'READY';
      const gap = this.#missed || freshSession || source.sequence !== null && event.s !== source.sequence + 1;
      const epoch = gap ? randomUUID() : source.epoch;
      if (gap) this.#authoritySince = stamp;
      this.#db.prepare('UPDATE observation_source SET epoch=?,sequence=?,gap=max(gap,?),reconciliation_required=1,updated_at=?,failures=failures+? WHERE id=1').run(epoch, event.s, Number(gap), stamp, Number(this.#missed));
      if (!history) return;
      const request = event.t === 'GROUP_JOIN_REQUEST';
      const reason = !rawGroup ? 'invalid_group' : rawGroup !== this.config.group ? 'group_not_selected' : !timestamp ? 'invalid_timestamp' : !member ? (request ? 'request_without_member_mapping' : 'missing_member_openid') : message && author.bot === true ? 'bot_sender' : '';
      const identity = validReplyToken(event.id) ? event.id : validReplyToken(payload.id) ? payload.id : event.t === 'GROUP_JOIN_REQUEST' && validReplyToken(payload.join_request_id) ? payload.join_request_id : null;
      const payloadHash = hash([this.config.appId, this.#client, event.t, groupRef, memberRef, timestamp, hash(subject)]);
      const eventKey = identity ? hash([this.config.appId, this.#client, event.t, identity]) : payloadHash;
      const old = this.#db.prepare('SELECT id,payload_hash FROM observation_events WHERE event_key=?').get(eventKey) as { id: number; payload_hash: string } | undefined;
      if (old) {
        const conflict = old.payload_hash !== payloadHash;
        this.#db.prepare('UPDATE observation_events SET last_at=?,receipts=receipts+1,conflicting_receipts=conflicting_receipts+? WHERE id=?').run(stamp, Number(conflict), old.id);
        receipt = { event_type: event.t, event_ref: eventKey.slice(0, 24), group_ref: groupRef, member_ref: memberRef, outcome: conflict ? 'conflicting_duplicate' : 'duplicate', reason, identity_present: !!subject };
        return;
      }
      let outcome = reason ? 'rejected' : 'recorded';
      if (!reason && groupRef && memberRef && timestamp) {
        if (subject) {
          const prior = this.#db.prepare('SELECT subject FROM observation_identities WHERE group_ref=? AND member_ref=?').get(groupRef, memberRef) as { subject: string } | undefined;
          if (prior && prior.subject !== subject) {
            outcome = 'identity_conflict';
            this.#db.prepare('UPDATE observation_identities SET conflict=1,last_at=? WHERE group_ref=? AND member_ref=?').run(stamp, groupRef, memberRef);
          } else this.#db.prepare('INSERT INTO observation_identities VALUES(?,?,?,?,?,0) ON CONFLICT(group_ref,member_ref) DO UPDATE SET last_at=excluded.last_at').run(groupRef, memberRef, subject, stamp, stamp);
        }
        // An application request is not proof of admission. At equal timestamps
        // departure wins, including against delayed messages.
        if (!request) this.#db.prepare(`INSERT INTO observation_members VALUES(?,?,?,?) ON CONFLICT(group_ref,member_ref) DO UPDATE SET present=excluded.present,event_at=excluded.event_at
          WHERE excluded.event_at>observation_members.event_at OR excluded.event_at=observation_members.event_at AND excluded.present=0`).run(groupRef, memberRef, Number(event.t !== 'GROUP_MEMBER_REMOVE'), timestamp);
      }
      this.#db.prepare('INSERT INTO observation_events(event_key,payload_hash,event_type,group_ref,member_ref,event_at,first_at,last_at,receipts,outcome,reason,identity_present,epoch,sequence) VALUES(?,?,?,?,?,?,?,?,1,?,?,?,?,?)').run(eventKey, payloadHash, event.t, groupRef, memberRef, timestamp, stamp, stamp, outcome, reason, Number(!!subject), epoch, event.s);
      receipt = { event_type: event.t, event_ref: eventKey.slice(0, 24), group_ref: groupRef, member_ref: memberRef, outcome, reason, identity_present: !!subject };
    }).immediate();
    this.#missed = false;
    if (receipt) this.observer.event('membership_event_recorded', receipt);
    // No account lookup or site write runs on the command path. Query identities
    // separately against the currently bound site APPID in snapshot().
  }
  async probe(api: Pick<QQBotAPI, 'groupObservation'>, signal: AbortSignal) {
    // Share the running bot's in-memory token. No separate token refresh,
    // group mutation or full-roster claim is made by these one-off GETs.
    for (const kind of ['bot_state', 'members'] as const) {
      if (signal.aborted || this.#closed) return;
      try {
        const result = await api.groupObservation(this.config.group, kind, signal);
        if (signal.aborted || this.#closed) return;
        this.#db.prepare('INSERT INTO observation_probes VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(kind) DO UPDATE SET ok=excluded.ok,api_code=excluded.api_code,http_status=excluded.http_status,role=excluded.role,members=excluded.members,identities=excluded.identities,has_next_page=excluded.has_next_page,checked_at=excluded.checked_at').run(kind, Number(result.ok), result.code, result.status, result.role, result.members, result.identities, Number(result.hasNextPage), this.now().toISOString());
        this.observer.event('membership_api_probe', { probe: kind, ...result, full_roster_verified: false });
      } catch { this.observer.event('membership_observation_unavailable', { operation: 'probe', probe: kind }); }
    }
  }
  snapshot(limit = 100, before?: number) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200 || before !== undefined && (!Number.isSafeInteger(before) || before < 1)) throw Error('Invalid observation page');
    const events = this.#db.prepare('SELECT id,event_type,group_ref,member_ref,event_at,first_at,last_at,receipts,conflicting_receipts,outcome,reason,identity_present FROM observation_events WHERE id<? ORDER BY id DESC LIMIT ?').all(before ?? Number.MAX_SAFE_INTEGER, limit);
    const identities = this.#db.prepare('SELECT group_ref,member_ref,subject,conflict FROM observation_identities').all() as { group_ref: string; member_ref: string; subject: string; conflict: number }[];
    let matched = 0, pending = 0, unavailable = false, site: Database.Database | undefined;
    const conflicts = identities.filter(identity => identity.conflict).length;
    try {
      site = new Database(this.config.database, { readonly: true, fileMustExist: true });
      site.pragma('busy_timeout = 100'); site.pragma('query_only = ON');
      site.transaction(() => {
        let groupId: string | undefined;
        if (site!.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='groups'").get()) {
          assertGroupSchema(site!);
          // The sole original namespace retains its account lookup, including
          // suspended/left memberships. Other sources require their own binding.
          if (!originalMaintenanceGroup(site!, this.config)) groupId = requireBotGroup(site!, this.config.appId, this.config.group).groupId;
        } else assertDatabaseUsable(site!);
        const lookup = site!.prepare("SELECT user_id FROM external_identities WHERE provider='qq' AND client_id=? AND subject=?");
        for (const identity of identities) {
          if (identity.conflict) continue;
          const row = lookup.get(this.#client, identity.subject) as { user_id: string } | undefined;
          const member = row && (!groupId || site!.prepare("SELECT 1 FROM group_memberships WHERE group_id=? AND user_id=? AND status='active'").get(groupId, row.user_id));
          if (member && !site!.prepare('SELECT 1 FROM privacy_requests WHERE user_id=?').get(row!.user_id)) matched++; else pending++;
        }
      })();
    } catch { matched = 0; pending = 0; unavailable = true; }
    finally { site?.close(); }
    return { enforcement: false, source: this.#db.prepare('SELECT connected,gap,reconciliation_required,sequence,updated_at,failures FROM observation_source').get(), probes: this.#db.prepare('SELECT * FROM observation_probes ORDER BY kind').all(), events, identities: { total: identities.length, matched, pending, conflicts, lookup_unavailable: unavailable } };
  }
  close() {
    if (this.#closed) return;
    try { this.#healthy = false; this.#publish(false); this.#db.prepare('UPDATE observation_source SET connected=0,gap=1,reconciliation_required=1,updated_at=? WHERE id=1').run(this.now().toISOString()); this.#publish(false); }
    finally { this.#closed = true; this.#db.close(); }
  }
}
