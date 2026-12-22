import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { LiveRoomId } from '@qgroup/contracts';
import type { OutboxRow, markOutbox } from '../../bot/src/outbox-store';

export const LIVE_NOTICE_TTL_MS = 10 * 60000;
const stamp = (date: Date) => date.toISOString().slice(0,19)+'+00:00';
export const LiveNotice = z.object({roomId:LiveRoomId,sessionId:z.string().uuid(),notificationRevision:z.number().int().positive(),startedAt:z.number().int(),expiresAt:z.number().int()}).strict();
export type Notice = z.infer<typeof LiveNotice>;
export function noticeOf(row: Pick<OutboxRow,'payload_json'>): Notice { return LiveNotice.parse(JSON.parse(row.payload_json)._live); }

export function initializeLiveNotifications(db: Database.Database) {
  db.exec(`
    ALTER TABLE live_rooms ADD COLUMN session_id TEXT;
    CREATE TABLE live_notifications(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL,revision INTEGER NOT NULL,target TEXT NOT NULL DEFAULT '');
    INSERT INTO live_notifications(id,enabled,revision) VALUES(1,0,1);
    CREATE TABLE live_bot_outbox(
      id INTEGER PRIMARY KEY AUTOINCREMENT,session_id TEXT NOT NULL UNIQUE,
      event_id TEXT,poll_id TEXT,kind TEXT NOT NULL DEFAULT 'live_started',channel TEXT NOT NULL DEFAULT 'group',target TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL,due_at TEXT,retry_at TEXT,status TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,
      claim_token TEXT NOT NULL DEFAULT '',claimed_at TEXT,created_at TEXT NOT NULL,last_error TEXT NOT NULL DEFAULT '',
      sent_at TEXT,simulated_at TEXT,delivered_payload_json TEXT,request_started INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX live_bot_pending ON live_bot_outbox(status,due_at);
    UPDATE live_schema SET version=2;
  `);
}

/** No business-schema changes and no second monitor. All claims are fenced by a token. */
// The live queue is independent of the activity delivery worker.
interface OutboxStorage {
  claim(now: Date, timeout: number, batch: number): OutboxRow[];
  owns(row: OutboxRow): boolean;
  renew(row: OutboxRow, now: Date): boolean;
  beforeRequest?(row: OutboxRow): void;
  hasStartedRequest?(row: OutboxRow): boolean;
  mark(row: OutboxRow, now: Date, status: string, error: string, options: Parameters<typeof markOutbox>[5]): boolean;
}
export class LiveOutboxStorage implements OutboxStorage {
  constructor(private db: Database.Database) {}
  claim(now: Date, timeout: number, batch: number): OutboxRow[] {
    if(!Number.isSafeInteger(batch)||batch<1||!Number.isFinite(timeout)||timeout<1)throw Error('Invalid live outbox limits');
    return this.db.transaction(()=>{
      const at=stamp(now),stale=stamp(new Date(now.getTime()-timeout*1000));
      // A crash after beginning a platform request is uncertain, never an automatic resend.
      this.db.prepare("UPDATE live_bot_outbox SET status='skipped',last_error='程序中斷，投遞結果未確認，需人工核對；禁止自動重送' WHERE status='sending' AND request_started=1 AND (claimed_at IS NULL OR claimed_at<=?)").run(stale);
      const rows=this.db.prepare("SELECT * FROM live_bot_outbox WHERE (status='pending' AND (due_at IS NULL OR due_at<=?) AND (retry_at IS NULL OR retry_at<=?)) OR (status='sending' AND request_started=0 AND (claimed_at IS NULL OR claimed_at<=?)) ORDER BY COALESCE(due_at,created_at),id LIMIT ?").all(at,at,stale,batch) as OutboxRow[];
      for(const row of rows){
        row.claim_token=randomUUID().replaceAll('-','');
        this.db.prepare("UPDATE live_bot_outbox SET status='sending',claimed_at=?,claim_token=?,target=? WHERE id=?").run(at,row.claim_token,row.target,row.id);
      }
      return rows;
    }).immediate();
  }
  owns(row: OutboxRow) { return !!this.db.prepare("SELECT 1 FROM live_bot_outbox WHERE id=? AND status='sending' AND claim_token=?").get(row.id,row.claim_token); }
  renew(row: OutboxRow, now: Date) { return this.db.prepare("UPDATE live_bot_outbox SET claimed_at=? WHERE id=? AND status='sending' AND claim_token=?").run(stamp(now),row.id,row.claim_token).changes===1; }
  beforeRequest(row: OutboxRow) { if(this.db.prepare("UPDATE live_bot_outbox SET request_started=1 WHERE id=? AND status='sending' AND claim_token=?").run(row.id,row.claim_token).changes!==1)throw new DOMException('Claim lost','AbortError'); }
  hasStartedRequest(row:OutboxRow) {return !!this.db.prepare("SELECT 1 FROM live_bot_outbox WHERE id=? AND status='sending' AND claim_token=? AND request_started=1").get(row.id,row.claim_token);}
  mark(row: OutboxRow, now: Date, status: string, error: string, options: Parameters<typeof markOutbox>[5]={}) {
    return this.db.prepare("UPDATE live_bot_outbox SET status=?,last_error=?,sent_at=?,retry_at=?,simulated_at=?,delivered_payload_json=?,attempts=attempts+?,request_started=CASE WHEN ?='pending' THEN 0 ELSE request_started END WHERE id=? AND status='sending' AND claim_token=?").run(status,Array.from(error).slice(0,300).join(''),options.sent?stamp(now):null,options.retryAt??null,options.simulated?stamp(now):null,options.payload?JSON.stringify(options.payload):null,Number(!!options.failure),status,row.id,row.claim_token).changes===1;
  }
}
