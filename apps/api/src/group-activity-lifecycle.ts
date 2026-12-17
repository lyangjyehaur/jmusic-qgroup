import { optionalEffect } from './optional-effect';
import { withGroupTransaction, transitionActivityAuthority, type DB, type GroupContext } from '@qgroup/database';
import { ActivityLifecycleAction, type ChangeActivityLifecycle } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import type { z } from 'zod';
import { withApiError } from './error-display';
import { lifecycleOwnerActions, lifecycleBlocker, lifecycleRequiresReason } from './activity-lifecycle';
import { eventSnapshot, legacyStamp, requireEventRevision } from './activity-arrangements';
import { readGroupEvent, requireGroupActivityAccess, groupEventScopes } from './group-activities-repository';
import { groupActivityActor, requireGroupEventScope, groupRemovalBlocker, groupHasSettlement, groupActivityPeopleSnapshot,
  rosterDelta, appendGroupEventAudit, rebalanceGroupActivity, addGroupNotification } from './group-activity-arrangements';
import { createGroupActivityBot } from './group-activity-bot';
import type { ActivityBotDefaults } from './activity-bot';
type Action = z.infer<typeof ActivityLifecycleAction>;

export function authorizeGroupLifecycle(db: DB, context: GroupContext, id: string, action?: Action) {
  return withGroupTransaction(db, context, () => {
    groupActivityActor(db, context);
    if (action) return requireGroupEventScope(db, context, id, lifecycleOwnerActions.has(action) ? 'owner' : 'schedule', action === 'remove');
    return requireGroupActivityAccess(db, context, id, true);
  });
}
function facts(db: DB, context: GroupContext, id: string, action: Action) {
  const event = readGroupEvent(db, context, id);
  return { hasSettlement: ['pause', 'resume'].includes(action) && groupHasSettlement(db, context, event),
    removalBlocker: action === 'remove' ? groupRemovalBlocker(db, context, id) : '' };
}
function confirmed(db: DB, context: GroupContext, id: string) {
  return (db.prepare("SELECT count(*) AS n FROM attendees WHERE group_id=? AND event_id=? AND status='confirmed'").get(context.groupId, id) as { n: number }).n;
}
export function groupActivityLifecycle(db: DB, context: GroupContext, id: string, time: Date) {
  return withGroupTransaction(db, context, () => {
    const event = authorizeGroupLifecycle(db, context, id), scopes = groupEventScopes(db, context, id), count = confirmed(db, context, id);
    return { id, title: event.title, revision: event.revision, lifecycle: event.lifecycle, registrationOpen: !!event.registration_open, formationState: event.formation_state,
      actualStartedAt: event.actual_started_at, actualEndedAt: event.actual_ended_at, archivedAt: event.archived_at, cancellationReason: event.cancellation_reason,
      removed: event.status === 'deleted', actions: ActivityLifecycleAction.options.filter(action => scopes.has(lifecycleOwnerActions.has(action) ? 'owner' : 'schedule'))
        .map(action => ({ action, blockedReason: lifecycleBlocker(event, action, time, facts(db, context, id, action)), requiresReason: lifecycleRequiresReason(event, action, count) })) };
  });
}
export function changeGroupActivityLifecycle(db: DB, context: GroupContext, id: string, input: z.infer<typeof ChangeActivityLifecycle>, time: Date,
  defaults: ActivityBotDefaults = {}, hookError: (id: string) => void = () => {}, options: {skipSendingOnRemove?:boolean;executionClock?:()=>Date;
   bot?:(context:GroupContext,clock:()=>Date)=>ReturnType<typeof createGroupActivityBot>} = {}) {
  return withGroupTransaction(db, context, () => {
    const { action, reason } = input, event = authorizeGroupLifecycle(db, context, id, action); requireEventRevision(event, input.revision);
    const blocked = lifecycleBlocker(event, action, time, facts(db, context, id, action)); if (blocked) throw new DomainError('LIFECYCLE_BLOCKED', blocked, 409);
    if (lifecycleRequiresReason(event, action, confirmed(db, context, id)) && !reason)
      throw withApiError(new DomainError('LIFECYCLE_REASON', action === 'cancel' ? '請填寫取消原因；原名單和帳務將保留' : '尚未達到最低人數，請填寫仍決定成團的原因', 400));
    const executionTime=options.executionClock?.()??time;
    // Construct the privately bound original notifier inside each optional
    // savepoint, including the refreshed authority after removal.
    const bot=(current:GroupContext)=>options.bot?.(current,()=>executionTime)??createGroupActivityBot(db,current,()=>executionTime,defaults);
    const stamp = legacyStamp(executionTime), before = eventSnapshot(event), peopleBefore = groupActivityPeopleSnapshot(db, context, id);
    const noOp = (action === 'start' && event.lifecycle === 'ongoing' && !!event.actual_started_at) || (action === 'finish' && event.lifecycle === 'ended')
      || (action === 'cancel' && event.lifecycle === 'cancelled' && event.cancellation_reason === reason) || (action === 'formation' && event.formation_state === 'confirmed');
    if(action==='remove')return transitionActivityAuthority(db,context,()=>{
      db.prepare("UPDATE events SET status='deleted',registration_open=0,bot_enabled=0 WHERE group_id=? AND id=?").run(context.groupId,id);
      db.prepare("UPDATE bot_outbox SET status='skipped',last_error='活动已删除' WHERE group_id=? AND event_id=? AND (status='pending' OR (?=1 AND status='sending'))").run(context.groupId,id,Number(options.skipSendingOnRemove??false));
    },current=>{
      const delta=rosterDelta(peopleBefore,groupActivityPeopleSnapshot(db,current,id));
      const changed=appendGroupEventAudit(db,current,id,'event_remove',{event:before,participants:delta.prior},{event:eventSnapshot(readGroupEvent(db,current,id)),participants:delta.current},reason,stamp);
      if(changed)optionalEffect(db,()=>bot(current).lifecycleUpdated(id,action,[]),()=>{hookError(id);});
      return {id,revision:readGroupEvent(db,current,id).revision,removed:true};
    },true);
    if (!noOp) {
      let notice: { kind: string; message: string } | undefined;
      if (action === 'pause' || action === 'resume') db.prepare('UPDATE events SET registration_open=?,status=? WHERE group_id=? AND id=?').run(Number(action === 'resume'), action === 'resume' ? 'open' : 'closed', context.groupId, id);
      if (action === 'start') {
        db.prepare("UPDATE events SET lifecycle='ongoing',actual_started_at=? WHERE group_id=? AND id=?").run(stamp, context.groupId, id);
        notice = { kind: 'event_started', message: event.title + ' 已开始' };
      }
      if (action === 'finish') {
        db.prepare("UPDATE events SET lifecycle='ended',actual_ended_at=?,registration_open=0,status='finished' WHERE group_id=? AND id=?").run(stamp, context.groupId, id);
        notice = { kind: 'event_finished', message: event.title + ' 已结束，请核对结算' };
      }
      if (action === 'cancel') {
        db.prepare("UPDATE events SET lifecycle='cancelled',registration_open=0,status='cancelled',cancellation_reason=? WHERE group_id=? AND id=?").run(reason, context.groupId, id);
        notice = { kind: 'event_cancelled', message: event.title + ' 已取消：' + reason + '；费用与退款以公布的结算为准' };
      }
      if (action === 'archive' || action === 'unarchive') db.prepare('UPDATE events SET archived_at=? WHERE group_id=? AND id=?').run(action === 'archive' ? stamp : null, context.groupId, id);
      if (action === 'formation') {
        db.prepare("UPDATE events SET formation_state='confirmed' WHERE group_id=? AND id=?").run(context.groupId, id);
        notice = { kind: 'formation_confirmed', message: event.title + ' 已由发起者确认成团' };
      }
      if (notice) {
        const targets = db.prepare(`SELECT manager_id AS id FROM attendees WHERE group_id=? AND event_id=? AND status!='withdrawn'
          UNION SELECT user_id AS id FROM event_roles WHERE group_id=? AND event_id=? ORDER BY id`).all(context.groupId, id, context.groupId, id) as { id: string }[];
        for (const target of targets) addGroupNotification(db, context, id, target.id, notice.kind, notice.message, stamp);
      }
      const promoted = rebalanceGroupActivity(db, context, id, executionTime, defaults, hookError,()=>executionTime,
       options.bot?{promoted:(eventId,userId)=>bot(context).promoted(eventId,userId)}:undefined), delta = rosterDelta(peopleBefore, groupActivityPeopleSnapshot(db, context, id));
      const changed = appendGroupEventAudit(db, context, id, 'event_' + action, { event: before, participants: delta.prior },
        { event: eventSnapshot(readGroupEvent(db, context, id)), participants: delta.current }, reason, stamp);
      if (changed) optionalEffect(db,() => bot(context).lifecycleUpdated(id, action, promoted),()=>{ hookError(id); });
    }
    return { id, revision: readGroupEvent(db, context, id).revision, removed: false };
  }, true);
}
