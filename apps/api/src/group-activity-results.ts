import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { ActivityDraftResult, type CreateIntentResult } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import type { z } from 'zod';
import { withApiError } from './error-display';
import { hash } from './security';
import { createIntentKey } from './create-intents';
import { readGroupEvent, groupEventScopes, requireGroupActivityAccess } from './group-activities-repository';
import { requireGroupEventScope } from './group-activity-arrangements';
import { requireGroupActivitySchedule } from './group-activity-commands';

export type GroupActivityOperation = 'create' | 'draft' | 'arrangement' | 'publish' | 'remove' | 'legacy_draft';
type Result = z.infer<typeof ActivityDraftResult>;
const conflict = () => withApiError(new DomainError('CREATE_INTENT_CONFLICT', '原建立識別的結果無法辨識，請保留原稿', 409));
export const groupActivityIntentKey = (groupId: string, intent: string) => 'intent:activity:' + hash(groupId + ':' + createIntentKey('activity', intent));

export function authorizeGroupActivityResult(db: DB, context: GroupContext, result: Result, operation: GroupActivityOperation) {
  if (operation === 'arrangement') return requireGroupActivitySchedule(db, context, result.id);
  if (operation === 'create' || operation === 'legacy_draft') {
    const event = requireGroupActivityAccess(db, context, result.id, true);
    if (!groupEventScopes(db, context, result.id).size)
      throw withApiError(new DomainError('CREATE_INTENT_PERMISSION', '原活動已建立，但目前無權編輯；不能重建', 403));
    return event;
  }
  return requireGroupEventScope(db, context, result.id, operation === 'draft' ? 'schedule' : 'owner', true);
}

export function recordGroupActivityOperation(db: DB, context: GroupContext, key: string, result: Result, operation: GroupActivityOperation) {
  return withGroupTransaction(db, context, () => {
    if (context.authority !== 'member') throw conflict();
    ActivityDraftResult.parse(result); readGroupEvent(db, context, result.id);
    const previous = db.prepare('SELECT event_id,operation FROM group_activity_operations WHERE group_id=? AND user_id=? AND request_key=?')
      .get(context.groupId, context.actorId, key) as { event_id: string; operation: string } | undefined;
    if (previous) {
      if (previous.event_id !== result.id || previous.operation !== operation) throw conflict();
      return;
    }
    db.prepare('INSERT INTO group_activity_operations VALUES(?,?,?,?,?)').run(context.groupId, context.actorId, key, result.id, operation);
  }, true);
}

export function readGroupActivityResult(db: DB, context: GroupContext, key: string) {
  return withGroupTransaction(db, context, () => {
    if (context.authority !== 'member') throw conflict();
    const row = db.prepare(`SELECT r.response_json,o.event_id,o.operation FROM group_request_results r
      JOIN group_activity_operations o ON o.group_id=r.group_id AND o.user_id=r.user_id AND o.request_key=r.request_key
      WHERE r.group_id=? AND r.user_id=? AND r.request_key=?`).get(context.groupId, context.actorId, key) as
      { response_json: string; event_id: string; operation: GroupActivityOperation } | undefined;
    if (!row) return undefined;
    const result = ActivityDraftResult.parse(JSON.parse(row.response_json));
    if (result.id !== row.event_id) throw conflict();
    authorizeGroupActivityResult(db, context, result, row.operation);
    return result;
  });
}

export function priorGroupActivityIntent(db: DB, context: GroupContext, intent: string | undefined, input: unknown) {
  if (!intent) return undefined;
  return withGroupTransaction(db, context, () => {
    const key = groupActivityIntentKey(context.groupId, intent);
    const row = db.prepare('SELECT signature FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?')
      .get(context.groupId, context.actorId, key) as { signature: string } | undefined;
    if (!row) return undefined;
    const result = readGroupActivityResult(db, context, key); if (!result) throw conflict();
    const digest = hash(JSON.stringify(input));
    if (row.signature !== 'group-activity-create-intent:' + digest && row.signature !== 'activity-create-intent:' + digest)
      throw withApiError(new DomainError('CREATE_INTENT_RESOLVED', '這份原稿已建立。請核對原結果並保留後續編輯，不能另建一筆', 409));
    return result;
  });
}
export function recordGroupActivityIntent(db: DB, context: GroupContext, intent: string | undefined, input: unknown, result: Result, stamp: string) {
  if (!intent) return;
  return withGroupTransaction(db, context, () => {
    const key = groupActivityIntentKey(context.groupId, intent);
    db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,200,?)')
      .run(context.groupId, context.actorId, key, 'group-activity-create-intent:' + hash(JSON.stringify(input)), JSON.stringify(result), stamp);
    recordGroupActivityOperation(db, context, key, result, 'create');
  }, true);
}
export function viewGroupActivityIntent(db: DB, context: GroupContext, intent: string): z.infer<typeof CreateIntentResult> {
  const result = readGroupActivityResult(db, context, groupActivityIntentKey(context.groupId, intent));
  if (!result) return { state: 'missing' };
  const event = readGroupEvent(db, context, result.id);
  return { state: 'existing', kind: 'activity', id: result.id, revision: event.revision,
    route: event.lifecycle === 'draft' ? 'draft' : 'arrangements', canEdit: groupEventScopes(db, context, result.id).has('schedule') };
}
