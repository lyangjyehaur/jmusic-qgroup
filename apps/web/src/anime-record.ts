import { z } from 'zod';
import { AnimeCreate, AnimeEdit, AnimeRole, AnimeThemeSourceId, SaveMyAnime } from '@qgroup/contracts';
export const AnimePending = z.discriminatedUnion('path', [
  z.object({ path: z.literal('create'), key: z.string().uuid(), input: AnimeCreate }),
  z.object({ path: z.literal('entry'), key: z.string().uuid(), id: z.string(), input: AnimeEdit }),
  z.object({ path: z.literal('mine'), key: z.string().uuid(), input: SaveMyAnime }),
]);
const Fields = z.object({ title: z.string(), originalTitle: z.string(), aliases: z.string(), airDate: z.string(), format: z.string(), episodes: z.string(), artist: z.string(), version: z.string(), role: AnimeRole, sequence: z.string(), note: z.string() });
const ProgressDraft = z.object({ entryId: z.string(), value: z.string(), revision: z.number().int().nonnegative() });
export const AnimeDraft = z.object({ progress: ProgressDraft.optional(), themeSelection: z.object({ sourceId: AnimeThemeSourceId, keys: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(5000) }).optional(), mode: z.enum(['none','manual','metadata','song']), fields: Fields, pending: AnimePending.optional() });
export const animeFields = (): z.infer<typeof Fields> => ({ title: '', originalTitle: '', aliases: '', airDate: '', format: 'TV', episodes: '', artist: '', version: '', role: 'OP', sequence: '1', note: '' });
export const blankAnimeDraft = (): z.infer<typeof AnimeDraft> => ({ mode: 'none', fields: animeFields() });

export function animeDraftRoute(key: string, scope: string) {
  const match = /^qgroup:rebuild:anime-draft:v1:([a-f0-9]{64}):(home|new|a_[a-f0-9]{24})$/.exec(key);
  return match && match[1] === scope ? match[2] : null;
}
