import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, openSync, closeSync, fsyncSync, readFileSync, renameSync, writeFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { requireGroupService, withGroupTransaction, type DB } from '@qgroup/database';
import { GroupId } from '@qgroup/contracts';
import { readGroupNameEvents } from './group-public-api';
import { groupNameWebhookConfig, webhookMAC } from './group-name-webhook';
export interface ScopedGroupNameWebhookConfig { groupId:string; credential:string; url:string; secret:string; stateFile:string }
function validateConfig(value:ScopedGroupNameWebhookConfig){
  GroupId.parse(value.groupId);
  if(!/^[A-Za-z0-9_-]{32,128}$/.test(value.credential))throw Error('Invalid scoped group name credential');
  groupNameWebhookConfig({REBUILD_GROUP_NAME_WEBHOOK_URL:value.url,REBUILD_GROUP_NAME_WEBHOOK_SECRET:value.secret},value.stateFile);
}
/** Explicit private configuration; old shared keys/states are never adopted. */
export function scopedGroupNameWebhookConfigs(path:string|undefined):ScopedGroupNameWebhookConfig[]{
  if(path===undefined)return [];
  try{
    if(!isAbsolute(path)||statSync(path).mode&0o077)throw Error();
    const raw=JSON.parse(readFileSync(path,'utf8'));
    if(raw.version!==2||Object.keys(raw).sort().join(',')!=='groups,version'||!Array.isArray(raw.groups)||raw.groups.length>100)throw Error();
    for(const group of raw.groups){if(Object.keys(group).sort().join(',')!=='credential,groupId,secret,stateFile,url')throw Error();validateConfig(group);}
    if(new Set(raw.groups.map((g:ScopedGroupNameWebhookConfig)=>g.secret)).size!==raw.groups.length)throw Error();
    if(new Set(raw.groups.map((g:ScopedGroupNameWebhookConfig)=>g.groupId)).size!==raw.groups.length||new Set(raw.groups.map((g:ScopedGroupNameWebhookConfig)=>g.stateFile)).size!==raw.groups.length)throw Error();
    return raw.groups;
  }catch{throw Error('Invalid private scoped group name webhook configuration');}
}
interface State { version: 2; groupId: string; binding: string; fingerprint: string; pendingId: string | null; deliveredAt: string | null }
/** One durable, coalesced invalidation. Business writes never await the network. */
export class ScopedGroupNameWebhook {
  private state: State;
  private timer?: ReturnType<typeof setTimeout>;
  private request?: AbortController;
  private closed = false;
  private dirty = false;
  private failures = 0;
  constructor(private db: DB, private config: ScopedGroupNameWebhookConfig, private report: (event: string) => void, private fetcher: typeof fetch = fetch) {
    validateConfig(config);
    this.config=Object.freeze({...config});
    const context=requireGroupService(db,config.groupId,config.credential,'group_name');
    const lineage=(db.prepare('SELECT lineage_id FROM rebuild_storage WHERE id=1').get() as {lineage_id:string}).lineage_id;
    const binding=createHash('sha256').update(JSON.stringify({groupId:config.groupId,lineage,url:config.url,credentialHash:context.credentialHash,secretHash:createHash('sha256').update(config.secret).digest('hex')})).digest('hex');
    this.state={version:2,groupId:config.groupId,binding,fingerprint:'',pendingId:null,deliveredAt:null};
    if(existsSync(config.stateFile)){
      try{
        if(statSync(config.stateFile).mode&0o077)throw Error();
        const state=JSON.parse(readFileSync(config.stateFile,'utf8')) as State;
        if(state.version!==2||state.groupId!==config.groupId||state.binding!==binding||!/^[a-f0-9]{64}$/.test(state.fingerprint)||state.pendingId!==null&&!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(state.pendingId)||state.deliveredAt!==null&&typeof state.deliveredAt!=='string')throw Error();
        this.state=state;
      }catch{throw Error('Scoped group name state requires offline review');}
    }
  }
  observe(force = false) {
    if (this.closed || this.db.inTransaction) return;
    try {
      const fingerprint=readGroupNameEvents(this.db,requireGroupService(this.db,this.config.groupId,this.config.credential,'group_name')).snapshot;
      if ((force&&!this.state.pendingId) || fingerprint !== this.state.fingerprint) {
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
    if(statSync(folder).mode&0o077)throw Error('Private notification directory required');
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
    const id = this.state.pendingId, body = JSON.stringify({ version: 2, groupId:this.config.groupId, id }), timestamp = String(Math.floor(Date.now() / 1000));
    const controller = new AbortController(); this.request = controller;
    const timeout = setTimeout(() => controller.abort(), 3000); timeout.unref();
    try {
      withGroupTransaction(this.db,requireGroupService(this.db,this.config.groupId,this.config.credential,'group_name'),()=>undefined);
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
