import { optionalEffect } from './optional-effect';
import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { withApiError } from './error-display';
import { readGroupEvent, groupEventScopes, requireGroupActivityAccess } from './group-activities-repository';
import type { EventRow } from './activity-arrangements';
import { rosterDelta, allocateActivity } from './activity-publish';
import { activityState } from '@qgroup/domain';
import { createGroupActivityBot } from './group-activity-bot';
import { legacyStamp } from './activity-arrangements';
import type { ActivityBotDefaults } from './activity-bot';
import {groupActivityNameSQL,readGroupActivityName} from './group-activity-names';

export function groupActivityActor(db: DB, context: GroupContext) {
  return withGroupTransaction(db, context, () => {
    if (context.authority !== 'member' && context.authority !== 'resource')
      throw withApiError(new DomainError('ACTIVITY_PERMISSION', '沒有這項活動管理權限', 403));
    const row = db.prepare(`SELECT u.id,COALESCE(p.nickname,'參與者') AS nickname FROM users u
      LEFT JOIN group_member_profiles p ON p.group_id=? AND p.user_id=u.id WHERE u.id=?`).get(context.groupId, context.actorId) as { id: string; nickname: string } | undefined;
    if (!row) throw withApiError(new DomainError('NOT_FOUND', '找不到活動或尚未公開', 404));
    if(context.authority==='resource'&&context.resourceId)row.nickname=readGroupActivityName(db,context,context.resourceId,context.actorId);
    return row;
  });
}

export function requireGroupEventScope(db: DB, context: GroupContext, id: string, scope: string, allowRemovedOwner = false) {
  return withGroupTransaction(db, context, () => {
    groupActivityActor(db, context);
    const event = requireGroupActivityAccess(db, context, id, allowRemovedOwner);
    if (!groupEventScopes(db, context, id).has(scope))
      throw withApiError(new DomainError('ACTIVITY_PERMISSION', '沒有這項活動管理權限', 403));
    return event;
  });
}

export function appendGroupEventAudit(db: DB, context: GroupContext, id: string, action: string, before: unknown, after: unknown,
  reason: string, stamp: string, serialize: (value: unknown) => string = JSON.stringify) {
  return withGroupTransaction(db, context, () => {
    const user = groupActivityActor(db, context); readGroupEvent(db, context, id);
    const beforeJSON = serialize(before), afterJSON = serialize(after);
    if (beforeJSON === afterJSON) return false;
    db.prepare('UPDATE events SET revision=revision+1 WHERE group_id=? AND id=?').run(context.groupId, id);
    const version = readGroupEvent(db, context, id).revision;
    db.prepare(`INSERT INTO event_audit(group_id,event_id,version,actor_id,actor_name,action,before_json,after_json,reason,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).run(context.groupId, id, version, user.id, user.nickname, action, beforeJSON, afterJSON, reason, stamp);
    return true;
  }, true);
}

export function groupRemovalBlocker(db: DB, context: GroupContext, id: string) {
  return withGroupTransaction(db, context, () => {
    const event = readGroupEvent(db, context, id);
    for (const table of ['settlements', 'settlement_history', 'finance_entries', 'finance_reports'])
      if (db.prepare('SELECT 1 FROM ' + table + ' WHERE group_id=? AND event_id=? LIMIT 1').get(context.groupId, id))
        return '已有結算或款項記錄，請保留活動並使用歸檔';
    if (db.prepare('SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND (user_id IS NULL OR user_id!=? OR manager_id!=?) LIMIT 1')
      .get(context.groupId, id, event.owner_id, event.owner_id)) return '已有其他人的報名記錄（含退出或代報名），請保留活動';
    if (db.prepare('SELECT 1 FROM event_roles WHERE group_id=? AND event_id=? LIMIT 1').get(context.groupId, id)) return '已有協辦參與管理，請保留活動';
    return '';
  });
}

const rosterFields = ['id','nickname','note','status','payer_kind','manager_name','withdrawal_requested','withdrawal_reason','created_at','updated_at',
  'party_id','queue_mode','accepted_conditions_version','confirmation_state','attendance','attendance_note','arrived_at','left_at'] as const;
type Person = Record<string,string|number|null> & { id:string; nickname:string; manager_id:string; party_id:string|null; status:string; queue_mode:string|null };
export function groupActivityPeople(db: DB, context: GroupContext, id: string) {
  return withGroupTransaction(db, context, () => {
    readGroupEvent(db, context, id);
    return db.prepare(`SELECT a.*,COALESCE(u.nickname,a.name) AS nickname,${groupActivityNameSQL('a.group_id','a.manager_id','a.event_id')} AS manager_name,p.queue_mode
      FROM attendees a JOIN users account ON account.id=a.manager_id
      LEFT JOIN group_member_profiles m ON m.group_id=a.group_id AND m.user_id=a.manager_id
      LEFT JOIN group_member_profiles u ON u.group_id=a.group_id AND u.user_id=a.user_id
      LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id
      WHERE a.group_id=? AND a.event_id=? ORDER BY p.seq,a.seq`).all(context.groupId, id) as Person[];
  });
}
export function groupActivityPeopleSnapshot(db: DB, context: GroupContext, id: string) {
  return groupPeopleSnapshot(groupActivityPeople(db, context, id));
}
export function groupPeopleSnapshot(people:readonly (Record<string,string|number|null>&{id:string})[]) {
  return new Map(people.map(row=>[row.id,Object.fromEntries(rosterFields.map(key=>[key,row[key]]))]));
}

export function addGroupNotification(db: DB, context: GroupContext, eventId: string, userId: string, kind: string, message: string, stamp: string) {
  return withGroupTransaction(db, context, () => {
    readGroupEvent(db, context, eventId);
    db.prepare('INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,?,?,?)')
      .run(context.groupId, userId, eventId, kind, message, stamp);
  }, true);
}

/** Preserve the original promotion, notification and bot savepoint behavior. */
export function rebalanceGroupActivity(db: DB, context: GroupContext, id: string, time: Date, defaults: ActivityBotDefaults, hookError: (id: string) => void, clock:()=>Date=()=>time,bot?:Pick<ReturnType<typeof createGroupActivityBot>,'promoted'>,originalPeople?:()=>ReturnType<typeof groupActivityPeople>) {
  return withGroupTransaction(db, context, () => {
    const event = readGroupEvent(db, context, id); if (!activityState(event, time).registrationOpen) return [];
    const people = originalPeople?originalPeople():groupActivityPeople(db, context, id), assignments = allocateActivity(people, event.capacity), promoted: string[] = [];
    for (const person of people) if (person.status === 'waiting' && assignments.get(person.id) === 'confirmed') {
      db.prepare("UPDATE attendees SET status='confirmed',updated_at=? WHERE group_id=? AND event_id=? AND id=?").run(legacyStamp(clock()), context.groupId, id, person.id);
      addGroupNotification(db, context, id, person.manager_id, 'promoted', person.nickname + ' 已递补为正式报名', legacyStamp(clock()));
      optionalEffect(db,() => (bot??createGroupActivityBot(db, context, clock, defaults)).promoted(id, person.manager_id),()=>{ hookError(id); });
      promoted.push(person.id);
    }
    return promoted;
  }, true);
}

export { rosterDelta };
export function groupHasSettlement(db: DB, context: GroupContext, event: Pick<EventRow, 'id'>) {
  return withGroupTransaction(db, context, () => {
    readGroupEvent(db, context, event.id);
    return !!db.prepare('SELECT 1 FROM settlements WHERE group_id=? AND event_id=?').get(context.groupId, event.id);
  });
}
