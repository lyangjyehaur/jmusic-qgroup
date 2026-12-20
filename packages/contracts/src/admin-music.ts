import { z } from 'zod';
import { Selection } from './profile';

export const AdminMusicOwner = z.object({ id: z.string(), nickname: z.string() });
export const AdminMusicProfile = z.object({ id: z.string(), name: z.string(), contactQQ: z.string().optional(), legacyKey: z.string(), hasPin: z.boolean(), owner: AdminMusicOwner.nullable(), status: z.enum(['oauth','prelinked','unlinked','account']), revision: z.number().int(), selections: z.array(Selection.extend({ name: z.string(), kind: z.enum(['main','sub']) })) });
export const AdminMusicSearch = z.object({ search: z.string().trim().max(100).default(''), status: z.enum(['all','oauth','prelinked','unlinked','account']).default('all'), offset: z.number().int().min(0).max(1000000).default(0) }).strict();
export const AdminMusicProfiles = z.object({ profiles: z.array(AdminMusicProfile), total: z.number().int(), offset: z.number().int(), limit: z.literal(20) });
export const PreviewMusicLink = z.object({ targetUserId: z.string().min(1).max(128).nullable() }).strict();
export const AdminMusicLinkPreview = z.object({ profile: AdminMusicProfile, target: AdminMusicOwner.nullable(), revision: z.string().regex(/^[a-f0-9]{64}$/) });
export const SaveMusicLink = PreviewMusicLink.extend({ revision: z.string().regex(/^[a-f0-9]{64}$/), reason: z.string().trim().min(1).max(500), confirm: z.literal(true) }).strict();
export const AdminMusicHistory = z.object({ history: z.array(z.object({ id: z.number().int(), revision: z.number().int().nullable(), beforeUserId: z.string().nullable(), afterUserId: z.string().nullable(), actor: z.string(), reason: z.string(), createdAt: z.string(), source: z.enum(['unified','legacy']), legacyId: z.number().int().nullable(), createdSeconds: z.number().nullable() })), nextCursor: z.number().int().nullable() });
export const ResetMusicPin = z.object({ pin: z.string().trim().regex(/^[0-9]{4,6}$/), revision: z.number().int().min(0), reason: z.string().trim().min(1).max(500), confirm: z.literal(true) }).strict();
export const MusicPinResultRequest = z.object({ requestId: z.string().uuid() }).strict();
export const MusicPinResult = z.object({ status: z.enum(['not_found','completed']) });
export const AdminMusicPinHistory = z.object({ history: z.array(z.object({ id: z.number().int(), revision: z.number().int(), actor: z.string(), reason: z.string(), createdAt: z.string() })), nextCursor: z.number().int().nullable() });
export const GroupMusicAdminOperationResult = z.discriminatedUnion('state', [
  z.object({state:z.literal('not_found')}).strict(),
  z.object({state:z.literal('completed'),operation:z.enum(['link','pin']),profileId:z.string(),result:z.object({ok:z.literal(true)}).strict()}).strict(),
]);
