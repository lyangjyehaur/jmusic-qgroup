import { z } from 'zod';
import {GroupId} from './groups';
export const GroupMusicClaimSession=z.object({groupId:GroupId,scope:z.string().regex(/^[a-f0-9]{64}$/)}).strict();

export const StartMusicClaim = z.object({ requestId: z.string().uuid(), legacyQQ: z.string().trim().regex(/^[0-9]{4,12}$/), pin: z.string().trim().regex(/^[0-9]{4,6}$/), consent: z.literal(true) }).strict();
export const ConfirmMusicClaim = z.object({ claimId: z.string().uuid(), confirm: z.literal(true) }).strict();
export const MusicClaimStatus = z.discriminatedUnion('status', [
  z.object({ status: z.literal('none') }),
  z.object({ status: z.enum(['pending','authorized','completed','unavailable']), claimId: z.string().uuid(), expiresAt: z.string(), profileId: z.string(), name: z.string(), legacyQQ: z.string(), targetNickname: z.string() }),
]);
