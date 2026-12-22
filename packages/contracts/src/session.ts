import { z } from 'zod';

export const GroupAccess = z.object({mode:z.enum(['observe','enforce']),state:z.enum(['allowed','login_required','qq_required','pending','removed','unavailable','conflict']),allowed:z.boolean()});

const sessionSecurity = { liveEnabled: z.boolean().optional(), groupAccess: GroupAccess.optional(), blocked: z.boolean().optional(), scope: z.string(), csrf: z.string(), qqEnabled: z.boolean(), privacyVersion: z.string(), privacyAccepted: z.boolean(), nameRegistrationEnabled: z.boolean(), navigationMode:z.enum(['single_group','group_isolated']).optional() };
export const MusicAccess = z.object({ enabled: z.boolean(), revision: z.number().int().min(0), ready: z.boolean() }).strict();
const sessionMusicAccess = { musicAccess: MusicAccess.optional() };
export const QQSummary = z.object({ bound: z.boolean(), nickname: z.string(), avatarUrl: z.string(), unionidBound: z.boolean(), needsReauth: z.boolean() });
export const Session = z.discriminatedUnion('authenticated', [
  z.object({ authenticated: z.literal(false), ...sessionSecurity, ...sessionMusicAccess }),
  z.object({ authenticated: z.literal(true), nickname: z.string(), administrator: z.boolean(), musicEpoch: z.number().int().min(0), ...sessionSecurity, ...sessionMusicAccess, qq: QQSummary }),
]);
export type Viewer = z.infer<typeof Session>;
