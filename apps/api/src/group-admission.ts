import Database from 'better-sqlite3';
import { createHmac } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import type { DB } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { withApiError } from './error-display';

export const GroupAdmissionConfig = z.object({ mode: z.enum(['off','observe','enforce']), directory: z.string().refine(isAbsolute), appId: z.string().min(1), clientId: z.string().regex(/^\d+$/), group: z.string().min(1) }).strict();
export type GroupAdmissionOptions = z.infer<typeof GroupAdmissionConfig>;
export function groupAdmissionConfig(env: NodeJS.ProcessEnv): GroupAdmissionOptions | undefined {
  const mode = env.REBUILD_GROUP_ACCESS_MODE ?? 'off';
  if (mode === 'off') return undefined;
  return GroupAdmissionConfig.parse({ mode, directory: env.REBUILD_GROUP_ACCESS_DIRECTORY, appId: env.REBUILD_GROUP_ACCESS_BOT_APP_ID, clientId: env.REBUILD_GROUP_ACCESS_QQ_APP_ID, group: env.REBUILD_GROUP_ACCESS_GROUP });
}
const Status = z.object({ version: z.literal(1), epoch: z.string().min(1), sequence: z.number().int().nullable(), connected: z.literal(1), healthy: z.literal(true), authoritySince: z.iso.datetime(), updatedAt: z.iso.datetime() });
export type AdmissionState = 'allowed'|'login_required'|'qq_required'|'pending'|'removed'|'unavailable'|'conflict';
export type Admission = { mode: 'observe'|'enforce'; state: AdmissionState; allowed: boolean };
/** Read-only, uncached per-request qualification; never adopts a roster baseline. */
export function createGroupAdmission(site: DB, config: GroupAdmissionOptions | undefined, now: () => Date) {
  if (config) GroupAdmissionConfig.parse(config);
  function check(userId?: string): Admission | undefined {
    if (!config || config.mode === 'off') return undefined;
    const result = (state: AdmissionState): Admission => ({mode: config.mode as 'observe'|'enforce', state, allowed: state === 'allowed'});
    if (!userId) return result('login_required');
    if (site.prepare('SELECT 1 FROM privacy_requests WHERE user_id=?').get(userId)) return result('pending');
    const qq = site.prepare("SELECT subject FROM external_identities WHERE provider='qq' AND client_id=? AND user_id=?").get(config.clientId,userId) as {subject:string}|undefined;
    if (!qq) return result('qq_required');
    let db: Database.Database | undefined;
    try {
      const directory = lstatSync(config.directory);
      if (!directory.isDirectory() || directory.isSymbolicLink() || directory.mode & 0o077 || directory.uid !== process.getuid?.()) throw Error('Unsafe observer directory');
      const statusPath = join(config.directory,'status.json'), databasePath = join(config.directory,'events.sqlite3');
      const readStatus = () => {
        const stat = lstatSync(statusPath);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.uid !== process.getuid?.() || stat.mode & 0o077 || stat.size > 4096) throw Error('Unsafe observer status');
        return readFileSync(statusPath,'utf8');
      };
      const before = readStatus(), status = Status.parse(JSON.parse(before));
      const age = now().getTime()-Date.parse(status.updatedAt);
      if (age < -1000 || age > 15000 || Date.parse(status.authoritySince)>Date.parse(status.updatedAt)) throw Error('Expired observer status');
      const file = lstatSync(databasePath);
      if (!file.isFile() || file.isSymbolicLink() || file.nlink !== 1 || file.uid !== process.getuid?.() || file.mode & 0o077) throw Error('Unsafe observer database');
      db = new Database(databasePath,{readonly:true,fileMustExist:true});
      db.pragma('busy_timeout = 100'); db.pragma('query_only = ON');
      const state = db.transaction((): AdmissionState => {
        const meta = db!.prepare('SELECT * FROM observation_meta WHERE id=1').get() as {version:number;app_id:string;client_id:string;group_ref:string;salt:string};
        const ref = createHmac('sha256',meta.salt).update(JSON.stringify([config.appId,config.clientId,config.group])).digest('hex').slice(0,24);
        if (meta.version!==1 || meta.app_id!==config.appId || meta.client_id!==config.clientId || meta.group_ref!==ref || !/^[a-f0-9]{64}$/.test(meta.salt)) throw Error('Observer scope mismatch');
        const source = db!.prepare('SELECT epoch,sequence,connected FROM observation_source WHERE id=1').get() as {epoch:string;sequence:number|null;connected:number};
        if (source.connected!==1 || source.epoch!==status.epoch || source.sequence!==status.sequence) throw Error('Observer changed');
        const ids = db!.prepare('SELECT member_ref,conflict FROM observation_identities WHERE group_ref=? AND subject=?').all(ref,qq.subject) as {member_ref:string;conflict:number}[];
        if (!ids.length) return 'pending';
        if (ids.length!==1 || ids[0]!.conflict) return 'conflict';
        const events = db!.prepare("SELECT event_type,event_at,epoch,first_at,conflicting_receipts,outcome FROM observation_events WHERE group_ref=? AND member_ref=? ORDER BY event_at DESC,id DESC").all(ref,ids[0]!.member_ref) as {event_type:string;event_at:string;epoch:string;first_at:string;conflicting_receipts:number;outcome:string}[];
        if (events.some(e=>e.conflicting_receipts || e.outcome==='identity_conflict')) return 'conflict';
        const trusted = events.filter(e=>e.outcome==='recorded' && Number.isFinite(Date.parse(e.event_at)));
        const changes = trusted.filter(e=>e.event_type==='GROUP_MEMBER_ADD'||e.event_type==='GROUP_MEMBER_REMOVE');
        const latestTime = changes[0]?.event_at;
        if (latestTime && changes.some(e=>e.event_at===latestTime && e.event_type==='GROUP_MEMBER_REMOVE')) return 'removed';
        // A message after departure never overrides REMOVE; only a newer ADD can.
        const evidence = trusted.find(e=>e.event_type==='GROUP_MEMBER_ADD'||e.event_type==='GROUP_MESSAGE_CREATE'||e.event_type==='GROUP_AT_MESSAGE_CREATE');
        if (!evidence || evidence.epoch!==status.epoch || Date.parse(evidence.first_at)<Date.parse(status.authoritySince) || Date.parse(evidence.event_at)<Date.parse(status.authoritySince)) return 'pending';
        return 'allowed';
      })();
      if (before!==readStatus()) throw Error('Observer changed during lookup');
      return result(state);
    } catch { return result('unavailable'); }
    finally { db?.close(); }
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
  return { check, assert, snapshot, enabled: config?.mode==='enforce' };
}
export type GroupAdmission = ReturnType<typeof createGroupAdmission>;
