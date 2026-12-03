import { z } from 'zod';
import { PlaylistParsePreview, PlaylistSongInput, PublicPlaylistURL } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { withApiError } from './error-display';
import { randomUUID } from 'node:crypto';

const diagnosticIds = new WeakMap<Error, string>();
export const playlistDiagnosticId = (error: Error) => diagnosticIds.get(error);

export type PlaylistParser = (url: string) => Promise<z.infer<typeof PlaylistParsePreview>>;
const errors = {
  unavailable: () => withApiError(new DomainError('PLAYLIST_PARSER_UNAVAILABLE', '歌單解析尚未啟用，請搜尋歌曲或自訂輸入。', 503)),
  busy: () => withApiError(new DomainError('PLAYLIST_PARSE_BUSY', '歌單解析正在排隊，請稍後重試，避免連續提交。', 429)),
  link: () => withApiError(new DomainError('PLAYLIST_PARSE_LINK', '此連結不是支援的公開歌單，請核對網址。', 400)),
  missing: () => withApiError(new DomainError('PLAYLIST_PARSE_NOT_FOUND', '歌單不存在、未公開或在此地區不可用，請先確認分享連結可公開開啟。', 404)),
  timeout: () => withApiError(new DomainError('PLAYLIST_PARSE_TIMEOUT', '歌單解析逾時，請稍後重試或改用較小的公開歌單。', 504)),
  failed: () => withApiError(new DomainError('PLAYLIST_PARSE_FAILED', '暫時無法解析歌單，可能是平台限制，請稍後重試或自訂輸入。', 502)),
  connection: () => withApiError(new DomainError('PLAYLIST_PARSE_CONNECTION', '暫時連不上解析服務，請稍後重試；仍可搜尋或自訂歌曲。', 503)),
  configuration: () => withApiError(new DomainError('PLAYLIST_PARSE_CONFIGURATION', '解析服務授權或設定異常，請聯絡管理者；仍可搜尋或自訂歌曲。', 503)),
  limited: () => withApiError(new DomainError('PLAYLIST_PARSE_LIMITED', '音樂平台暫時限制讀取，請稍後重試，避免連續提交。', 502)),
  blocked: () => withApiError(new DomainError('PLAYLIST_PARSE_BLOCKED', '音樂平台要求登入或限制讀取，請核對歌單公開分享及連結地區；本站不接收平台登入憑證。', 502)),
  changed: () => withApiError(new DomainError('PLAYLIST_PARSE_CHANGED', '音樂平台回應格式已變更，請將排查碼提供給管理者；仍可搜尋或自訂歌曲。', 502)),
  relay: () => withApiError(new DomainError('PLAYLIST_PARSE_RELAY', 'Spotify 解析出口暫時不可用，請稍後重試；其他平台仍可使用。', 502)),
  large: () => withApiError(new DomainError('PLAYLIST_PARSE_TOO_LARGE', '歌單資料過大，請改用較小的公開歌單。', 502)),
};
const rawPreview = z.object({
  platform: PlaylistParsePreview.shape.platform, name: z.string().max(10000),
  total: z.number().int().nonnegative().nullable(), returned: z.number().int().min(0).max(500), complete: z.boolean(),
  warnings: z.array(z.string().max(500)).max(20),
  tracks: z.array(z.object({ name: z.string().max(10000), artists: z.array(z.string().max(10000)).max(100), durationMs: z.number().nullable() })).max(500),
});

/** The browser supplies only a playlist URL. Service credentials and site identities never cross this boundary. */
export function createPlaylistParser(environment: Record<string, string | undefined> = {}, fetcher: typeof fetch = fetch,
  log: (record: Record<string, string | number>) => void = record => console.info(JSON.stringify(record))): PlaylistParser {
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
    const diagnosticId = randomUUID(), started = performance.now();
    const host = new URL(url).hostname;
    const platform = host.includes('apple.com') ? 'apple' : host.includes('spotify') ? 'spotify' : host.includes('qq.com') ? 'qqmusic' : host.includes('163') ? 'netease' : 'unknown';
    let outcome = 'ok', serviceCode = '';
    const annotate = (error: DomainError) => { diagnosticIds.set(error, diagnosticId); outcome = error.code; return error; };
    const record = () => { try { log({ event: 'playlist_client', requestId: diagnosticId, platform, outcome, serviceCode, durationMs: Math.round(performance.now() - started) }); } catch { /* diagnostics never block parsing */ } };
    if (active >= 3) { const error = annotate(errors.busy()); record(); throw error; }
    active++;
    try {
      const response = await fetcher(origin + '/v1/parse', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-Playlist-Diagnostic-Id': diagnosticId },
        body: JSON.stringify({ url, limit: 500 }), redirect: 'error', signal: AbortSignal.timeout(110000),
      });
      if (!response.ok) {
        // Decode only a bounded machine code. Never forward upstream messages,
        // stack traces, URLs, headers or private configuration to the browser.
        const reader = response.body?.getReader();
        try {
          const chunks: Uint8Array[] = []; let bytes = 0;
          if (reader) while (true) {
            const part = await reader.read(); if (part.done) break;
            bytes += part.value.byteLength; if (bytes > 8192) break;
            chunks.push(part.value);
          }
          if (bytes <= 8192) {
            const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const code = z.object({ error: z.object({ code: z.string().max(64) }) }).safeParse(value);
            const known = new Set(['upstream_rate_limited', 'upstream_blocked', 'upstream_changed', 'upstream_timeout', 'upstream_connection', 'upstream_too_large', 'upstream_error', 'relay_auth', 'relay_busy', 'relay_timeout', 'relay_unavailable', 'relay_protocol', 'relay_upstream']);
            if (code.success && known.has(code.data.error.code)) serviceCode = code.data.error.code;
          }
        } catch { /* older services may return an empty or non-JSON error */ }
        finally { try { await reader?.cancel(); } catch { /* failed streams are already closed */ } reader?.releaseLock(); }
        if (response.status === 401 || response.status === 403 || serviceCode === 'relay_auth') throw errors.configuration();
        if (serviceCode === 'upstream_rate_limited') throw errors.limited();
        if (serviceCode === 'upstream_blocked') throw errors.blocked();
        if (serviceCode === 'upstream_changed' || serviceCode === 'relay_protocol') throw errors.changed();
        if (serviceCode === 'upstream_too_large') throw errors.large();
        if (serviceCode.startsWith('relay_') && serviceCode !== 'relay_busy') throw errors.relay();
        if (serviceCode === 'upstream_timeout') throw errors.timeout();
        if (serviceCode === 'upstream_connection' || response.status === 503) throw errors.connection();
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
      if (error instanceof DomainError) throw annotate(error);
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) throw annotate(errors.timeout());
      if (error instanceof TypeError && /fetch|network|connect/i.test(error.message)) throw annotate(errors.connection());
      throw annotate(errors.failed());
    } finally { active--; record(); }
  };
}
