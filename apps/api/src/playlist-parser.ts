import { z } from 'zod';
import { PlaylistParsePreview, PlaylistSongInput, PublicPlaylistURL } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { withApiError } from './error-display';

export type PlaylistParser = (url: string) => Promise<z.infer<typeof PlaylistParsePreview>>;
const errors = {
  unavailable: () => withApiError(new DomainError('PLAYLIST_PARSER_UNAVAILABLE', '歌單解析尚未啟用，請搜尋歌曲或自訂輸入。', 503)),
  busy: () => withApiError(new DomainError('PLAYLIST_PARSE_BUSY', '歌單解析忙碌中，請稍後重試。', 429)),
  link: () => withApiError(new DomainError('PLAYLIST_PARSE_LINK', '此連結不是支援的公開歌單，請核對網址。', 400)),
  missing: () => withApiError(new DomainError('PLAYLIST_PARSE_NOT_FOUND', '歌單不存在或未公開，請核對分享設定。', 404)),
  timeout: () => withApiError(new DomainError('PLAYLIST_PARSE_TIMEOUT', '歌單解析逾時，請稍後重試。', 504)),
  failed: () => withApiError(new DomainError('PLAYLIST_PARSE_FAILED', '暫時無法解析歌單，可能是平台限制，請稍後重試或自訂輸入。', 502)),
};
const rawPreview = z.object({
  platform: PlaylistParsePreview.shape.platform, name: z.string().max(10000),
  total: z.number().int().nonnegative().nullable(), returned: z.number().int().min(0).max(500), complete: z.boolean(),
  warnings: z.array(z.string().max(500)).max(20),
  tracks: z.array(z.object({ name: z.string().max(10000), artists: z.array(z.string().max(10000)).max(100), durationMs: z.number().nullable() })).max(500),
});

/** The browser supplies only a playlist URL. Service credentials and site identities never cross this boundary. */
export function createPlaylistParser(environment: Record<string, string | undefined> = {}, fetcher: typeof fetch = fetch): PlaylistParser {
  const origin = environment.REBUILD_PLAYLIST_PARSER_ORIGIN, token = environment.REBUILD_PLAYLIST_PARSER_TOKEN;
  if (!origin && !token) return async () => { throw errors.unavailable(); };
  if (!origin || !token || !/^[A-Za-z0-9_-]{32,256}$/.test(token)) throw Error('Playlist parser configuration is incomplete');
  let base: URL;
  try { base = new URL(origin); } catch { throw Error('Invalid playlist parser origin'); }
  if (base.origin !== origin || base.username || base.password || !['http:', 'https:'].includes(base.protocol) ||
      (base.protocol === 'http:' && !/^(?:localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(base.hostname))) throw Error('Playlist parser requires an explicit HTTPS or private network origin');
  let active = 0;
  return async input => {
    const url = PublicPlaylistURL.parse(input);
    if (active >= 3) throw errors.busy();
    active++;
    try {
      const response = await fetcher(origin + '/v1/parse', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ url, limit: 500 }), redirect: 'error', signal: AbortSignal.timeout(110000),
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 422 || response.status === 400) throw errors.link();
        if (response.status === 404) throw errors.missing();
        if (response.status === 429) throw errors.busy();
        if (response.status === 504) throw errors.timeout();
        throw errors.failed();
      }
      const reader = response.body?.getReader();
      if (!reader) throw Error('Missing parser response');
      const chunks: Uint8Array[] = []; let bytes = 0;
      try {
        while (true) {
          const chunk = await reader.read(); if (chunk.done) break;
          bytes += chunk.value.byteLength;
          if (bytes > 4 * 1024 * 1024) throw Error('Parser response too large');
          chunks.push(chunk.value);
        }
      } finally { await reader.cancel(); reader.releaseLock(); }
      const raw = rawPreview.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      if (raw.returned !== raw.tracks.length) throw Error('Inconsistent parser count');
      const songs: z.infer<typeof PlaylistSongInput>[] = [];
      for (const track of raw.tracks) {
        // Provider IDs are not iTunes IDs. Keep sourceId empty to avoid incorrect artwork lookups.
        const song = PlaylistSongInput.safeParse({ title: track.name, artist: track.artists.join(' / '), version: '', sourceId: null,
          durationMs: Number.isInteger(track.durationMs) && track.durationMs! >= 0 && track.durationMs! <= 86400000 ? track.durationMs : null });
        if (song.success) songs.push(song.data);
      }
      const skipped = raw.tracks.length - songs.length;
      const warnings = [...raw.warnings];
      if (skipped) warnings.push('部分歌曲的歌名或歌手資料不符合欄位限制，已略過。');
      return PlaylistParsePreview.parse({ platform: raw.platform, name: raw.name.slice(0, 500), total: raw.total, returned: raw.returned,
        complete: raw.complete && !skipped && raw.total !== null && raw.total === raw.returned, skipped, warnings: warnings.slice(0, 20), songs });
    } catch (error) {
      if (error instanceof DomainError) throw error;
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) throw errors.timeout();
      throw errors.failed();
    } finally { active--; }
  };
}
