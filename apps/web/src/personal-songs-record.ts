import { z } from 'zod';
import { PersonalSongCommand, PersonalSongLevel, PlaylistImportDraft } from '@qgroup/contracts';

export const PersonalSongsDraft = z.object({
  song: z.object({ title: z.string().max(160), artist: z.string().max(160), version: z.string().max(100), sourceId: z.string().nullable(), durationMs: z.number().nullable() }).strict(),
  editId: z.string(), level: PersonalSongLevel, revision: z.number().int().min(0).nullable(),
  import: PlaylistImportDraft.optional(),
  pending: z.object({ key: z.string().uuid(), input: PersonalSongCommand, fromSearch: z.boolean().optional() }).strict().optional(),
}).strict();
export type PersonalSongsDraftValue = z.infer<typeof PersonalSongsDraft>;
export const blankPersonalSongsDraft = (): PersonalSongsDraftValue => ({ song: { title: '', artist: '', version: '', sourceId: null, durationMs: null }, editId: '', level: 'yes', revision: null });
export const personalSongsDirty = (draft: PersonalSongsDraftValue) => !!draft.pending || !!draft.editId || !!draft.song.title || !!draft.song.artist || !!draft.song.version || !!draft.import?.url || !!draft.import?.preview;
