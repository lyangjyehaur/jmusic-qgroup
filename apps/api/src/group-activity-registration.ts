import { optionalEffect } from './optional-effect';
import { randomBytes } from 'node:crypto';
import { withGroupTransaction, transitionActivityAuthority, type DB, type GroupContext } from '@qgroup/database';
import { type PreviewRegistration, type SubmitRegistration, type ChangeRegistration } from '@qgroup/contracts';
import { activityState, botMoment, DomainError } from '@qgroup/domain';
import type { z } from 'zod';
import { withApiError } from './error-display';
import { hash } from './security';
import { planRegistration, planRegistrationChange, registrationMutableBlocker } from './activity-registration';
import { arrangementSnapshot, legacyStamp, requireEventRevision } from './activity-arrangements';
import { requireGroupActivityAccess, groupEventScopes, readGroupEvent } from './group-activities-repository';
import { groupActivityActor, groupActivityPeople, groupActivityPeopleSnapshot, groupHasSettlement, addGroupNotification,
  rebalanceGroupActivity, rosterDelta, appendGroupEventAudit } from './group-activity-arrangements';
import { createGroupActivityBot } from './group-activity-bot';
import type { ActivityBotDefaults } from './activity-bot';

export function authorizeGroupRegistration(db: DB, context: GroupContext, id: string, personId?: string, action?: string) {
  return withGroupTransaction(db, context, () => {
    const event = requireGroupActivityAccess(db, context, id), user = groupActivityActor(db, context), scopes = groupEventScopes(db, context, id);
    if (personId) {
      const person = groupActivityPeople(db, context, id).find(row => row.id === personId);
      if (!person) throw withApiError(new DomainError('ATTENDEE_NOT_FOUND', '這條報名不存在或已退出', 404));
      if (person.manager_id !== user.id && !scopes.has('roster')) throw withApiError(new DomainError('ROSTER_PERMISSION', '只能管理本人或由你代報的人員', 403));
    }
    if ((action === 'approve' || action === 'reject') && !scopes.has('roster'))
      throw withApiError(new DomainError('ROSTER_PERMISSION', '沒有退出審核權限', 403));
    return event;
  });
}
function ensureMutable(db: DB, context: GroupContext, id: string) {
  const event = readGroupEvent(db, context, id), blocker = registrationMutableBlocker(event, groupHasSettlement(db, context, event));
  if (blocker) throw new DomainError('ROSTER_LOCKED', blocker, 409);
  return event;
}
function alreadyRegistered(db: DB, context: GroupContext, id: string) {
  return !!db.prepare("SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND user_id=? AND status!='withdrawn'").get(context.groupId, id, context.actorId);
}
function prepare(db: DB, context: GroupContext, id: string, input: Pick<z.infer<typeof PreviewRegistration>, 'people' | 'queueMode' | 'intent'>, time: Date) {
  const event = authorizeGroupRegistration(db, context, id), user = groupActivityActor(db, context);
  const plan = planRegistration(event, user, input, time, { alreadyRegistered: alreadyRegistered(db, context, id), people: groupActivityPeople(db, context, id) });
  return { ...plan, preview: { ...plan.preview, token: hash(context.groupId + ':' + plan.preview.token) } };
}
export function previewGroupRegistration(db: DB, context: GroupContext, id: string, input: z.infer<typeof PreviewRegistration>, time: Date) {
  return withGroupTransaction(db, context, () => { requireEventRevision(authorizeGroupRegistration(db, context, id), input.revision); return prepare(db, context, id, input, time).preview; });
}
export function groupRegistrationContext(db: DB, context: GroupContext, id: string, time: Date) {
  return withGroupTransaction(db, context, () => {
    const event = authorizeGroupRegistration(db, context, id), user = groupActivityActor(db, context), rosterScope = groupEventScopes(db, context, id).has('roster');
    const blocked = registrationMutableBlocker(event, groupHasSettlement(db, context, event)), open = activityState(event, time).registrationOpen;
    return { id, title: event.title, revision: event.revision, nickname: user.nickname, conditionsVersion: event.conditions_version, arrangement: arrangementSnapshot(event),
      signupBlocker: blocked || (!open ? '這個活動已停止報名' : ''), selfRegistered: alreadyRegistered(db, context, id),
      people: groupActivityPeople(db, context, id).filter(person => person.status !== 'withdrawn' && (person.manager_id === user.id || rosterScope)).map(person => {
        const origin = db.prepare('SELECT payer_name FROM attendee_payment_origins WHERE group_id=? AND attendee_id=?').get(context.groupId, person.id) as { payer_name: string } | undefined;
        const other = person.manager_id !== user.id;
        return { id: person.id, name: person.nickname, isGuest: !person.user_id, isMe: person.user_id === user.id, managedByMe: !other, note: person.note,
          payerKind: person.payer_kind, payerName: origin?.payer_name ?? (person.payer_kind === 'self' ? person.nickname : person.manager_name), paymentLocked: !!origin,
          status: person.status, queueMode: person.queue_mode, withdrawalRequested: !!person.withdrawal_requested, withdrawalReason: person.withdrawal_reason,
          needsWithdrawalRequest: person.status === 'confirmed' && !(rosterScope && other) && botMoment(event.withdrawal_deadline || event.deadline, event.timezone) <= time.getTime(),
          canChange: !blocked && open, canWithdraw: !blocked, canDecide: !blocked && rosterScope && !!person.withdrawal_requested, requiresReason: other };
      }) };
  });
}
function effects(db: DB, context: GroupContext, id: string, time: Date, defaults: ActivityBotDefaults, hookError: (id: string) => void) {
  const stamp = legacyStamp(time), bot = createGroupActivityBot(db, context, () => time, defaults);
  const optional = (work: () => unknown) => { optionalEffect(db,work,()=>{ hookError(id); }); };
  return {
    notify(userId: string, kind: 'withdrawal_request' | 'withdrawal_decision' | 'removed', message: string) {
      addGroupNotification(db, context, id, userId, kind, message, stamp); optional(() => bot.personal(id, userId, kind));
    },
    record(action: string, before: ReturnType<typeof groupActivityPeopleSnapshot>, reason: string) {
      const delta = rosterDelta(before, groupActivityPeopleSnapshot(db, context, id));
      const changed = appendGroupEventAudit(db, context, id, action, { participants: delta.prior }, { participants: delta.current }, reason, stamp);
      if (changed) optional(() => bot.rosterUpdated(id, action, delta.prior as { id: string; status: string }[], delta.current as { id: string; status: string }[]));
    },
  };
}
export function submitGroupRegistration(db: DB, context: GroupContext, id: string, input: z.infer<typeof SubmitRegistration>, time: Date,
  defaults: ActivityBotDefaults = {}, hookError: (id: string) => void = () => {}) {
  return withGroupTransaction(db, context, () => {
    authorizeGroupRegistration(db, context, id); const event = ensureMutable(db, context, id), user = groupActivityActor(db, context); requireEventRevision(event, input.revision);
    if (input.conditionsVersion !== event.conditions_version) throw withApiError(new DomainError('CONDITIONS_CHANGED', '安排已有變更，請重新預覽並確認', 409));
    const { people, statuses, preview } = prepare(db, context, id, input, time);
    if (input.previewToken !== preview.token) throw withApiError(new DomainError('PREVIEW_CHANGED', '報名預覽已有變化，請重新預覽並確認', 409));
    if (statuses.includes('confirmed') && statuses.includes('waiting') && !input.acceptPartial)
      throw withApiError(new DomainError('PARTIAL_CONFIRM', '部分人需要候補，請明確接受部分候補或改為整組排隊', 409));
    const before = groupActivityPeopleSnapshot(db, context, id), party = randomBytes(8).toString('hex'), stamp = legacyStamp(time);
    db.prepare('INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at) VALUES(?,?,?,?,?,?)').run(context.groupId, party, id, user.id, input.queueMode, stamp);
    people.forEach((person, index) => {
      const personId = randomBytes(8).toString('hex');
      db.prepare(`INSERT INTO attendees(group_id,id,event_id,manager_id,user_id,party_id,name,note,payer_kind,status,created_at,updated_at,accepted_conditions_version,confirmation_state)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'accepted')`).run(context.groupId, personId, id, user.id, person.is_self ? user.id : null, party, person.name, person.note, person.payer_kind, statuses[index], stamp, stamp, event.conditions_version);
      db.prepare("INSERT INTO attendee_consents(group_id,attendee_id,event_id,version,decision,actor_id,actor_name,reason,created_at) VALUES(?,?,?,?,'accepted',?,?,'报名时接受当前安排',?)")
        .run(context.groupId, personId, id, event.conditions_version, user.id, user.nickname, stamp);
    });
    return transitionActivityAuthority(db,context,()=>{
      db.prepare('INSERT OR IGNORE INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(context.groupId, id, user.id, stamp);
    },current=>{
      rebalanceGroupActivity(db, current, id, time, defaults, hookError); effects(db, current, id, time, defaults, hookError).record('signup', before, '');
      return { id, revision: readGroupEvent(db, current, id).revision, removed: false };
    });
  }, true);
}
export function changeGroupRegistration(db: DB, context: GroupContext, id: string, personId: string, input: z.infer<typeof ChangeRegistration>, time: Date,
  defaults: ActivityBotDefaults = {}, hookError: (id: string) => void = () => {}) {
  return withGroupTransaction(db, context, () => {
    authorizeGroupRegistration(db, context, id, personId, input.action); const event = ensureMutable(db, context, id), user = groupActivityActor(db, context); requireEventRevision(event, input.revision);
    const person = groupActivityPeople(db, context, id).find(row => row.id === personId)!;
    const { rosterScope } = planRegistrationChange(event, user, person, input, time, { rosterScope: groupEventScopes(db, context, id).has('roster'),
      hasPaymentOrigin: !!db.prepare('SELECT 1 FROM attendee_payment_origins WHERE group_id=? AND attendee_id=?').get(context.groupId, personId) });
    const stamp = legacyStamp(time), { action, reason } = input, before = groupActivityPeopleSnapshot(db, context, id), { notify, record } = effects(db, context, id, time, defaults, hookError);
    if (['edit', 'confirm', 'split'].includes(action)) {
      if (action === 'confirm') {
        const party = randomBytes(8).toString('hex');
        db.prepare('INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at) VALUES(?,?,?,?,?,?)').run(context.groupId, party, id, person.manager_id, person.queue_mode || 'individual', stamp);
        if (person.queue_mode === 'together') db.prepare("UPDATE attendees SET status='waiting',party_id=?,updated_at=? WHERE group_id=? AND event_id=? AND party_id=? AND status='tentative'").run(party, stamp, context.groupId, id, person.party_id);
        else db.prepare("UPDATE attendees SET status='waiting',party_id=?,updated_at=? WHERE group_id=? AND event_id=? AND id=?").run(party, stamp, context.groupId, id, personId);
        rebalanceGroupActivity(db, context, id, time, defaults, hookError);
      } else if (action === 'split') {
        db.prepare("UPDATE roster_parties SET queue_mode='individual' WHERE group_id=? AND event_id=? AND id=?").run(context.groupId, id, person.party_id);
        rebalanceGroupActivity(db, context, id, time, defaults, hookError);
      } else {
        const name = person.user_id ? person.name : input.name;
        if (name !== person.name || input.note !== person.note || input.payerKind !== person.payer_kind)
          db.prepare('UPDATE attendees SET name=?,note=?,payer_kind=?,updated_at=? WHERE group_id=? AND event_id=? AND id=?').run(name, input.note, input.payerKind, stamp, context.groupId, id, personId);
      }
      record('attendee_' + action, before, reason);
    } else if (action === 'approve' || action === 'reject') {
      if (action === 'reject') db.prepare('UPDATE attendees SET withdrawal_requested=0,withdrawal_reason=?,updated_at=? WHERE group_id=? AND event_id=? AND id=?').run(reason, stamp, context.groupId, id, personId);
      else {
        db.prepare("UPDATE attendees SET status='withdrawn',withdrawal_requested=0,updated_at=? WHERE group_id=? AND event_id=? AND id=?").run(stamp, context.groupId, id, personId);
        rebalanceGroupActivity(db, context, id, time, defaults, hookError);
      }
      notify(person.manager_id, 'withdrawal_decision', person.nickname + ' 的退出申请已' + (action === 'approve' ? '同意' : '拒绝') + '：' + reason); record('withdrawal_' + action, before, reason);
    } else if (!(rosterScope && person.manager_id !== user.id) && person.status === 'confirmed' && botMoment(event.withdrawal_deadline || event.deadline, event.timezone) <= time.getTime()) {
      db.prepare('UPDATE attendees SET withdrawal_requested=1,withdrawal_reason=?,updated_at=? WHERE group_id=? AND event_id=? AND id=?').run(reason, stamp, context.groupId, id, personId);
      notify(event.owner_id, 'withdrawal_request', person.nickname + ' 申请退出：' + reason); record('withdrawal_request', before, reason);
    } else {
      if (rosterScope && person.manager_id !== user.id) notify(person.manager_id, 'removed', person.nickname + ' 的报名已由发起者撤销：' + reason);
      db.prepare("UPDATE attendees SET status='withdrawn',withdrawal_requested=0,invitation_token=NULL,updated_at=? WHERE group_id=? AND event_id=? AND id=?").run(stamp, context.groupId, id, personId);
      rebalanceGroupActivity(db, context, id, time, defaults, hookError); record('withdraw', before, reason);
    }
    return { id, revision: readGroupEvent(db, context, id).revision, removed: false };
  }, true);
}
