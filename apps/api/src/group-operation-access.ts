import { withApiError } from './error-display';
import type { FastifyRequest } from 'fastify';
import { readGroupPolicy, withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';

declare module 'fastify' {
  interface FastifyContextConfig { groupMusicAccess?: 'required'; }
}

/** Attached to the HTTP operation, independent of its URL spelling. */
export const groupActivityReadOptions = { config: { groupMusicAccess: 'required' as const } };

export function requireGroupOperationAccess(db: DB, context: GroupContext, request: FastifyRequest) {
  if (request.routeOptions.config.groupMusicAccess !== 'required') return;
  return requireGroupActivityMusicAccess(db,context);
}

/** Account-owned writes which read an activity source use the same activity gate. */
export function requireGroupActivityMusicAccess(db:DB,context:GroupContext) {
  if(context.authority==='receipt')return withGroupTransaction(db,context,()=>undefined);
  return withGroupTransaction(db, context, () => {
    const policy=readGroupPolicy(db,context).policy;
    if(context.authority==='resource' ? !policy.resourceActivityMusicRequired : !policy.musicAccessRequired) return;
    const hasMusic = ['member', 'resource'].includes(context.authority) && !!db.prepare(`SELECT 1 FROM music_profiles p
      WHERE p.group_id=? AND p.user_id=? AND p.erased_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM music_documents m WHERE m.group_id=p.group_id AND m.kind='profile_retirement' AND json_extract(m.payload_json,'$.profileId')=p.id)
        AND EXISTS(SELECT 1 FROM music_selections s WHERE s.group_id=p.group_id AND s.profile_id=p.id)`)
      .get(context.groupId, context.actorId);
    if (!hasMusic) throw withApiError(new DomainError('MUSIC_ACCESS_REQUIRED', '請先填寫並保存至少一個成分詞條，再查看活動或報名。', 403));
  });
}
