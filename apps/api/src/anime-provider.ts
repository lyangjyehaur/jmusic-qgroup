import { z } from 'zod';
import { AnimeMetadata, AnimePoster, AnimeRelated, AnimeSongInput, AnimeThemeCandidate } from '@qgroup/contracts';

type Metadata = z.infer<typeof AnimeMetadata>;
type Candidate = z.infer<typeof AnimeThemeCandidate>;
export interface AnimeProvider {
  search(term: string): Promise<Metadata[]>;
  subject(id: number): Promise<{ entry: Metadata; related: z.infer<typeof AnimeRelated>[] }>;
  themeSearch(term: string): Promise<Candidate[]>;
  themes(id: number | string): Promise<{ candidate: Candidate; songs: z.infer<typeof AnimeSongInput>[]; sourceUrls?: string[]; complete?: boolean }>;
}
const short = (value: string, max: number) => value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const subjectSchema = z.object({ id: z.number().int().positive(), type: z.literal(2), name: z.string(), name_cn: z.string().default(''), nsfw: z.boolean().default(false), date: z.string().nullable().optional(), platform: z.union([z.string(), z.number()]).optional(), eps: z.number().int().nonnegative().optional(), summary: z.string().default(''), images: z.object({ common: z.string().optional(), medium: z.string().optional() }).nullable().optional(), infobox: z.array(z.object({ key: z.string(), value: z.unknown() })).optional() });
function metadata(raw: unknown): Metadata {
  const value = subjectSchema.parse(raw);
  if (value.nsfw) throw Error('Restricted subject');
  const aliases = (value.infobox ?? []).filter(item => ['别名', '別名'].includes(item.key)).flatMap(item => typeof item.value === 'string' ? [item.value] : Array.isArray(item.value) ? item.value.flatMap(v => v && typeof v.v === 'string' ? [v.v as string] : []) : []);
  const poster = AnimePoster.safeParse(value.images?.common ?? value.images?.medium ?? null);
  return AnimeMetadata.parse({ sourceId: value.id, title: short(value.name_cn || value.name, 240), originalTitle: short(value.name, 240), aliases: [...new Set(aliases.map(a => short(a, 240)))].slice(0, 32), airDate: /^\d{4}-\d{2}-\d{2}$/.test(value.date ?? '') ? value.date : '', format: typeof value.platform === 'string' ? short(value.platform, 40) : '', episodes: value.eps && value.eps <= 10000 ? value.eps : null, summary: value.summary.slice(0, 6000), posterUrl: poster.success ? poster.data : null });
}
const malSchema = z.object({ mal_id: z.number().int().positive(), title: z.string(), title_japanese: z.string().nullable().optional(), year: z.number().int().nullable().optional(), type: z.string().nullable().optional() });
function candidate(raw: unknown): Candidate {
  const value = malSchema.parse(raw);
  return { sourceId: value.mal_id, title: short(value.title, 240), originalTitle: short(value.title_japanese ?? '', 240), year: value.year ?? null, format: short(value.type ?? '', 40) };
}
const themeAnimeSchema = z.object({ slug: z.string().max(160).regex(/^[a-z][a-z0-9_]*$/), title: z.object({ romaji: z.string(), native: z.string().nullable() }), year: z.number().int().nullable(), format: z.string().nullable() });
function themeCandidate(raw: unknown): Candidate {
  const value = themeAnimeSchema.parse(raw);
  return AnimeThemeCandidate.parse({ sourceId: value.slug, title: short(value.title.romaji, 240), originalTitle: short(value.title.native ?? '', 240), year: value.year, format: short(value.format ?? '', 40) });
}
const themeFields = 'slug title { romaji native } year format';
const themeSongSchema = z.object({ type: z.enum(['OP', 'ED']), sequence: z.number().int().nullable(), song: z.object({ title: z.object({ romaji: z.string().nullable(), native: z.string().nullable() }), staff: z.array(z.object({ role: z.string(), alias: z.string().nullable(), artist: z.object({ name: z.object({ main: z.string(), native: z.string().nullable() }) }) })) }).nullable() });
/** MAL theme strings identify a performance; never infer that the member can sing it. */
export function parseAnimeTheme(raw: string, role: 'OP' | 'ED', sequence: number): z.infer<typeof AnimeSongInput> {
  const value = raw.replace(/^\s*\d+\s*:\s*/, '').trim();
  const match = value.match(/^["“](.+?)["”]\s+by\s+(.+?)(?:\s*\((eps?\.?\s*[^)]+)\))?$/i);
  const fallback = value.match(/^(.+?)\s+by\s+(.+?)(?:\s*\((eps?\.?\s*[^)]+)\))?$/i);
  const parsed = match ?? fallback;
  return AnimeSongInput.parse({ title: short(parsed?.[1] ?? value, 240), artist: short(parsed?.[2] ?? '', 240), version: '', role, sequence, note: short(parsed?.[3] ?? '', 400) });
}
export function createAnimeProvider(fetcher: typeof fetch = fetch): AnimeProvider {
  const cache = new Map<string, { at: number; value: unknown }>(), pending = new Map<string, Promise<unknown>>();
  let nextRequest = 0, cooldown = 0;
  async function schedule(signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (Date.now() < cooldown) throw Error('Metadata source cooling down');
    const delay = Math.max(0, nextRequest - Date.now()); nextRequest = Math.max(Date.now(), nextRequest) + 300;
    if (delay) await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { signal?.removeEventListener('abort', aborted); resolve(); }, delay);
      function aborted() { clearTimeout(timer); reject(signal!.reason); }
      signal?.addEventListener('abort', aborted, { once: true });
    });
    signal?.throwIfAborted();
    if (Date.now() < cooldown) throw Error('Metadata source cooling down');
  }
  async function json(url: string, body?: unknown, signal?: AbortSignal): Promise<unknown> {
    const key = url + JSON.stringify(body ?? null), old = cache.get(key);
    if (old && Date.now() - old.at < (body ? 300000 : 86400000)) return old.value;
    if (pending.has(key)) return pending.get(key)!;
    const task = (async () => {
      await schedule(signal);
      const response = await fetcher(url, { method: body ? 'POST' : 'GET', redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(9000)]) : AbortSignal.timeout(9000), headers: { 'User-Agent': 'lyangjyehaur/QGroup/0.2 (https://github.com/lyangjyehaur/jmusic-qgroup)', Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (response.status === 429) { const retry = Number(response.headers.get('retry-after')); cooldown = Date.now() + Math.min(300000, Math.max(30000, Number.isFinite(retry) ? retry * 1000 : 30000)); }
      if (!response.ok || Number(response.headers.get('content-length') ?? 0) > 2000000) throw Error('Metadata unavailable');
      const reader = response.body?.getReader(); if (!reader) throw Error('Metadata body missing');
      const chunks: Uint8Array[] = []; let length = 0;
      try { for (;;) { const { done, value } = await reader.read(); if (done) break; length += value.byteLength; if (length > 2000000) throw Error('Metadata too large'); chunks.push(value); } }
      finally { await reader.cancel(); }
      const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (cache.size >= 100) cache.delete(cache.keys().next().value!);
      cache.set(key, { at: Date.now(), value }); return value;
    })(); pending.set(key, task);
    try { return await task; } finally { pending.delete(key); }
  }
  return {
    async search(term) {
      const raw = z.object({ data: z.array(z.unknown()) }).parse(await json('https://api.bgm.tv/v0/search/subjects?limit=15', { keyword: term, filter: { type: [2], nsfw: false } }));
      return raw.data.flatMap(value => { try { return [metadata(value)]; } catch { return []; } });
    },
    async subject(id) {
      const entry = metadata(await json('https://api.bgm.tv/v0/subjects/' + id));
      if (entry.sourceId !== id) throw Error('Mismatched subject');
      // Related titles are useful without importing an entire franchise or its preferences.
      let related: z.infer<typeof AnimeRelated>[] = [];
      try {
        const raw = z.array(z.object({ id: z.number().int().positive(), name: z.string(), name_cn: z.string().default(''), type: z.number(), relation: z.string() })).parse(await json('https://api.bgm.tv/v0/subjects/' + id + '/subjects'));
        related = raw.filter(value => value.type === 2).slice(0, 40).map(value => ({ sourceId: value.id, title: short(value.name_cn || value.name, 240), relation: short(value.relation, 80) }));
      } catch { /* Subject import remains usable when relations are unavailable. */ }
      return { entry, related };
    },
    async themeSearch(term) {
      const results = await Promise.allSettled([
        json('https://api.bgm.tv/v0/search/subjects?limit=10', { keyword: term, filter: { type: [2], nsfw: false } }).then(raw => z.object({ data: z.array(z.unknown()) }).parse(raw).data.flatMap(value => { try { const item = metadata(value); return [{ sourceId: 'bgm_' + item.sourceId, title: item.title, originalTitle: item.originalTitle, year: item.airDate ? Number(item.airDate.slice(0, 4)) : null, format: item.format }]; } catch { return []; } })),
        json('https://rs.animethemes.moe/graphql', { query: 'query($term: String!) { search(search: $term, first: 10, page: 1) { anime { data { ' + themeFields + ' } } } }', variables: { term } }).then(raw => z.object({ data: z.object({ search: z.object({ anime: z.object({ data: z.array(z.unknown()) }) }) }) }).parse(raw).data.search.anime.data.map(themeCandidate)),
      ]);
      if (results.every(result => result.status === 'rejected')) throw Error('Theme search unavailable');
      return results.flatMap(result => result.status === 'fulfilled' ? result.value : []);
    },
    async themes(id) {
      if (typeof id === 'string' && /^bgm_[1-9][0-9]*$/.test(id)) {
        const subjectId = Number(id.slice(4)); if (subjectId > 2147483647) throw Error('Invalid theme subject');
        const signal = AbortSignal.timeout(60000);
        const item = metadata(await json('https://api.bgm.tv/v0/subjects/' + subjectId, undefined, signal));
        if (item.sourceId !== subjectId) throw Error('Mismatched theme subject');
        const candidate = AnimeThemeCandidate.parse({ sourceId: id, title: item.title, originalTitle: item.originalTitle, year: item.airDate ? Number(item.airDate.slice(0, 4)) : null, format: item.format });
        const related = z.array(z.object({ id: z.number().int().positive(), type: z.number(), relation: z.string() })).parse(await json('https://api.bgm.tv/v0/subjects/' + subjectId + '/subjects', undefined, signal));
        const musicRelations = related.filter(value => value.type === 3);
        const targets = musicRelations.slice(0, 100);
        let complete = musicRelations.length === targets.length;
        const roles: Record<string, z.infer<typeof AnimeSongInput>['role']> = { '片头曲': 'OP', '片頭曲': 'OP', '片尾曲': 'ED', '插入歌': 'insert', '插入曲': 'insert', '角色歌': 'character', '角色曲': 'character', '印象曲': 'image', '原声集': 'soundtrack', '原聲集': 'soundtrack' };
        const found: { song: z.infer<typeof AnimeSongInput>; url: string; date: string; explicit: number | null; position: number }[] = [];
        const key = (name: string) => name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
        const trackSchema = z.object({ id: z.number().optional(), name: z.string(), type: z.number(), sort: z.number().optional(), disc: z.number().optional(), desc: z.string().optional() });
        for (let offset = 0; offset < targets.length; offset += 2) {
          if (signal.aborted) { complete = false; break; }
          await Promise.all(targets.slice(offset, offset + 2).map(async target => {
            try {
              const music = z.object({ id: z.number().int().positive(), type: z.literal(3), nsfw: z.boolean().default(false), name: z.string(), date: z.string().default(''), total_episodes: z.number().int().optional(), infobox: z.array(z.object({ key: z.string(), value: z.unknown() })).default([]) }).parse(await json('https://api.bgm.tv/v0/subjects/' + target.id, undefined, signal));
              if (music.id !== target.id || music.nsfw) throw Error('Invalid music relation');
              const values = (keys: string[]) => music.infobox.filter(field => keys.includes(field.key)).flatMap(field => typeof field.value === 'string' ? [field.value] : Array.isArray(field.value) ? field.value.flatMap(value => value && typeof value.v === 'string' ? [value.v as string] : []) : []);
              const artist = short(values(['艺术家', '藝術家', 'アーティスト', '歌手']).join(' / '), 240);
              const relationRole = roles[target.relation] ?? 'other';
              const tracks: z.infer<typeof trackSchema>[] = [];
              let pageOffset = 0;
              try {
                for (;;) {
                  const raw = await json('https://api.bgm.tv/v0/episodes?subject_id=' + target.id + '&limit=100' + (pageOffset ? '&offset=' + pageOffset : ''), undefined, signal);
                  const page = z.object({ data: z.array(trackSchema), total: z.number().int().nonnegative().optional() }).parse(raw);
                  tracks.push(...page.data);
                  if (!page.data.length || page.total !== undefined && pageOffset + page.data.length >= page.total || page.total === undefined && page.data.length < 100) break;
                  pageOffset += page.data.length;
                  if (pageOffset >= 1000) { complete = false; break; }
                }
              } catch {
                complete = false;
                if (/single|シングル|单曲|單曲/i.test(values(['版本特性']).join(' ')) && music.total_episodes === 1) tracks.push({ name: music.name, type: 0 });
              }
              const unique = new Set<string>();
              for (const [position, track] of tracks.entries()) {
                if (track.type !== 0 || !track.name.trim() || unique.has(key(track.name))) continue;
                unique.add(key(track.name));
                const titleTrack = key(track.name) === key(music.name);
                // OP/ED releases include B-sides: only the matching named track has a confirmed use.
                const role = (relationRole === 'OP' || relationRole === 'ED' || relationRole === 'insert') && !titleTrack && !/插入|挿入|insert/i.test(track.desc ?? '') ? 'other' : relationRole;
                const explicit = (role === 'OP' || role === 'ED') && titleTrack ? values(['别名', '別名']).join(' ').match(new RegExp(role + '\s*([1-9][0-9]?)', 'i')) : null;
                const use = role === 'other' ? '相關專輯曲目' : target.relation;
                const note = short(use + ' · ' + music.name + (track.disc ? ' · Disc ' + track.disc : '') + ' · Track ' + (track.sort ?? position + 1), 400);
                found.push({ song: AnimeSongInput.parse({ title: short(track.name, 240), artist, version: '', role, sequence: 1, note }), explicit: explicit ? Number(explicit[1]) : null, date: music.date, position, url: 'https://bgm.tv/subject/' + target.id });
              }
            } catch { complete = false; }
          }));
        }
        const roleOrder = ['OP', 'ED', 'insert', 'character', 'image', 'soundtrack', 'other'];
        found.sort((a, b) => roleOrder.indexOf(a.song.role) - roleOrder.indexOf(b.song.role) || a.date.localeCompare(b.date) || a.url.localeCompare(b.url) || a.position - b.position);
        // A song may have several uses; repeated editions of the same use are one association.
        const seen = new Set<string>();
        const songs = found.filter(value => { const identity = JSON.stringify([key(value.song.title), key(value.song.artist), value.song.role]); if (seen.has(identity)) return false; seen.add(identity); return true; });
        const sequences: Record<string, number> = {};
        for (const value of songs) {
          sequences[value.song.role] = Math.max(sequences[value.song.role] ?? 0, value.explicit ?? 0);
          value.song.sequence = value.explicit ?? (sequences[value.song.role] = (sequences[value.song.role] ?? 0) + 1);
        }
        if (songs.length > 5000) complete = false;
        const bounded = songs.slice(0, 5000);
        return { candidate, songs: bounded.map(value => value.song), sourceUrls: bounded.map(value => value.url), complete };
      }

      if (typeof id === 'string') {
        const raw = z.object({ data: z.object({ anime: themeAnimeSchema.extend({ themes: z.array(z.unknown()).max(200) }) }) }).parse(await json('https://rs.animethemes.moe/graphql', { query: 'query($slug: String!) { anime(slug: $slug) { ' + themeFields + ' themes { type sequence song { title { romaji native } staff { role alias artist { name { main native } } } } } } }', variables: { slug: id } }));
        const item = themeCandidate(raw.data.anime);
        if (item.sourceId !== id) throw Error('Mismatched theme subject');
        const songs = raw.data.anime.themes.flatMap(value => {
          const parsed = themeSongSchema.safeParse(value); if (!parsed.success || !parsed.data.song) return [];
          const theme = parsed.data, song = theme.song!;
          const title = short(song.title.native || song.title.romaji || '', 240); if (!title) return [];
          const artist = [...new Set(song.staff.filter(staff => staff.role === 'Performance').map(staff => short(staff.alias || staff.artist.name.native || staff.artist.name.main, 240)))].join(' / ');
          return [AnimeSongInput.parse({ title, artist: short(artist, 240), version: '', role: theme.type, sequence: Math.min(100, Math.max(1, theme.sequence ?? 1)), note: '' })];
        });
        return { candidate: item, songs };
      }
      const item = candidate(z.object({ data: z.unknown() }).parse(await json('https://api.jikan.moe/v4/anime/' + id)).data);
      if (item.sourceId !== id) throw Error('Mismatched theme subject');
      const raw = z.object({ data: z.object({ openings: z.array(z.string()), endings: z.array(z.string()) }) }).parse(await json('https://api.jikan.moe/v4/anime/' + id + '/themes'));
      return { candidate: item, songs: [...raw.data.openings.slice(0, 100).map((value, i) => parseAnimeTheme(value, 'OP', i + 1)), ...raw.data.endings.slice(0, 100).map((value, i) => parseAnimeTheme(value, 'ED', i + 1))] };
    },
  };
}
