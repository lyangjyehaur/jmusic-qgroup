import { withApiError } from './error-display';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { DB } from '@qgroup/database';
import { SaveNickname } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { hash, type Security } from './security';
import { accountProfile, saveRosterNickname } from './account-nickname';
import { getProfile } from './repositories';
import { profileFields, saveMusicFields } from './music-fields';
import {originalAccountProfile,saveOriginalAccountProfile,type OriginalAccountProfileBinding} from './group-original-account-profile';

export { accountProfile } from './account-nickname';
export function saveAccountNickname(db: DB, device: { id: string }, nickname: string, now: () => Date, botEnabledDefault = false, hookError: (details: { eventId: string }, message: string) => void = () => {}) {
  const profile = getProfile(db, device.id);
  if (profile) {
    const fields = profileFields(db, profile.id);
    const epoch = (db.prepare('SELECT epoch FROM music_account_epochs WHERE user_id=?').get(device.id) as { epoch: number } | undefined)?.epoch ?? 0;
    saveMusicFields(db, device.id, { ...fields, musicEpoch: epoch, name: nickname }, now, botEnabledDefault, hookError);
    return accountProfile(db, device.id);
  }
  return saveRosterNickname(db, device, nickname, now, botEnabledDefault, hookError);
}
export function registerAccountProfileRead(app:FastifyInstance,db:DB,security:Security,original?:OriginalAccountProfileBinding){
  app.get('/api/v2/me/profile',original?{onRequest:original.onRequest}:{},async request=>original?originalAccountProfile(db,original,request):accountProfile(db,security.scopedMember(request).id));
}
export function registerAccountProfile(app: FastifyInstance, db: DB, security: Security, now: () => Date, botEnabledDefault = false, original?:OriginalAccountProfileBinding) {
  registerAccountProfileRead(app,db,security,original);
  app.put('/api/v2/me/profile', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } },...(original?{onRequest:original.onRequest}:{}) }, async request => db.transaction(() => {
    if(original)return saveOriginalAccountProfile(db,original,request,now,botEnabledDefault);
    const device = security.memberWrite(request);
    const input = SaveNickname.parse(request.body);
    const requestKey = z.string().uuid().parse(request.headers['idempotency-key']);
    const signature = hash('v2:PUT:/api/v2/me/profile:' + JSON.stringify(input));
    const previous = db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(device.id, requestKey) as { signature: string; response_json: string } | undefined;
    if (previous) {
      if (previous.signature !== signature) throw withApiError(new DomainError('REQUEST_CONFLICT', '這個操作編號已用於另一份內容', 409));
      return JSON.parse(previous.response_json) as ReturnType<typeof accountProfile>;
    }
    const before = accountProfile(db, device.id);
    if (input.revision !== before.revision) throw withApiError(new DomainError('PROFILE_CHANGED', '稱呼已被修改；請核對目前稱呼後再保存', 409));
    const stamp=now().toISOString();
    const result = saveAccountNickname(db,device,input.nickname,now,botEnabledDefault,(details,message)=>request.log.error(details,message));
    db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(device.id, requestKey, signature, JSON.stringify(result), 200, stamp);
    return result;
  }).immediate());
}
