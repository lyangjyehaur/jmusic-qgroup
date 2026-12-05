import { z } from 'zod';

export const Selection = z.object({ entryId: z.string().min(1).max(80), level: z.number().int().min(1).max(4) }).strict();
export const SaveProfile = z.object({
  profileId: z.string().min(1).max(80).nullable(),
  musicEpoch: z.number().int().min(0),
  revision: z.number().int().min(0),
  selections: z.array(Selection).min(1).max(20),
}).strict().refine(value => new Set(value.selections.map(s => s.entryId)).size === value.selections.length, '詞條不能重複');
export type SaveProfileInput = z.infer<typeof SaveProfile>;
export const Entry = z.object({ id: z.string(), name: z.string(), kind: z.enum(['main', 'sub']) });
export type MusicEntry = z.infer<typeof Entry>;
export const Catalog = z.object({ entries: z.array(Entry) });
export const Profile = z.object({ id: z.string(), revision: z.number().int(), selections: z.array(Selection), updatedAt: z.string() }).nullable();
export type MusicProfile = z.infer<typeof Profile>;
