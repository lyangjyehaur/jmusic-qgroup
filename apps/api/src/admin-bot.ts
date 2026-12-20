import { withApiError } from './error-display';
import { z } from 'zod';
import type { FastifyInstance,FastifyRequest } from 'fastify';
import { EmptyHttpQuery,
  BOT_KINDS,
  BotPolicyCommand,
  PreviewBotPolicy,
  BotPolicyResult,
  BotPolicyView,
  type BotPolicy,
} from '@qgroup/contracts';
import { botGroupStatus, currentBotTarget, openDatabase, readBotPolicy, type DB } from '@qgroup/database';
import { botLocalTime, defaultBotPolicy, DomainError, validateBotPolicy } from '@qgroup/domain';
import { hash } from './security';
import type { AdminSecurity } from './admin-security';
import {
  activityBotPolicy,
  buildActivityBotMessage,
  createActivityBot,
  type ActivityBotDefaults,
} from './activity-bot';
import { eventRow, legacyStamp, type EventRow } from './activity-arrangements';
import { composeTimePollBotMessage } from './time-poll-bot';
import type { PollRow } from './time-poll-context';
import type {OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalBotStorage} from './group-original-bot';
const canonical = (value: unknown): string =>
  JSON.stringify(
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, value]) => [key, JSON.parse(canonical(value))]),
        )
      : Array.isArray(value)
        ? value.map((v) => JSON.parse(canonical(v)))
        : (value ?? null),
  );
export function adminBotView(db: DB, defaults: ActivityBotDefaults = {},original?:{binding:OriginalAdministrationBinding;request:FastifyRequest}) {
  const storage=original?originalBotStorage(db,original.binding,original.request,defaults):undefined,groupId=storage?.group();
  const current = storage?storage.policy():activityBotPolicy(db, defaults),
    history = db
      .prepare(
        'SELECT revision,config_json,created_at,action FROM bot_settings_history'+(groupId?' WHERE group_id=?':'')+' ORDER BY revision DESC LIMIT 21',
      )
      .all(...groupId?[groupId]:[]) as {
      revision: number;
      config_json: string;
      created_at: string;
      action: string;
    }[];
  return BotPolicyView.parse({
    ...current,
    history: history.slice(0, 20).map((row, index) => {
      const before = history[index + 1] ? JSON.parse(history[index + 1]!.config_json) : {},
        after = JSON.parse(row.config_json);
      return {
        revision: row.revision,
        created_at: row.created_at,
        action: row.action,
        changes: [...new Set([...Object.keys(before), ...Object.keys(after)])]
          .filter((key) => canonical(before[key]) !== canonical(after[key]))
          .sort(),
      };
    }),
    runtime: groupId?db.prepare('SELECT applied_revision,checked_at FROM group_bot_runtime WHERE group_id=?').get(groupId):db.prepare('SELECT applied_revision,checked_at FROM bot_runtime WHERE id=1').get(),
    group_status: storage?storage.status(current.config):botGroupStatus(db, current.config),
  });
}
export function previewBotPolicy(
  config: BotPolicy,
  kind: keyof typeof import('@qgroup/contracts').BOT_KINDS,
  now: Date,
  defaults: ActivityBotDefaults = {},
) {
  const date = new Date(now.getTime() + 7 * 86400000),
    day = botLocalTime(date.toISOString(), 'Asia/Taipei').slice(0, 10),
    starts_at = day + 'T18:00:00+08:00',
    deadline = new Date(Date.parse(starts_at) - 86400000).toISOString();
  const sample: EventRow = {
    id: 'preview',
    owner_id: '',
    title: '周末聚餐',
    category: '聚餐',
    location: '示例餐厅',
    starts_at,
    deadline,
    created_at: legacyStamp(now),
    capacity: 20,
    description: '示例活动说明',
    duration_hours: 2,
    status: 'open',
    revision: 2,
    withdrawal_deadline: null,
    visibility: 'public',
    lifecycle: 'scheduled',
    registration_open: Number(kind !== 'registration_paused'),
    actual_started_at: null,
    actual_ended_at: null,
    archived_at: null,
    timezone: 'Asia/Taipei',
    minimum_participants: 4,
    formation_state: 'pending',
    fee_policy: '按实际消费 AA',
    conditions_version: 2,
    change_summary: '集合时间调整',
    cancellation_reason: '天气原因',
    bot_enabled: 1,
    draft_join_owner: 0,
  };
  if (kind === 'time_poll_published') {
    const poll: PollRow = {
      ...sample,
      timezone: 'Asia/Taipei',
      time_mode: 'exact',
      duration_hours: 2,
      vote_revision: 0,
      decided_at: null,
      selected_option_id: null,
      event_id: null,
      reason: '',
      result_json: null,
      respondent_count: 0,
    };
    const planned = composeTimePollBotMessage(
      poll,
      Array.from({ length: 3 }, (_, offset) => ({
        starts_at: new Date(Date.parse(starts_at) + offset * 86400000).toISOString(),
      })),
      config,
      defaults,
    );
    return { text: planned.text, markdown: planned.markdown };
  }
  // The sample ID must never resolve real event attendees or settlement details.
  const isolated = openDatabase(':memory:');
  try {
    const planned = buildActivityBotMessage(isolated, sample, kind, config, now, defaults);
    if (!planned) throw Error('Bot preview unavailable');
    return { text: planned.text, markdown: planned.markdown };
  } finally {
    isolated.close();
  }
}
export function registerAdminBot(
  app: FastifyInstance,
  db: DB,
  admin: AdminSecurity,
  now: () => Date,
  defaults: ActivityBotDefaults = {},
  binding?:OriginalAdministrationBinding,
) {
  const options = {
    ...(binding?{onRequest:binding.onRequest}:{}),
    bodyLimit: 512 * 1024,
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  };
  app.get('/api/v2/admin/bot',binding?{onRequest:binding.onRequest}:{}, async (request) =>
    db.transaction(() => {
      admin.authority(request);
      EmptyHttpQuery.parse(request.query);
      return adminBotView(db, defaults,binding?{binding,request}:undefined);
    })(),
  );
  app.post('/api/v2/admin/bot/preview', options, async (request) =>
    db.transaction(() => {
      admin.authority(request, true);
      const input = PreviewBotPolicy.parse(request.body);
      const config = validateBotPolicy(input.config);
      return previewBotPolicy(
        config,
        z
          .enum(Object.keys(BOT_KINDS) as [keyof typeof BOT_KINDS, ...(keyof typeof BOT_KINDS)[]])
          .parse(input.kind),
        now(),
        defaults,
      );
    })(),
  );
  app.post('/api/v2/admin/bot', options, async (request) =>
    db
      .transaction(() => {
        const access = admin.authority(request, true),
          input = BotPolicyCommand.parse(request.body),
          key = z.string().uuid().parse(request.headers['idempotency-key']),
          signature = hash('v2:bot-policy:' + canonical(input));
        const prior = db
          .prepare('SELECT signature,response_json FROM auth_requests WHERE token_hash=? AND request_key=?')
          .get(access.receiptScope, key) as { signature: string; response_json: string } | undefined;
        if (prior) {
          if (prior.signature !== signature)
            throw withApiError(new DomainError('REQUEST_CONFLICT', '這個操作編號已用於其他內容', 409));
          return BotPolicyResult.parse(JSON.parse(prior.response_json));
        }
        const storage=binding?originalBotStorage(db,binding,request,defaults):undefined,groupId=storage?.group(),
          before = storage?storage.policy():activityBotPolicy(db, defaults);
        if (input.revision !== before.revision)
          throw withApiError(new DomainError('BOT_POLICY_CHANGED', 'bot 設定已有更新，請核對最新版後重新確認', 409));
        let raw: unknown;
        if (input.command === 'revert') {
          const previous = db
            .prepare('SELECT config_json FROM bot_settings_history WHERE revision=?'+(groupId?' AND group_id=?':''))
            .get(input.revision - 1,...groupId?[groupId]:[]) as { config_json: string } | undefined;
          if (!previous) throw withApiError(new DomainError('BOT_NO_PREVIOUS', '沒有可恢復的上一版設定', 409));
          raw = JSON.parse(previous.config_json);
          validateBotPolicy({ ...defaultBotPolicy(), ...(raw as object) });
        } else raw = validateBotPolicy(input.config);
        // An original namespace cannot replace another namespace's verified target.
        // With no additional groups this adds no new rejection to the old workflow.
        if(groupId){const config=validateBotPolicy({...defaultBotPolicy(),...(raw as object)});
          for(const target of config.groups??[])if(db.prepare('SELECT 1 FROM group_bot_bindings WHERE group_id<>? AND platform_group_id=?').get(groupId,target.id))throw withApiError(new DomainError('GROUP_BOT_BINDING_REQUIRED','只能設定本群已驗證的 QQ bot 綁定',409));}
        const stored = db.prepare('SELECT config_json FROM bot_settings WHERE id=1'+(groupId?' AND group_id=?':'')).get(...groupId?[groupId]:[]) as {
            config_json: string;
          },
          changed = canonical(JSON.parse(stored.config_json)) !== canonical(raw);
        if (changed) {
          admin.preserve(request);
          const stamp = legacyStamp(now()),
            oldTarget = storage?storage.target(before.config):currentBotTarget(db, before.config);
          db.prepare('UPDATE bot_settings SET revision=revision+1,config_json=?,updated_at=? WHERE id=1'+(groupId?' AND group_id=?':'')).run(
            canonical(raw),
            stamp,
            ...groupId?[groupId]:[],
          );
          db.prepare('INSERT INTO bot_settings_history VALUES('+(groupId?'?,?,?,?,?,?':'?,?,?,?,?')+')').run(
            ...groupId?[groupId]:[],
            before.revision + 1,
            canonical(raw),
            stamp,
            hash(access.userId ?? access.actorRef).slice(0, 16),
            input.command === 'revert' ? 'revert' : 'save',
          );
          const after = (storage?storage.policy():activityBotPolicy(db, defaults)).config,
            newTarget = storage?storage.target(after):currentBotTarget(db, after);
          if (oldTarget !== newTarget)
            db.prepare(
              "UPDATE bot_outbox SET status='skipped',last_error='通知目标群已变更，旧通知作废' WHERE channel='group' AND status IN ('pending','sending')"+(groupId?' AND group_id=?':''),
            ).run(...groupId?[groupId]:[]);
          db.prepare(
            "UPDATE bot_outbox SET retry_at=NULL,last_error='' WHERE status='pending' AND last_error='等待允许发送的时间'"+(groupId?' AND group_id=?':''),
          ).run(...groupId?[groupId]:[]);
          for (const kind of Object.keys(BOT_KINDS))
            if (!after.enabled || !after.broadcast_kinds.includes(kind as keyof typeof BOT_KINDS))
              db.prepare(
                "UPDATE bot_outbox SET status='skipped',last_error='后台已关闭此类通知' WHERE channel='group' AND kind=? AND status IN ('pending','sending')"+(groupId?' AND group_id=?':''),
              ).run(kind,...groupId?[groupId]:[]);
          const keys = [
            'enabled',
            'broadcast_kinds',
            'schedule_enabled',
            'deadline_hours',
            'estimated_over_delay_minutes',
          ] as const;
          if (
            oldTarget !== newTarget ||
            keys.some((key) => canonical(before.config[key]) !== canonical(after[key]))
          ) {
            const bot = storage?undefined:createActivityBot(db, now, defaults);
            for (const row of db
              .prepare("SELECT id FROM events WHERE bot_enabled=1 AND lifecycle IN ('scheduled','ongoing')"+(groupId?' AND group_id=?':''))
              .all(...groupId?[groupId]:[]) as { id: string }[])
              if(storage)storage.schedule(row.id,now);else bot!.schedule(eventRow(db, row.id)!);
          }
        }
        const result = BotPolicyResult.parse({
          revision: storage?storage.policy().revision:readBotPolicy(db).revision,
          command: input.command,
          changed,
        });
        db.prepare('INSERT INTO auth_requests VALUES(?,?,?,?,?)').run(
          access.receiptScope,
          key,
          signature,
          JSON.stringify(result),
          now().toISOString(),
        );
        return result;
      })
      .immediate(),
  );
}
