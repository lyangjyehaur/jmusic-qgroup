import { z } from 'zod';
import { PlaylistSongInput } from './activity-playlist';

export const PersonalSongLevel = z.enum(['yes', 'partial']);
export const PersonalSong = PlaylistSongInput.extend({
  id: z.string().uuid(), level: PersonalSongLevel,
});
export const PersonalSongs = z.object({
  revision: z.number().int().min(0), limit: z.number().int().positive(), songs: z.array(PersonalSong),
});
const revision = z.number().int().min(0);
export const PersonalSongCommand = z.discriminatedUnion('command', [
  z.object({ command: z.literal('add'), revision, song: PlaylistSongInput, level: PersonalSongLevel }).strict(),
  z.object({ command: z.literal('import'), revision, songs: z.array(PlaylistSongInput).min(1).max(500), level: PersonalSongLevel }).strict(),
  z.object({ command: z.literal('edit'), revision, songId: z.string().uuid(), song: PlaylistSongInput, level: PersonalSongLevel }).strict(),
  z.object({ command: z.literal('level'), revision, songId: z.string().uuid(), level: PersonalSongLevel }).strict(),
  z.object({ command: z.literal('remove'), revision, songId: z.string().uuid() }).strict(),
]);
export const PersonalSongResult = z.object({ revision, songId: z.string().uuid(), duplicate: z.boolean(), added: revision.optional(), duplicates: revision.optional() });
