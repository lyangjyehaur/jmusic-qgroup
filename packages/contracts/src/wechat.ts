import { z } from 'zod';
import { PRIVACY_VERSION } from './privacy-consent';
import { Nickname } from './auth';

export const WechatStart = z.object({ requestId: z.string().uuid(), code: z.string().regex(/^[A-Za-z0-9_-]{1,512}$/), confirm: z.literal(true), acceptPrivacy: z.literal(true), privacyVersion: z.literal(PRIVACY_VERSION) }).strict();
export const WechatStatusQuery = z.object({ requestId: z.string().uuid() }).strict();
const WechatLogin = z.object({ requestId: z.string().uuid(), confirm: z.literal(true) }).strict();
export const WechatFinish = z.union([
  WechatLogin,
  WechatLogin.extend({ createAccount: z.literal(true), nickname: Nickname, acceptPrivacy: z.literal(true), privacyVersion: z.literal(PRIVACY_VERSION) }).strict(),
]);
export const WechatBinding = z.object({ attemptId: z.string().regex(/^[a-f0-9]{64}$/), key: z.string().regex(/^[a-f0-9]{64}$/), pairingCode: z.string().regex(/^\d{6}$/) }).strict();
export const WechatBind = WechatBinding.extend({ confirm: z.literal(true), acceptPrivacy: z.literal(true), privacyVersion: z.literal(PRIVACY_VERSION) });
export const WechatStatus = z.object({ status: z.enum(['not_found', 'exchanging', 'failed', 'unbound', 'ready', 'used', 'expired']), requestId: z.string().uuid(), expiresAt: z.string().optional(), nickname: z.string().optional(), bindingUrl: z.string().url().optional(), pairingCode: z.string().optional() }).strict();
export const WechatBindingStatus = z.object({ nickname: z.string(), pairingCode: z.string(), bound: z.boolean(), expiresAt: z.string() }).strict();
export const WechatFinishResult = z.object({ ok: z.literal(true), scope: z.string().regex(/^[a-f0-9]{64}$/), nickname: z.string() }).strict();
