import { optionalEffect } from './optional-effect';
import { randomBytes } from 'node:crypto';
import { withGroupTransaction, transitionActivityAuthority, type DB, type GroupContext } from '@qgroup/database';
import type { z } from 'zod';
import { type ActivityArrangementInput, type CreateActivityDraft, type SaveActivityDraft } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { withApiError } from './error-display';
import { prepareActivityCreation } from './activity-create-command';
import { planActivityEdit } from './activity-edit-command';
import { arrangementValues, arrangementSnapshot, eventSnapshot, legacyStamp, requireEventRevision, storedArrangement } from './activity-arrangements';
import { allocateActivity } from './activity-publish';
import { groupEventScopes, readGroupEvent, requireGroupActivityAccess } from './group-activities-repository';
import { groupActivityActor, requireGroupEventScope, groupHasSettlement, groupActivityPeople, groupActivityPeopleSnapshot,
  appendGroupEventAudit, groupRemovalBlocker, rebalanceGroupActivity, rosterDelta, addGroupNotification } from './group-activity-arrangements';
import { createGroupActivityBot } from './group-activity-bot';
import type { ActivityBotDefaults } from './activity-bot';

const newId = () => randomBytes(8).toString('hex');
const botHook = (db: DB, work: () => unknown, id: string, hookError: (id: string) => void) => {
  optionalEffect(db,work,()=>{ hookError(id); });
};

export function canAssistGroupActivitySchedule(context: GroupContext, event: { lifecycle: string; archived_at: string | null }) {
  return context.authority === 'member' && context.role === 'admin' && ['scheduled', 'ongoing'].includes(event.lifecycle) && !event.archived_at;
}
export function requireGroupActivitySchedule(db: DB, context: GroupContext, id: string) {
  const event = requireGroupActivityAccess(db, context, id); groupActivityActor(db, context);
  if (!groupEventScopes(db, context, id).has('schedule') && !canAssistGroupActivitySchedule(context, event))
    throw withApiError(new DomainError('ACTIVITY_PERMISSION', '沒有這項活動管理權限', 403));
  return event;
}

/** Called inside a group writer transaction; owner signup and consent are identical for create and publish. */
function signUpOwner(db: DB, context: GroupContext, id: string, stamp: string) {
  const user = groupActivityActor(db, context), event = readGroupEvent(db, context, id), party = newId(), person = newId();
  const status = allocateActivity(groupActivityPeople(db, context, id), event.capacity, [person]).get(person)!;
  db.prepare("INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at) VALUES(?,?,?,?,'individual',?)")
    .run(context.groupId, party, id, user.id, stamp);
  db.prepare(`INSERT INTO attendees(group_id,id,event_id,manager_id,user_id,party_id,name,note,payer_kind,status,created_at,updated_at,accepted_conditions_version,confirmation_state)
    VALUES(?,?,?,?,?,?,?,'','self',?,?,?,?,'accepted')`).run(context.groupId, person, id, user.id, user.id, party, user.nickname, status, stamp, stamp, event.conditions_version);
  db.prepare(`INSERT INTO attendee_consents(group_id,attendee_id,event_id,version,decision,actor_id,actor_name,reason,created_at)
    VALUES(?,?,?,?,'accepted',?,?,'报名时接受当前安排',?)`).run(context.groupId, person, id, event.conditions_version, user.id, user.nickname, stamp);
}

export function createGroupActivity(db: DB, context: GroupContext, input: z.infer<typeof CreateActivityDraft>, time: Date,
  defaults: ActivityBotDefaults = {}, hookError: (id: string) => void = () => {}, planningId?:string) {
  return withGroupTransaction(db, context, () => {
    if (context.authority !== 'member') throw withApiError(new DomainError('ACTIVITY_PERMISSION', '需要本群資格才能建立活動', 403));
    const user = groupActivityActor(db, context), lifecycle = input.publish ? 'scheduled' : 'draft';
    // A planning round carries no registration or fee consent, including the organizer's.
    if(planningId && (!input.publish || !db.prepare('SELECT 1 FROM activity_plans WHERE group_id=? AND id=? AND owner_id=? AND event_id IS NULL').get(context.groupId,planningId,user.id)))
      throw withApiError(new DomainError('ACTIVITY_PERMISSION','沒有這項活動管理權限',403));
    const { values: v } = prepareActivityCreation(input.publish ? { ...input.values, joinOwner: !planningId } : input.values, time, lifecycle);
    const id = planningId ?? newId(), stamp = legacyStamp(time);
    db.prepare(`INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,duration_hours,created_at,
      withdrawal_deadline,visibility,invite_token,lifecycle,registration_open,status,timezone,minimum_participants,fee_policy,draft_join_owner,bot_enabled)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(context.groupId, id, user.id, v.title, v.category, v.location, v.startsAt, v.deadline,
      v.capacity, v.description, v.durationHours, stamp, v.withdrawalDeadline, v.visibility, randomBytes(24).toString('base64url'), lifecycle,
      Number(lifecycle !== 'draft'), lifecycle === 'draft' ? 'closed' : 'open', v.timezone, v.minimumParticipants, v.feePolicy, Number(v.joinOwner), Number(v.botEnabled));
    db.prepare('INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(context.groupId, id, user.id, stamp);
    let event = readGroupEvent(db, context, id);
    if (lifecycle !== 'draft') db.prepare('INSERT INTO event_conditions(group_id,event_id,version,snapshot_json,summary,actor_name,created_at) VALUES(?,?,1,?,?,?,?)')
      .run(context.groupId, id, JSON.stringify(arrangementSnapshot(event)), '初始安排', user.nickname, stamp);
    appendGroupEventAudit(db, context, id, 'event_created', {}, eventSnapshot(event), '', stamp);
    if (lifecycle !== 'draft' && v.joinOwner) {
      signUpOwner(db, context, id, stamp);
      appendGroupEventAudit(db, context, id, 'signup', { participants: [] }, { participants: [...groupActivityPeopleSnapshot(db, context, id).values()] }, '', stamp);
    }
    if (input.publish) botHook(db, () => createGroupActivityBot(db, context, () => time, defaults).publication(id), id, hookError);
    event = readGroupEvent(db, context, id);
    return { id, revision: event.revision, removed: false };
  }, true);
}

export function saveGroupActivity(db: DB, context: GroupContext, id: string, input: z.infer<typeof SaveActivityDraft>, time: Date,
  draft: boolean, defaults: ActivityBotDefaults = {}, hookError: (id: string) => void = () => {}, original: {allowDraftArrangement?:boolean;bot?:ReturnType<typeof createGroupActivityBot>} = {}) {
  return withGroupTransaction(db, context, () => {
    const event = draft ? requireGroupEventScope(db, context, id, 'schedule') : requireGroupActivitySchedule(db, context, id);
    if (draft && event.lifecycle !== 'draft') throw withApiError(new DomainError('NOT_A_DRAFT', '活動已發布；草稿輸入仍保留，請回到活動核對', 409));
    if (!draft && event.lifecycle === 'draft' && !original.allowDraftArrangement) throw withApiError(new DomainError('IS_DRAFT', '活動尚未發布，請從活動草稿編輯', 409));
    requireEventRevision(event, input.revision);
    const user = groupActivityActor(db, context);
    const { v, assisted, changed, reason } = planActivityEdit(event, input.values, input.reason, time, {
      owner: groupEventScopes(db,context,id).has('owner'),
      assisted: event.owner_id !== user.id && canAssistGroupActivitySchedule(context, event),
      hasSettlement: groupHasSettlement(db, context, event),
      confirmed: (db.prepare("SELECT count(*) AS n FROM attendees WHERE group_id=? AND event_id=? AND status='confirmed'").get(context.groupId, id) as { n: number }).n,
      hasActivePeople: !!db.prepare("SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND status IN ('confirmed','waiting','tentative')").get(context.groupId, id),
    });
    const stamp = legacyStamp(time), before = eventSnapshot(event), peopleBefore = groupActivityPeopleSnapshot(db, context, id), bot = original.bot??createGroupActivityBot(db, context, () => time, defaults);
    db.prepare(`UPDATE events SET title=?,category=?,location=?,starts_at=?,deadline=?,capacity=?,description=?,duration_hours=?,withdrawal_deadline=?,visibility=?,timezone=?,
      minimum_participants=?,fee_policy=?,draft_join_owner=?,bot_enabled=? WHERE group_id=? AND id=?`).run(v.title, v.category, v.location, v.startsAt, v.deadline, v.capacity,
      v.description, v.durationHours, v.withdrawalDeadline, v.visibility, v.timezone, v.minimumParticipants, v.feePolicy, Number(v.joinOwner), Number(v.botEnabled), context.groupId, id);
    if (changed.length && event.lifecycle !== 'draft') {
      const labels = { category:'类型', starts_at:'时间', duration_hours:'时长', location:'地点', description:'注意事项', withdrawal_deadline:'退出期限', timezone:'时区', fee_policy:'费用规则' };
      const summary = changed.map(field => labels[field]).join('、') + '已变更', version = event.conditions_version + 1;
      db.prepare('UPDATE events SET conditions_version=?,change_summary=? WHERE group_id=? AND id=?').run(version, summary, context.groupId, id);
      db.prepare('INSERT INTO event_conditions(group_id,event_id,version,snapshot_json,summary,actor_name,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(context.groupId, id, version, JSON.stringify(arrangementSnapshot(readGroupEvent(db, context, id))), summary + (reason ? '：' + reason : ''), user.nickname, stamp);
      db.prepare("UPDATE attendees SET confirmation_state='pending' WHERE group_id=? AND event_id=? AND status IN ('confirmed','waiting','tentative')").run(context.groupId, id);
      if (user.id === event.owner_id) {
        const own = db.prepare("SELECT id FROM attendees WHERE group_id=? AND event_id=? AND user_id=? AND status IN ('confirmed','waiting','tentative')")
          .all(context.groupId, id, user.id) as { id: string }[];
        for (const person of own) {
          db.prepare("UPDATE attendees SET confirmation_state='accepted',accepted_conditions_version=?,updated_at=? WHERE group_id=? AND event_id=? AND id=?")
            .run(version, stamp, context.groupId, id, person.id);
          db.prepare("INSERT INTO attendee_consents(group_id,attendee_id,event_id,version,decision,actor_id,actor_name,reason,created_at) VALUES(?,?,?,?,'accepted',?,?,?,?)")
            .run(context.groupId, person.id, id, version, user.id, user.nickname, '发起者修改安排时接受新版安排', stamp);
        }
      }
      const managers = db.prepare("SELECT DISTINCT manager_id FROM attendees WHERE group_id=? AND event_id=? AND status IN ('confirmed','waiting','tentative') AND confirmation_state='pending'")
        .all(context.groupId, id) as { manager_id: string }[];
      for (const manager of managers) {
        addGroupNotification(db, context, id, manager.manager_id, 'conditions_changed', v.title + '：' + summary + '，请确认本人及代报名单的安排', stamp);
        botHook(db, () => bot.broadcast(id, 'conditions_changed'), id, hookError);
      }
    }
    const promoted = rebalanceGroupActivity(db, context, id, time, defaults, hookError,()=>time,bot), delta = rosterDelta(peopleBefore, groupActivityPeopleSnapshot(db, context, id)), updated = readGroupEvent(db, context, id);
    const audited = appendGroupEventAudit(db, context, id, assisted ? 'event_admin_updated' : 'event_updated',
      { event: before, participants: delta.prior, ...(draft ? { draft_join_owner: event.draft_join_owner } : {}) },
      { event: eventSnapshot(updated), participants: delta.current, ...(draft ? { draft_join_owner: updated.draft_join_owner } : {}) }, reason, stamp);
    if (audited) botHook(db, () => bot.arrangementsUpdated(event, promoted), id, hookError);
    if (assisted && JSON.stringify(before) !== JSON.stringify(eventSnapshot(updated))) addGroupNotification(db, context, id, event.owner_id, 'admin_event_updated',
      user.nickname + ' 以管理员身份协助修改了「' + updated.title + '」：' + reason + '；请查看活动记录核对', stamp);
    return { id, revision: readGroupEvent(db, context, id).revision, removed: false };
  }, true);
}

export function publishGroupActivityDraft(db: DB, context: GroupContext, id: string, revision: number, time: Date,
  defaults: ActivityBotDefaults = {}, hookError: (id: string) => void = () => {}) {
  return withGroupTransaction(db, context, () => {
    const event = requireGroupEventScope(db, context, id, 'owner'), user = groupActivityActor(db, context);
    requireEventRevision(event, revision);
    if (event.lifecycle !== 'draft') throw withApiError(new DomainError('NOT_A_DRAFT', '只有草稿可以發布', 409));
    arrangementValues(storedArrangement(event) as z.infer<typeof ActivityArrangementInput>, time, false, event);
    if (Date.parse(event.starts_at) <= time.getTime()) throw withApiError(new DomainError('ACTIVITY_START_PASSED', '請先把草稿的活動時間調整到將來', 409));
    if (Date.parse(event.deadline) <= time.getTime()) throw withApiError(new DomainError('ACTIVITY_DEADLINE_PASSED', '報名截止已過，請先調整截止時間', 409));
    if (event.archived_at || groupHasSettlement(db, context, event)) throw withApiError(new DomainError('ACTIVITY_LOCKED', '活動已有歸檔或結算記錄，不能發布', 409));
    if (db.prepare("SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND user_id=? AND status!='withdrawn'").get(context.groupId, id, user.id))
      throw withApiError(new DomainError('ALREADY_REGISTERED', '你已報名或待確認，請先核對原報名', 409));
    const stamp = legacyStamp(time), before = eventSnapshot(event), rosterBefore = groupActivityPeopleSnapshot(db, context, id);
    db.prepare("UPDATE events SET lifecycle='scheduled',registration_open=1,status='open',draft_join_owner=1 WHERE group_id=? AND id=?").run(context.groupId, id);
    const published = readGroupEvent(db, context, id);
    db.prepare('INSERT INTO event_conditions(group_id,event_id,version,snapshot_json,summary,actor_name,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(context.groupId, id, published.conditions_version, JSON.stringify(arrangementSnapshot(published)), '初始安排', user.nickname, stamp);
    signUpOwner(db, context, id, stamp);
    db.prepare('INSERT OR IGNORE INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(context.groupId, id, user.id, stamp);
    rebalanceGroupActivity(db, context, id, time, defaults, hookError);
    const delta = rosterDelta(rosterBefore, groupActivityPeopleSnapshot(db, context, id));
    appendGroupEventAudit(db, context, id, 'signup', { participants: delta.prior }, { participants: delta.current }, '', stamp);
    appendGroupEventAudit(db, context, id, 'event_publish', { event: before, participants: delta.prior }, { event: eventSnapshot(readGroupEvent(db, context, id)), participants: delta.current }, '', stamp);
    botHook(db, () => createGroupActivityBot(db, context, () => time, defaults).publication(id), id, hookError);
    return { id, revision: readGroupEvent(db, context, id).revision, removed: false };
  }, true);
}

export function removeGroupActivityDraft(db: DB, context: GroupContext, id: string, revision: number, time: Date) {
  return withGroupTransaction(db, context, () => {
    const event = requireGroupEventScope(db, context, id, 'owner'); requireEventRevision(event, revision);
    if (event.lifecycle !== 'draft') throw withApiError(new DomainError('NOT_A_DRAFT', '只有草稿可以移除', 409));
    const blocked = groupRemovalBlocker(db, context, id); if (blocked) throw new DomainError('ACTIVITY_HAS_RECORDS', blocked, 409);
    return transitionActivityAuthority(db,context,()=>{
      db.prepare("UPDATE events SET status='deleted',registration_open=0,bot_enabled=0 WHERE group_id=? AND id=?").run(context.groupId, id);
      db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已删除' WHERE group_id=? AND event_id=? AND status='pending'").run(context.groupId, id);
    },current=>{
      appendGroupEventAudit(db, current, id, 'event_remove', { event: eventSnapshot(event), participants: [] },
        { event: eventSnapshot(readGroupEvent(db, current, id)), participants: [] }, '', legacyStamp(time));
      return { id, revision: readGroupEvent(db, current, id).revision, removed: true };
    },true);
  }, true);
}
