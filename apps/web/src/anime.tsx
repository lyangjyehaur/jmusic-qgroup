import { reportOperationFailure } from './operation-failure';
import './kimi/people.css';
import './kimi/generated/people.css';
import { useMusicCatalogQuery } from './music-catalog-query';
import { useContext, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { AnimeCreate, AnimeEdit, AnimeSongInput, SaveMyAnime, type AnimeCatalog, type AnimeEntry, type AnimeMetadata, type AnimeSong, type MyAnime, type Viewer } from '@qgroup/contracts';
import { ArrowLeft, Film, Plus, Music2, ListVideo } from 'lucide-react';
import { Button, Field, Select, SearchInput, Checkbox, PageHeader, Disclosure } from './kimi-ui';
import { EmbeddedPageContext, Failure, EmptyNotice, ErrorNotice, LoadingNotice, WarningNotice, PageIntro, useSession } from './shared';
import { ActionLink } from './action-link';
import { authHttp, loginLink } from './auth-session';
import { scopedHttp } from './http';
import { useDurableRecord } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { ApiError } from './api-errors';
import { uiText } from './language';
import './anime.css';
import { AnimeDraft as Draft, AnimePending as Pending, blankAnimeDraft as blank, animeFields as fields } from './anime-record';

const statuses = { unknown: uiText('未標記'), planned: uiText('想看'), watching: uiText('正在看'), completed: uiText('看過'), paused: uiText('擱置'), dropped: uiText('棄番') } as const;
const levels = { unknown: uiText('未標記'), yes: uiText('會唱'), partial: uiText('部分會'), no: uiText('不會') } as const;
const roleLabels = { OP: 'OP', ED: 'ED', insert: uiText('插入曲'), character: uiText('角色曲'), image: uiText('印象曲'), soundtrack: uiText('原聲帶'), other: uiText('相關曲目') };
const roleLabel = (song: { role: keyof typeof roleLabels; sequence: number }) => song.role === 'OP' || song.role === 'ED' ? song.role + song.sequence : roleLabels[song.role];
const songUseKey = (song: Pick<Song, 'title' | 'artist' | 'version' | 'role'>) => JSON.stringify([song.title, song.artist, song.version, song.role].map(value => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()));
const likings = [uiText('未標記喜好'), uiText('喜歡'), uiText('很喜歡'), uiText('本命')];
type Entry = z.infer<typeof AnimeEntry>;
type CatalogEntry = z.infer<typeof AnimeCatalog>['entries'][number];
type Song = z.infer<typeof AnimeSong>;
type Mine = z.infer<typeof MyAnime>;
type ImportProgress = { sourceId: number; path: 'create' | 'source'; phase: 'loading' | 'opening'; duplicate?: boolean };
const CreatedAnimeLookup = z.object({ scope: z.string(), entryId: z.string(), sourceId: z.number().int().positive() });
type Destination = { path: string; musicLookup?: z.infer<typeof CreatedAnimeLookup> };
const emptyMine: Mine = { shared: false, revision: 0, preferences: [], skills: [] };
const preference = (mine: Mine, entryId: string) => mine.preferences.find(value => value.entryId === entryId) ?? { entryId, status: 'unknown' as const, liking: 0, progress: null, revision: 0 };
function Poster({ entry }: { entry: { title: string; posterUrl: string | null } }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [entry.posterUrl]);
  return <div className="anime-poster">{entry.posterUrl && !failed ? <img src={'/api/v2/anime/poster?source=' + encodeURIComponent(entry.posterUrl)} alt={entry.title + uiText('海報')} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)}/> : <Film size={30} aria-hidden="true"/>}</div>;
}
function MetadataLine({ entry }: { entry: z.infer<typeof AnimeMetadata> }) {
  return <span className="anime-meta">{[entry.airDate ? entry.airDate.slice(0,4) : '', entry.format, entry.episodes ? entry.episodes + uiText(' 集') : ''].filter(Boolean).join(' · ')}</span>;
}
export function AnimePage() {
  const session = useSession(), location = useLocation();
  if (location.pathname === '/anime/matches') return <Navigate replace to={'/people/anime' + location.search}/>;
  if (location.pathname === '/anime' && new URLSearchParams(location.search).get('view') === 'mine') {
    const params = new URLSearchParams(location.search); params.delete('view');
    return <Navigate replace to={'/me/anime' + (params.size ? '?' + params : '')}/>;
  }
  if (session.isPending) return <LoadingNotice>正在讀取番劇…</LoadingNotice>;
  if (session.error) return <Failure error={session.error} retry={() => void session.refetch()}/>;
  return <AnimeWorkspace key={session.data.scope + ":" + window.location.pathname} viewer={session.data}/>;
}
function AnimeWorkspace({ viewer }: { viewer: Viewer }) {
  const musicCatalogQuery=useMusicCatalogQuery();
  const embedded = useContext(EmbeddedPageContext);
  const { id: entryId } = useParams(), location = useLocation(), navigate = useNavigate(), client = useQueryClient();
  const [params, setParams] = useSearchParams(), isNew = location.pathname === '/anime/new', isMatches = location.pathname === '/people/anime', onlyMine = location.pathname === '/me/anime';
  const requestedSort = params.get('sort') ?? 'year-new', sort = ['recent', 'year-new', 'year-old', ...(viewer.authenticated ? ['viewers'] : [])].includes(requestedSort) ? requestedSort : 'year-new';
  const [filter, setFilter] = useState(''), [statusFilter, setStatusFilter] = useState('all'), [searchTerm, setSearchTerm] = useState(''), [searched, setSearched] = useState('');
  const [showThemes, setShowThemes] = useState(false);
  const [songFilter, setSongFilter] = useState(''), [songRole, setSongRole] = useState('all'), [songLimit, setSongLimit] = useState(40);
  useEffect(() => setSongLimit(40), [entryId, songFilter, songRole]);
  const [destination, setDestination] = useState<Destination | null>(null);
  const [createdAnimeLookup] = useState(() => {
    const parsed = CreatedAnimeLookup.safeParse(location.state?.animeMusicLookup);
    return parsed.success && parsed.data.scope === viewer.scope && parsed.data.entryId === entryId ? parsed.data : null;
  });
  const createdLookupStarted = useRef(false);
  useEffect(() => {
    // Consume the creation handoff before loading data; refresh/back must not repeat it.
    if (createdAnimeLookup) void navigate(location.pathname + location.search, { replace: true, state: null });
  }, [createdAnimeLookup, location.pathname, location.search, navigate]);
  const [importProgress, setImportProgress] = useState<ImportProgress | null>(null), [importSlow, setImportSlow] = useState(false);
  useEffect(() => {
    setImportSlow(false);
    if (importProgress?.phase !== 'loading') return;
    const timer = window.setTimeout(() => setImportSlow(true), 8000);
    return () => window.clearTimeout(timer);
  }, [importProgress]);
  const [showSourceSearch, setShowSourceSearch] = useState(false);
  const [linkSong, setLinkSong] = useState<string | null>(null);
  const record = useDurableRecord({ key: 'qgroup:rebuild:anime-draft:v1:' + viewer.scope + ':' + (entryId ?? (isNew ? 'new' : 'home')), scope: viewer.scope, seed: blank, parse: raw => Draft.parse(JSON.parse(raw)), dirty: value => !!value.progress || !!value.themeSelection?.keys.length || value.mode !== 'none' && (!!value.fields.title || value.mode === 'metadata'), pending: value => !!value.pending });
  useEffect(() => { if (destination && !record.dirty && !record.busy && !record.saving) { setDestination(null); void navigate(destination.path, { state: destination.musicLookup ? { animeMusicLookup: destination.musicLookup } : null }); } }, [destination, record.dirty, record.busy, record.saving, navigate]);
  const http = scopedHttp(viewer);
  const catalog = useQuery({ queryKey: ['private', viewer.scope, 'anime-catalog'], queryFn: ({ signal }) => http.requestContract('GET /api/v2/anime', { signal }) });
  const own = useQuery({ queryKey: ['private', viewer.scope, 'anime'], queryFn: ({ signal }) => http.requestContract('GET /api/v2/me/anime', { signal }), enabled: viewer.authenticated, staleTime: 0 });
  const detail = useQuery({ queryKey: ['private', viewer.scope, 'anime-entry', entryId], queryFn: ({ signal }) => http.requestContract('GET /api/v2/anime/:id', { params: { id: entryId! }, signal }), enabled: !!entryId, staleTime: 0 });
  const search = useQuery({ queryKey: ['private', viewer.scope, 'anime-search', searched], queryFn: ({ signal }) => http.requestContract('GET /api/v2/anime/search', { query: { term: searched }, signal }), enabled: viewer.authenticated && !!searched, staleTime: 300000 });
  const matches = useQuery({ queryKey: ['private', viewer.scope, 'anime-matches'], queryFn: ({ signal }) => http.requestContract('GET /api/v2/anime/matches', { signal }), enabled: viewer.authenticated && isMatches, staleTime: 0 });
  const themeSource = detail.data?.entry.sourceId ? 'bgm_' + detail.data.entry.sourceId : null;
  const themePreview = useQuery({ queryKey: ['private', viewer.scope, 'anime-themes-preview', entryId, themeSource], queryFn: ({ signal }) => http.requestContract('GET /api/v2/anime/:id/theme-preview', { params: { id: entryId! }, query: { sourceId: themeSource! }, signal }), enabled: false, retry: false });
  const musicCatalog = useQuery({ ...musicCatalogQuery, enabled: !!linkSong });
  const mine = own.data ?? emptyMine, current = detail.data, busy = record.locked || !!importProgress || (viewer.authenticated && (own.isPending || !!own.error));
  useEffect(() => {
    if (!createdAnimeLookup || createdLookupStarted.current || !current?.canEdit || current.entry.sourceId !== createdAnimeLookup.sourceId || busy || themePreview.isFetching) return;
    createdLookupStarted.current = true;
    setShowThemes(true); void themePreview.refetch();
  }, [createdAnimeLookup, current?.canEdit, current?.entry.sourceId, busy, themePreview.isFetching, themePreview.refetch]);
  const canAddManually = !!searched && searchTerm.trim() === searched && !search.isFetching && (search.isError || !!search.data && (!search.data.available || !search.data.entries.length));
  async function refresh() {
    await Promise.all([client.invalidateQueries({ queryKey: ['private', viewer.scope, 'anime-catalog'] }), client.invalidateQueries({ queryKey: ['private', viewer.scope, 'anime'] }), client.invalidateQueries({ queryKey: ['private', viewer.scope, 'anime-entry'] }), client.invalidateQueries({ queryKey: ['private', viewer.scope, 'anime-matches'] })]);
  }
  async function run(operation: z.infer<typeof Pending>, retry = false) {
    if (!viewer.authenticated || !record.begin()) return;
    record.setMessage('');
    const pending = retry ? record.value.pending : operation;
    if (!pending) { record.setBusy(false); return; }
    const importing: ImportProgress | null = pending.path === 'create' && pending.input.command === 'import' ? { sourceId: pending.input.sourceId, path: 'create', phase: 'loading' } : pending.path === 'entry' && pending.input.command === 'source' ? { sourceId: pending.input.sourceId, path: 'source', phase: 'loading' } : null;
    setImportProgress(importing);
    let opening = false;
    let accepted = false;
    try {
      if (!retry) { const next = { ...record.value, pending }; if (!await record.persist(next)) return; record.replace(next); }
      const transport = authHttp(viewer), common = { requestId: pending.key, requestScope: viewer.scope };
      const result = pending.path === 'create' ? await transport.requestContract('POST /api/v2/anime', { body: pending.input, ...common }) : pending.path === 'entry' ? await transport.requestContract('POST /api/v2/anime/:id', { params: { id: pending.id }, body: pending.input, ...common }) : await transport.requestContract('POST /api/v2/me/anime', { body: pending.input, ...common });
      accepted = true;
      if (!record.active.current) return;
      if (importing) setImportProgress({ ...importing, phase: 'opening', duplicate: result.duplicate });
      let progress = record.value.progress;
      if (progress && pending.path === 'mine' && pending.input.command === 'watch' && progress.entryId === pending.input.entryId && progress.revision === pending.input.revision) {
        progress = pending.input.progress === (progress.value === '' ? null : Number(progress.value)) ? undefined : { ...progress, revision: result.revision };
      }
      const cleared = pending.path === 'create' ? blank() : pending.path === 'entry' && ['metadata','song'].includes(pending.input.command) ? { ...blank(), progress, themeSelection: record.value.themeSelection } : { ...record.value, pending: undefined, progress, themeSelection: pending.path === 'entry' && pending.input.command === 'themes' ? undefined : record.value.themeSelection };
      if (!await record.persist(cleared,false,uiText('已保存，但本機記錄失敗。請重新載入頁面。'))) throw Error('storage');
      record.replace(cleared); await refresh();
      record.setMessage(result.duplicate ? uiText('番劇已在詞庫中，已開啟現有詞條。') : !result.sourceComplete ? uiText('已保存。部分音樂來源未完成，稍後可再次更新歌曲。') : uiText('已保存。'), result.sourceComplete ? 'success' : 'info');
      if (pending.path === 'create') {
        opening = true;
        setDestination({ path: '/anime/' + result.id, musicLookup: pending.input.command === 'import' && !result.duplicate ? { entryId: result.id, scope: viewer.scope, sourceId: pending.input.sourceId } : undefined });
      }
      if (pending.path === 'entry' && pending.input.command === 'themes') setShowThemes(false);
      if (pending.path === 'entry' && pending.input.command === 'link-music') setLinkSong(null);
      if (pending.path === 'entry' && pending.input.command === 'source') setShowSourceSearch(false);
    } catch (error) {
      if (!record.active.current) return;
      if (!accepted && error instanceof ApiError && [400,401,403,404,409,503].includes(error.status)) {
        const cleared = { ...record.value, pending: undefined }; if (await record.persist(cleared)) record.replace(cleared); await refresh();
      }
      reportOperationFailure(record.setMessage,error,accepted,uiText('重試保存'));
    } finally { record.setBusy(false); if (!opening) setImportProgress(null); }
  }
  const personal = (input: z.infer<typeof SaveMyAnime>) => void run({ path: 'mine', key: crypto.randomUUID(), input });
  const edit = (input: z.infer<typeof AnimeEdit>) => void run({ path: 'entry', key: crypto.randomUUID(), id: entryId!, input });
  const create = (input: z.infer<typeof AnimeCreate>) => void run({ path: 'create', key: crypto.randomUUID(), input });
  const watch = (entryId: string, patch: Partial<Pick<z.infer<typeof SaveMyAnime> & { command: 'watch' }, 'status' | 'liking' | 'progress'>>) => personal({ command: 'watch', ...preference(mine, entryId), ...patch });
  const setField = (name: keyof ReturnType<typeof fields>, value: string) => record.change(old => ({ ...old, fields: { ...old.fields, [name]: value } }));
  function beginMetadata() { if (!current) return; const value = current.entry; record.change(old => ({ ...old, mode: 'metadata', fields: { ...fields(), title: value.title, originalTitle: value.originalTitle, aliases: value.aliases.join('\n'), airDate: value.airDate, format: value.format, episodes: value.episodes?.toString() ?? '' } })); }
  function submitMetadata(event: FormEvent) {
    event.preventDefault(); const value = record.value.fields;
    const input = { title: value.title, originalTitle: value.originalTitle, aliases: value.aliases.split(/\n/).map(a => a.trim()).filter(Boolean), airDate: value.airDate, format: value.format, episodes: value.episodes === '' ? null : Number(value.episodes) };
    if (record.value.mode === 'metadata') { const parsed = AnimeEdit.safeParse({ command: 'metadata', revision: current!.entry.revision, ...input }); if (parsed.success) edit(parsed.data); else record.setMessage(uiText('請確認名稱、日期、集數與別名數量（最多 32 個）。'), 'error'); } else { const parsed = AnimeCreate.safeParse({ command: 'manual', ...input }); if (parsed.success) create(parsed.data); else record.setMessage(uiText('請確認名稱、日期、集數與別名數量（最多 32 個）。'), 'error'); }
  }
  function submitSong(event: FormEvent) {
    event.preventDefault(); const value = record.value.fields;
    const parsed = AnimeSongInput.safeParse({ title: value.title, artist: value.artist, version: value.version, role: value.role, sequence: Number(value.sequence), note: value.note });
    if (!parsed.success) { record.setMessage(uiText('請確認歌名、用途與編號。'), 'error'); return; }
    edit({ command: 'song', revision: current!.entry.revision, ...parsed.data });
  }
  const feedback = <><DraftFeedback form={record} placement="inline"/>{record.hasPending && !record.busy && <><Button variant="secondary" disabled={record.busy || record.unavailable} onClick={() => void run(record.value.pending!, true)}>重試保存</Button></>}</>;
  const login = <WarningNotice>請先<Link to={loginLink(location.pathname + location.search)}>登入</Link>，再新增番劇或保存觀看與歌曲標記。</WarningNotice>;
  function statusSelect(value: Entry, compact = false) {
    const saved = preference(mine, value.id);
    return <div className={compact ? 'anime-card-status' : 'anime-field'}><Select label={compact ? uiText('觀看') : uiText('觀看狀態')} aria-label={value.title + uiText('觀看狀態')} value={saved.status} disabled={!viewer.authenticated || busy} onChange={event => watch(value.id, { status: event.target.value as typeof saved.status })}>{Object.entries(statuses).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</Select></div>;
  }
  function compareEntries(a: CatalogEntry, b: CatalogEntry) {
    const recent = b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
    if (sort === 'viewers') return (b.viewerCount ?? 0) - (a.viewerCount ?? 0) || recent;
    if (sort === 'year-new' || sort === 'year-old') {
      if (!a.airDate || !b.airDate) return a.airDate ? -1 : b.airDate ? 1 : recent;
      return (sort === 'year-new' ? b.airDate.localeCompare(a.airDate) : a.airDate.localeCompare(b.airDate)) || recent;
    }
    return recent;
  }
  function card(value: CatalogEntry) {
    return <article className="anime-card" key={value.id}><Link className="anime-card-link" to={'/anime/' + value.id}><Poster entry={value}/><div className="anime-card-text"><h2>{value.title}</h2>{value.originalTitle && value.originalTitle !== value.title && <span className="anime-original">{value.originalTitle}</span>}<MetadataLine entry={value}/>{sort === 'viewers' && value.viewerCount !== null && <span className="anime-meta">{value.viewerCount} 人觀看</span>}</div></Link>{viewer.authenticated && statusSelect(value, true)}</article>;
  }
  function importAction(value: z.infer<typeof AnimeMetadata>, path: 'create' | 'source') {
    const progress = importProgress?.sourceId === value.sourceId && importProgress.path === path ? importProgress : null;
    const statusId = 'anime-import-' + value.sourceId;
    return <div className="anime-import-action">
      <Button disabled={busy} loading={!!progress} aria-busy={!!progress} aria-describedby={progress ? statusId : undefined} onClick={() => path === 'create' ? create({ command: 'import', sourceId: value.sourceId!, confirm: true }) : edit({ command: 'source', revision: current!.entry.revision, sourceId: value.sourceId!, confirm: true })}>{progress ? progress.phase === 'opening' ? path === 'create' ? '開啟中…' : '更新中…' : path === 'create' ? '加入中…' : '關聯中…' : path === 'create' ? '確認並加入' : '確認並關聯'}</Button>
      {progress && <p id={statusId} className="anime-import-status" role="status">{progress.phase === 'opening' ? path === 'source' ? uiText('已關聯，正在更新詞條…') : progress.duplicate ? uiText('詞條已存在，正在開啟…') : uiText('已加入，正在開啟詞條…') : importSlow ? uiText('資料來源回應較慢，仍在取得番劇資料，請稍候。') : uiText('正在取得番劇資料…')}</p>}
    </div>;
  }
  function metadataForm() {
    const value = record.value.fields;
    return <form className="anime-editor" onSubmit={submitMetadata}><h2>{record.value.mode === 'metadata' ? '修正番劇資料' : '手動新增番劇'}</h2><fieldset disabled={busy}><div className="anime-form-grid">
      <Field className="anime-field" label="名稱"><input required maxLength={240} value={value.title} onChange={event => setField('title', event.target.value)}/></Field>
      <Field className="anime-field" label="原文名稱"><input maxLength={240} value={value.originalTitle} onChange={event => setField('originalTitle', event.target.value)}/></Field>
      <Field className="anime-field" label="首播日期"><input type="date" value={value.airDate} onChange={event => setField('airDate', event.target.value)}/></Field>
      <Field className="anime-field" label="類型"><Select value={value.format} onChange={event => setField('format', event.target.value)}>{['TV','劇場版','OVA','ONA','特別篇','其他'].map(label => <option key={label}>{label}</option>)}{value.format && !['TV','劇場版','OVA','ONA','特別篇','其他'].includes(value.format) && <option>{value.format}</option>}</Select></Field>
      <Field className="anime-field" label="集數"><input type="number" min={0} max={10000} value={value.episodes} onChange={event => setField('episodes', event.target.value)}/></Field>
      <Field className="anime-field anime-wide" label="別名（每行一個）"><textarea rows={3} value={value.aliases} onChange={event => setField('aliases', event.target.value)}/></Field>
      </div></fieldset><div className="anime-actions"><Button type="submit" disabled={busy}>{record.value.mode === 'metadata' ? '保存資料' : '新增番劇'}</Button><Button variant="secondary" disabled={record.busy || record.hasPending} onClick={() => record.change(old => ({ ...old, mode: 'none', fields: fields() }))}>捨棄草稿</Button></div></form>;
  }
  function songRow(song: Song) {
    const skill = mine.skills.find(value => value.songId === song.id) ?? { songId: song.id, level: 'unknown' as const, revision: 0 };
    return <article className="anime-song" key={song.id + song.role + song.sequence}><div className="anime-song-heading"><span className="anime-role">{roleLabel(song)}</span><div><h3>{song.title}</h3>{song.artist && <p>{song.artist}</p>}{song.version && <span className="anime-meta">{song.version}</span>}</div></div>
      {viewer.authenticated && <div className="anime-skill" role="group" aria-label={song.title + uiText('會唱程度')}>{Object.entries(levels).map(([level,label]) => <Button size="sm" variant={skill.level === level ? 'secondary' : 'ghost'} key={level} aria-pressed={skill.level === level} disabled={busy} onClick={() => personal({ command: 'skill', songId: song.id, level: level as typeof skill.level, revision: skill.revision })}>{label}</Button>)}</div>}
      <div className="anime-song-links">{song.musicEntryId && <Link to={'/music/entries/' + song.musicEntryId}>音樂詞條</Link>}{song.sourceUrl && <a href={song.sourceUrl} target="_blank" rel="noreferrer">資料來源</a>}{song.note && <Disclosure className="anime-song-note" title="曲目資料" headingLevel={4}><p>{song.note}</p></Disclosure>}
      {current?.canEdit && <><Button variant="text" size="sm" disabled={busy} onClick={() => setLinkSong(song.id)}>關聯音樂詞條</Button><Button variant="text" size="sm" disabled={busy} onClick={() => edit({ command: 'remove-song', revision: current.entry.revision, songId: song.id, role: song.role, sequence: song.sequence })}>移除關聯</Button></>}</div>
      {linkSong === song.id && <div className="anime-link-picker"><Field className="anime-field" label="對應音樂詞條"><Select aria-label={song.title + uiText('對應音樂詞條')} value={song.musicEntryId ?? ''} disabled={busy || musicCatalog.isPending || !!musicCatalog.error} onChange={event => edit({ command: 'link-music', revision: current!.entry.revision, songId: song.id, musicEntryId: event.target.value || null })}><option value="">未關聯</option>{musicCatalog.data?.entries.filter(value => value.kind === 'sub').map(value => <option key={value.id} value={value.id}>{value.name}</option>)}</Select></Field>{musicCatalog.error && <Failure error={musicCatalog.error} retry={() => void musicCatalog.refetch()}/>}<Button variant="text" size="sm" onClick={() => setLinkSong(null)}>關閉</Button></div>}
    </article>;
  }
  function fetchThemes() {
    if (!current?.canEdit || !themeSource || busy || themePreview.isFetching) return;
    setShowThemes(true); void themePreview.refetch();
  }
  function themesPanel() {
    const songs = themePreview.data?.available ? themePreview.data.songs : [], existing = new Set(current!.songs.map(songUseKey));
    const keys = new Set(record.value.themeSelection?.sourceId === themeSource ? record.value.themeSelection.keys : []);
    const selectable = songs.filter(song => !existing.has(songUseKey(song))), selectedKeys = [...new Set(selectable.filter(song => keys.has(song.selectionKey)).map(song => song.selectionKey))];
    const changeSelection = (values: string[], checked: boolean) => record.change(old => {
      const next = new Set(old.themeSelection?.sourceId === themeSource ? old.themeSelection.keys : []);
      for (const value of values) { if (checked) next.add(value); else next.delete(value); }
      return { ...old, themeSelection: { sourceId: themeSource!, keys: [...next] } };
    });
    return <section className="anime-editor"><h3>檢索關聯音樂</h3>
      {themePreview.isFetching && <LoadingNotice>正在讀取這部番劇的歌曲…</LoadingNotice>}{themePreview.error && <Failure error={themePreview.error} retry={() => void themePreview.refetch()}/>}{themePreview.data && !themePreview.data.available && <ErrorNotice actions={<><Button variant="secondary" size="sm" disabled={busy || themePreview.isFetching} onClick={() => void themePreview.refetch()}>重試取得歌曲</Button></>}>{themePreview.data.message}</ErrorNotice>}
      {themePreview.data?.available && <div className="anime-theme-preview">{!themePreview.data.complete && <WarningNotice>部分音樂來源尚未完成，可先勾選已取得曲目，稍後重新檢索。</WarningNotice>}
        <div className="anime-actions anime-theme-actions">{!!songs.length && <Button disabled={busy || themePreview.isFetching || !selectedKeys.length} onClick={() => edit({ command: 'themes', revision: current!.entry.revision, sourceId: themeSource!, selectedKeys, confirm: true })}>加入勾選歌曲（{selectedKeys.length}）</Button>}<Button variant="text" size="sm" disabled={busy || themePreview.isFetching} onClick={fetchThemes}>重新檢索</Button></div>
        {Object.entries(roleLabels).map(([role, label]) => {
          const group = songs.filter(song => song.role === role); if (!group.length) return null;
          const available = group.filter(song => !existing.has(songUseKey(song))), groupKeys = available.map(song => song.selectionKey), all = groupKeys.length > 0 && groupKeys.every(key => keys.has(key));
          return <Disclosure key={role} className="anime-theme-category" title={label + ' · ' + group.length} open={role === 'OP' || role === 'ED'} headingLevel={4}><fieldset className="anime-theme-group" aria-label={label + ' · ' + group.length} disabled={busy || themePreview.isFetching}><div className="anime-actions"><Button variant="text" size="sm" aria-label={uiText('全選') + ' ' + label} disabled={!available.length || all} onClick={() => changeSelection(groupKeys, true)}>全選此類</Button><Button variant="text" size="sm" aria-label={uiText('清除') + ' ' + label} disabled={!groupKeys.some(key => keys.has(key))} onClick={() => changeSelection(groupKeys, false)}>清除此類</Button></div>
            {group.map(song => { const added = existing.has(songUseKey(song)); return <div className="anime-theme-option" key={song.selectionKey}><Checkbox checked={!added && keys.has(song.selectionKey)} disabled={added} label={song.title + (song.artist ? ' · ' + song.artist : '') + (added ? uiText('（已加入）') : '')} onChange={event => changeSelection([song.selectionKey], event.target.checked)}/>{song.note && <Disclosure className="anime-song-note" title="曲目資料" headingLevel={5}><p>{song.note}</p></Disclosure>}</div>; })}
          </fieldset></Disclosure>;
        })}
        {!songs.length && <EmptyNotice>這部番劇的資料來源沒有收錄可確認的曲目，可手動補充歌曲。</EmptyNotice>}</div>}
      <Button variant="text" size="sm" disabled={busy || themePreview.isFetching} onClick={() => setShowThemes(false)}>收起</Button>
    </section>;
  }
  const title = isNew ? uiText('新增番劇') : isMatches ? uiText('番劇同好') : onlyMine ? uiText('我的觀看') : current?.entry.title ?? uiText('番劇');
  return <div className="anime-page">{embedded ? <PageIntro title={title}/> : <PageHeader inlineActions={!isNew && !entryId && !onlyMine} title={title} back={isNew || entryId || onlyMine ? <Link className="back-link" aria-label="番劇庫" to="/anime"><ArrowLeft size={18}/><span>番劇庫</span></Link> : undefined} actions={!isNew && !entryId && !onlyMine ? <><ActionLink to="/anime/new" startIcon={<Plus size={14}/>}>新增番劇</ActionLink><ActionLink variant="primary" to="/me/anime" startIcon={<ListVideo size={17}/>}>我的觀看</ActionLink></> : undefined}/>}
    {feedback}{viewer.authenticated && own.error && <Failure error={own.error} retry={() => void own.refetch()}/>}
    {isNew ? <>{!viewer.authenticated ? login : <>
      {record.value.mode === 'manual' ? metadataForm() : <>
        <form className="anime-search" onSubmit={event => { event.preventDefault(); if (busy || search.isFetching) return; const term = searchTerm.trim(); if (term === searched) void search.refetch(); else setSearched(term); }}><SearchInput label="番劇名稱" placeholder="中文、日文或別名" value={searchTerm} onChange={setSearchTerm} disabled={busy}/><Button type="submit" loading={search.isFetching} disabled={busy || search.isFetching || !searchTerm.trim()}>搜尋</Button></form>
        {search.isFetching && <LoadingNotice>正在搜尋番劇…</LoadingNotice>}{search.error && <Failure error={search.error} retry={() => void search.refetch()}/>}
        {canAddManually && <div className="anime-search-fallback">{search.data && !search.error && (search.data.available ? <EmptyNotice>沒有找到番劇，可以換個名稱搜尋，或手動新增。</EmptyNotice> : <ErrorNotice>{search.data.message}</ErrorNotice>)}<Button variant="secondary" disabled={busy} onClick={() => record.change({ mode: 'manual', fields: { ...fields(), title: searched } })}>手動新增</Button></div>}
        <div className="anime-grid">{search.data?.available && search.data.entries.map(value => <article className="anime-card anime-search-card" key={value.sourceId!}><Poster entry={value}/><div className="anime-card-text"><h2>{value.title}</h2>{value.originalTitle && value.originalTitle !== value.title && <span className="anime-original">{value.originalTitle}</span>}<MetadataLine entry={value}/></div>{importAction(value, 'create')}</article>)}</div>
      </>}
    </>}</> : entryId ? <>{detail.isPending ? <LoadingNotice>正在讀取番劇資料…</LoadingNotice> : detail.error ? <Failure error={detail.error} retry={() => void detail.refetch()}/> : current && <>
      <div className="anime-detail-header"><Poster entry={current.entry}/><div className="anime-detail-info">{current.entry.originalTitle !== current.entry.title && <p className="anime-original">{current.entry.originalTitle}</p>}<MetadataLine entry={current.entry}/>{current.entry.aliases.length > 0 && <Disclosure className="anime-entry-note" title="別名" headingLevel={2}><p>{current.entry.aliases.join('／')}</p></Disclosure>}{current.entry.summary && <Disclosure className="anime-entry-note" title="作品簡介" headingLevel={2}><p className="anime-summary">{current.entry.summary}</p></Disclosure>}{current.entry.sourceId && <a href={'https://bgm.tv/subject/' + current.entry.sourceId} target="_blank" rel="noreferrer">Bangumi 資料來源</a>}{current.canEdit && <div className="anime-actions"><Button variant="secondary" size="sm" disabled={busy} onClick={beginMetadata}>修正資料</Button>{current.entry.sourceId ? <Button variant="text" size="sm" disabled={busy} onClick={() => edit({ command: 'source', revision: current.entry.revision, sourceId: current.entry.sourceId!, confirm: true })}>更新公開資料</Button> : <Button variant="text" size="sm" disabled={busy} onClick={() => { setShowSourceSearch(value => !value); setSearchTerm(current.entry.originalTitle || current.entry.title); }}>關聯公開資料</Button>}</div>}</div></div>
      {params.get('music') === 'partial' && <WarningNotice>部分關聯音樂尚未取得，可使用「檢索關聯音樂」勾選補充。</WarningNotice>}{record.value.mode === 'metadata' && metadataForm()}
      {showSourceSearch && <section className="anime-editor"><h2>關聯公開資料</h2><form className="anime-search" onSubmit={event => { event.preventDefault(); if (!busy) setSearched(searchTerm.trim()); }}><SearchInput label="搜尋對應番劇" placeholder="中文、日文或別名" value={searchTerm} onChange={setSearchTerm} disabled={busy}/><Button type="submit" disabled={busy || !searchTerm.trim()}>搜尋</Button></form>{search.isFetching && <LoadingNotice>正在搜尋番劇…</LoadingNotice>}{search.error && <Failure error={search.error} retry={() => void search.refetch()}/>}<div className="anime-grid">{search.data?.entries.map(value => <article className="anime-card anime-search-card" key={value.sourceId!}><Poster entry={value}/><div className="anime-card-text"><h3>{value.title}</h3>{value.originalTitle && value.originalTitle !== value.title && <span className="anime-original">{value.originalTitle}</span>}<MetadataLine entry={value}/></div>{importAction(value, 'source')}</article>)}</div>{search.data && !search.data.available && <ErrorNotice>{search.data.message}</ErrorNotice>}</section>}
      {viewer.authenticated ? <section className="anime-watch-panel"><h2>我的觀看</h2><div className="anime-form-grid">{statusSelect(current.entry)}<Field className="anime-field" label="喜歡程度"><Select aria-label="喜歡程度" value={preference(mine, entryId).liking} disabled={busy} onChange={event => watch(entryId, { liking: Number(event.target.value) })}>{likings.map((label,index) => <option key={index} value={index}>{label}</option>)}</Select></Field><Progress value={preference(mine, entryId).progress} draft={record.value.progress?.entryId === entryId ? record.value.progress.value : undefined} max={current.entry.episodes} disabled={busy} change={value => record.change(old => ({ ...old, progress: { entryId, value, revision: old.progress?.revision ?? preference(mine, entryId).revision } }))} save={progress => personal({ command: 'watch', ...preference(mine, entryId), progress, revision: record.value.progress?.revision ?? preference(mine, entryId).revision })}/></div></section> : login}
      <section className="anime-songs"><div className="anime-section-heading"><h2><Music2 size={20}/>歌曲</h2>{current.canEdit && <div className="anime-actions">{current.entry.sourceId && <Button variant="secondary" size="sm" disabled={busy || themePreview.isFetching} loading={themePreview.isFetching} onClick={fetchThemes}>檢索關聯音樂</Button>}<Button variant="secondary" size="sm" disabled={busy} onClick={() => record.change(old => ({ ...old, mode: 'song', fields: fields() }))}>補充歌曲</Button></div>}</div>
        {themeSource && current.canEdit && showThemes && themesPanel()}{record.value.mode === 'song' && <form className="anime-editor" onSubmit={submitSong}><h3>補充歌曲</h3><fieldset disabled={busy}><div className="anime-form-grid"><Field className="anime-field" label="歌名"><input required maxLength={240} value={record.value.fields.title} onChange={event => setField('title', event.target.value)}/></Field><Field className="anime-field" label="歌手"><input maxLength={240} value={record.value.fields.artist} onChange={event => setField('artist', event.target.value)}/></Field><Field className="anime-field" label="用途"><Select value={record.value.fields.role} onChange={event => setField('role', event.target.value)}><option value="OP">OP</option><option value="ED">ED</option><option value="insert">插入曲</option><option value="character">角色曲</option><option value="image">印象曲</option><option value="soundtrack">原聲帶</option><option value="other">相關曲目</option></Select></Field><Field className="anime-field" label="編號"><input type="number" min={1} max={10000} required value={record.value.fields.sequence} onChange={event => setField('sequence', event.target.value)}/></Field><Field className="anime-field" label="歌曲版本"><input maxLength={100} value={record.value.fields.version} onChange={event => setField('version', event.target.value)}/></Field><Field className="anime-field" label="曲目資料（選填）"><input maxLength={400} value={record.value.fields.note} onChange={event => setField('note', event.target.value)}/></Field></div></fieldset><div className="anime-actions"><Button type="submit" disabled={busy}>保存歌曲</Button><Button variant="secondary" disabled={record.busy || record.hasPending} onClick={() => record.change(old => ({ ...old, mode: 'none', fields: fields() }))}>捨棄草稿</Button></div></form>}
        {current.songs.length ? <><div className="anime-filters"><SearchInput label="篩選關聯音樂" placeholder="歌名、歌手或專輯" value={songFilter} onChange={setSongFilter}/><Select aria-label="曲目用途" value={songRole} onChange={event => setSongRole(event.target.value)}><option value="all">全部曲目</option>{Object.entries(roleLabels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</Select></div>{(() => { const needle = songFilter.normalize('NFKC').toLowerCase(), songs = current.songs.filter(song => (songRole === 'all' || song.role === songRole) && [song.title, song.artist, song.note].some(text => text.normalize('NFKC').toLowerCase().includes(needle))); return <><p className="anime-meta">{songs.length} 個曲目關聯</p>{songs.slice(0, songLimit).map(songRow)}{!songs.length && <EmptyNotice>沒有符合條件的曲目。</EmptyNotice>}{songs.length > songLimit && <Button variant="secondary" onClick={() => setSongLimit(value => value + 40)}>載入更多曲目</Button>}</>; })()}</> : <EmptyNotice>尚未收錄歌曲。{current.canEdit ? current.entry.sourceId ? uiText('可點「檢索關聯音樂」勾選歌曲，或手動補充。') : uiText('關聯公開番劇資料後可檢索並勾選歌曲，也可手動補充。') : ''}</EmptyNotice>}
      </section>{current.related.length > 0 && <section className="anime-related"><h2>相關作品</h2>{current.related.map(value => <div key={value.sourceId}><span>{value.relation}</span>{catalog.data?.entries.find(item => item.sourceId === value.sourceId) ? <Link to={'/anime/' + catalog.data.entries.find(item => item.sourceId === value.sourceId)!.id}>{value.title}</Link> : <a href={'https://bgm.tv/subject/' + value.sourceId} target="_blank" rel="noreferrer">{value.title}</a>}</div>)}</section>}
    </>}</> : isMatches ? <>{!viewer.authenticated ? login : <><Sharing mine={mine} disabled={busy} save={shared => personal({ command: 'sharing', shared, revision: mine.revision })}/>{matches.isFetching ? <LoadingNotice>正在讀取番劇同好…</LoadingNotice> : matches.error ? <Failure error={matches.error} retry={() => void matches.refetch()}/> : matches.data?.shared && <>{!matches.data.matches.length && <EmptyNotice>目前沒有共同觀看或共同會唱的項目。請先保存標記，其他會員也需要開啟分享。</EmptyNotice>}<div className="anime-match-list">{matches.data.matches.map((person,index) => <article key={index} className="anime-match"><h2>{person.musicProfileId ? <Link to={'/people/' + person.musicProfileId}>{person.name}</Link> : person.name}</h2>{person.anime.length > 0 && <><h3>共同觀看 {person.anime.length}</h3><ul>{person.anime.map(value => <li key={value.id}><Link to={'/anime/' + value.id}>{value.title}</Link><span>你：{statuses[value.myStatus]} · 對方：{statuses[value.theirStatus]}{value.bothLiked && uiText(' · 都喜歡')}</span></li>)}</ul></>}{person.songs.length > 0 && <><h3>共同會唱 {person.songs.length}</h3><ul>{person.songs.map(value => <li key={value.id}><strong>{value.title}</strong><span>{value.artist} · 你：{levels[value.myLevel]} · 對方：{levels[value.theirLevel]}</span></li>)}</ul></>}</article>)}</div></>}</>}</> : <>{catalog.isPending ? <LoadingNotice>正在讀取番劇庫…</LoadingNotice> : catalog.error ? <Failure error={catalog.error} retry={() => void catalog.refetch()}/> : <>{onlyMine && (!viewer.authenticated ? login : <Sharing mine={mine} disabled={busy} save={shared => personal({ command: 'sharing', shared, revision: mine.revision })}/>)}<div className="anime-filters"><SearchInput label="篩選番劇庫" placeholder="搜尋番劇庫" value={filter} onChange={setFilter}/>{viewer.authenticated && <Select aria-label="篩選觀看狀態" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="all">全部狀態</option>{Object.entries(statuses).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</Select>}<Select className="anime-sort" aria-label="番劇排序" disabled={busy} value={sort} onChange={event => { const next = new URLSearchParams(params); if (event.target.value === 'year-new') next.delete('sort'); else next.set('sort', event.target.value); setParams(next, { replace: true }); }}><option value="recent">最近加入</option><option value="year-new">年份：新到舊</option><option value="year-old">年份：舊到新</option>{viewer.authenticated && <option value="viewers" disabled={!catalog.data.entries.some(value => value.viewerCount !== null)}>觀看人數：多到少</option>}</Select></div>{sort === 'viewers' && <p className="anime-sort-hint">人數僅計入已分享的正在看、看過與擱置紀錄。</p>}{(() => {
        const list = catalog.data.entries.filter(value => { const saved = preference(mine, value.id), needle = filter.normalize('NFKC').toLowerCase(); return (!onlyMine || saved.status !== 'unknown' || saved.liking > 0 || saved.progress !== null) && (statusFilter === 'all' || saved.status === statusFilter) && [value.title,value.originalTitle,...value.aliases].some(text => text.normalize('NFKC').toLowerCase().includes(needle)); }).sort(compareEntries);
        return list.length ? <div className="anime-grid">{list.map(card)}</div> : <EmptyNotice>{catalog.data.entries.length === 0 ? uiText('番劇庫還沒有作品，可以搜尋公開資料或手動新增。') : onlyMine ? uiText('還沒有符合條件的觀看紀錄，可以從番劇庫標記。') : uiText('沒有符合條件的番劇，請調整搜尋或觀看狀態。')}</EmptyNotice>;
      })()}</>}</>}
  </div>;
}
function Sharing({ mine, disabled, save }: { mine: Mine; disabled: boolean; save: (value: boolean) => void }) {
  return <div className="anime-sharing"><Checkbox checked={mine.shared} disabled={disabled} onChange={event => save(event.target.checked)} label="向登入會員顯示觀看與會唱標記，並參與番劇匹配"/><p>關閉後不出現在番劇同好結果中，個人紀錄仍保留。</p></div>;
}
function Progress({ value, draft, max, disabled, change, save }: { value: number | null; draft?: string; max: number | null; disabled: boolean; change: (value: string) => void; save: (value: number | null) => void }) {
  const progress = draft ?? value?.toString() ?? '';
  return <form className="anime-progress" onSubmit={event => { event.preventDefault(); save(progress === '' ? null : Number(progress)); }}><Field className="anime-field" label="看到第幾集"><input id="anime-progress" type="number" min={0} max={max ?? 10000} value={progress} disabled={disabled} onChange={event => change(event.target.value)}/></Field><Button type="submit" size="sm" variant="secondary" disabled={disabled || progress === (value?.toString() ?? '')}>保存進度</Button></form>;
}
