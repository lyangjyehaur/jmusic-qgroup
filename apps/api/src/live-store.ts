import Database from 'better-sqlite3';
import { chmodSync, closeSync, existsSync, lstatSync, mkdirSync, openSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { LiveSnapshot, LiveRoomResult, LiveNotifications } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { initializeLiveNotifications, LiveOutboxStorage, LIVE_NOTICE_TTL_MS, type Notice } from './live-notifications-store';

export type Snapshot = z.infer<typeof LiveSnapshot>;
export type WatchedRoom = { roomId: number; enabled: boolean; position: number; revision: number; snapshot: Snapshot | null; error: string | null; connection: 'connected'|'connecting'|'disconnected'; refreshRequested: boolean };
type Row = { room_id: number; enabled: number; position: number; revision: number; snapshot: string | null; error: string | null; connection: WatchedRoom['connection']; refresh_requested: number };
const fail = (code: string, message: string, status = 409): never => { throw new DomainError(code, message, status); };

/** This database is independent of the board schema and contains no login or bot credentials. */
export class LiveStore {
  private db: Database.Database;
  constructor(path = ':memory:', options: {existing?:boolean;readonly?:boolean} = {}) {
    if (path !== ':memory:') {
      if(!options.existing&&!options.readonly)mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      let parent = resolve(dirname(path));
      for (;;) { if (lstatSync(parent).isSymbolicLink()) throw Error('Unsafe live monitor storage parent'); const next=dirname(parent); if(next===parent)break; parent=next; }
      if (!existsSync(path) && !options.existing && !options.readonly) { try { closeSync(openSync(path, 'wx', 0o600)); } catch (error) { if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error; } }
      const info = lstatSync(path);
      if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.uid !== process.getuid?.() || info.mode & 0o077) throw Error('Unsafe live monitor storage');
    }
    this.db = new Database(path,{readonly:options.readonly??false,fileMustExist:!!(options.existing||options.readonly)});
    try {
      this.db.pragma('busy_timeout = 5000');
      if(options.existing||options.readonly){
        if((this.db.prepare('SELECT version FROM live_schema').get() as {version:number}|undefined)?.version!==2)throw Error('Unsupported live monitor storage');
        if(options.readonly)this.db.pragma('query_only = ON');
        return;
      }
      this.db.pragma('journal_mode = WAL');
      this.db.transaction(() => {
      const tables = this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
      const version=tables.length?(this.db.prepare('SELECT version FROM live_schema').get() as {version:number}|undefined)?.version:1;
      if(version!==1&&version!==2)throw Error('Unsupported live monitor storage');
      if (!tables.length) this.db.exec(`
        CREATE TABLE live_schema(version INTEGER NOT NULL); INSERT INTO live_schema VALUES(1);
        CREATE TABLE live_rooms(room_id INTEGER PRIMARY KEY, enabled INTEGER NOT NULL, position INTEGER NOT NULL, revision INTEGER NOT NULL, snapshot TEXT, error TEXT, connection TEXT NOT NULL DEFAULT 'disconnected', refresh_requested INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE live_receipts(actor TEXT NOT NULL, request_key TEXT NOT NULL, digest TEXT NOT NULL, result TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(actor,request_key));
        CREATE TABLE live_lease(id INTEGER PRIMARY KEY CHECK(id=1), owner TEXT NOT NULL, until_ms INTEGER NOT NULL);
      `);
      if(version===1)initializeLiveNotifications(this.db);
      }).immediate();
      if (path !== ':memory:') chmodSync(path, 0o600);
    } catch (error) { this.db.close(); throw error; }
  }
  list(): WatchedRoom[] {
    return (this.db.prepare('SELECT * FROM live_rooms ORDER BY position,room_id').all() as Row[]).map(row => ({
      roomId: row.room_id, enabled: !!row.enabled, position: row.position, revision: row.revision,
      snapshot: row.snapshot ? LiveSnapshot.parse(JSON.parse(row.snapshot)) : null, error: row.error, connection: row.connection, refreshRequested: !!row.refresh_requested,
    }));
  }
  get(id: number) { return this.list().find(room => room.roomId === id); }
  receipt(actor: string, key: string, input: unknown) {
    const digest = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const saved = this.db.prepare('SELECT digest,result FROM live_receipts WHERE actor=? AND request_key=?').get(actor, key) as { digest: string; result: string } | undefined;
    if (saved && saved.digest !== digest) fail('LIVE_REQUEST_CHANGED', '原請求已使用其他內容，請重新讀取後再操作');
    return saved ? LiveRoomResult.parse(JSON.parse(saved.result)) : undefined;
  }
  mutate(actor: string, key: string, input: unknown, change: () => z.infer<typeof LiveRoomResult>, now: number) {
    return this.db.transaction(() => {
      const replay = this.receipt(actor, key, input); if (replay) return replay;
      this.db.prepare('DELETE FROM live_receipts WHERE created_at<?').run(now - 30 * 86400000);
      if ((this.db.prepare('SELECT count(*) AS n FROM live_receipts').get() as { n: number }).n >= 2000) fail('LIVE_RECEIPTS_FULL', '操作紀錄已達上限，請聯絡維護者', 429);
      const result = LiveRoomResult.parse(change());
      this.db.prepare('INSERT INTO live_receipts VALUES(?,?,?,?,?)').run(actor, key, createHash('sha256').update(JSON.stringify(input)).digest('hex'), JSON.stringify(result), now);
      return result;
    }).immediate();
  }
  add(snapshot: Snapshot) {
    if (this.get(snapshot.roomId)) fail('LIVE_ROOM_EXISTS', '這個直播間已在監控名單中');
    if (this.list().length >= 100) fail('LIVE_ROOMS_FULL', '監控名單最多可加入 100 個直播間');
    this.db.prepare('INSERT INTO live_rooms(room_id,enabled,position,revision,snapshot,session_id) VALUES(?,1,?,1,?,?)').run(snapshot.roomId, this.list().length, JSON.stringify(LiveSnapshot.parse(snapshot)),snapshot.liveStatus===1?randomUUID():null);
    return { roomId: snapshot.roomId, command: 'add' as const, revision: 1 };
  }
  set(id: number, revision: number, enabled: boolean, position: number) {
    this.checkRevision(id, revision);
    this.db.prepare("UPDATE live_rooms SET enabled=?,position=?,revision=revision+1,snapshot=CASE WHEN enabled<>? THEN NULL ELSE snapshot END,session_id=CASE WHEN enabled<>? THEN NULL ELSE session_id END,error=NULL,connection='disconnected' WHERE room_id=?").run(Number(enabled), position, Number(enabled), Number(enabled), id);
    return { roomId: id, command: 'set' as const, revision: revision + 1 };
  }
  delete(id: number, revision: number) {
    this.checkRevision(id, revision); this.db.prepare('DELETE FROM live_rooms WHERE room_id=?').run(id);
    return { roomId: id, command: 'delete' as const, revision: revision + 1 };
  }
  private checkRevision(id: number, revision: number) {
    const room = this.get(id);
    if (!room) return fail('LIVE_ROOM_NOT_FOUND', '直播間已從名單移除', 404);
    if (room.revision !== revision) fail('LIVE_ROOM_CHANGED', '名單已被其他管理員修改，請重新讀取');
  }
  update(snapshot: Snapshot, owner: string, revision: number, now: number, source:'snapshot'|'event'='snapshot') {
    LiveSnapshot.parse(snapshot);
    return this.db.transaction(()=>{
      const previous=this.get(snapshot.roomId);
      if(!previous?.enabled||previous.revision!==revision||!this.owns(owner,now))return false;
      const prior=previous.snapshot,age=prior?now-Date.parse(prior.checkedAt):Infinity;
      let session=this.session(snapshot.roomId);
      if(snapshot.liveStatus===1&&(prior?.liveStatus!==1||!session))session=randomUUID();
      this.db.prepare('UPDATE live_rooms SET snapshot=?,session_id=?,error=NULL WHERE room_id=?').run(JSON.stringify(snapshot),session,snapshot.roomId);
      const settings=this.notifications();
      // Unknown/stale/startup snapshots establish a baseline. Errors never fabricate an offline state.
      if(settings.enabled&&snapshot.liveStatus===1&&prior&&prior.liveStatus!==1&&(source==='event'||age>=0&&age<=360000)){
        const notice:Notice={roomId:snapshot.roomId,sessionId:session!,notificationRevision:settings.revision,startedAt:now,expiresAt:now+LIVE_NOTICE_TTL_MS};
        this.pruneNotices(now);
        if((this.db.prepare('SELECT count(*) AS n FROM live_bot_outbox').get() as {n:number}).n>=10000)throw Error('Live notification storage full');
        this.db.prepare('INSERT OR IGNORE INTO live_bot_outbox(session_id,target,payload_json,due_at,created_at) VALUES(?,?,?,?,?)').run(session,this.notificationTarget(),JSON.stringify({_live:notice}),new Date(now+8000).toISOString().slice(0,19)+'+00:00',new Date(now).toISOString().slice(0,19)+'+00:00');
      }
      return true;
    }).immediate();
  }
  notifications() { const row=this.db.prepare('SELECT enabled,revision FROM live_notifications WHERE id=1').get() as {enabled:number;revision:number};return LiveNotifications.parse({...row,enabled:!!row.enabled}); }
  notificationReceipt(actor:string,key:string,input:unknown) {
    const row=this.db.prepare('SELECT digest,result FROM live_receipts WHERE actor=? AND request_key=?').get('notify:'+actor,key) as {digest:string;result:string}|undefined;
    if(row&&row.digest!==createHash('sha256').update(JSON.stringify(input)).digest('hex'))fail('LIVE_REQUEST_CHANGED','原請求已使用其他內容，請重新讀取後再操作');
    return row?LiveNotifications.parse(JSON.parse(row.result)):undefined;
  }
  setNotifications(actor:string,key:string,input:z.infer<typeof LiveNotifications>,now:number) {
    return this.db.transaction(()=>{
      const replay=this.notificationReceipt(actor,key,input);if(replay)return replay;
      this.db.prepare('DELETE FROM live_receipts WHERE created_at<?').run(now-30*86400000);
      if((this.db.prepare('SELECT count(*) AS n FROM live_receipts').get() as {n:number}).n>=2000)fail('LIVE_RECEIPTS_FULL','操作紀錄已達上限，請聯絡維護者',429);
      const current=this.notifications();if(input.revision!==current.revision)fail('LIVE_SETTINGS_CHANGED','通知設定已變更，請重新讀取');
      const result={enabled:input.enabled,revision:current.revision+1};
      this.db.prepare('UPDATE live_notifications SET enabled=?,revision=? WHERE id=1').run(Number(result.enabled),result.revision);
      this.db.prepare('INSERT INTO live_receipts VALUES(?,?,?,?,?)').run('notify:'+actor,key,createHash('sha256').update(JSON.stringify(input)).digest('hex'),JSON.stringify(result),now);
      return result;
    }).immediate();
  }
  session(roomId:number) { return (this.db.prepare('SELECT session_id FROM live_rooms WHERE room_id=?').get(roomId) as {session_id:string|null}|undefined)?.session_id??null; }
  notificationTarget() {return (this.db.prepare('SELECT target FROM live_notifications WHERE id=1').get() as {target:string}).target;}
  bindNotificationTarget(target:string) {this.db.prepare('UPDATE live_notifications SET target=? WHERE id=1').run(target);}
  outbox() {return new LiveOutboxStorage(this.db);}
  pruneNotices(now:number) {
    this.db.prepare("DELETE FROM live_bot_outbox WHERE status IN ('sent','skipped','failed') AND NOT(status='skipped' AND request_started=1) AND created_at<?").run(new Date(now-30*86400000).toISOString().slice(0,19)+'+00:00');
  }
  state(id: number, owner: string, revision: number, now: number, connection: WatchedRoom['connection'], error: string | null) { this.db.prepare('UPDATE live_rooms SET connection=?,error=? WHERE room_id=? AND enabled=1 AND revision=? AND EXISTS(SELECT 1 FROM live_lease WHERE owner=? AND until_ms>?)').run(connection, error, id, revision, owner, now); }
  requestRefresh(id: number) { if (!this.get(id)?.enabled) fail('LIVE_ROOM_DISABLED','請先啟用直播間監控'); this.db.prepare('UPDATE live_rooms SET refresh_requested=1 WHERE room_id=?').run(id); }
  takeRefresh(id: number, owner: string, now: number) { return this.db.prepare('UPDATE live_rooms SET refresh_requested=0 WHERE room_id=? AND refresh_requested=1 AND EXISTS(SELECT 1 FROM live_lease WHERE owner=? AND until_ms>?)').run(id,owner,now).changes > 0; }
  lease(owner: string, now: number) {
    return this.db.transaction(() => {
      const row = this.db.prepare('SELECT owner,until_ms FROM live_lease WHERE id=1').get() as { owner: string; until_ms: number } | undefined;
      if (row && row.owner !== owner && row.until_ms > now) return false;
      this.db.prepare('INSERT INTO live_lease VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,until_ms=excluded.until_ms').run(owner, now + 30000);
      return true;
    }).immediate();
  }
  owns(owner: string, now: number) { return !!this.db.prepare('SELECT 1 FROM live_lease WHERE id=1 AND owner=? AND until_ms>?').get(owner, now); }
  monitoring(now: number) { return !!this.db.prepare('SELECT 1 FROM live_lease WHERE id=1 AND until_ms>?').get(now); }
  release(owner: string) { this.db.prepare('DELETE FROM live_lease WHERE owner=?').run(owner); }
  close() { if (this.db.open) this.db.close(); }
}
