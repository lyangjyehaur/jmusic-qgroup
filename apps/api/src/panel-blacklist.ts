import type { DB } from '@qgroup/database';
import { DomainError } from '@qgroup/domain';
import { withApiError } from './error-display';

export function panelAccess(db: DB, userId: string) {
  const row = db.prepare('SELECT blocked,revision FROM panel_blacklist WHERE user_id=?').get(userId) as { blocked: number; revision: number } | undefined;
  return { blocked: !!row?.blocked, blockRevision: row?.revision ?? 0 };
}
export function assertPanelAccess(db: DB, userId: string) {
  if (panelAccess(db, userId).blocked) throw withApiError(new DomainError('ACCOUNT_BLOCKED', '此帳號已被拉黑，無法使用看板及成分功能。請聯絡管理員。', 403));
}
