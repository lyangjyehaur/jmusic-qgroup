import { z } from 'zod';

const text = (max: number) => z.string().trim().max(max).refine(value => !/[\u0000-\u001f\u007f]/.test(value));
export const SongLevel = z.enum(['unknown', 'yes', 'partial', 'no']);
export const PlaylistSongInput = z.object({
  title: text(160).min(1), artist: text(160).default(''), version: text(100).default(''),
  sourceId: z.string().regex(/^[0-9]{1,20}$/).nullable().default(null),
  durationMs: z.number().int().min(0).max(86400000).nullable().default(null),
}).strict();
const revision = z.number().int().min(0);
export const PlaylistCommand = z.discriminatedUnion('command', [
  z.object({ command: z.literal('settings'), revision, enabled: z.boolean(), locked: z.boolean() }).strict(),
  z.object({ command: z.literal('add'), revision, song: PlaylistSongInput }).strict(),
  z.object({ command: z.literal('import'), revision, songs: z.array(PlaylistSongInput).min(1).max(200) }).strict(),
  z.object({ command: z.literal('edit'), revision, songId: z.string().min(1), song: PlaylistSongInput }).strict(),
  z.object({ command: z.literal('decide'), revision, songId: z.string().min(1), selected: z.boolean() }).strict(),
  z.object({ command: z.literal('remove'), revision, songId: z.string().min(1) }).strict(),
  z.object({ command: z.literal('move'), revision, songId: z.string().min(1), direction: z.enum(['up', 'down']) }).strict(),
  z.object({ command: z.literal('reply'), songId: z.string().min(1), attendeeId: z.string().min(1), revision, level: SongLevel, wants: z.boolean() }).strict(),
  z.object({ command: z.literal('copy'), revision, sourceEventId: z.string().min(1).max(80) }).strict(),
]);
export const PlaylistResult = z.object({ id: z.string(), revision, songId: z.string().nullable(), duplicate: z.boolean(), added: revision.optional(), duplicates: revision.optional() });
export const PlaylistOperationResult = z.discriminatedUnion('state', [
  z.object({state:z.literal('completed'),result:PlaylistResult}).strict(),
  z.object({state:z.literal('not_found')}).strict(),
]);
export const PlaylistSearchQuery = z.object({ term: z.string().trim().min(2).max(100) }).strict();
// Artwork is optional display metadata; it never becomes part of a song write.
export const SongArtworkURL = z.string().max(2048).regex(/^https:\/\/is[1-9][0-9]*-ssl\.mzstatic\.com\/image\/[^\s?#]+$/);
export const PlaylistSearch = z.object({ available: z.boolean(), songs: z.array(PlaylistSongInput.extend({artworkUrl:SongArtworkURL.nullable().default(null)})), message: z.string() });
export const PlaylistArtwork = z.object({songs:z.array(z.object({sourceId:z.string().regex(/^[0-9]{1,20}$/),artworkUrl:SongArtworkURL.nullable()}))});
export const ActivityPlaylist = z.object({
  id: z.string(), revision, enabled: z.boolean(), locked: z.boolean(), canManage: z.boolean(), canSuggest: z.boolean(), blocker: z.string(),
  people: z.array(z.object({ id: z.string(), name: z.string(), status: z.enum(['confirmed', 'waiting', 'tentative']), canReply: z.boolean() })),
  songs: z.array(PlaylistSongInput.extend({
    id: z.string(), status: z.enum(['selected', 'proposed']), canRemove: z.boolean(), submittedBy: z.string(),
    counts: z.object({ yes: revision, partial: revision, no: revision, unknown: revision, wants: revision, waitingYes: revision, waitingWants: revision }),
    replies: z.array(z.object({ attendeeId: z.string(), level: SongLevel, wants: z.boolean(), revision })),
  })),
});
