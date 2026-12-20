import { optionalEffect } from './optional-effect';
import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import type { RespondActivityConditions } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import type { z } from 'zod';
import { withApiError } from './error-display';
import { arrangementSnapshot, legacyStamp, requireEventRevision } from './activity-arrangements';
import { requireGroupActivityAccess, readGroupEvent } from './group-activities-repository';
import { groupActivityActor, addGroupNotification, appendGroupEventAudit } from './group-activity-arrangements';
import { createGroupActivityBot } from './group-activity-bot';
import type { ActivityBotDefaults } from './activity-bot';

export function authorizeGroupConsent(db: DB, context: GroupContext, id: string, personId: string) {
  return withGroupTransaction(db, context, () => {
    requireGroupActivityAccess(db, context, id); const user = groupActivityActor(db, context);
    const person = db.prepare(`SELECT a.id,a.manager_id,COALESCE(u.nickname,a.name) AS current_name,a.confirmation_state,a.accepted_conditions_version
      FROM attendees a LEFT JOIN group_member_profiles u ON u.group_id=a.group_id AND u.user_id=a.user_id
      WHERE a.group_id=? AND a.event_id=? AND a.id=? AND a.status IN ('confirmed','waiting','tentative')`).get(context.groupId, id, personId) as
      { id:string; manager_id:string; current_name:string; confirmation_state:string; accepted_conditions_version:number|null } | undefined;
    if (!person) throw withApiError(new DomainError('ATTENDEE_NOT_FOUND', '這位參加者不在有效名單中', 404));
    if (person.manager_id !== user.id) throw withApiError(new DomainError('CONSENT_PERMISSION', '只能確認本人或自己代報人員的安排', 403));
    return person;
  });
}
export function groupActivityConditions(db: DB, context: GroupContext, id: string, page: number) {
  return withGroupTransaction(db, context, () => {
    const event = requireGroupActivityAccess(db, context, id), actor = ['member', 'resource'].includes(context.authority) ? context.actorId : null;
    type Version = { version:number; snapshot_json:string; summary:string; created_at:string; actor_name:string };
    const serialize = (row: Version) => ({ version:row.version, arrangement:JSON.parse(row.snapshot_json), summary:row.summary, createdAt:row.created_at, actorName:row.actor_name });
    const current = db.prepare('SELECT * FROM event_conditions WHERE group_id=? AND event_id=? AND version=?').get(context.groupId, id, event.conditions_version) as Version | undefined;
    const rows = db.prepare('SELECT * FROM event_conditions WHERE group_id=? AND event_id=? ORDER BY version DESC LIMIT 21 OFFSET ?').all(context.groupId, id, (page - 1) * 20) as Version[];
    const people = actor ? db.prepare(`SELECT a.id,COALESCE(u.nickname,a.name) AS name,a.status,a.confirmation_state AS confirmationState,a.accepted_conditions_version AS acceptedVersion
      FROM attendees a LEFT JOIN group_member_profiles u ON u.group_id=a.group_id AND u.user_id=a.user_id LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id
      WHERE a.group_id=? AND a.event_id=? AND a.manager_id=? AND a.status IN ('confirmed','waiting','tentative') ORDER BY p.seq,a.seq`).all(context.groupId, id, actor) : [];
    return { id, revision:event.revision, current:current ? serialize(current) : { version:event.conditions_version, arrangement:arrangementSnapshot(event), summary:'尚未发布的安排', createdAt:event.created_at, actorName:'' },
      history:rows.slice(0,20).map(serialize), page, hasMore:rows.length > 20, canRespond:['scheduled','ongoing'].includes(event.lifecycle) && !event.archived_at, people };
  });
}
export function respondGroupActivityConditions(db: DB, context: GroupContext, id: string, personId: string, input: z.infer<typeof RespondActivityConditions>, time: Date,
  defaults: ActivityBotDefaults = {}, hookError: (id: string) => void = () => {},bot?:ReturnType<typeof createGroupActivityBot>) {
  return withGroupTransaction(db, context, () => {
    const person = authorizeGroupConsent(db, context, id, personId), event = readGroupEvent(db, context, id), user = groupActivityActor(db, context); requireEventRevision(event, input.revision);
    if (!['scheduled', 'ongoing'].includes(event.lifecycle) || event.archived_at) throw withApiError(new DomainError('CONDITIONS_CLOSED', '活動已結束、取消或歸檔，不能再確認新安排', 409));
    if (input.conditionsVersion !== event.conditions_version) throw withApiError(new DomainError('CONDITIONS_CHANGED', '安排又有變更，請載入最新安排再確認', 409));
    const { decision, reason } = input;
    if (decision === 'declined' && !reason) throw withApiError(new DomainError('ROSTER_REASON', '暫不同意時請填寫原因', 400));
    if (person.confirmation_state === decision && (decision !== 'accepted' || person.accepted_conditions_version === event.conditions_version)) return { id, revision:event.revision, removed:false };
    const stamp = legacyStamp(time), accepted = decision === 'accepted' ? event.conditions_version : person.accepted_conditions_version;
    db.prepare('UPDATE attendees SET confirmation_state=?,accepted_conditions_version=?,updated_at=? WHERE group_id=? AND event_id=? AND id=?').run(decision, accepted, stamp, context.groupId, id, personId);
    db.prepare('INSERT INTO attendee_consents(group_id,attendee_id,event_id,version,decision,actor_id,actor_name,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(context.groupId, personId, id, event.conditions_version, decision, user.id, user.nickname, reason, stamp);
    appendGroupEventAudit(db, context, id, 'conditions_response', { person_id:personId, nickname:person.current_name, confirmation:person.confirmation_state, accepted_version:person.accepted_conditions_version },
      { person_id:personId, nickname:person.current_name, confirmation:decision, accepted_version:accepted }, reason, stamp);
    if (decision === 'declined') {
      addGroupNotification(db, context, id, event.owner_id, 'conditions_declined', person.current_name + ' 暂不同意新安排：' + reason + '；原报名及原约定保留，请协调处理', stamp);
      optionalEffect(db,() => (bot??createGroupActivityBot(db, context, () => time, defaults)).personal(id, event.owner_id, 'conditions_declined'),()=>{ hookError(id); });
    }
    return { id, revision:readGroupEvent(db, context, id).revision, removed:false };
  }, true);
}
