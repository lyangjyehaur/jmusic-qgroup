import { ErasureProof } from './erasure-proof';
import { z } from 'zod';
import { Profile } from './profile';
import {GroupId} from './groups';

export const EraseData = ErasureProof.extend({ target: z.enum(['music', 'account', 'both']), confirm: z.literal(true), profileId: z.string().max(80).nullable(), profileRevision: z.number().int().min(0) }).strict();
export const ErasureResult = z.object({ requestId: z.string(), target: z.enum(['music', 'account', 'both']), status: z.enum(['completed', 'shared_review']) });
export const PrivacySummary = z.object({ profile: Profile, activeEvents: z.number().int(), activePolls: z.number().int() });
export const GroupMusicErasureInput=ErasureProof.extend({confirm:z.literal(true),profileId:z.string().min(1).max(128),profileRevision:z.number().int().min(0),musicEpoch:z.number().int().min(0)}).strict();
export const GroupMusicPrivacySummary=z.object({groupId:GroupId,profile:Profile,musicEpoch:z.number().int().min(0)}).strict();
export const GroupMusicErasureResult=z.object({groupId:GroupId,requestId:z.string().uuid(),target:z.enum(['music','admin_music']),command:z.enum(['delete_profile','reset_music']),status:z.literal('completed'),profiles:z.number().int().nonnegative(),entries:z.number().int().nonnegative()}).strict();
