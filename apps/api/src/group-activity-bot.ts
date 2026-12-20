import { readGroupBotPolicy, enqueueGroupDelivery, enqueueFormationCancellationDelivery, withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { BOT_KINDS, type BotPolicy } from '@qgroup/contracts';
import { botLocalTime, groupPagePath } from '@qgroup/domain';
import { botActivityURL, type ActivityBotDefaults } from './activity-bot';
import { isOriginalSiteGroup } from './group-legacy-identity';
import {
  botShareable, composeActivityBotMessage, rosterKinds, formatActivityBotRoster,
  activityBotPayload, activityReminderPlan, activityReminderKinds, activityPersonalText,
  type ActivityBotKind, type ActivityBotRosterOptions, type ActivityMessage,
  type ActivityBotEnqueueOptions, type ActivityPrivateKind,
} from './activity-bot-message';
import { readGroupEvent } from './group-activities-repository';
import { groupSettlementDetail, groupSettlementVersion } from './group-settlement-context';
import type { EventRow } from './activity-arrangements';

/** Supplied only by the private original registrar after its exact namespace binding. */
export type OriginalActivityBotProtocol = {
  policy: () => {revision:number;config:BotPolicy};
  enqueue: (current:EventRow,kind:ActivityBotKind,planned:ActivityMessage,options:ActivityBotEnqueueOptions) => boolean;
  personal: (id:string,userId:string,kind:ActivityPrivateKind) => void;
  roster?: (id:string,options?:ActivityBotRosterOptions) => string[];
};

export function groupBotActivityURL(groupId: string, id: string, action?: string, defaults: ActivityBotDefaults = {}) {
  const path = groupPagePath(groupId, '/activities/' + encodeURIComponent(id));
  return (defaults.baseURL ?? 'https://kanban.danndann.cn').replace(/\/+$/, '') + path + (action ? '?action=' + encodeURIComponent(action) : '');
}

/** Frozen source identity selects a link format; resource access remains with the caller. */
export function groupBotActivityLink(db: DB, context: GroupContext, id: string, action?: string, defaults: ActivityBotDefaults = {}) {
  return withGroupTransaction(db, context, () => isOriginalSiteGroup(db, context)
    ? botActivityURL(id, action, defaults) : groupBotActivityURL(context.groupId, id, action, defaults));
}

export function groupActivityBotPolicy(db: DB, context: GroupContext, defaults: ActivityBotDefaults = {}) {
  return readGroupBotPolicy(db, context, {
    enabled: defaults.enabled ?? false, schedule_enabled: defaults.scheduleEnabled ?? true,
    ...(defaults.broadcastKinds ? { broadcast_kinds: defaults.broadcastKinds.filter((kind): kind is keyof typeof BOT_KINDS => Object.hasOwn(BOT_KINDS, kind)) } : {}),
  });
}

export function groupBotRosterLines(db: DB, context: GroupContext, id: string, options: ActivityBotRosterOptions = {}) {
  return withGroupTransaction(db, context, () => {
    const event = readGroupEvent(db, context, id);
    if (event.visibility !== 'public' || event.lifecycle === 'draft' || event.status === 'deleted') return [];
    const groups = options.groups ?? [['confirmed', '正式报名'], ['waiting', '候补']];
    const people = db.prepare(`SELECT a.id,COALESCE(u.nickname,a.name) AS nickname,a.status FROM attendees a
      LEFT JOIN group_member_profiles u ON u.group_id=a.group_id AND u.user_id=a.user_id
      LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id
      WHERE a.group_id=? AND a.event_id=? AND a.status IN (${groups.map(() => '?').join(',')}) ORDER BY p.seq,a.seq`)
      .all(context.groupId, id, ...groups.map(([status]) => status)) as { id: string; nickname: string; status: string }[];
    return formatActivityBotRoster(people, options);
  });
}

export function buildGroupActivityBotMessage(db: DB, context: GroupContext, id: string, kind: ActivityBotKind, config: BotPolicy,
  now: Date, defaults: ActivityBotDefaults = {}, attendeeIds?: string[],originalRoster?:OriginalActivityBotProtocol['roster']) {
  return withGroupTransaction(db, context, () => {
    const event = readGroupEvent(db, context, id);
    if (!botShareable(event)) return null;
    const counts = db.prepare(`SELECT COALESCE(SUM(status='confirmed'),0) AS confirmed,COALESCE(SUM(status='waiting'),0) AS waiting,
      COALESCE(SUM(confirmation_state='pending' AND status IN ('confirmed','waiting','tentative')),0) AS pending
      FROM attendees WHERE group_id=? AND event_id=?`).get(context.groupId, id) as { confirmed: number; waiting: number; pending: number };
    let previousStartsAt = '';
    try {
      const row = db.prepare('SELECT snapshot_json FROM event_conditions WHERE group_id=? AND event_id=? AND version<? ORDER BY version DESC LIMIT 1')
        .get(context.groupId, id, event.conditions_version) as { snapshot_json: string } | undefined;
      const prior = row ? JSON.parse(row.snapshot_json) : null;
      previousStartsAt = prior?.starts_at ? botLocalTime(prior.starts_at, event.timezone) : '';
    } catch { /* Optional old comparison history never breaks composition. */ }
    const roster=(options?:ActivityBotRosterOptions)=>originalRoster?originalRoster(id,options):groupBotRosterLines(db,context,id,options);
    return composeActivityBotMessage(event, kind, config, now, {
      counts, previousStartsAt,
      settlement: kind === 'settlement_updated' ? groupSettlementDetail(db, context, id) : null,
      settlementVersion: kind === 'settlement_updated' ? groupSettlementVersion(db, context, id) : 0,
      roster: rosterKinds.has(kind) ? roster() : [],
      ...(attendeeIds?.length ? { changedRoster: roster(kind === 'registration_changed'
        ? { ids: new Set(attendeeIds), groups: [['withdrawn', '本次退出'], ['confirmed', '递补为正式']] }
        : { ids: new Set(attendeeIds), prefix: '本次' }) } : {}),
    }, action => groupBotActivityLink(db, context, id, action, defaults));
  });
}

/** Every query and queue mutation uses the caller's sealed group context. No global bot target is consulted. */
export function createGroupActivityBot(db: DB, context: GroupContext, now: () => Date, defaults: ActivityBotDefaults = {}, original?:OriginalActivityBotProtocol) {
  const policy = () => original ? original.policy() : groupActivityBotPolicy(db, context, defaults);
  const event = (id: string) => readGroupEvent(db, context, id);
  const write = <T>(work: () => T) => withGroupTransaction(db, context, work, true);
  function enqueue(current: EventRow, kind: ActivityBotKind, planned: ActivityMessage, options: ActivityBotEnqueueOptions) {
    if (!botShareable(current)) return false;
    if (original) return original.enqueue(current,kind,planned,options);
    return (context.authority==='scheduler'?enqueueFormationCancellationDelivery:enqueueGroupDelivery)(db, context, {
      entity: { kind: 'activity', id: current.id }, kind, channel: 'group',
      payload: activityBotPayload(current, planned, options, defaults.keyboard), factKey: options.factKey,
      ...(options.dueAt ? { dueAt: new Date(options.dueAt) } : {}),
    }, now(), { enabled: defaults.enabled ?? false, schedule_enabled: defaults.scheduleEnabled ?? true,
      ...(defaults.broadcastKinds ? { broadcast_kinds: policy().config.broadcast_kinds } : {}) });
  }
  function skipClosed(current: EventRow) {
    if (!botShareable(current)) db.prepare(`UPDATE bot_outbox SET status='skipped',last_error='活动已关闭公开群同步'
      WHERE group_id=? AND event_id=? AND channel='group' AND status IN (${original?"'pending','sending'":"'pending'"})`).run(context.groupId, current.id);
  }
  function schedule(id: string) {
    return write(() => {
      const current = event(id), state = policy();
      for (const kind of activityReminderKinds) {
        const plan = activityReminderPlan(current, kind, state.config); let retained = false;
        const rows = db.prepare('SELECT id,payload_json,status,last_error,simulated_at FROM bot_outbox WHERE group_id=? AND event_id=? AND kind=?')
          .all(context.groupId, id, kind) as { id: number; payload_json: string; status: string; last_error: string; simulated_at: string | null }[];
        for (const row of rows) {
          let key: unknown = null; try { key = JSON.parse(row.payload_json)?._schedule_key; } catch { /* Obsolete malformed work is skipped. */ }
          if ((!plan || key !== plan.key) && (row.status === 'pending' || !!original && row.status === 'sending'))
            db.prepare("UPDATE bot_outbox SET status='skipped',last_error='安排或群同步设置已变更，旧提醒作废' WHERE group_id=? AND id=?").run(context.groupId, row.id);
          else if (plan && key === plan.key && (row.status !== 'skipped' || row.last_error === 'dry-run' || row.simulated_at)) retained = true;
        }
        if (plan && Date.parse(plan.due) > now().getTime() && !retained) {
          const planned = buildGroupActivityBotMessage(db, context, id, kind, state.config, now(), defaults,undefined,original?.roster);
          if (planned) enqueue(current, kind, planned, { dueAt: plan.due, scheduleKey: plan.key,
            factKey: 'schedule:' + plan.key + ':revision:' + current.revision + ':config:' + state.revision });
        }
      }
    });
  }
  function broadcast(id: string, kind: ActivityBotKind, attendeeIds?: string[]) {
    return write(() => {
      const current = event(id), state = policy(); if (!state.config.enabled) return false;
      const planned = buildGroupActivityBotMessage(db, context, id, kind, state.config, now(), defaults, attendeeIds,original?.roster); if (!planned) return false;
      const version = kind === 'settlement_updated' ? groupSettlementVersion(db, context, id) : 0;
      const created = enqueue(current, kind, planned, { factKey: kind === 'conditions_changed' ? String(current.conditions_version)
        : kind === 'settlement_updated' && (original || version) ? String(version) : 'revision:' + current.revision,
        ...(version ? { settlementVersion: version } : {}) });
      if (kind === 'settlement_updated') {
        const invoice = groupSettlementDetail(db, context, id);
        if (invoice?.group_notice) for (const image of invoice.payment_codes)
          enqueue(current, kind, planned, { factKey: version + ':image:' + image.kind, settlementVersion: version, image });
      }
      if (created && kind === 'activity_published') schedule(id);
      return created;
    });
  }
  function publication(id: string) {
    return write(() => { const current = event(id); if (!policy().config.enabled) return;
      skipClosed(current); schedule(id); if (current.lifecycle !== 'draft') broadcast(id, 'activity_published'); });
  }
  function personal(id: string, userId: string, kind: ActivityPrivateKind) {
    return write(() => {
      event(id); if (!defaults.personalQueue || !policy().config.enabled) return;
      if (original) return original.personal(id,userId,kind);
      const text = activityPersonalText(kind, groupBotActivityLink(db, context, id, undefined, defaults));
      return enqueueGroupDelivery(db, context, { entity: { kind: 'activity', id }, kind, channel: 'private', recipientUserId: userId,
        payload: { text, msg_type: 0, ...(defaults.keyboard ? { keyboard: { content: { rows: [] } } } : {}) }, factKey: text }, now(), { enabled: defaults.enabled ?? false });
    });
  }
  function arrangementsUpdated(before: EventRow, promotedIds: string[]) {
    return write(() => {
      const current = event(before.id); if (!policy().config.enabled) return;
      skipClosed(current); schedule(current.id);
      if (promotedIds.length) broadcast(current.id, 'registration_changed', promotedIds);
      if (current.conditions_version !== before.conditions_version) broadcast(current.id, 'conditions_changed');
      if (!before.bot_enabled && current.bot_enabled) broadcast(current.id, 'activity_published');
    });
  }
  function lifecycleUpdated(id: string, action: string, promotedIds: string[]) {
    return write(() => {
      const current = event(id); if (!policy().config.enabled) return;
      skipClosed(current); schedule(id); if (promotedIds.length) broadcast(id, 'registration_changed', promotedIds);
      const kinds: Record<string, ActivityBotKind> = { formation: 'formation_confirmed', start: 'event_started', finish: 'event_finished',
        cancel: 'event_cancelled', pause: 'registration_paused', resume: 'registration_resumed' };
      if (kinds[action]) broadcast(id, kinds[action]);
    });
  }
  function rosterUpdated(id: string, action: string, before: { id: string; status: string }[], after: { id: string; status: string }[]) {
    return write(() => {
      const current = event(id); if (!policy().config.enabled) return; skipClosed(current);
      const previous = new Map(before.map(person => [person.id, person.status]));
      const changed = after.filter(person => (person.status === 'withdrawn' && ['confirmed', 'waiting'].includes(previous.get(person.id) ?? ''))
        || (person.status === 'confirmed' && previous.get(person.id) === 'waiting')).map(person => person.id);
      if (changed.length) broadcast(id, 'registration_changed', changed);
      if (['signup', 'attendee_confirm', 'invitation_accepted'].includes(action)) {
        const added = after.filter(person => ['confirmed', 'waiting'].includes(person.status) && !['confirmed', 'waiting'].includes(previous.get(person.id) ?? '')).map(person => person.id);
        if (added.length) broadcast(id, 'registration_added', added);
      }
    });
  }
  return { schedule, broadcast, publication, personal, promoted: (id: string, userId: string) => personal(id, userId, 'promoted'),
    arrangementsUpdated, lifecycleUpdated, rosterUpdated, reminderPlan: activityReminderPlan };
}
