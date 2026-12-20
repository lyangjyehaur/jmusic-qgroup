import { createHash } from 'node:crypto';
import { ConfigureGroupBotBinding, GroupBotBinding, type BotKind } from '@qgroup/contracts';
import { botBroadcastTarget, botQuietUntil, defaultBotPolicy, validateBotPolicy,
  DomainError, withDomainError, type BotPolicyDefaults } from '@qgroup/domain';
import type { z } from 'zod';
import type { DB, GroupContext } from './index';
import { withGroupTransaction } from './groups';
import { withPlatformTransaction, type PlatformContext } from './group-management';
const unavailable = () => withDomainError(new DomainError('GROUP_BOT_BINDING_REQUIRED', '本群尚未綁定可用的 QQ bot 群', 409));

/** Record only the destination authenticated by this app's current binding.
 * Deployment configuration cannot create a binding or alter another group. */
export function recordGroupBotDeployment(db:DB,context:GroupContext) {
 return withGroupTransaction(db,context,()=>{
  if(context.authority!=='bot')throw unavailable();
  const binding=readGroupBotBinding(db,context);if(!binding)throw unavailable();
  const changed=db.prepare('UPDATE group_bot_runtime SET deployment_group=? WHERE group_id=?').run(binding.platformGroupId,context.groupId).changes;
  if(changed!==1)throw Error('Group bot runtime missing');
  db.prepare('INSERT OR IGNORE INTO group_bot_observations(group_id,platform_group_id) VALUES(?,?)').run(context.groupId,binding.platformGroupId);
 },true);
}

/** Schema 20 observations use the internal group ID, never a caller-supplied
 * QQ ID. Retention is per group and cannot prune another group's records. */
export function observeGroupBotSource(db:DB,context:GroupContext,event:string,stamp:string) {
 return withGroupTransaction(db,context,()=>{
  if(context.authority!=='bot')throw unavailable();
  const membership=event==='GROUP_ADD_ROBOT'?'joined':event==='GROUP_DEL_ROBOT'?'removed':'seen';
  const binding=readGroupBotBinding(db,context);if(!binding)throw unavailable();
  db.prepare(`INSERT INTO group_bot_observations(group_id,platform_group_id,first_seen,last_seen,last_event,membership) VALUES(?,?,?,?,?,?)
   ON CONFLICT(group_id,platform_group_id) DO UPDATE SET first_seen=COALESCE(group_bot_observations.first_seen,excluded.first_seen),last_seen=excluded.last_seen,last_event=excluded.last_event,membership=excluded.membership`)
   .run(context.groupId,binding.platformGroupId,stamp,stamp,Array.from(event).slice(0,80).join(''),membership);
  db.prepare(`DELETE FROM group_bot_observations WHERE group_id=? AND platform_group_id NOT IN
   (SELECT platform_group_id FROM group_bot_observations WHERE group_id=? ORDER BY last_seen DESC LIMIT 500)`).run(context.groupId,context.groupId);
  db.prepare(`INSERT INTO bot_groups(group_id,first_seen,last_seen,last_event,membership) VALUES(?,?,?,?,?)
   ON CONFLICT(group_id) DO UPDATE SET first_seen=COALESCE(bot_groups.first_seen,excluded.first_seen),last_seen=excluded.last_seen,last_event=excluded.last_event,membership=excluded.membership`)
   .run(context.groupId,stamp,stamp,Array.from(event).slice(0,80).join(''),membership);
 },true);
}
export function recordGroupBotIgnore(db:DB,context:GroupContext,reason:string,stamp:string) {
 return withGroupTransaction(db,context,()=>{
  if(context.authority!=='bot')throw unavailable();
  if(!['group_not_allowed','replies_disabled','dry_run','bot_author','duplicate'].includes(reason))return;
  const binding=readGroupBotBinding(db,context);if(!binding)throw unavailable();
  db.prepare('INSERT INTO group_bot_ignore_history(group_id,platform_group_id,reason,created_at) VALUES(?,?,?,?)').run(context.groupId,binding.platformGroupId,reason,stamp);
  db.prepare('DELETE FROM group_bot_ignore_history WHERE group_id=? AND id NOT IN (SELECT id FROM group_bot_ignore_history WHERE group_id=? ORDER BY id DESC LIMIT 100)').run(context.groupId,context.groupId);
  db.prepare('INSERT INTO bot_group_ignores(group_id,reason,created_at) VALUES(?,?,?)').run(context.groupId,reason,stamp);
  db.prepare('DELETE FROM bot_group_ignores WHERE group_id=? AND id NOT IN (SELECT id FROM bot_group_ignores WHERE group_id=? ORDER BY id DESC LIMIT 100)').run(context.groupId,context.groupId);
 },true);
}

export function readGroupBotBinding(db: DB, context: GroupContext) {
  return withGroupTransaction(db, context, () => {
    const row = db.prepare(`SELECT provider,app_id AS appId,platform_group_id AS platformGroupId,qq_group_number AS qqGroupNumber,status,revision
      FROM group_bot_bindings WHERE group_id=? AND provider='qq' AND status='active'`).get(context.groupId);
    return row ? GroupBotBinding.parse(row) : null;
  });
}

/** Platform ownership of the QQ source group must be established by the operator before calling. */
export function configureGroupBotBinding(db: DB, context: PlatformContext, groupId: string, raw: z.input<typeof ConfigureGroupBotBinding>, now = new Date()) {
  const input = ConfigureGroupBotBinding.parse(raw);
  return withPlatformTransaction(db, context, () => {
    if (context.role !== 'group_operations') throw withDomainError(new DomainError('PLATFORM_ROLE_REQUIRED', '需要群空間維運權限', 403));
    if (!db.prepare('SELECT 1 FROM groups WHERE id=?').get(groupId)) throw unavailable();
    const before = db.prepare(`SELECT provider,app_id AS appId,platform_group_id AS platformGroupId,qq_group_number AS qqGroupNumber,status,revision
      FROM group_bot_bindings WHERE group_id=? AND provider='qq'`).get(groupId) as z.output<typeof GroupBotBinding> | undefined;
    if ((before?.revision ?? 0) !== input.revision) throw withDomainError(new DomainError('GROUP_AUTHORITY_CHANGED', '群資格或設定已變更，請重新讀取後確認', 409));
    const revision = input.revision + 1, stamp = now.toISOString(), after = { ...input, revision };
    if (before) db.prepare(`UPDATE group_bot_bindings SET app_id=?,platform_group_id=?,qq_group_number=?,status=?,revision=?,updated_at=?
      WHERE group_id=? AND provider='qq' AND revision=?`).run(input.appId, input.platformGroupId, input.qqGroupNumber, input.status, revision, stamp, groupId, input.revision);
    else db.prepare('INSERT INTO group_bot_bindings VALUES(?,?,?,?,?,?,?,?)').run(groupId, 'qq', input.appId, input.platformGroupId, input.qqGroupNumber, input.status, revision, stamp);
    db.prepare('INSERT INTO group_bot_binding_history VALUES(?,?,?,?,?,?,?)').run(groupId, 'qq', revision, 'account:' + context.userId,
      before ? JSON.stringify(before) : null, JSON.stringify(after), stamp);
    return GroupBotBinding.parse(after);
  }, true);
}

/** groups=null refers only to this group's verified binding, never deployment_group. */
export function readGroupBotPolicy(db: DB, context: GroupContext, defaults: BotPolicyDefaults = {}) {
  return withGroupTransaction(db, context, () => {
    const row = db.prepare('SELECT revision,config_json,updated_at FROM bot_settings WHERE group_id=? AND id=1')
      .get(context.groupId) as { revision: number; config_json: string; updated_at: string } | undefined;
    if (!row) throw Error('Group bot policy missing');
    const raw: unknown = JSON.parse(row.config_json);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid group bot policy');
    const binding = readGroupBotBinding(db, context), config = validateBotPolicy({ ...defaultBotPolicy(defaults), ...raw });
    if (config.groups !== null && config.groups.some(group => group.id !== binding?.platformGroupId)) throw unavailable();
    config.groups ??= binding ? [{ id: binding.platformGroupId, name: '', replies: true, broadcast: true, welcome: false }] : [];
    if (!binding) config.enabled = false;
    return { revision: row.revision, config, binding, updated_at: row.updated_at };
  });
}

type PrivateKind = 'promoted' | 'conditions_declined' | 'withdrawal_request' | 'withdrawal_decision' | 'removed' | 'claim_requested'
  | 'claim_decided' | 'ownership_transferred' | 'cohost_accepted' | 'cohost_removed' | 'finance_updated';
export type GroupDeliveryInput = {
  entity: { kind: 'activity' | 'poll'; id: string }; kind: BotKind | PrivateKind;
  channel: 'group' | 'private'; recipientUserId?: string;
  payload: Record<string, unknown>; factKey: string; dueAt?: Date;
};
export function enqueueGroupDelivery(db: DB, context: GroupContext, input: GroupDeliveryInput, now = new Date(), defaults: BotPolicyDefaults = {}) {
  return withGroupTransaction(db,context,()=>{
    if(!['member','resource','bot'].includes(context.authority))throw unavailable();
    return enqueueVerifiedGroupDelivery(db,context,input,now,defaults);
  },true);
}

/** The formation scheduler may queue only the cancellation it has persisted.
 * It receives no private-delivery, poll or general bot authority. */
export function enqueueFormationCancellationDelivery(db:DB,context:GroupContext,input:GroupDeliveryInput,now=new Date(),defaults:BotPolicyDefaults={}){
  return withGroupTransaction(db,context,()=>{
    if(context.authority!=='scheduler'||context.taskKind!=='activity_formation'||input.entity.kind!=='activity'||input.channel!=='group'||input.kind!=='event_cancelled'||input.recipientUserId||input.dueAt)throw unavailable();
    if(!db.prepare("SELECT 1 FROM events WHERE group_id=? AND id=? AND lifecycle='cancelled' AND status='cancelled' AND formation_state='unformed' AND actual_started_at IS NULL").get(context.groupId,input.entity.id))throw unavailable();
    return enqueueVerifiedGroupDelivery(db,context,input,now,defaults);
  },true);
}

/** A requester can notify only the manager/owner of this exact pending claim. */
export function enqueueClaimRequestDelivery(db:DB,context:GroupContext,recipientUserId:string,payload:Record<string,unknown>,factKey:string,now=new Date(),defaults:BotPolicyDefaults={}) {
  return withGroupTransaction(db,context,()=>{
    if(context.authority!=='receipt'||!context.receiptId||context.resourceKind!=='activity')throw unavailable();
    const related=db.prepare(`SELECT 1 FROM attendee_claims c JOIN attendees a ON a.group_id=c.group_id AND a.event_id=c.event_id AND a.id=c.attendee_id
      JOIN events e ON e.group_id=c.group_id AND e.id=c.event_id WHERE c.group_id=? AND c.event_id=? AND c.id=? AND c.requester_id=?
      AND c.status='requested' AND (a.manager_id=? OR e.owner_id=?)`)
      .get(context.groupId,context.resourceId,context.receiptId,context.actorId,recipientUserId,recipientUserId);
    if(!related)throw unavailable();
    return enqueueVerifiedGroupDelivery(db,context,{entity:{kind:'activity',id:context.resourceId!},kind:'claim_requested',channel:'private',recipientUserId,payload,factKey},now,defaults);
  },true);
}

function enqueueVerifiedGroupDelivery(db: DB, context: GroupContext, input: GroupDeliveryInput, now: Date, defaults: BotPolicyDefaults) {
  return withGroupTransaction(db, context, () => {
    if (context.authority === 'resource' && (context.resourceKind !== 'activity' || input.entity.kind !== 'activity' || context.resourceId !== input.entity.id)) throw unavailable();
    if (!input.factKey || input.factKey.length > 256) throw Error('Invalid delivery fact');
    const table = input.entity.kind === 'activity' ? 'events' : 'time_polls';
    if (!db.prepare('SELECT 1 FROM ' + table + ' WHERE group_id=? AND id=?').get(context.groupId, input.entity.id)) throw unavailable();
    const policy = readGroupBotPolicy(db, context, defaults), binding = policy.binding;
    if (!policy.config.enabled || !binding) return false;
    if (input.channel === 'group' && !policy.config.broadcast_kinds.includes(input.kind as BotKind)) return false;
    const target = input.channel === 'group' ? botBroadcastTarget(policy.config) : '';
    if (input.channel === 'group' && input.recipientUserId) throw Error('Group broadcast cannot have a private recipient');
    if (input.channel === 'group' && !target) return false;
    if (input.channel === 'private' && (!input.recipientUserId || !db.prepare(`SELECT 1 FROM users u WHERE id=?
      AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id)`).get(input.recipientUserId))) throw unavailable();
    if (input.channel === 'private') {
      const related = input.entity.kind === 'activity'
        ? db.prepare(`SELECT 1 FROM events e WHERE e.group_id=? AND e.id=? AND (e.owner_id=?
          OR EXISTS(SELECT 1 FROM attendees a WHERE a.group_id=e.group_id AND a.event_id=e.id AND (a.user_id=? OR a.manager_id=?))
          OR EXISTS(SELECT 1 FROM event_access x WHERE x.group_id=e.group_id AND x.event_id=e.id AND x.user_id=?)
          OR EXISTS(SELECT 1 FROM event_roles r WHERE r.group_id=e.group_id AND r.event_id=e.id AND r.user_id=?)
          OR EXISTS(SELECT 1 FROM attendee_claims c WHERE c.group_id=e.group_id AND c.event_id=e.id AND (c.issuer_id=? OR c.requester_id=?))
          OR EXISTS(SELECT 1 FROM management_invitations i WHERE i.group_id=e.group_id AND i.event_id=e.id AND (i.recipient_id=? OR i.initiator_id=? OR i.accepted_by=?)))`)
          .get(context.groupId, input.entity.id, ...Array.from({ length: 10 }, () => input.recipientUserId))
        : db.prepare(`SELECT 1 FROM time_polls p WHERE p.group_id=? AND p.id=? AND p.owner_id=?`).get(context.groupId, input.entity.id, input.recipientUserId);
      if (!related) throw unavailable();
    }
    const stamp = now.toISOString(), eventId = input.entity.kind === 'activity' ? input.entity.id : null, pollId = input.entity.kind === 'poll' ? input.entity.id : null;
    const metadata = { groupId: context.groupId, appId: binding.appId, bindingRevision: binding.revision, payloadVersion: 1 };
    const payload = { ...input.payload, _group_delivery: metadata };
    // Rebinding must not replay the same business fact into a new destination.
    const key = createHash('sha256').update(JSON.stringify([context.groupId, input.entity, input.kind, input.channel, input.recipientUserId ?? null, input.factKey])).digest('hex');
    const previous = db.prepare('SELECT 1 FROM bot_outbox WHERE group_id=? AND event_id IS ? AND poll_id IS ? AND kind=? AND dedupe_key=?')
      .get(context.groupId, eventId, pollId, input.kind, key);
    if (previous) return false;
    // Existing jobs retain their original payload/destination and delivery state. Prove
    // an original dedupe fact using that job's own destination, without inventing a binding.
    const imported = db.prepare(`SELECT o.target,o.dedupe_key FROM bot_outbox o WHERE o.group_id=? AND o.event_id IS ? AND o.poll_id IS ?
      AND o.kind=? AND o.channel=? AND o.recipient_user_id IS ?
      AND NOT EXISTS(SELECT 1 FROM group_delivery_contracts c WHERE c.group_id=o.group_id AND c.outbox_id=o.id)`)
      .all(context.groupId, eventId, pollId, input.kind, input.channel, input.recipientUserId ?? null) as { target: string; dedupe_key: string }[];
    if (imported.some(row => createHash('sha256').update(input.kind + '\n' + input.channel + '\n' + row.target + '\n' +
      (input.recipientUserId ?? '') + '\n' + input.factKey).digest('hex').slice(0, 32) === row.dedupe_key)) return false;
    const result = db.prepare(`INSERT INTO bot_outbox(group_id,event_id,poll_id,kind,dedupe_key,channel,target,payload_json,due_at,status,created_at,recipient_user_id)
      VALUES(?,?,?,?,?,?,?,?,?,'pending',?,?)`).run(context.groupId, eventId, pollId, input.kind, key, input.channel, target,
      JSON.stringify(payload), input.dueAt?.toISOString() ?? null, stamp, input.recipientUserId ?? null);
    db.prepare('INSERT INTO group_delivery_contracts VALUES(?,?,?,?,?,?,?,?)')
      .run(context.groupId, result.lastInsertRowid, 'qq', binding.appId, binding.platformGroupId, binding.revision, 1, stamp);
    return true;
  }, true);
}

/** Pacing reservation and outbox ownership checks share the caller's writer transaction. */
export function reserveGroupBotSend(db: DB, context: GroupContext, now: Date) {
  if (!db.inTransaction) throw Error('Group pacing requires a write transaction');
  return withGroupTransaction(db, context, () => {
    if (context.authority !== 'bot') throw unavailable();
    const state = readGroupBotPolicy(db, context), policy = state.config;
    if (!policy.enabled || !state.binding) throw withDomainError(new DomainError('GROUP_BOT_DISABLED', '本群已停用 bot 投遞', 409));
    let due = botQuietUntil(policy, now)?.getTime() ?? null;
    const platform = db.prepare('SELECT last_attempt_at FROM bot_runtime WHERE id=1').get() as { last_attempt_at: string | null };
    const minimum = (db.prepare('SELECT min_interval_seconds FROM bot_platform_pacing WHERE id=1').get() as { min_interval_seconds: number }).min_interval_seconds;
    const group = db.prepare('SELECT last_attempt_at FROM group_bot_runtime WHERE group_id=?').get(context.groupId) as { last_attempt_at: string | null };
    for (const [last, interval] of [[platform.last_attempt_at, minimum], [group.last_attempt_at, policy.min_interval_seconds]] as const) {
      if (!last || !interval) continue;
      const next = Date.parse(last) + interval * 1000;
      if (!Number.isFinite(next)) throw Error('Invalid bot pacing state');
      if (next > now.getTime()) due = Math.max(due ?? next, next);
    }
    if (due !== null) return new Date(due).toISOString();
    db.prepare('UPDATE bot_runtime SET last_attempt_at=? WHERE id=1').run(now.toISOString());
    db.prepare('UPDATE group_bot_runtime SET last_attempt_at=? WHERE group_id=?').run(now.toISOString(), context.groupId);
    return null;
  }, true);
}
