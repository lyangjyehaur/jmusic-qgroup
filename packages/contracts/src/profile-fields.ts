import { z } from 'zod';
import { Selection } from './profile';
import {Profile} from './profile';
import {MusicEntryResult} from './music-catalog';
import {PublishedMusicShout} from './music-shouts';

export const ContactQQ = z.string().trim().refine(value => !value || /^[1-9][0-9]{3,11}$/.test(value), 'QQ 號須為 4–12 位數字，或留空');
export const MusicContact = z.object({ profileId: z.string(), contactQQ: z.string(), source: z.enum(['legacy', 'self_reported']), revision: z.number().int().min(0) });
export const SaveMusicContact = z.object({ profileId: z.string().min(1).max(80), musicEpoch: z.number().int().min(0), revision: z.number().int().min(0), contactQQ: ContactQQ }).strict();
export const MusicFields = z.object({ profileId: z.string(), name: z.string(), note: z.string(), noteAt: z.number(), gender: z.string(), genderPublic: z.boolean(), revision: z.number().int().min(0) });
// Existing source text can exceed current editing limits. Validate changed fields
// against the actual prior value on the server, without silently truncating imports.
export const SaveMusicFields = z.object({ profileId: z.string().min(1).max(80), musicEpoch: z.number().int().min(0), revision: z.number().int().min(0), name: z.string().max(16384), note: z.string().max(16384), gender: z.string().max(16384), genderPublic: z.boolean() }).strict();
export const GroupMusicOperationResult = z.union([
  z.object({state:z.literal('completed'),operation:z.literal('selection'),result:Profile.unwrap()}).strict(),
  z.object({state:z.literal('completed'),operation:z.literal('fields'),result:MusicFields}).strict(),
  z.object({state:z.literal('completed'),operation:z.literal('contact'),result:MusicContact}).strict(),
  z.object({state:z.literal('completed'),operation:z.literal('entries'),result:MusicEntryResult}).strict(),
  z.object({state:z.literal('completed'),operation:z.literal('shout'),result:PublishedMusicShout}).strict(),
  z.object({state:z.literal('not_found')}).strict(),
]);
export const LookupMusicProfile = z.object({ query: z.string().trim().min(1).max(80) }).strict();
export const MemberMusicProfile = z.object({
  sharedActivities:z.array(z.object({id:z.string(),title:z.string(),timezone:z.string().nullable(),startsAt:z.string(),past:z.boolean(),attendeeId:z.string()})).optional(),
  id: z.string(), name: z.string(), avatarUrl: z.string().optional(), contactQQ: z.string(), contactSource: z.enum(['legacy','self_reported','']), gender: z.string(), note: z.string(), selections: z.array(Selection.extend({ name: z.string(), kind: z.enum(['main','sub']) })) });
