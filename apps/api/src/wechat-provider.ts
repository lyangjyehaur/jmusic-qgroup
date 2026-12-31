import { lstatSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { DomainError } from '@qgroup/domain';

export const WechatIdentity = z.object({ subject: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/) }).strict();
export interface WechatProvider { clientId: string; exchange(code: string): Promise<z.infer<typeof WechatIdentity>> }
/** Only OpenID is returned. AppSecret and session_key never enter application state. */
export function wechatProvider(environment: NodeJS.ProcessEnv = process.env, fetcher: typeof fetch = fetch): WechatProvider | undefined {
  const clientId = environment.REBUILD_WECHAT_APP_ID?.trim();
  let secret = environment.REBUILD_WECHAT_APP_SECRET?.trim();
  const path = environment.REBUILD_WECHAT_APP_SECRET_FILE;
  if (path) {
    try {
      const info = lstatSync(path);
      if (secret || !info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) || info.size > 256) throw Error();
      secret = readFileSync(path, 'utf8').trim();
    } catch { throw Error('Invalid private WeChat credential file'); }
  }
  if (!clientId && !secret) return undefined;
  if (!clientId || !/^wx[a-f0-9]{16}$/.test(clientId) || !secret || !/^[a-fA-F0-9]{32}$/.test(secret)) throw Error('Invalid WeChat configuration');
  return { clientId, async exchange(code) {
    try {
      if (!/^[A-Za-z0-9_-]{1,512}$/.test(code)) throw Error();
      const response = await fetcher('https://api.weixin.qq.com/sns/jscode2session?' + new URLSearchParams({ appid: clientId, secret, js_code: code, grant_type: 'authorization_code' }), { redirect: 'error', signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
      if (!response.ok || !response.body) throw Error();
      const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
      try { while (true) { const next = await reader.read(); if (next.done) break; size += next.value.byteLength; if (size > 16384) throw Error(); chunks.push(next.value); } } finally { await reader.cancel(); }
      const value = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      if (!value || (value.errcode !== undefined && value.errcode !== 0) || typeof value.session_key !== 'string' || !value.session_key) throw Error();
      return WechatIdentity.parse({ subject: value.openid });
    } catch { throw new DomainError('WECHAT_UNAVAILABLE', '微信登入暫時無法完成，請重新取得登入碼後再試', 502); }
  } };
}
