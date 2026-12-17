import { z } from 'zod';
import { PRIVACY_VERSION } from './privacy-consent';
import {GroupId} from './groups';

export const GroupQQStart=z.object({mode:z.enum(['bind','login']),confirm:z.literal(true),returnTo:z.string().max(4096).default('/'),acceptPrivacy:z.boolean().default(false),privacyVersion:z.string()}).strict();
export const QQStart = GroupQQStart.extend({musicClaimId: z.string().uuid().optional(),musicClaimGroupId:GroupId.optional()}).refine(value=>!value.musicClaimGroupId||!!value.musicClaimId,'群找回授權須有指定操作編號');
export const QQStartResult = z.object({ authorizeUrl: z.string().url() });
export const GroupRegistrationSession=z.object({groupId:GroupId,groupName:z.string(),scope:z.string().regex(/^[a-f0-9]{64}$/),member:z.boolean(),qqEnabled:z.boolean(),nameRegistrationEnabled:z.boolean(),policyRevision:z.number().int().positive()}).strict();
export const QQFinish = z.object({ attemptId: z.string().regex(/^[a-f0-9]{64}$/), confirm: z.literal(true) }).strict();
export const AuthResult = z.object({ returnTo: z.string(), switched: z.boolean(), newAccount: z.boolean(), qqUnionidBound: z.boolean().optional() });
export const Nickname = z.string().trim().refine(value => Array.from(value).length >= 1 && Array.from(value).length <= 24 && !/[\x00-\x1f\x7f]/.test(value), '稱呼須為 1–24 字');
export const AccountProfile = z.object({ nickname: z.string(), revision: z.number().int().min(0) });
export const SaveNickname = z.object({ nickname: Nickname, revision: z.number().int().min(0) }).strict();
export const RegisterName = z.object({
  nickname: Nickname,
  confirm: z.literal(true), acceptPrivacy: z.literal(true), privacyVersion: z.literal(PRIVACY_VERSION), returnTo: z.string().max(4096).default('/'),
}).strict();
export const RegistrationSettings = z.object({ enabled: z.boolean(), revision: z.number().int().min(0), adminCsrf: z.string() });
export const UpdateRegistrationSettings = z.object({ enabled: z.boolean(), revision: z.number().int().min(0), confirm: z.literal(true) }).strict();
export const QQStatus = z.discriminatedUnion('status', [
  z.object({ status: z.enum(['expired', 'pending', 'exchanging', 'failed', 'used']), returnTo: z.string().default('/') }),
  z.object({ status: z.literal('verified'), attemptId: z.string(), mode: z.enum(['bind', 'login']), qqNickname: z.string(), currentNickname: z.string(), targetNickname: z.string(), existingAccount: z.boolean(), conflict: z.boolean(), returnTo: z.string() }),
]);
export const AccountList = z.object({ accounts: z.array(z.object({ scope: z.string(), nickname: z.string(), current: z.boolean() })) });
