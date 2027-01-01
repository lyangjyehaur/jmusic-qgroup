import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DB } from '@qgroup/database';
import { completeGroupAdmission, requireGroupAdmission } from '@qgroup/database';
import { createHmac, randomBytes } from 'node:crypto';
import { DomainError } from '@qgroup/domain';
import { PRIVACY_VERSION, WechatStart, WechatStatusQuery, WechatFinish, WechatBinding, WechatBind } from '@qgroup/contracts';
import { hash, accountScope, type Device, type Security } from './security';
import { WechatIdentity, type WechatProvider } from './wechat-provider';
import { recordConsent } from './privacy-consent';
import { clearMusicClaims } from './music-claim-state';
import { wechatBindingHTML, wechatBindingScript } from './wechat-binding-page';
import { originalGroupSource } from './group-original-source';
import {checkWechatParts,requireWechatContentConsent} from './wechat-content-safety';

interface Attempt { id: string; token_hash: string; user_id: string | null; app_id: string; status: string; expires_at: string; openid: string | null; return_path: string; privacy_version: string }
interface State { requestId: string; signature: string; target?: string; createdNickname?: string; tokenVersion?: 1 }
export function registerWechatAuth(app: FastifyInstance, db: DB, security: Security, now: () => Date, provider?: WechatProvider, publicPath = '', signingSecret?: string) {
  if (!/^(?:\/[a-z0-9-]+)?$/.test(publicPath)) throw Error('Invalid WeChat public path');
  if (signingSecret !== undefined && !/^[a-f0-9]{64}$/.test(signingSecret)) throw Error('Invalid WeChat signing key');
  // Keep this key separate from website/QQ CSRF and authorization semantics.
  const sign = signingSecret === undefined ? security.privateSignature : (value: string) => createHmac('sha256', signingSecret).update(value).digest('hex');
  const stamp = () => now().toISOString();
  const fail = (code: string, message: string, status = 409): never => { throw new DomainError(code, message, status); };
  const configured = () => provider ?? fail('WECHAT_NOT_CONFIGURED', '微信登入尚未配置', 503);
  const idFor = (device: Device, requestId: string) => hash('wechat:' + device.tokenHash + ':' + requestId);
  const state = (row: Attempt): State => JSON.parse(row.return_path) as State;
  const keyFor = (id: string) => sign('wechat-binding:' + id);
  const pairFor = (id: string) => (Number.parseInt(hash(keyFor(id)).slice(0, 8), 16) % 1000000).toString().padStart(6, '0');
  // Existing in-flight requests retain their exact legacy token and recovery.
  // New tokens identify the WeChat channel without trusting a caller header.
  const tokenFor = (row: Attempt) => (state(row).tokenVersion===1?'wx1.'+row.openid+'.':'')+sign('wechat-session:' + row.id + ':' + row.token_hash);
  const rowFor = (id: string) => db.prepare("SELECT * FROM login_attempts WHERE id=? AND provider='wechat' AND app_id=?").get(id, configured().clientId) as Attempt | undefined;
  function active(row: Attempt | undefined): Attempt {
    if (!row || row.expires_at <= stamp() || row.privacy_version !== PRIVACY_VERSION) return fail('WECHAT_EXPIRED', '微信登入請求已失效，請重新登入');
    return row;
  }
  function account(userId: string, request: FastifyRequest) {
    const user = db.prepare('SELECT id,nickname FROM users WHERE id=? AND NOT EXISTS(SELECT 1 FROM privacy_requests WHERE user_id=users.id)').get(userId) as { id: string; nickname: string } | undefined;
    if (!user) return fail('ACCOUNT_CLOSED', '此帳號已停用，請聯絡管理員', 403);
    security.assertAllowed(user.id, request);
    return user;
  }
  const identity = (row: Attempt) => db.prepare("SELECT user_id FROM external_identities WHERE provider='wechat' AND client_id=? AND subject=?").get(row.app_id, row.openid) as { user_id: string } | undefined;
  function status(row: Attempt | undefined, requestId: string, request: FastifyRequest) {
    if (!row) return { status: 'not_found', requestId };
    if (row.expires_at <= stamp()) return { status: 'expired', requestId };
    const base = { requestId, expiresAt: row.expires_at };
    if (['exchanging', 'failed'].includes(row.status)) return { ...base, status: row.status };
    if (row.status === 'used') {
      const target = state(row).target;
      if (!target || !db.prepare('SELECT 1 FROM browser_sessions WHERE token_hash=? AND user_id=?').get(hash(tokenFor(row)), target)) return { ...base, status: 'expired' };
      return { ...base, status: 'used', nickname: account(target, request).nickname };
    }
    if (row.status !== 'verified') return { ...base, status: 'failed' };
    const target = identity(row);
    if (target) return { ...base, status: 'ready', nickname: account(target.user_id, request).nickname };
    return { ...base, status: 'unbound', pairingCode: pairFor(row.id), bindingUrl: security.origin + publicPath + '/auth/wechat/bind#' + new URLSearchParams({ attemptId: row.id, key: keyFor(row.id), pairingCode: pairFor(row.id) }) };
  }
  app.post('/api/v2/auth/wechat/start', { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } }, async request => {
    const data = WechatStart.parse(request.body), device = security.write(request), wx = configured();
    if (device.kind !== 'visitor') return fail('ALREADY_LOGGED_IN', '目前已登入，請先確認目前帳號');
    const id = idFor(device, data.requestId), signature = sign('wechat-code:' + data.code);
    const reserved = db.transaction(() => {
      const previous = rowFor(id);
      if (previous) {
        if (state(previous).signature !== signature) return fail('REQUEST_CONFLICT', '此操作編號已用於另一份登入請求');
        return { previous };
      }
      if (db.prepare("SELECT 1 FROM login_attempts WHERE provider='wechat' AND app_id=? AND expires_at>? AND json_extract(return_path,'$.signature')=?").get(wx.clientId,stamp(),signature)) return fail('WECHAT_CODE_USED','此微信登入碼已使用，請重新取得登入碼');
      db.prepare("DELETE FROM login_attempts WHERE provider='wechat' AND expires_at<=?").run(stamp());
      db.prepare("UPDATE login_attempts SET status='failed' WHERE provider='wechat' AND token_hash=? AND status IN ('exchanging','verified')").run(device.tokenHash);
      db.prepare(`INSERT INTO login_attempts(id,token_hash,user_id,provider,app_id,mode,status,expires_at,created_at,return_path,privacy_version)
        VALUES(?,?,NULL,'wechat',?,'login','exchanging',?,?,?,?)`).run(id, device.tokenHash, wx.clientId, new Date(now().getTime() + 600000).toISOString(), stamp(), JSON.stringify({ requestId: data.requestId, signature, tokenVersion:1 }), PRIVACY_VERSION);
      return {};
    }).immediate();
    if (reserved.previous) return status(reserved.previous, data.requestId, request);
    try {
      const verified = WechatIdentity.parse(await wx.exchange(data.code));
      db.transaction(() => {
        const current = security.read(request), row = rowFor(id);
        if (!current || current.tokenHash !== device.tokenHash || current.scope !== device.scope || !row || row.status !== 'exchanging' || row.expires_at <= stamp()) return;
        db.prepare("UPDATE login_attempts SET status='verified',openid=? WHERE id=?").run(verified.subject, id);
      }).immediate();
    } catch {
      db.prepare("UPDATE login_attempts SET status='failed' WHERE id=? AND status='exchanging'").run(id);
    }
    return status(rowFor(id), data.requestId, request);
  });
  app.get('/api/v2/auth/wechat/status', async request => {
    const { requestId } = WechatStatusQuery.parse(request.query), device = security.scoped(request);
    return status(rowFor(idFor(device, requestId)), requestId, request);
  });
  function binding(request: FastifyRequest, data: { attemptId: string; key: string; pairingCode: string }) {
    const member = security.member(request), row = active(rowFor(data.attemptId));
    if (data.key !== keyFor(row.id) || data.pairingCode !== pairFor(row.id) || row.status !== 'verified' || !row.openid) return fail('WECHAT_EXPIRED', '綁定請求已失效，請從小程序重新取得連結');
    account(member.id, request);
    const bound = identity(row);
    if (bound && bound.user_id !== member.id) return fail('WECHAT_CONFLICT', '此微信已綁定其他帳號，請重新確認', 409);
    return { member, row, bound };
  }
  app.get('/api/v2/auth/wechat/binding', async request => {
    const data = WechatBinding.parse(request.query); security.scopedMember(request);
    const { member, row, bound } = binding(request, data);
    return { nickname: member.nickname, pairingCode: pairFor(row.id), bound: !!bound, expiresAt: row.expires_at };
  });
  app.post('/api/v2/auth/wechat/bind', { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } }, async request => db.transaction(() => {
    const data = WechatBind.parse(request.body); security.memberWrite(request);
    const { member, row, bound } = binding(request, data);
    const own = db.prepare("SELECT subject FROM external_identities WHERE provider='wechat' AND client_id=? AND user_id=?").get(row.app_id, member.id) as { subject: string } | undefined;
    if (own && own.subject !== row.openid) return fail('WECHAT_CONFLICT', '目前帳號已綁定另一個微信，請重新確認');
    if (!bound) {
      db.prepare("INSERT INTO external_identities VALUES('wechat',?,?,?,'',?)").run(row.app_id, row.openid, member.id, stamp());
      db.prepare('INSERT INTO account_audit(user_id,action,details_json,created_at) VALUES(?,?,?,?)').run(member.id, 'wechat_bound', '{}', stamp());
    }
    recordConsent(db, member.id, stamp(), 'explicit');
    return { ok: true, scope: member.scope, nickname: member.nickname };
  }).immediate());
  app.post('/api/v2/auth/wechat/finish', async (request, reply) => {
    const data = WechatFinish.parse(request.body);
    if('createAccount' in data){
      const device=security.write(request),row=active(rowFor(idFor(device,data.requestId)));
      if((state(row).tokenVersion===1||request.headers['x-qgroup-client']==='wechat')&&row.status==='verified'&&!identity(row)&&row.openid){requireWechatContentConsent(request);await checkWechatParts(provider,row.openid,[{text:data.nickname,scene:1}]);}
    }
    const result = db.transaction(() => {
      const device = security.write(request), row = active(rowFor(idFor(device, data.requestId)));
      let bound = identity(row);
      if (!['verified', 'used'].includes(row.status) || !row.openid) return fail('WECHAT_NOT_READY', '請先核對微信身分，再確認登入');
      const creating = 'createAccount' in data;
      if (creating && bound && (row.status !== 'used' || state(row).createdNickname !== data.nickname)) return fail('WECHAT_CONFLICT', '此微信已有帳號，請核對帳號後確認登入');
      if (!bound) {
        if (!creating || row.status === 'used') return fail('WECHAT_NOT_READY', '請選擇建立微信帳號或綁定既有帳號');
        const userId = randomBytes(16).toString('hex');
        db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(userId, randomBytes(32).toString('hex'), data.nickname, stamp());
        // The default board keeps its existing self-join policy and member role.
        // A WeChat registration never grants access to another or restricted group.
        const source = originalGroupSource(db);
        if (source) completeGroupAdmission(db, requireGroupAdmission(db, source.groupId, userId, ''), userId, now());
        db.prepare("INSERT INTO external_identities VALUES('wechat',?,?,?,'',?)").run(row.app_id, row.openid, userId, stamp());
        db.prepare('INSERT INTO account_audit(user_id,action,details_json,created_at) VALUES(?,?,?,?)').run(userId, 'wechat_registered', '{}', stamp());
        bound = { user_id: userId };
      }
      const user = account(bound.user_id, request), token = tokenFor(row), tokenHash = hash(token);
      if (row.status === 'used') {
        if (state(row).target !== user.id || !db.prepare('SELECT 1 FROM browser_sessions WHERE token_hash=? AND user_id=?').get(tokenHash, user.id)) return fail('WECHAT_EXPIRED', '登入已登出或失效，請重新微信登入');
      } else {
        db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(tokenHash, user.id, stamp());
        db.prepare(`INSERT INTO browser_accounts SELECT ?,b.user_id,b.created_at FROM browser_accounts b WHERE b.token_hash=? AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=b.user_id)`).run(tokenHash, device.tokenHash);
        db.prepare('INSERT OR IGNORE INTO browser_accounts VALUES(?,?,?)').run(tokenHash, user.id, stamp());
        clearMusicClaims(db, device.tokenHash);
        db.prepare("UPDATE login_attempts SET status='used',return_path=? WHERE id=?").run(JSON.stringify({ ...state(row), target: user.id, ...(creating ? { createdNickname: data.nickname } : {}) }), row.id);
        // Keep the old visitor only for bounded receipt recovery. It has no member grants.
        db.prepare('UPDATE visitor_sessions SET expires_at=? WHERE token_hash=?').run(row.expires_at, device.tokenHash);
        db.prepare('DELETE FROM browser_accounts WHERE token_hash=?').run(device.tokenHash);
        recordConsent(db, user.id, stamp(), 'explicit');
        db.prepare('INSERT INTO account_audit(user_id,action,details_json,created_at) VALUES(?,?,?,?)').run(user.id, 'wechat_login', '{}', stamp());
      }
      return { token, response: { ok: true, scope: accountScope(user.id), nickname: user.nickname } };
    }).immediate();
    security.setCookie(reply, result.token);
    return result.response;
  });
  app.get('/auth/wechat/bind', async (_request, reply) => reply.header('Cache-Control', 'no-store').header('Referrer-Policy', 'no-referrer').type('text/html').send(wechatBindingHTML(publicPath)));
  app.get('/auth/wechat/bind.js', async (_request, reply) => reply.header('Cache-Control', 'no-store').type('application/javascript').send(wechatBindingScript(publicPath)));
}
