import { reportOperationFailure } from './operation-failure';
import './kimi/generated/music.css';
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { Link } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Text } from 'yahha-ui';
import { Dialog } from './beta-compatible-workspace';
import { Check, Music2, Plus } from 'lucide-react';
import { z } from 'zod';
import { PersonalSongCommand, PersonalSongs, PlaylistSongInput, blankPlaylistImport } from '@qgroup/contracts';
import { PageHeader } from './kimi-ui';
import { Button, Field, Select } from './beta-compatible-controls';
import { MemberAccess, type Member } from './member-access';
import { authHttp } from './auth-session';
import { scopedHttp } from './http';
import { ApiError } from './api';
import { Failure, EmptyNotice, ErrorNotice, LoadingNotice, WarningNotice } from './shared';
import { useDurableRecord } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { useOperationMessage } from './operation-message';
import { errorText, uiText } from './language';
import { PersonalSongsDraft, blankPersonalSongsDraft, personalSongsDirty } from './personal-songs-record';
import { PlaylistImportDialog } from './playlist-import';
import './activity-playlist.css';
import './personal-songs.css';

type Data = z.infer<typeof PersonalSongs>;
const normalized = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
type Song = Data['songs'][number];
export type SongListProps = {
  viewer:Member;
  prepare:(song:z.infer<typeof PlaylistSongInput>)=>void;
  data: Data; displayed: Song[]; covers: ReadonlyMap<string, string | null>;
  locked: boolean; hasDraft: boolean; hasImport: boolean; feedback: ReactNode;
  localSearch: string; filter: string; setLocalSearch: (term: string) => void; setFilter: (filter: string) => void;
  openEditor: (song?: Song) => void; openImport: () => void;
  updateLevel: (song: Song, level: Song['level']) => void; remove: (song: Song) => void;
};
type LibraryProps = { viewer: Member; List?: ComponentType<SongListProps> };
export function Cover({ url }: { url?: string | null }) {
  const [failed, setFailed] = useState('');
  return <span className="playlist-cover" aria-hidden="true">{url && failed !== url ? <img src={url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(url)}/> : <Music2 size={22}/>}</span>;
}
export function PersonalSongsPage() {
  return <div className="kimi page personal-songs-page"><PageHeader title="我的歌單" back={<Link className="back-link" to="/me">回到我的</Link>}/><MemberAccess>{viewer => <PersonalSongsLibrary key={viewer.scope} viewer={viewer}/>}</MemberAccess></div>;
}
export function PersonalSongsLibrary({ viewer, List }: LibraryProps) {
  const query = useQuery({ queryKey: ['private', viewer.scope, 'personal-songs'], queryFn: () => scopedHttp(viewer).requestContract('GET /api/v2/me/songs', {}), refetchOnMount: 'always' });
  if (query.isPending) return <LoadingNotice>正在讀取歌單…</LoadingNotice>;
  if (query.error && !query.data) return <Failure error={query.error} retry={() => void query.refetch()}/>;
  return <>{query.error && <Failure error={query.error} retry={() => void query.refetch()}/>}<Library List={List} data={query.data!} viewer={viewer}/></>;
}
function Library({ data, viewer, List }: LibraryProps & { data: Data }) {
  const client = useQueryClient(), queryKey = ['private', viewer.scope, 'personal-songs'];
  const record = useDurableRecord({ sharedAccount:true,key: 'qgroup:rebuild:personal-songs:v1:' + viewer.scope, scope: viewer.scope, seed: blankPersonalSongsDraft,
    parse: raw => PersonalSongsDraft.parse(JSON.parse(raw)), dirty: personalSongsDirty, pending: value => !!value.pending });
  const [message, setMessage] = useOperationMessage(), [showEditor, setShowEditor] = useState(false), [showImport, setShowImport] = useState(false), [manual, setManual] = useState(false);
  const [term, setTerm] = useState(''), [searched, setSearched] = useState(''), [filter, setFilter] = useState('all'), [localSearch, setLocalSearch] = useState('');
  const [removing, setRemoving] = useState<Data['songs'][number] | null>(null);
  const hasDraft = !!(record.value.editId || record.value.song.title || record.value.song.artist || record.value.song.version);
  const hasImport = !!(record.value.import?.url || record.value.import?.preview);
  useEffect(() => {
    // In Beta a restored draft is reviewed before opening its editor. Level and
    // removal requests only need the original retry action on the list.
    if (List) {
      if (record.unavailable) return;
      const pending = record.value.pending;
      const edit = pending ? !pending.fromSearch && ['add', 'edit'].includes(pending.input.command) : hasDraft;
      setShowEditor(edit); setManual(edit);
      setShowImport(pending ? pending.input.command === 'import' : !edit && hasImport);
      return;
    }
    if (!record.loading && record.value.import) setShowImport(true);
    else if (!record.loading && personalSongsDirty(record.value) && !record.value.pending?.fromSearch) { setShowEditor(true); setManual(true); }
  }, [record.loading, record.epoch]);
  const search = useQuery({ queryKey: ['private', viewer.scope, 'personal-song-search', searched], queryFn: () => scopedHttp(viewer).requestContract('GET /api/v2/me/songs/search', { query: { term: searched } }), enabled: !!searched, staleTime: 3600000 });
  const sourceIds = [...new Set(data.songs.flatMap(song => song.sourceId ? [song.sourceId] : []))].sort();
  const artwork = useQuery({ queryKey: ['private', viewer.scope, 'personal-song-artwork', sourceIds], queryFn: () => scopedHttp(viewer).requestContract('GET /api/v2/me/songs/artwork', {}), enabled: sourceIds.length > 0, staleTime: 3600000 });
  const covers = new Map(artwork.data?.songs.map(song => [song.sourceId, song.artworkUrl]));
  for (const song of search.data?.songs ?? []) if (song.sourceId && song.artworkUrl) covers.set(song.sourceId, song.artworkUrl);
  const locked = record.locked;
  async function run(input: z.infer<typeof PersonalSongCommand>, fromSearch = false, retry = false) {
    if (!record.begin()) return;
    const pending = retry ? record.value.pending : { key: crypto.randomUUID(), input, ...(fromSearch ? { fromSearch: true } : {}) };
    if (!pending) { record.setBusy(false); return; }
    setMessage(''); let accepted = false;
    try {
      if (!retry) {
        const next = { ...record.value, pending };
        if (!await record.persist(next) || !record.active.current) return;
        record.replace(next);
      }
      const result = await authHttp(viewer).requestContract('POST /api/v2/me/songs', { body: pending.input, requestId: pending.key, requestScope: viewer.scope });
      accepted = true;
      const latest = await scopedHttp(viewer).requestContract('GET /api/v2/me/songs', {});
      if (!record.active.current) return;
      client.setQueryData(queryKey, latest);
      const clearEditor = ['add', 'edit'].includes(pending.input.command) && !pending.fromSearch;
      const next = pending.input.command === 'import' ? { ...record.value, import: undefined, pending: undefined } : clearEditor ? { ...blankPersonalSongsDraft(), import: record.value.import } : { ...record.value, pending: undefined };
      if (!await record.persist(next, false, uiText('歌單已保存，但本機記錄失敗。請重新載入頁面。'))) throw Error('storage');
      record.replace(next); setRemoving(null);
      if (clearEditor) setShowEditor(false);
      if (pending.input.command === 'import') setShowImport(false);
      setMessage(pending.input.command === 'import' ? uiText('已匯入 ') + result.added + uiText(' 首，略過重複 ') + result.duplicates + uiText(' 首。') : result.duplicate ? uiText('這首歌已在你的歌單中，會唱程度維持原設定。') : latest.revision !== result.revision ? uiText('已保存，歌單已有其他更新，請核對目前資料。') : uiText('歌單已保存。'), 'success');
    } catch (error) {
      if (!record.active.current) return;
      if (!accepted && error instanceof ApiError && error.status < 500 && error.status !== 429) {
        const next = { ...record.value, pending: undefined };
        if (await record.persist(next)) record.replace(next);
        setMessage(errorText(error), 'error');
        void client.invalidateQueries({ queryKey });
      } else reportOperationFailure(setMessage, error, accepted, uiText('重試保存'));
    } finally { if (record.active.current) record.setBusy(false); }
  }
  async function rebase() {
    if (record.value.pending || !record.begin()) return;
    try {
      const latest = await scopedHttp(viewer).requestContract('GET /api/v2/me/songs', {});
      if (!record.active.current) return;
      client.setQueryData(queryKey, latest);
      const next = { ...record.value, revision: latest.revision };
      if (await record.persist(next)) { record.replace(next); setMessage(uiText('已取得目前歌單，你的輸入仍保留，請核對後再保存。')); }
    } catch (error) { if (record.active.current && error instanceof Error) setMessage(errorText(error), 'error'); }
    finally { if (record.active.current) record.setBusy(false); }
  }
  function openEditor(song?: Data['songs'][number]) {
    if (song) {
      const { id, level, ...fields } = song;
      record.change({ ...record.value, song: fields, editId: id, level, revision: data.revision });
    }
    setShowEditor(true); setManual(!!song || (List ? hasDraft : personalSongsDirty(record.value))); setMessage('');
  }
  function openImport() {
    if (!record.value.import) record.change({ ...record.value, import: blankPlaylistImport(data.revision) });
    setShowImport(true); setMessage('');
  }
  const displayed = data.songs.filter(song => (filter === 'all' || song.level === filter) && normalized([song.title, song.artist, song.version].join(' ')).includes(normalized(localSearch)));
  const feedback = <><DraftFeedback placement="inline" form={{ ...record, message: message || record.message }}/>{record.value.pending && <><Button variant="secondary" disabled={record.busy || record.unavailable} onClick={() => void run(record.value.pending!.input, false, true)}>重試保存</Button></>}</>;
  return <>
    {List ? <List viewer={viewer} prepare={song=>{
      if(locked||hasDraft||hasImport||record.value.pending)return;
      record.change({...record.value,song,editId:'',revision:data.revision});
      setManual(true);setShowEditor(true);setMessage('');
    }} data={data} displayed={displayed} covers={covers} locked={locked}
      hasDraft={hasDraft} hasImport={hasImport} feedback={!showEditor && !showImport && !removing && feedback}
      localSearch={localSearch} setLocalSearch={setLocalSearch} filter={filter} setFilter={setFilter}
      openEditor={openEditor} openImport={openImport} remove={setRemoving}
      updateLevel={(song, level) => void run({ command: 'level', revision: data.revision, songId: song.id, level })}/> : <>
    <div className="personal-songs-toolbar"><Text tone="muted">僅本人可查看 · {data.songs.length} / {data.limit} 首</Text><div className="personal-songs-toolbar-actions"><Button variant="secondary" disabled={locked} onClick={openImport}>匯入歌單</Button><Button disabled={locked} onClick={() => openEditor()}><Plus size={16}/>新增歌曲</Button></div></div>
    {!showEditor && !showImport && feedback}
    {hasDraft && !showEditor && !record.value.pending && <Button variant="secondary" disabled={locked} onClick={() => openEditor()}>繼續編輯草稿</Button>}
    {data.songs.length > 0 && <div className="personal-songs-filters"><Field label="搜尋我的歌單"><input type="search" value={localSearch} onChange={event => setLocalSearch(event.target.value)}/></Field><Select aria-label="篩選會唱程度" value={filter} onChange={event => setFilter(event.target.value)}><option value="all">全部歌曲</option><option value="yes">會唱</option><option value="partial">會部分</option></Select></div>}
    {!data.songs.length ? <EmptyNotice>尚未加入歌曲，請搜尋歌曲或自訂輸入。</EmptyNotice> : !displayed.length ? <EmptyNotice>沒有符合篩選條件的歌曲。</EmptyNotice> : <ul className="personal-song-list">{displayed.map(song => <li key={song.id}>
      <Cover url={song.sourceId ? covers.get(song.sourceId) : null}/><div className="playlist-song-info"><h3>{song.title}</h3>{(song.artist || song.version) && <Text tone="muted">{[song.artist, song.version].filter(Boolean).join(' · ')}</Text>}</div>
      <div className="personal-song-actions"><Select aria-label={uiText('會唱程度：') + song.title} value={song.level} disabled={locked} onChange={event => void run({ command: 'level', revision: data.revision, songId: song.id, level: event.target.value as 'yes' | 'partial' })}><option value="yes">會唱</option><option value="partial">會部分</option></Select><Button size="sm" variant="ghost" disabled={locked || personalSongsDirty(record.value)} onClick={() => openEditor(song)}>修改</Button><Button size="sm" variant="ghost" disabled={locked} onClick={() => setRemoving(song)}>移除</Button></div>
    </li>)}</ul>}
    </>}
    <Dialog open={showEditor} title={record.value.editId ? '修改歌曲' : '新增歌曲'} closeLabel="關閉歌曲編輯" className="kimi yj-dialog playlist-editor-dialog personal-songs-editor" disablePointerDismissal onOpenChange={setShowEditor}>
      {showEditor && <>{feedback}
        {!manual && !record.value.editId ? <>
          <Text tone="muted">搜尋來源：iTunes 日本商店</Text>
          <form className="playlist-search-form" onSubmit={event => { event.preventDefault(); if (term.trim().length >= 2) setSearched(term.trim()); }}><Field label="歌名或歌手"><input autoFocus value={term} maxLength={100} disabled={locked} onChange={event => setTerm(event.target.value)}/></Field><Button type="submit" variant="secondary" loading={search.isFetching} disabled={locked || term.trim().length < 2}>搜尋</Button></form>
          <Field label="新增歌曲的會唱程度"><Select value={record.value.level} disabled={locked} onChange={event => record.change({ ...record.value, level: event.target.value as 'yes' | 'partial' })}><option value="yes">會唱</option><option value="partial">會部分</option></Select></Field>
          {(search.error || search.data?.available === false) && <ErrorNotice actions={<Button variant="ghost" disabled={locked} onClick={() => void search.refetch()}>重試搜尋</Button>}>搜尋暫時無法使用，可重試或自訂輸入。</ErrorNotice>}
          {search.data?.available && !search.data.songs.length && <EmptyNotice>查無歌曲。</EmptyNotice>}
          {!!search.data?.songs.length && <ul className="playlist-search-results">{search.data.songs.map(song => {
            const exists = data.songs.some(saved => [saved.title, saved.artist, saved.version].map(normalized).join('\u0000') === [song.title, song.artist, song.version].map(normalized).join('\u0000'));
            return <li key={song.sourceId}><Button variant="ghost" className="playlist-search-pick" type="button" aria-label={(exists ? uiText('已加入 ') : uiText('加入 ')) + song.title + ' · ' + song.artist} disabled={locked || exists || search.isFetching} onClick={() => { const { artworkUrl: _, ...fields } = song; void run({ command: 'add', revision: data.revision, song: fields, level: record.value.level }, true); }}><Cover url={song.artworkUrl}/><span className="playlist-search-info"><strong>{song.title}</strong><span>{song.artist}</span></span><span className="playlist-search-action">{exists ? <Check size={16}/> : <Plus size={16}/>}<span>{exists ? '已加入' : '加入'}</span></span></Button></li>;
          })}</ul>}
          <div className="playlist-search-fallback"><Button variant="ghost" disabled={locked} onClick={() => { setManual(true); record.change({ ...record.value, revision: record.value.revision ?? data.revision }); }}>找不到歌曲？自訂輸入</Button></div>
        </> : <form onSubmit={event => {
          event.preventDefault(); const parsed = PlaylistSongInput.safeParse(record.value.song);
          if (!parsed.success) { setMessage(uiText('請填寫歌名並核對欄位長度。'), 'error'); return; }
          const common = { revision: record.value.revision ?? data.revision, song: parsed.data, level: record.value.level };
          void run(record.value.editId ? { command: 'edit', songId: record.value.editId, ...common } : { command: 'add', ...common });
        }}>
          {!record.value.editId && <Button variant="ghost" disabled={locked} onClick={() => setManual(false)}>返回搜尋</Button>}
          <div className="playlist-song-fields"><Field label="歌名" required><input autoFocus value={record.value.song.title} maxLength={160} disabled={locked} onChange={event => record.change({ ...record.value, song: { ...record.value.song, title: event.target.value } })}/></Field><Field label="歌手"><input value={record.value.song.artist} maxLength={160} disabled={locked} onChange={event => record.change({ ...record.value, song: { ...record.value.song, artist: event.target.value } })}/></Field><Field label="版本／點歌編號"><input value={record.value.song.version} maxLength={100} disabled={locked} onChange={event => record.change({ ...record.value, song: { ...record.value.song, version: event.target.value } })}/></Field><Field label="會唱程度"><Select value={record.value.level} disabled={locked} onChange={event => record.change({ ...record.value, level: event.target.value as 'yes' | 'partial' })}><option value="yes">會唱</option><option value="partial">會部分</option></Select></Field></div>
          {record.value.revision !== null && record.value.revision !== data.revision && <WarningNotice announce>歌單已有其他更新；請先核對目前歌單，再保存你的輸入。</WarningNotice>}
          <div className="playlist-editor-actions"><Button variant="ghost" disabled={locked} onClick={() => { record.change({ ...blankPersonalSongsDraft(), import: record.value.import }); setShowEditor(false); }}>取消編輯</Button>{record.value.revision !== null && record.value.revision !== data.revision && <Button variant="secondary" disabled={locked} onClick={() => void rebase()}>核對目前歌單，保留輸入</Button>}<Button type="submit" loading={record.busy} disabled={locked || !record.value.song.title.trim()}>{record.value.editId ? '保存修改' : '加入歌單'}</Button></div>
        </form>}
      </>}
    </Dialog>
    <PlaylistImportDialog open={showImport} onOpenChange={setShowImport} draft={record.value.import ?? blankPlaylistImport(data.revision)}
      onChange={draft => record.change({ ...record.value, import: draft })} existing={data.songs} limit={data.limit} revision={data.revision} locked={locked} feedback={feedback}
      level={record.value.level} onLevelChange={level => record.change({ ...record.value, level })}
      parse={async url => { if (!record.begin()) throw Error(uiText('請先處理目前的歌單操作。')); try { return await authHttp(viewer).requestContract('POST /api/v2/me/songs/parse', { body: { url }, requestScope: viewer.scope }); } finally { if (record.active.current) record.setBusy(false); } }}
      submit={(songs, revision) => void run({ command: 'import', revision, songs, level: record.value.level })}/>
    <Dialog open={!!removing} title="移除歌曲" closeLabel="取消移除" className="kimi yj-dialog playlist-settings-dialog" onOpenChange={open => { if (!open) setRemoving(null); }}>{List && removing && feedback}<Text>從我的歌單移除「{removing?.title}」？</Text><div className="playlist-editor-actions"><Button variant="ghost" disabled={locked} onClick={() => setRemoving(null)}>取消</Button><Button disabled={locked || !removing} onClick={() => removing && void run({ command: 'remove', revision: data.revision, songId: removing.id })}>確認移除</Button></div></Dialog>
  </>;
}
