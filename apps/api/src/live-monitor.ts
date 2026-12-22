import { createHash, randomUUID } from 'node:crypto';
import { LiveRoom, LiveRooms } from '@qgroup/contracts';
import { type LiveProvider, type RoomEvent, liveError } from './bilibili-provider';
import { LiveStore, type WatchedRoom } from './live-store';

export const LIVE_REFRESH_MS = 180000;
export const LIVE_STALE_MS = 360000;
type Runtime = { roomId: number; revision: number; abort: AbortController; stop?: () => void; fetching: boolean; connecting: boolean; connected: boolean; nextFetch: number; nextConnect: number; failures: number; lastFetch: number; events: number };
export function liveView(store: LiveStore, admin: boolean, now: number) {
  const monitoring = store.monitoring(now);
  const rows = store.list().map(room => {
    const snapshot = room.snapshot, age = snapshot ? now - Date.parse(snapshot.checkedAt) : Infinity;
    const fresh = monitoring && room.enabled && age >= 0 && age <= LIVE_STALE_MS;
    return LiveRoom.parse({ roomId: room.roomId, enabled: room.enabled, position: room.position, revision: room.revision,
      name: snapshot?.name ?? '', title: snapshot?.title ?? '', hasCover: !!snapshot?.coverSource,
      coverVersion: snapshot?.coverSource ? createHash('sha256').update(snapshot.coverSource + ':' + snapshot.checkedAt).digest('hex').slice(0,16) : '',
      status: fresh ? snapshot!.liveStatus === 1 ? 'live' : snapshot!.liveStatus === 2 ? 'replay' : 'offline' : 'unknown',
      checkedAt: snapshot?.checkedAt ?? null, connection: !room.enabled ? 'disabled' : monitoring ? room.connection : 'disconnected',
      error: room.error ?? (room.enabled && !fresh ? 'unavailable' : null),
    });
  });
  return LiveRooms.parse({ items: admin ? rows : rows.filter(room => room.enabled && room.status === 'live'), unavailable: rows.filter(room => room.enabled && room.status === 'unknown').length, monitoring });
}
/** A SQLite lease elects one monitor; every late write checks the lease and config revision. */
export class LiveMonitor {
  readonly owner = randomUUID();
  private rooms = new Map<number, Runtime>();
  private timer?: ReturnType<typeof setInterval>;
  private stopped = false;
  constructor(private store: LiveStore, private provider: LiveProvider, private now: () => number = Date.now, private random: () => number = Math.random) {}
  start() { this.tick(); this.timer = setInterval(() => this.tick(), 5000); this.timer.unref(); }
  private valid(runtime: Runtime) { try { return !this.stopped && !runtime.abort.signal.aborted && this.rooms.get(runtime.roomId) === runtime && this.store.owns(this.owner, this.now()) && this.store.get(runtime.roomId)?.revision === runtime.revision && this.store.get(runtime.roomId)?.enabled; } catch { return false; } }
  private retire(runtime: Runtime) { runtime.abort.abort(); runtime.stop?.(); this.rooms.delete(runtime.roomId); }
  tick() {
    if (this.stopped) return;
    try {
      if (!this.store.lease(this.owner, this.now())) { for (const runtime of this.rooms.values()) this.retire(runtime); return; }
      const configured = this.store.list();
      for (const runtime of this.rooms.values()) if (!configured.some(room => room.roomId === runtime.roomId && room.enabled && room.revision === runtime.revision)) this.retire(runtime);
      for (const room of configured.filter(room => room.enabled)) {
        let runtime = this.rooms.get(room.roomId);
        if (!runtime) { runtime = { roomId: room.roomId, revision: room.revision, abort: new AbortController(), fetching: false, connecting: false, connected: false, nextFetch: 0, nextConnect: 0, failures: 0, lastFetch: 0, events: 0 }; this.rooms.set(room.roomId, runtime); }
        if (room.refreshRequested && !runtime.fetching && this.now() - runtime.lastFetch >= 10000 && this.store.takeRefresh(room.roomId, this.owner, this.now())) runtime.nextFetch = 0;
        if (!runtime.fetching && this.now() >= runtime.nextFetch) void this.refresh(runtime);
        if (!runtime.connecting && !runtime.connected && this.now() >= runtime.nextConnect) void this.connect(runtime);
      }
    } catch { for (const runtime of this.rooms.values()) this.retire(runtime); }
  }
  private saveState(runtime: Runtime, error: WatchedRoom['error'] = null) { try { if (this.valid(runtime)) this.store.state(runtime.roomId, this.owner, runtime.revision, this.now(), runtime.connected ? 'connected' : runtime.connecting ? 'connecting' : 'disconnected', error); } catch { this.retire(runtime); } }
  private async refresh(runtime: Runtime) {
    runtime.fetching = true; runtime.lastFetch = this.now(); const events = runtime.events;
    try {
      const snapshot = await this.provider.snapshot(runtime.roomId, runtime.abort.signal);
      if (!this.valid(runtime)) return;
      if (snapshot.roomId !== runtime.roomId) throw Error('Mismatched live room');
      if (events !== runtime.events) { runtime.nextFetch = this.now() + 2000; return; }
      this.store.update(snapshot, this.owner, runtime.revision, this.now()); runtime.nextFetch = this.now() + LIVE_REFRESH_MS;
    } catch (error) {
      if (this.valid(runtime)) { this.saveState(runtime, liveError(error)); runtime.nextFetch = this.now() + (liveError(error) === 'rate_limited' ? 120000 : 30000); }
    } finally { runtime.fetching = false; }
  }
  private event(runtime: Runtime, event: RoomEvent) {
    try {
    if (!this.valid(runtime)) return;
    runtime.events++;
    const snapshot = this.store.get(runtime.roomId)?.snapshot;
    if (snapshot && event.type !== 'change') this.store.update({ ...snapshot, liveStatus: event.type === 'live' ? 1 : 0, checkedAt: new Date(this.now()).toISOString() }, this.owner, runtime.revision, this.now(),'event');
    // Title events do not renew the live-status freshness. The HTTP read fetches cover as well.
    if (snapshot && event.type === 'change' && event.title !== undefined) this.store.update({ ...snapshot, title: event.title }, this.owner, runtime.revision, this.now());
    runtime.nextFetch = Math.min(runtime.nextFetch, this.now() + 2000);
    } catch { this.retire(runtime); }
  }
  private async connect(runtime: Runtime) {
    runtime.connecting = true; this.saveState(runtime, this.store.get(runtime.roomId)?.error);
    const closed = (error: ReturnType<typeof liveError>) => {
      if (!this.valid(runtime)) return;
      runtime.connected = false; runtime.connecting = false; runtime.stop = undefined;
      runtime.nextConnect = this.now() + (error === 'rate_limited' ? 120000 : Math.min(60000, 9000 * 2 ** Math.min(runtime.failures++,3)) + Math.floor(this.random() * 1000));
      this.saveState(runtime, error);
    };
    try {
      const stop = await this.provider.connect(runtime.roomId, runtime.abort.signal, {
        connected: () => { if (!this.valid(runtime)) return; runtime.connecting = false; runtime.connected = true; runtime.failures = 0; this.saveState(runtime); runtime.nextFetch = Math.min(runtime.nextFetch, this.now() + 2000); },
        event: event => this.event(runtime, event), closed,
      });
      if (this.valid(runtime) && (runtime.connecting || runtime.connected)) runtime.stop = stop; else stop();
    } catch (error) { closed(liveError(error)); }
  }
  stop() { this.stopped = true; clearInterval(this.timer); for (const runtime of this.rooms.values()) this.retire(runtime); this.store.release(this.owner); }
}
