/** Only public anime metadata uses the optional private egress relay. */
export function animeRelayFetcher(environment: Record<string, string | undefined>, fetcher: typeof fetch = fetch): typeof fetch {
  const origin = environment.REBUILD_ANIME_RELAY_ORIGIN, key = environment.REBUILD_ANIME_RELAY_KEY;
  if (!origin && !key) return fetcher;
  if (!origin || !key || !/^[a-f0-9]{64}$/.test(key)) throw Error('Anime relay configuration is incomplete');
  let base: URL;
  try { base = new URL(origin); } catch { throw Error('Invalid anime relay origin'); }
  if (base.origin !== origin || base.username || base.password || !['http:', 'https:'].includes(base.protocol) ||
      (base.protocol === 'http:' && !/^(?:localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(base.hostname))) throw Error('Anime relay requires an explicit HTTPS or private network origin');
  const providers: Record<string, string> = { 'api.bgm.tv': 'bangumi', 'rs.animethemes.moe': 'animethemes', 'api.jikan.moe': 'jikan', 'lain.bgm.tv': 'poster' };
  return ((input: string | URL | Request, options?: RequestInit) => {
    if (input instanceof Request) throw Error('Anime relay accepts public metadata URLs only');
    const source = new URL(input), provider = providers[source.hostname];
    if (!provider || source.protocol !== 'https:' || source.port || source.username || source.password || source.hash) throw Error('Unsupported anime metadata source');
    if (provider === 'poster' && (source.search || !/^\/(?:r\/\d+\/)?pic\/cover\/[a-zA-Z0-9_./-]+$/.test(source.pathname) || source.pathname.split('/').some(part => part === '..' || part === '.'))) throw Error('Unsupported poster path');
    const headers = new Headers(options?.headers);
    if (headers.has('authorization') || headers.has('cookie')) throw Error('Anime metadata must not carry account credentials');
    headers.set('x-qgroup-metadata-key', key);
    return fetcher(origin + '/' + provider + source.pathname + source.search, { ...options, headers, redirect: 'error' });
  }) as typeof fetch;
}
