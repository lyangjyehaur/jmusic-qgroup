import { z } from 'zod';
import { PlaylistSongInput } from './activity-playlist';

const hosts = new Set(['music.163.com', 'y.music.163.com', '163cn.tv', '163cn.com', 'y.qq.com', 'c.y.qq.com', 'i.y.qq.com', 'url.cn', 'u.y.qq.com', 'open.spotify.com', 'spotify.link', 'music.apple.com', 'geo.music.apple.com']);
export const PublicPlaylistURL = z.string().trim().min(1).max(2048).refine(value => {
  try {
    const url = new URL(value);
    return !/[\u0000-\u0020\u007f]/.test(value) && url.protocol === 'https:' && hosts.has(url.hostname) && !url.username && !url.password && !url.port;
  } catch { return false; }
});
export const PlaylistParseInput = z.object({ url: PublicPlaylistURL }).strict();
export const PlaylistParsePreview = z.object({
  platform: z.enum(['netease', 'qqmusic', 'spotify', 'apple']), name: z.string().max(500),
  total: z.number().int().nonnegative().nullable(), returned: z.number().int().nonnegative(), complete: z.boolean(),
  skipped: z.number().int().nonnegative(), warnings: z.array(z.string().max(500)).max(20),
  songs: z.array(PlaylistSongInput).max(500),
}).strict();
export const PlaylistImportDraft = z.object({
  url: z.string().max(2048), preview: PlaylistParsePreview.nullable(),
  selected: z.array(z.number().int().min(0).max(499)).max(500), revision: z.number().int().nonnegative(),
}).strict();
export const blankPlaylistImport = (revision: number): z.infer<typeof PlaylistImportDraft> => ({ url: '', preview: null, selected: [], revision });
