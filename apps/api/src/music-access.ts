import type { FastifyInstance } from 'fastify';
import type { DB } from '@qgroup/database';
import { MusicAccess, UpdateRegistrationSettings } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import type { AdminSecurity } from './admin-security';
import type { Security } from './security';
import { getProfile } from './repositories';
import { withApiError } from './error-display';

const action = 'music_access_required';
/** Like onboarding progress, keep the setting in existing append-only history.
 * No schema or bot setting changes are needed; backups retain the switch. */
export function musicAccessSetting(db: DB) {
  const row = db.prepare('SELECT id,after_value FROM admin_audit WHERE action=? ORDER BY id DESC LIMIT 1').get(action) as { id: number; after_value: number } | undefined;
  return { enabled: row ? row.after_value === 1 : false, revision: row?.id ?? 0 };
}
export const hasSavedMusic = (db: DB, userId: string) => !!getProfile(db, userId)?.selections.length;
export function readMusicAccess(db: DB, userId: string | null) {
  return MusicAccess.parse({ ...musicAccessSetting(db), ready: !!userId && hasSavedMusic(db, userId) });
}
export function canBrowseWithMusic(db: DB, userId: string | null) {
  return !musicAccessSetting(db).enabled || !!userId && hasSavedMusic(db, userId);
}
export function requireSavedMusic(db: DB, userId: string) {
  if (!canBrowseWithMusic(db, userId)) throw withApiError(new DomainError('MUSIC_ACCESS_REQUIRED', '請先填寫並保存至少一個成分詞條，再查看活動或報名。', 403));
}
export function musicProtectedAPI(path: string) {
  return /^\/api\/v2\/(?:activities|time-polls)(?:\/|$)/.test(path)
    || /^\/api\/v2\/me\/(?:activities|participation)(?:\/|$)/.test(path)
    || /^\/api\/v2\/music\/(?:profiles|matches|compare|circles|shouts)(?:\/|$)/.test(path)
    || /^\/api\/v2\/music\/(?:entries\/[^/]+|trend)\/members(?:\/|$)/.test(path)
    || /^\/api\/v2\/me\/legacy-requests\/(?:registration|participants|invitations|time-poll|time-poll-create|activity|activity-create)(?:\/|$)/.test(path);
}
export function registerMusicAccess(app: FastifyInstance, db: DB, security: Security, admin: AdminSecurity, now: () => Date) {
  app.addHook('preHandler', async request => {
    if (musicProtectedAPI(request.routeOptions.url ?? '') && musicAccessSetting(db).enabled) requireSavedMusic(db, security.scopedMember(request).id);
  });
  app.get('/api/v2/music-access', async request => {
    const device = security.read(request);
    const member = device?.kind === 'member' ? security.scopedMember(request) : null;
    return db.transaction(() => readMusicAccess(db, member?.id ?? null))();
  });
  app.get('/api/v2/admin/music-access', async request => {
    const authority = admin.authority(request);
    return { ...musicAccessSetting(db), adminCsrf: authority.adminCsrf };
  });
  app.post('/api/v2/admin/music-access', async request => db.transaction(() => {
    const authority = admin.authority(request, true), input = UpdateRegistrationSettings.parse(request.body), current = musicAccessSetting(db);
    if (current.revision !== input.revision) throw withApiError(new DomainError('SETTINGS_CHANGED', '成分門檻已被修改，請重新讀取後確認。', 409));
    if (current.enabled !== input.enabled) {
      admin.preserve(request);
      db.prepare('INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES(?,?,?,?)').run(action, Number(current.enabled), Number(input.enabled), now().toISOString());
    }
    return { ...musicAccessSetting(db), adminCsrf: authority.adminCsrf };
  }).immediate());
}
