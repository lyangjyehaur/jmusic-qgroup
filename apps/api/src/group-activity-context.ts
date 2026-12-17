import {
  requireGroupMember, requireActivityGrantGroup, requirePublicActivityGroup,
  type DB, type GroupContext,
} from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { requireGroupReady } from './group-security';

export function activityGroupContext(db: DB, groupId: string, userId: string | null, eventId?: string): GroupContext {
  requireGroupReady(db);
  if (userId) {
    try { return requireGroupMember(db, groupId, userId); }
    catch (error) { if (!(error instanceof DomainError) || error.code !== 'GROUP_NOT_FOUND') throw error; }
    if (eventId) {
      try { return requireActivityGrantGroup(db, groupId, eventId, userId); }
      catch (error) { if (!(error instanceof DomainError) || error.code !== 'GROUP_NOT_FOUND') throw error; }
    }
  }
  return requirePublicActivityGroup(db, groupId);
}
