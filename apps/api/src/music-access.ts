import type { FastifyInstance } from 'fastify';
import type { DB } from '@qgroup/database';
import { MusicAccess, UpdateRegistrationSettings } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import type { AdminSecurity } from './admin-security';
import type { Security } from './security';
import { getProfile } from './repositories';
import { withApiError } from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';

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
  registerAdminMusicAccess(app,db,admin,now);
}
export function registerAdminMusicAccess(app:FastifyInstance,db:DB,admin:AdminSecurity,now:()=>Date,original?:OriginalAdministrationBinding){
  if(original)originalAdministrationGroup(db,original);
  const hook=original?{onRequest:original.onRequest}:{};
  const setting=(request:Parameters<AdminSecurity['authority']>[0])=>{
    if(!original)return musicAccessSetting(db);
    const groupId=originalAdministrationGroup(db,original,request),row=db.prepare('SELECT id,after_value FROM admin_audit WHERE group_id=? AND action=? ORDER BY id DESC LIMIT 1').get(groupId,action) as {id:number;after_value:number}|undefined;
    return {enabled:row?.after_value===1,revision:row?.id??0};
  };
  app.get('/api/v2/admin/music-access', hook, async request => {
    const authority = admin.authority(request);
    return { ...setting(request), adminCsrf: authority.adminCsrf };
  });
  app.post('/api/v2/admin/music-access', hook, async request => db.transaction(() => {
    const authority = admin.authority(request, true), input = UpdateRegistrationSettings.parse(request.body), current = setting(request);
    if (current.revision !== input.revision) throw withApiError(new DomainError('SETTINGS_CHANGED', '成分門檻已被修改，請重新讀取後確認。', 409));
    if (current.enabled !== input.enabled) {
      admin.preserve(request);
      if(original){
        const groupId=originalAdministrationGroup(db,original,request);
        db.prepare('INSERT INTO admin_audit(group_id,action,before_value,after_value,created_at) VALUES(?,?,?,?,?)').run(groupId,action,Number(current.enabled),Number(input.enabled),now().toISOString());
        original.policy(request,'musicAccessRequired',input.enabled,authority.actorRef);
      }else db.prepare('INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES(?,?,?,?)').run(action, Number(current.enabled), Number(input.enabled), now().toISOString());
    }
    return { ...setting(request), adminCsrf: authority.adminCsrf };
  }).immediate());
}
