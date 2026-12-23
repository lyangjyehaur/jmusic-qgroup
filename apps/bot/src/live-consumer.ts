import { existsSync } from 'node:fs';
import type { DB } from '@qgroup/database';
import { botBroadcastTarget, type BotPolicyDefaults } from '@qgroup/domain';
import { originalGroupSource } from '../../api/src/group-original-source';
import { LiveStore } from '../../api/src/live-store';
import { groupDispatchSource, groupedDispatchDatabase } from './dispatch-source';
import { BotOutboxWorker, type OutboxAPI } from './outbox';
import { checkAbort } from './lifecycle';
import { createBotObserver, safeError, type BotObserver } from './observability';
import type { BotConfig } from './config';
import { liveDatabasePath, liveNoticeConfig, liveNoticeSkipReason, prepareLiveNotice } from './live';

// Only the immutable original group's current sealed binding can consume this
// queue. No new platform connection or activity-outbox owner is created.
export class LiveBotConsumer {
  private store?: LiveStore;
  private worker?: BotOutboxWorker;
  private unavailable = false;
  constructor(private db: DB, private config: BotConfig, private api: OutboxAPI,
    private defaults: BotPolicyDefaults = {}, private observer: BotObserver = createBotObserver()) {}
  private source() {
    if (!groupedDispatchDatabase(this.db)) throw Error('Live delivery requires a sealed group binding');
    const original = originalGroupSource(this.db);
    const source = groupDispatchSource(this.db, this.config, this.config.group, true);
    if (!original || source.context.groupId !== original.groupId) throw Error('Live delivery is unavailable for this group');
    const target = botBroadcastTarget(source.config, this.config.group);
    if (target && target !== source.binding?.platformGroupId) throw Error('Live destination differs from the current binding');
    return { ...source, target };
  }
  async poll(signal: AbortSignal) {
    try {
      checkAbort(signal);
      const source = this.source();
      if (!this.store) {
        const path = liveDatabasePath(this.config.database, this.config.liveDatabase);
        if (!existsSync(path)) return;
        this.store = new LiveStore(path, { existing: true });
        const store = this.store;
        this.worker = new BotOutboxWorker(this.db, liveNoticeConfig(this.config), this.api, {
          observer: this.observer, policyDefaults: this.defaults, storage: store.outbox(), originalPacing: true,
          context: () => this.source().context,
          policy: () => { const current = this.source(); return { revision: current.revision, config: current.config, authority: current.authority }; },
          skipReason: (row, policy, now) => liveNoticeSkipReason(store, row, policy, this.config, now),
          prepare: row => prepareLiveNotice(store, row, this.config),
        });
      }
      this.store.bindNotificationTarget(source.target);
      this.store.pruneNotices(Date.now());
      const result = await this.worker!.pollOnce(signal);
      this.unavailable = false;
      return result;
    } catch (error) {
      checkAbort(signal);
      if (!this.unavailable) this.observer.event('live_monitor_unavailable', safeError(error));
      this.unavailable = true;
      this.close();
    }
  }
  close() { this.store?.close(); this.store = undefined; this.worker = undefined; }
}
