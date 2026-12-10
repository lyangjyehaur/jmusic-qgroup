import { withApiError } from './error-display';
import type { FastifyInstance } from 'fastify';
import {assertDatabaseUsable,type DB} from '@qgroup/database';
import { UpdateRegistrationSettings } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import type { AdminSecurity } from './admin-security';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
export { administratorRevision } from './admin-security';

export function nameRegistration(db: DB) {
  assertDatabaseUsable(db);
  const row = db.prepare('SELECT allow_name_registration,revision FROM site_settings WHERE id=1').get() as { allow_name_registration: number; revision: number };
  return { enabled: !!row.allow_name_registration, revision: row.revision };
}
export function registerRegistrationSettings(app: FastifyInstance, db: DB, admin: AdminSecurity, now: () => Date, original?:OriginalAdministrationBinding) {
  if(original)originalAdministrationGroup(db,original);else assertDatabaseUsable(db);
  const hook=original?{onRequest:original.onRequest}:{};
  const currentSetting=(request:Parameters<AdminSecurity['authority']>[0])=>{
    if(!original)return nameRegistration(db);
    const groupId=originalAdministrationGroup(db,original,request),row=db.prepare('SELECT allow_name_registration,revision FROM site_settings WHERE group_id=? AND id=1').get(groupId) as {allow_name_registration:number;revision:number};
    return {enabled:!!row.allow_name_registration,revision:row.revision};
  };
  const authority = (request: Parameters<AdminSecurity['authority']>[0], write = false) => admin.authority(request, write).adminCsrf;
  app.get('/api/v2/admin/registration', hook, async request => ({ ...currentSetting(request), adminCsrf: authority(request) }));
  app.post('/api/v2/admin/registration', hook, async request => db.transaction(() => {
    const adminCsrf = authority(request, true);
    const data = UpdateRegistrationSettings.parse(request.body);
    const current = currentSetting(request);
    if (current.revision !== data.revision) throw withApiError(new DomainError('SETTINGS_CHANGED', '註冊設定已被修改，請重新讀取後確認', 409));
    if (current.enabled !== data.enabled) {
      admin.preserve(request);
      if(original){
        const groupId=originalAdministrationGroup(db,original,request);
        db.prepare('UPDATE site_settings SET allow_name_registration=?,revision=revision+1 WHERE group_id=? AND id=1').run(Number(data.enabled),groupId);
        db.prepare('INSERT INTO admin_audit(group_id,action,before_value,after_value,created_at) VALUES(?,?,?,?,?)').run(groupId,'name_registration',Number(current.enabled),Number(data.enabled),now().toISOString());
        original.policy(request,'nameRegistrationAllowed',data.enabled,admin.authority(request,true).actorRef);
      }else{
        db.prepare('UPDATE site_settings SET allow_name_registration=?,revision=revision+1 WHERE id=1').run(Number(data.enabled));
        db.prepare('INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES(?,?,?,?)').run('name_registration', Number(current.enabled), Number(data.enabled), now().toISOString());
      }
    }
    return { ...currentSetting(request), adminCsrf };
  }).immediate());
}
