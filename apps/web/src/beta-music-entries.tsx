import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { MusicEntryCommand } from '@qgroup/contracts';
import type { z } from 'zod';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { Link, useLocation, useParams } from './router';
import { scopedHttp } from './http';
import type { Member } from './member-access';
import { Failure, LoadingNotice } from './shared';
import { BetaPersonalPage } from './beta-personal-page';
import { BetaDialog } from './beta-dialog';
import { BetaButton, BetaInput } from './beta-ui';
import { BetaCheckbox, BetaSelect } from './beta-fields';
import { DraftFeedback } from './draft-feedback';
import { DraftLeaveConfirmation } from './draft-navigation';
import { useMusicEntryEditor, musicEntryInput } from './music-entry-editor';
import { useMusicCatalogQuery } from './music-catalog-query';
import { categoryLabel, isDomainCategory, musicEntryTypeLabel } from './music-category';
import { betaMusicEntries, betaMyMusic, betaPersonalReturn } from './beta-personal-navigation';
import { useBetaListPosition } from './beta-list-navigation';
import { useBetaReturn } from './beta-return';
import './beta-music-entries.css';

type Command = z.infer<typeof MusicEntryCommand>['command'];
const legacy = '/me/music/entries';
const entryPath = (id: string) => betaMusicEntries + '/' + encodeURIComponent(id);
function useEntriesReturn() {
  const location = useLocation(), from = betaPersonalReturn(location.state?.betaFrom, betaMusicEntries);
  return useBetaReturn(from.split(/[?#]/)[0] === betaMusicEntries ? from : betaMusicEntries);
}

export default function BetaMusicEntries({ command }: { command?: Command }) {
  const { id = '' } = useParams(), location = useLocation();
  const suffix = command === 'create' ? '/new' : command ? '/' + encodeURIComponent(id) + (command === 'update' ? '/edit' : '/delete') : '';
  return <BetaPersonalPage title="我的詞條" legacy={legacy + suffix} fallback={betaMyMusic}
    action={!command && <Link className="btn" to={betaMusicEntries + '/new'} state={{ betaFrom: location.pathname + location.search + location.hash }}><Plus className="icon"/>建立詞條</Link>}>
    {viewer => <Entries key={viewer.scope + ':' + viewer.musicEpoch} viewer={viewer} command={command} id={id}/>}
  </BetaPersonalPage>;
}

function Entries({ viewer, command, id }: { viewer: Member; command?: Command; id: string }) {
  const location = useLocation(), query = useQuery({
    queryKey: ['private', viewer.scope, 'music-entries', viewer.musicEpoch],
    queryFn: ({ signal }) => scopedHttp(viewer).requestContract('GET /api/v2/me/music/entries', { signal }),
    refetchOnMount: 'always', refetchOnWindowFocus: false,
  });
  useBetaListPosition(!command && query.isFetchedAfterMount && !query.error, viewer.scope);
  if (query.error) return <Failure error={query.error} retry={() => void query.refetch()}/>;
  if (!query.isFetchedAfterMount || !query.data) return <LoadingNotice>正在讀取我的詞條…</LoadingNotice>;
  const data = query.data;
  return <>
    <p className="beta-entry-quota">已建立：領域 {data.createdCounts.main}／{data.limits.main}，細分 {data.createdCounts.sub}／{data.limits.sub}</p>
    <section className="sheet personal-list beta-entry-list" aria-label="我的詞條列表">
      {data.entries.length ? data.entries.map(entry => <article className="personal-row" key={entry.id}>
        <div className="personal-copy">
          <Link className="beta-entry-name" to={'/beta/interests/music/' + encodeURIComponent(entry.id)} state={{ betaFrom: location.pathname + location.search + location.hash }}>{entry.name}</Link>
          <small>{musicEntryTypeLabel(entry)} · {entry.count} 人選用</small>
          {entry.aliases.length > 0 && <small>別名：{entry.aliases.join('、')}</small>}
          {entry.creatorLocked && <small>已被其他人選用，請聯絡管理員維護。</small>}
        </div>
        {!entry.creatorLocked && <div className="beta-entry-actions">
          <Link className="quiet circle" aria-label={'編輯 ' + entry.name} to={entryPath(entry.id) + '/edit'} state={{ betaFrom: location.pathname + location.search + location.hash }}><Pencil className="icon"/></Link>
          <Link className="quiet circle" aria-label={'刪除 ' + entry.name} to={entryPath(entry.id) + '/delete'} state={{ betaFrom: location.pathname + location.search + location.hash }}><Trash2 className="icon"/></Link>
        </div>}
      </article>) : <p className="personal-empty">尚未建立詞條。</p>}
    </section>
    {command && <EditorLoader key={command + ':' + id} viewer={viewer} command={command} id={id} initial={data}/>}
  </>;
}

function EditorLoader(props: Omit<Parameters<typeof useMusicEntryEditor>[0], 'catalog'>) {
  const catalog = useQuery(useMusicCatalogQuery()), close = useEntriesReturn();
  if (!catalog.data || catalog.error) return <BetaDialog title="詞條資料" closeLabel="關閉詞條" onClose={close}>
    {catalog.error ? <Failure error={catalog.error} retry={() => void catalog.refetch()}/> : <LoadingNotice>正在讀取詞庫…</LoadingNotice>}
  </BetaDialog>;
  return <EntryEditor {...props} catalog={catalog.data}/>;
}

function EntryEditor(props: Parameters<typeof useMusicEntryEditor>[0]) {
  const { command } = props, location = useLocation(), close = useEntriesReturn();
  const { form, value, entry, stale, duplicate, editable, creatorLocked, blocked, confirmed, setConfirmed, edit, refresh } = useMusicEntryEditor(props);
  const [completed, setCompleted] = useState(false);
  // Navigate only after the cleared record has rendered, so the leave guard
  // cannot mistake a successful save for an outstanding edit.
  useEffect(() => { if (completed && !form.dirty && !form.busy && !form.saving) close(); }, [completed, form.dirty, form.busy, form.saving, close]);
  const busy = form.busy || form.saving, locked = form.locked || form.saving;
  const quota = command === 'create' && form.data.createdCounts[value.kind] >= form.data.limits[value.kind];
  const title = command === 'create' ? '建立詞條' : command === 'delete' ? '刪除詞條' : '編輯詞條';
  async function save() {
    if (busy || form.readError || !form.draft.pending && (!confirmed || stale || !editable || blocked || quota || form.locked)) return;
    try { if (await form.submit(form.draft.pending ? undefined : musicEntryInput(value))) setCompleted(true); }
    catch { form.setMessage('請填寫詞條名稱、類型與分類，並重新核對。', 'error'); }
  }
  return <>
    <BetaDialog title={title} closeLabel="關閉詞條" locked={busy} onClose={close} footer={<>
      {!form.draft.pending && <BetaButton variant="quiet" disabled={locked} onClick={() => void refresh()}>核對最新詞條，保留輸入</BetaButton>}
      <BetaButton type="submit" form="beta-entry-form" disabled={busy || !!form.readError || form.loading || form.needsRestore || !form.draft.pending && (!confirmed || stale || !editable || blocked || quota)}>
        {form.busy ? '正在處理…' : form.draft.pending ? '重試詞條操作' : command === 'create' ? '建立詞條' : command === 'delete' ? '刪除詞條' : '保存詞條'}
      </BetaButton>
    </>}>
      <form id="beta-entry-form" className="beta-entry-form" noValidate onSubmit={event => { event.preventDefault(); void save(); }}>
        <DraftFeedback form={form} navigation={false} placement="inline" showProgress/>
        {form.loading ? <p role="status">正在讀取本機原稿…</p> : <>
          {!editable && <p role="alert">詞條不存在、已刪除或不再由目前成分建立。</p>}
          {command === 'create' && !form.data.profileId && <p>建立詞條會同時建立空白成分；不會自動選取詞條。</p>}
          {creatorLocked && <p role="alert">已被其他人選用，建立者不能修改或刪除；請聯絡管理員維護。</p>}
          {form.draft.pending && <p role="status">上次詞條操作結果尚未確認，請重試原操作。</p>}
          {command === 'delete' ? <>
            <strong>{entry?.name || value.name || props.id}</strong>
            <p>{creatorLocked ? '取消選取後仍保留鎖定。' : blocked ? '已有 ' + entry!.count + ' 人選用，不能刪除。' : '刪除後不能還原；如果已有人選用，系統會阻止刪除。'}</p>
          </> : <>
            <label>詞條名稱（最多 24 字）<BetaInput aria-label="詞條名稱（最多 24 字）" value={value.name} disabled={locked || !editable || creatorLocked} onChange={event => edit({ name: event.target.value })}/></label>
            <div className="beta-entry-fields">
              <div><span>詞條類型</span><BetaSelect label="詞條類型" value={value.kind} options={[['main', '領域'], ['sub', '細分']]} disabled={locked || !editable || creatorLocked} onChange={kind => edit({ kind, category: kind === 'sub' && isDomainCategory(value.category) ? '其他' : value.category })}/></div>
              {value.kind === 'sub' && <div><span>詞條分類</span><BetaSelect label="詞條分類" value={value.category}
                options={[...form.data.categories, ...(!form.data.categories.includes(value.category) ? [value.category] : [])].filter(category => !isDomainCategory(category)).map(category => [category, categoryLabel(category)] as const)}
                disabled={locked || !editable || creatorLocked} onChange={category => edit({ category })}/></div>}
            </div>
            {command === 'update' && !creatorLocked && <p>其他人選用後，建立者將不能修改或刪除；管理員仍可維護。</p>}
            {duplicate && <p role="status">已有「{duplicate.name}」，可<Link className="quiet" to={'/beta/interests/music/' + encodeURIComponent(duplicate.id)} state={{ betaFrom: location.pathname + location.search + location.hash }}>查看既有詞條</Link>。</p>}
            {quota && <p role="alert">{value.kind === 'main' ? '領域' : '細分'}已達建立上限（{form.data.limits[value.kind]} 個）。</p>}
          </>}
          {stale && <p role="alert">原稿與目前詞條或成分不符，請核對最新版本。</p>}
          {!form.draft.pending && <BetaCheckbox value={confirmed} onChange={setConfirmed} disabled={locked || !editable || blocked || quota}
            label={command === 'delete' ? '確認刪除此詞條。' : '已核對名稱、類型與分類，確認保存。'}/>}
        </>}
      </form>
    </BetaDialog>
    <DraftLeaveConfirmation form={form}/>
  </>;
}
