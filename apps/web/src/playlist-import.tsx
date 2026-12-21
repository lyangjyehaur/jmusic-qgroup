import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Text } from 'yahha-ui';
import { Dialog } from './beta-compatible-workspace';
import { z } from 'zod';
import { ApiError } from './api-errors';
import { PlaylistImportDraft, PlaylistParsePreview, PlaylistSongInput, PublicPlaylistURL } from '@qgroup/contracts';
import { Button, Checkbox, Field, Select } from './beta-compatible-controls';
import { errorText, uiText } from './language';
import { EmptyNotice, ErrorNotice, LoadingNotice, WarningNotice } from './shared';
import './playlist-import.css';

type Draft = z.infer<typeof PlaylistImportDraft>;
type Song = z.infer<typeof PlaylistSongInput>;
const matchKey = (song: Song) => JSON.stringify([song.title, song.artist, song.version].map(value => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()));
export function PlaylistImportDialog({ open, onOpenChange, draft, onChange, parse, submit, existing, limit, revision, locked, feedback, level, onLevelChange, candidate = false }: {
  open: boolean; onOpenChange: (open: boolean) => void; draft: Draft; onChange: (draft: Draft) => void;
  parse: (url: string) => Promise<z.infer<typeof PlaylistParsePreview>>; submit: (songs: Song[], revision: number) => void;
  existing: Song[]; limit: number; revision: number; locked: boolean; feedback: ReactNode;
  level?: 'yes' | 'partial'; onLevelChange?: (level: 'yes' | 'partial') => void; candidate?: boolean;
}) {
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const [diagnosticId, setDiagnosticId] = useState<string | undefined>();
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const preview = draft.preview, seen = new Set(existing.map(matchKey));
  const rows = (preview?.songs ?? []).map((song, index) => {
    const key = matchKey(song), duplicate = seen.has(key); seen.add(key);
    return { song, index, duplicate };
  });
  const picked = new Set(draft.selected), selected = rows.filter(row => !row.duplicate && picked.has(row.index));
  const remaining = Math.max(0, limit - existing.length), stale = !!preview && draft.revision !== revision;
  const disabled = locked || busy;
  async function resolve() {
    if (disabled) return;
    const input = PublicPlaylistURL.safeParse(draft.url);
    if (!input.success) { setMessage(uiText('請貼上網易雲、QQ 音樂、Spotify 或 Apple Music 的 HTTPS 公開歌單連結。')); return; }
    setBusy(true); setMessage(''); setDiagnosticId(undefined);
    try {
      const result = await parse(input.data);
      if (active.current) onChange({ url: input.data, preview: result, selected: result.songs.map((_, index) => index), revision });
    } catch (error) { if (active.current) { setMessage(error instanceof Error ? errorText(error) : uiText('無法解析歌單，請稍後重試。')); setDiagnosticId(error instanceof ApiError ? error.diagnosticId : undefined); } }
    finally { if (active.current) setBusy(false); }
  }
  return <Dialog locked={disabled} open={open} title="匯入歌單" closeLabel="關閉歌單匯入" className="kimi yj-dialog playlist-import-dialog" disablePointerDismissal onOpenChange={value => { if (!busy) onOpenChange(value); }}>
    {open && <>{feedback}
      <Text tone="muted">支援網易雲、QQ 音樂、Spotify、Apple Music 公開歌單。</Text>
      <form className="playlist-import-link" onSubmit={event => { event.preventDefault(); void resolve(); }}>
        <Field label="公開歌單連結"><input autoFocus type="text" inputMode="url" value={draft.url} maxLength={2048} disabled={disabled} onChange={event => { onChange({ ...draft, url: event.target.value, preview: null, selected: [] }); setMessage(''); setDiagnosticId(undefined); }}/></Field>
        <Button type="submit" variant="secondary" disabled={disabled || !draft.url.trim()} loading={busy}>{message ? '重新解析' : '解析歌單'}</Button>
      </form>
      {busy && <LoadingNotice>正在解析歌單，可能需要約一分鐘。</LoadingNotice>}
      {message && <ErrorNotice>{message}</ErrorNotice>}
      {message && diagnosticId && <Text tone="muted">排查碼：{diagnosticId} · 聯絡管理者時請一併提供。</Text>}
      {preview && <>
        {preview.name && <h3>{preview.name}</h3>}
        <Text tone="muted">取得 {preview.returned} / {preview.total ?? '未知'} 首{preview.skipped > 0 && <> · {preview.skipped} 首資料無法匯入</>}</Text>
        {!preview.complete && <WarningNotice announce>僅取得部分歌單；本次只會匯入下方勾選的歌曲。</WarningNotice>}
        {preview.warnings.map((warning, index) => <WarningNotice announce key={index}>{warning}</WarningNotice>)}
        {level && <Field label="匯入歌曲的會唱程度"><Select value={level} disabled={disabled} onChange={event => onLevelChange?.(event.target.value as 'yes' | 'partial')}><option value="yes">會唱</option><option value="partial">會部分</option></Select></Field>}
        <div className="playlist-import-selection"><Text>已選 {selected.length} 首 · 可新增 {remaining} 首</Text><Button variant="ghost" disabled={disabled} onClick={() => onChange({ ...draft, selected: rows.filter(row => !row.duplicate).map(row => row.index) })}>全選</Button><Button variant="ghost" disabled={disabled} onClick={() => onChange({ ...draft, selected: [] })}>清除選取</Button></div>
        {!rows.length ? <EmptyNotice>沒有可匯入的歌曲，請核對歌單是否公開。</EmptyNotice> : <ul className="playlist-import-songs">{rows.map(({ song, index, duplicate }) => <li key={index}>
          <Checkbox className="playlist-import-pick" classNames={{label:'playlist-import-label',text:'playlist-import-text'}} label={<span className="playlist-import-song-info"><strong>{song.title}</strong>{song.artist && <small>{song.artist}</small>}</span>} aria-label={uiText('匯入 ') + song.title + ' · ' + song.artist} checked={!duplicate && picked.has(index)} disabled={disabled || duplicate} onChange={event => onChange({ ...draft, selected: event.target.checked ? [...draft.selected, index] : draft.selected.filter(value => value !== index) })}/>{duplicate && <small>重複，將略過</small>}
        </li>)}</ul>}
        {selected.length > remaining && <WarningNotice>選取數量超過歌單上限，請減少勾選或先移除既有歌曲。</WarningNotice>}
        {stale && <WarningNotice announce>歌單已有更新，請核對目前歌曲及選取內容後繼續。</WarningNotice>}
        {candidate && <Text tone="muted">送出後列為候選投稿，由活動管理者採納。</Text>}
        <div className="playlist-editor-actions"><Button variant="ghost" disabled={disabled} onClick={() => { onChange({ ...draft, preview: null, selected: [], url: '' }); onOpenChange(false); }}>取消匯入</Button>{stale && <Button variant="secondary" disabled={disabled} onClick={() => onChange({ ...draft, revision })}>已核對目前歌單</Button>}<Button disabled={disabled || stale || !selected.length || selected.length > remaining} onClick={() => submit(selected.map(row => row.song), draft.revision)}>{candidate ? '確認送出投稿' : '確認匯入'}</Button></div>
      </>}
    </>}
  </Dialog>;
}
