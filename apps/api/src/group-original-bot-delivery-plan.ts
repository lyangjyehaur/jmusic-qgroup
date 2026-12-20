import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import type {BotPolicy} from '@qgroup/contracts';
import {botBroadcastTarget,botMoment,renderBotKeyboard} from '@qgroup/domain';
import {botShareable,renderActivityBot,type ActivityBotDefaults} from './activity-bot';
import {activityReminderPlan} from './activity-bot-message';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalActivityAccessEvent,originalActivityAccessScopes} from './group-original-activity-access';
import {createOriginalActivityPatchBot} from './group-original-activity-patch-bot';
import {pollShareable,composeTimePollBotMessage} from './time-poll-bot';
import {pollAvailable,type PollRow,type PollCandidate} from './time-poll-context';
import {reminderKinds,outboxPayload,type DeliveryIntent} from './bot-delivery-rules';
import {deliveryContext} from './bot-delivery-plan';
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
type Context=Parameters<typeof renderActivityBot>[2];
type APIObject=Record<string,unknown>;
/** Retained delivery checks use only the privately bound original namespace.
 * This preserves the original plan and never authorizes a transport sender. */
export function createOriginalBotDeliveryPlan(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest){
 const group=()=>originalAdministrationGroup(db,binding,request);
 function readEvent(id:string){const row=originalActivityAccessEvent(db,binding,request,id);if(!row)return;const {group_id,...value}=row as typeof row&{group_id:string};void group_id;return value;}
function skipReason(row:DeliveryIntent,policy:BotPolicy,fallback:string,now:Date){
  if (row.channel === 'private') return 'no binding: 个人通知尚未启用，不能改发到群';
  if (row.channel !== 'group') return '不支持的通知渠道';
  const target = botBroadcastTarget(policy, fallback);
  if (!target) return '后台未设置主动通知目标群';
  if (row.target && row.target !== target) return '目标群不在允许范围内';
  if (
    !policy.enabled ||
    !policy.broadcast_kinds.includes(row.kind as keyof typeof import('@qgroup/contracts').BOT_KINDS)
  )
    return '后台已关闭此类通知';
  if (row.poll_id) {
    const poll = db.prepare('SELECT * FROM time_polls WHERE group_id=? AND id=?').get(group(),row.poll_id) as PollRow | undefined;
    return row.kind === 'time_poll_published' && poll && pollShareable(poll, now)
      ? null
      : '投票已截止、定案、取消或关闭群同步';
  }
  const event = row.event_id ? readEvent(row.event_id) : undefined;
  if (!botShareable(event)) return '活动不再公开或已关闭群同步';
  const payload = outboxPayload(row);
  if (
    payload._settlement_image &&
    (row.kind !== 'settlement_updated' ||
      !Number.isSafeInteger(payload._settlement_version) ||
      Number(payload._settlement_version) < 1)
  )
    return '收款码与本版结算不一致';
  if (payload._settlement_version) {
    const latest = (
      db
        .prepare('SELECT COALESCE(MAX(version),0) version FROM settlement_history WHERE group_id=? AND event_id=?')
        .get(group(),row.event_id) as { version: number }
    ).version;
    if (payload._settlement_version !== latest) return '结算已更新，旧版通知作废';
    const actor = db
      .prepare('SELECT actor_id FROM settlement_history WHERE group_id=? AND event_id=? AND version=?')
      .get(group(),row.event_id, latest) as { actor_id: string | null } | undefined;
    if (!actor?.actor_id || !originalActivityAccessScopes(db,binding,request,event!,actor.actor_id).has('settlement'))
      return '原发布者的结算权限已撤销，请重新核对收款人并发布';
    if (payload._settlement_image) {
      const stored = db
        .prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=? AND event_id=? AND version=?')
        .get(group(),row.event_id, latest) as { snapshot_json: string } | undefined;
      const detail: unknown = stored ? JSON.parse(stored.snapshot_json) : null;
      const image = payload._settlement_image;
      const matches =
        object(image) &&
        Object.keys(image).length === 3 &&
        db
          .prepare(
            'SELECT 1 FROM settlement_code_images WHERE group_id=? AND event_id=? AND version=? AND kind=? AND name=? AND digest=?',
          )
          .get(group(),row.event_id, latest, image.kind, image.name, image.digest);
      if (!object(detail) || !detail.group_notice || !matches) return '收款码与本版结算不一致';
    }
  }
  if (reminderKinds.has(row.kind)) {
    if (event!.archived_at || ['ended', 'cancelled'].includes(event!.lifecycle))
      return '活动已结束／取消／归档，排程提醒过期';
    const plan = activityReminderPlan(
      event!,
      row.kind as 'deadline_reminder' | 'estimated_over_reminder',
      policy,
    );
    if (!plan || payload._schedule_key !== plan.key || row.due_at !== plan.due)
      return '活动安排已变更，旧提醒作废';
    if (
      row.kind === 'deadline_reminder' &&
      (botMoment(event!.deadline, event!.timezone) <= now.getTime() ||
        !event!.registration_open ||
        event!.lifecycle !== 'scheduled')
    )
      return '报名已截止或暂停，提醒作废';
  }
  return null;
}

function prepare(
  row: DeliveryIntent,
  policy: BotPolicy,
  now: Date,
  defaults: ActivityBotDefaults,
): APIObject | null {
  const payload = outboxPayload(row);
  if (row.poll_id) {
    const poll = db.prepare('SELECT * FROM time_polls WHERE group_id=? AND id=?').get(group(),row.poll_id) as PollRow;
    const candidates = (db.prepare('SELECT id,starts_at FROM time_poll_options WHERE group_id=? AND poll_id=? ORDER BY position').all(group(),poll.id) as PollCandidate[]).filter((option) => pollAvailable(option, poll, now));
    if (!candidates.length) return null;
    return composeTimePollBotMessage(poll, candidates, policy, defaults).payload;
  }
  const event = row.event_id ? readEvent(row.event_id) : undefined;
  if (reminderKinds.has(row.kind)) {
    if (!event) return null;
    const message = createOriginalActivityPatchBot(db,binding,request,()=>now,defaults).build(
      event,
      row.kind as 'deadline_reminder' | 'estimated_over_reminder',
      policy,
    );
    if (!message) return null;
    return {
      text: message.text,
      msg_type: 0,
      markdown_text: message.markdown,
      ...(defaults.keyboard
        ? {
            keyboard: renderBotKeyboard(message.buttons.map(([label,data,jump])=>[label,data?data+' '+row.event_id:'',jump])),
          }
        : {}),
    };
  }
  if (object(payload._template_context)) {
    const context = deliveryContext(payload._template_context as Context, event);
    payload.text = renderActivityBot(
      policy,
      row.kind as Parameters<typeof renderActivityBot>[1],
      context,
      now,
    );
    try {
      payload.markdown_text = renderActivityBot(
        policy,
        row.kind as Parameters<typeof renderActivityBot>[1],
        context,
        now,
        true,
      );
    } catch {
      payload.markdown_text = null;
    }
  }
  return payload;
}

return {skipReason,prepare,event:readEvent};
}
