import { requireGroupMember, requirePublicMusicCatalogGroup, type DB, type GroupContext } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import type { FastifyRequest } from 'fastify';
import { requireGroupReady } from './group-security';
import { activityViewer } from './activity-roster';
import type { Security } from './security';

export function musicCatalogGroupContext(db: DB, security: Security, request: FastifyRequest, groupId: string): GroupContext {
  requireGroupReady(db);
  // An explicitly public catalog has the original anonymous projection even
  // if a cookie has expired or an account scope is stale.
  try { return requirePublicMusicCatalogGroup(db, groupId); }
  catch (error) {
    if (!(error instanceof DomainError) || error.code !== 'GROUP_NOT_FOUND') throw error;
    const userId = activityViewer(security, request);
    if (!userId) throw error;
    return requireGroupMember(db, groupId, userId);
  }
}
