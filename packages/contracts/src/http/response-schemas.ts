import { z } from 'zod';
import { Profile } from '../profile';
export const HttpSavedProfile = Profile.unwrap();
export const HttpBotPreview = z.object({ text: z.string(), markdown: z.string().nullable() });
export const HttpAdminLogout = z.object({ logoutAccount: z.boolean() });
export const HttpReturnTo = z.object({ returnTo: z.string() });
export const HttpHealth = z.object({ ok: z.literal(true), project: z.literal('qgroup-unified-rebuild'), schema: z.number().int().min(1) });
const sha = z.string().regex(/^[a-f0-9]{40}$/);
export const HttpWebVersion = z.discriminatedUnion('source', [
  z.object({ service: z.literal('web'), runtime: z.literal('typescript'), version: z.literal(1), source: z.literal('development'), commit: z.null(), tree: z.null() }).strict(),
  z.object({ service: z.literal('web'), runtime: z.literal('typescript'), version: z.literal(1), source: z.enum(['rehearsal', 'origin-main']), commit: sha, tree: sha }).strict(),
]);
