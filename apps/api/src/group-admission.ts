import Database from 'better-sqlite3';
import { createHmac } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import type { DB } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { withApiError } from './error-display';

export const GroupAdmissionConfig = z.object({ mode: z.enum(['off','observe','enforce']), directory: z.string().refine(isAbsolute), appId: z.string().min(1), clientId: z.string().regex(/^\d+$/), group: z.string().min(1), since: z.iso.datetime() }).strict();
export type GroupAdmissionOptions = z.infer<typeof GroupAdmissionConfig>;
export function groupAdmissionConfig(env: NodeJS.ProcessEnv): GroupAdmissionOptions | undefined {
  const mode = env.REBUILD_GROUP_ACCESS_MODE ?? 'off';
  if (mode === 'off') return undefined;
  return GroupAdmissionConfig.parse({ mode, directory: env.REBUILD_GROUP_ACCESS_DIRECTORY, appId: env.REBUILD_GROUP_ACCESS_BOT_APP_ID, clientId: env.REBUILD_GROUP_ACCESS_QQ_APP_ID, group: env.REBUILD_GROUP_ACCESS_GROUP, since: env.REBUILD_GROUP_ACCESS_SINCE });
}
const Status = z.object({ version: z.literal(1), epoch: z.string().min(1), sequence: z.number().int().nullable(), connected: z.union([z.literal(0),z.literal(1)]), healthy: z.boolean(), authoritySince: z.iso.datetime(), updatedAt: z.iso.datetime() });
export type AdmissionState = 'allowed'|'login_required'|'qq_required'|'pending'|'removed'|'unavailable'|'conflict';
export type Admission = { mode: 'observe'|'enforce'; state: AdmissionState; allowed: boolean };
type EvidenceRow = { event_type: string; event_at: string; epoch: string; first_at: string; conflicting_receipts: number; outcome: string };
type EvidenceSummary = { conflict: boolean; latestChange?: string; removed: boolean; evidence?: EvidenceRow };
type IdentityRow = { member_ref: string; conflict: number };
const emptyEvidence = (): EvidenceSummary => ({ conflict: false, removed: false });
// Rows arrive in the same event_at/id order for single-account and batch reads.
function accumulate(summary: EvidenceSummary, event: EvidenceRow) {
  if (event.conflicting_receipts || event.outcome === 'identity_conflict') summary.conflict = true;
  if (event.outcome !== 'recorded' || !Number.isFinite(Date.parse(event.event_at))) return;
  if (event.event_type === 'GROUP_MEMBER_ADD' || event.event_type === 'GROUP_MEMBER_REMOVE') {
    summary.latestChange ??= event.event_at;
    if (event.event_at === summary.latestChange && event.event_type === 'GROUP_MEMBER_REMOVE') summary.removed = true;
  }
  if (!summary.evidence && ['GROUP_MEMBER_ADD','GROUP_MESSAGE_CREATE','GROUP_AT_MESSAGE_CREATE'].includes(event.event_type)) summary.evidence = event;
}
function qualify(ids: IdentityRow[], summary: EvidenceSummary, since: string): { state: AdmissionState; confirmedAt: string | null } {
  const result = (state: AdmissionState) => ({ state, confirmedAt: state === 'allowed' ? summary.evidence!.first_at : null });
  if (!ids.length) return result('pending');
  if (ids.length !== 1 || ids[0]!.conflict || summary.conflict) return result('conflict');
  if (summary.removed) return result('removed');
  const evidence = summary.evidence;
  if (!evidence || !Number.isFinite(Date.parse(evidence.first_at)) || Date.parse(evidence.first_at) < Date.parse(since) || Date.parse(evidence.event_at) < Date.parse(since)) return result('pending');
  return result('allowed');
}
/** Durable grants come from recorded events after the fixed activation boundary.
 * Live requests additionally require a healthy observer to fence in-flight REMOVE. */
export function createGroupAdmission(site: DB, config: GroupAdmissionOptions | undefined, now: () => Date) {
  if (config) GroupAdmissionConfig.parse(config);
  const result = (state: AdmissionState): Admission => ({ mode: config!.mode as 'observe'|'enforce', state, allowed: state === 'allowed' });
  function subject(userId: string) {
    if (site.prepare('SELECT 1 FROM privacy_requests WHERE user_id=?').get(userId)) return { state: 'pending' as const };
    const qq = site.prepare("SELECT subject FROM external_identities WHERE provider='qq' AND client_id=? AND user_id=?").get(config!.clientId,userId) as {subject:string}|undefined;
    return qq ? { subject: qq.subject } : { state: 'qq_required' as const };
  }
  function readObserver<T>(read: (db: Database.Database, ref: string) => T): { value: T; available: boolean } | undefined {
    let db: Database.Database | undefined;
    try {
      const directory = lstatSync(config!.directory);
      if (!directory.isDirectory() || directory.isSymbolicLink() || directory.mode & 0o077 || directory.uid !== process.getuid?.()) throw Error('Unsafe observer directory');
      const statusPath = join(config!.directory,'status.json'), databasePath = join(config!.directory,'events.sqlite3');
      const readStatus = () => {
        const stat = lstatSync(statusPath);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.uid !== process.getuid?.() || stat.mode & 0o077 || stat.size > 4096) throw Error('Unsafe observer status');
        return readFileSync(statusPath,'utf8');
      };
      const before = readStatus(), status = Status.parse(JSON.parse(before));
      const age = now().getTime()-Date.parse(status.updatedAt);
      if (age < -1000 || Date.parse(status.authoritySince)>Date.parse(status.updatedAt)) throw Error('Invalid observer time');
      const available = age <= 15000 && status.connected === 1 && status.healthy;
      const file = lstatSync(databasePath);
      if (!file.isFile() || file.isSymbolicLink() || file.nlink !== 1 || file.uid !== process.getuid?.() || file.mode & 0o077) throw Error('Unsafe observer database');
      db = new Database(databasePath,{readonly:true,fileMustExist:true});
      db.pragma('busy_timeout = 100'); db.pragma('query_only = ON');
      const value = db.transaction(() => {
        const meta = db!.prepare('SELECT * FROM observation_meta WHERE id=1').get() as {version:number;app_id:string;client_id:string;group_ref:string;salt:string};
        const ref = createHmac('sha256',meta.salt).update(JSON.stringify([config!.appId,config!.clientId,config!.group])).digest('hex').slice(0,24);
        if (meta.version!==1 || meta.app_id!==config!.appId || meta.client_id!==config!.clientId || meta.group_ref!==ref || !/^[a-f0-9]{64}$/.test(meta.salt)) throw Error('Observer scope mismatch');
        const source = db!.prepare('SELECT epoch,sequence,connected FROM observation_source WHERE id=1').get() as {epoch:string;sequence:number|null;connected:number};
        if (source.connected!==status.connected || source.epoch!==status.epoch || source.sequence!==status.sequence) throw Error('Observer changed');
        return read(db!,ref);
      })();
      if (before!==readStatus()) throw Error('Observer changed during lookup');
      return { value, available };
    } catch { return undefined; }
    finally { db?.close(); }
  }
  function check(userId?: string): Admission | undefined {
    if (!config || config.mode === 'off') return undefined;
    if (!userId) return result('login_required');
    const identity = subject(userId);
    if (identity.state) return result(identity.state);
    const found = readObserver((db,ref) => {
      const ids = db.prepare('SELECT member_ref,conflict FROM observation_identities WHERE group_ref=? AND subject=?').all(ref,identity.subject) as IdentityRow[];
      const summary = emptyEvidence();
      if (ids.length === 1 && !ids[0]!.conflict) for (const event of db.prepare('SELECT event_type,event_at,epoch,first_at,conflicting_receipts,outcome FROM observation_events WHERE group_ref=? AND member_ref=? ORDER BY event_at DESC,id DESC').iterate(ref,ids[0]!.member_ref) as Iterable<EvidenceRow>) accumulate(summary,event);
      return qualify(ids,summary,config.since).state;
    });
    return result(found?.available ? found.value : 'unavailable');
  }
  // One observer snapshot and one streamed event scan for the entire admin list.
  // This shares the single-account evaluator, and creates no grant/session/site write.
  function checkMany(userIds: string[]) {
    const checkedAt = now().toISOString();
    if (!config || config.mode === 'off') return { mode: 'off' as const, available: false, checkedAt, authoritySince: null, accounts: new Map<string, Admission & {confirmedAt: string|null}>() };
    const inputs = userIds.map(id => ({ id, identity: subject(id) }));
    const found = readObserver((db,ref) => {
      const identities = new Map<string, IdentityRow[]>();
      for (const identity of db.prepare('SELECT subject,member_ref,conflict FROM observation_identities WHERE group_ref=?').iterate(ref) as Iterable<IdentityRow & {subject:string}>) identities.set(identity.subject,[...(identities.get(identity.subject) ?? []),identity]);
      const summaries = new Map<string, EvidenceSummary>();
      for (const event of db.prepare('SELECT member_ref,event_type,event_at,epoch,first_at,conflicting_receipts,outcome FROM observation_events WHERE group_ref=? ORDER BY event_at DESC,id DESC').iterate(ref) as Iterable<EvidenceRow & {member_ref:string}>) {
        const summary = summaries.get(event.member_ref) ?? emptyEvidence(); accumulate(summary,event); summaries.set(event.member_ref,summary);
      }
      return new Map(inputs.map(({id,identity}) => {
        const ids = identity.subject ? identities.get(identity.subject) ?? [] : [];
        const summary = ids.length === 1 ? summaries.get(ids[0]!.member_ref) ?? emptyEvidence() : emptyEvidence();
        const access = identity.state ? {state:identity.state,confirmedAt:null} : qualify(ids,summary,config.since);
        return [id,{...result(access.state),confirmedAt:access.confirmedAt}] as const;
      }));
    });
    const accounts = found?.value ?? new Map(inputs.map(({id,identity}) => [id,{...result(identity.state ?? 'unavailable'),confirmedAt:null}]));
    return { mode: config.mode as 'observe'|'enforce', available: found?.available ?? false, checkedAt, authoritySince: config.since, accounts };
  }
  function assert(userId?: string) {
    const access = check(userId);
    if (access?.mode==='enforce' && !access.allowed) throw withApiError(new DomainError('GROUP_ACCESS_REQUIRED', access.state==='removed' ? '已離開群組，面板存取已取消。' : access.state==='unavailable' ? '暫時無法核對群組資格，請稍後重新整理。' : '請使用入群的 QQ 帳號登入；群組資格尚未確認。', access.state==='unavailable'?503:403));
  }
  function snapshot(): Buffer | undefined {
    if (!config || config.mode === 'off') return undefined;
    const directory = lstatSync(config.directory), path = join(config.directory,'events.sqlite3'), file = lstatSync(path);
    if (!directory.isDirectory() || directory.isSymbolicLink() || directory.mode & 0o077 || directory.uid !== process.getuid?.() || !file.isFile() || file.isSymbolicLink() || file.nlink !== 1 || file.uid !== process.getuid?.() || file.mode & 0o077) throw Error('Unsafe observation backup source');
    const source = new Database(path,{readonly:true,fileMustExist:true});
    try {
      source.pragma('busy_timeout = 100'); source.pragma('query_only = ON');
      return source.transaction(()=>{
        const meta = source.prepare('SELECT * FROM observation_meta WHERE id=1').get() as {version:number;app_id:string;client_id:string;group_ref:string;salt:string};
        const ref = createHmac('sha256',meta.salt).update(JSON.stringify([config.appId,config.clientId,config.group])).digest('hex').slice(0,24);
        if (meta.version!==1 || meta.app_id!==config.appId || meta.client_id!==config.clientId || meta.group_ref!==ref) throw Error('Observation backup scope mismatch');
        const bytes = Number(source.pragma('page_count',{simple:true}))*Number(source.pragma('page_size',{simple:true}));
        if (bytes>16*1024*1024) throw Error('Observation backup exceeds bounded snapshot size');
        const raw=source.serialize();raw[18]=1;raw[19]=1;
        const copy=new Database(raw);
        try { if(copy.pragma('integrity_check',{simple:true})!=='ok') throw Error('Observation backup integrity failure'); }
        finally {copy.close();}
        return raw;
      })();
    } finally {source.close();}
  }
  return { check, checkMany, assert, snapshot, enabled: config?.mode==='enforce' };
}
export type GroupAdmission = ReturnType<typeof createGroupAdmission>;
