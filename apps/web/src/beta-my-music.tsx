import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from './router';
import { useQuery } from '@tanstack/react-query';
import { Menu } from '@base-ui/react/menu';
import { ChevronDown, MoreHorizontal, Plus, Search, X } from 'lucide-react';
import type { Viewer } from '@qgroup/contracts';
import { BetaBack, BetaShell } from './beta-shell';
import { BetaButton, BetaInput } from './beta-ui';
import { BetaSelect } from './beta-fields';
import { BetaSurface } from './beta-dialog';
import { DraftFeedback } from './draft-feedback';
import { DraftLeaveConfirmation } from './draft-navigation';
import { useSession } from './shared';
import { errorText } from './language';
import { scopedHttp } from './http';
import { useMusicCatalogQuery } from './music-catalog-query';
import { useMusicSelection } from './music-selection-controller';
import { musicLevels } from './music-levels';
import { useMusicSearch } from './music-search';
import { MusicTranslation } from './music-name-display';
import { betaLoginLink } from './beta-navigation';
import { betaMe, betaMyMusic, betaMusicFields, betaMusicContact, betaMusicShare, betaMusicEntries, betaPersonalReturn } from './beta-personal-navigation';
import { useContext } from 'react';
import './beta-personal.css';
import { useBetaListPosition } from './beta-list-navigation';

type Member = Extract<Viewer, { authenticated: true }>;
function Tools({ disabled }: { disabled: boolean }) {
  const container = useContext(BetaSurface);
  const links = [['分享成分', betaMusicShare], ['成分資料', betaMusicFields], ['我的詞條', betaMusicEntries],
    ['聯絡 QQ', betaMusicContact], ['找回成分', '/me/music/recover'], ['音樂詞庫', '/music']] as const;
  return <Menu.Root><Menu.Trigger id="beta-music-tools-trigger" className="quiet circle" aria-label="更多成分功能" disabled={disabled}><MoreHorizontal className="icon"/></Menu.Trigger>
    <Menu.Portal container={container}><Menu.Positioner className="beta-positioner" sideOffset={8} align="end" collisionPadding={12}>
      <Menu.Popup className="beta-account-popup">{links.map(([label, to]) => <Menu.Item key={to} render={<Link to={to} data-return-focus="beta-music-tools-trigger" state={to.startsWith('/beta/')?{betaFrom:betaMyMusic}:undefined}/> }>{label}{!to.startsWith('/beta/')&&<small>舊版</small>}</Menu.Item>)}</Menu.Popup>
    </Menu.Positioner></Menu.Portal>
  </Menu.Root>;
}

export default function BetaMyMusic() {
  const session = useSession(), location = useLocation(), [params] = useSearchParams();
  const requested = params.get('returnTo');
  const returnTo = betaPersonalReturn(requested ?? location.state?.betaFrom);
  if (session.data?.authenticated && !session.isError) return <MusicLoader key={session.data.scope + ':' + session.data.musicEpoch}
    viewer={session.data} returnTo={returnTo === betaMyMusic ? betaMe : returnTo} returnAfterSave={requested !== null && requested === returnTo}/>;
  return <BetaShell focusPage legacy="/me/music"><div className="beta-personal">
    <BetaBack to={returnTo === betaMyMusic ? betaMe : returnTo} label={null}>返回</BetaBack><h1>我的成分</h1>
    {session.isPending ? <p role="status">正在確認帳號…</p> : session.isError ? <><p role="alert">{errorText(session.error)}</p>
      <BetaButton variant="secondary" onClick={() => void session.refetch()}>重新讀取</BetaButton></> : <>
      <p>登入後才能編輯和保存成分。</p><Link className="btn" to={betaLoginLink(location.pathname + location.search + location.hash)}>登入</Link>
      <Link className="quiet" to="/me/music/recover">找回成分（舊版）</Link>
    </>}
  </div></BetaShell>;
}

function MusicLoader({ viewer, returnTo, returnAfterSave }: { viewer: Member; returnTo: string; returnAfterSave: boolean }) {
  const profile = useQuery({ queryKey: ['private', viewer.scope, 'music', viewer.musicEpoch], refetchOnMount: 'always',
    queryFn: ({ signal }) => scopedHttp(viewer).requestContract('GET /api/v2/me/music', { signal }) });
  const catalog = useQuery(useMusicCatalogQuery());
  const error = profile.error ?? (catalog.data ? null : catalog.error);
  if (profile.isFetchedAfterMount && profile.data !== undefined && catalog.data && !error) return <MusicEditor viewer={viewer}
    initial={profile.data} entries={catalog.data.entries} returnTo={returnTo} returnAfterSave={returnAfterSave}
    catalogError={catalog.error} retryCatalog={() => void catalog.refetch()}/>;
  return <BetaShell focusPage legacy="/me/music"><div className="beta-personal">
    <BetaBack to={returnTo} label={null}>返回</BetaBack><h1>我的成分</h1>
    {error ? <><p role="alert">{errorText(error)}</p><BetaButton variant="secondary" onClick={() => { void profile.refetch(); void catalog.refetch(); }}>重新讀取</BetaButton></> : <p role="status">正在讀取成分…</p>}
  </div></BetaShell>;
}

function MusicEditor({ viewer, initial, entries, returnTo, returnAfterSave, catalogError, retryCatalog }:
  Parameters<typeof useMusicSelection>[0] & { returnTo: string; returnAfterSave: boolean; catalogError: Error | null; retryCatalog: () => void }) {
  const form = useMusicSelection({ viewer, initial, entries, workspace: 'beta' });
  useBetaListPosition(!form.record.loading, viewer.scope);
  const navigate = useNavigate(), location = useLocation(), filters = useMusicSearch(entries, location.state);
  const input = useRef<HTMLInputElement>(null), savedFocus = useRef<HTMLHeadingElement>(null);
  const [limit, setLimit] = useState(8), [showFilters, setShowFilters] = useState(false);
  useEffect(() => { setLimit(8); }, [filters.search, filters.kind, filters.category]);
  const results = filters.search.trim() ? filters.filtered.filter(entry => !form.selected.has(entry.id)) : [];
  const sourceId = /^\/beta\/interests\/music\/([^/?#]+)/.exec(returnTo)?.[1];
  const source = sourceId && entries.find(entry => encodeURIComponent(entry.id) === sourceId);
  const selected = form.draft.selections.map(selection => ({ selection, entry: entries.find(entry => entry.id === selection.entryId) }));
  const saveVisible = form.dirty || !!form.draft.requestKey || form.sending || form.needsRebase;
  const saveBar=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!saveVisible||!saveBar.current)return;
    const update=()=>document.documentElement.style.setProperty('--beta-save-notice-offset',
      Math.max(0,window.innerHeight-(saveBar.current?.getBoundingClientRect().top??window.innerHeight)+12)+'px');
    const observer=new ResizeObserver(update);observer.observe(saveBar.current);
    const wrapper=saveBar.current.parentElement;if(wrapper)observer.observe(wrapper);update();
    window.addEventListener('scroll',update,{passive:true});window.addEventListener('resize',update);
    return()=>{observer.disconnect();window.removeEventListener('scroll',update);window.removeEventListener('resize',update);document.documentElement.style.removeProperty('--beta-save-notice-offset');};
  },[saveVisible]);
  const locked = form.locked || form.record.saving;
  async function save() {
    const focus = document.activeElement;
    if (await form.save()) {
      if (returnAfterSave) {
        if (location.state?.betaFrom === returnTo) void navigate(-1);
        else void navigate(returnTo, { replace: true, preventScrollReset: true });
      }
      else requestAnimationFrame(() => {
        if (document.activeElement === focus || document.activeElement === document.body) savedFocus.current?.focus({ preventScroll: true });
      });
    }
  }
  return <BetaShell focusPage legacy="/me/music" accountDisabled={locked}><div className="beta-personal beta-my-music">
    <BetaBack to={returnTo} label={null}>返回</BetaBack>
    <div className="beta-personal-heading"><h1 ref={savedFocus} tabIndex={-1}>我的成分</h1><Tools disabled={locked}/></div>
    {source && !form.selected.has(source.id) && !filters.search &&
      <BetaButton variant="secondary" className="beta-music-result" disabled={locked}
        aria-label={'加入 ' + source.name} onClick={() => form.toggle(source, false)}>
        <span className="beta-music-term"><strong>{source.name}</strong><MusicTranslation entry={source}/></span>
        <Plus className="icon"/>加入
      </BetaButton>}
    <div className="beta-music-search"><Search className="icon" aria-hidden="true"/><BetaInput ref={input} type="search" value={filters.search}
      aria-label="搜尋音樂詞條" placeholder="搜尋音樂詞條" disabled={locked} onChange={event => filters.update('q', event.target.value)}
      onKeyDown={event => { if (event.key === 'Escape' && !event.nativeEvent.isComposing && filters.search) { event.preventDefault(); filters.update('q', ''); } }}/>
      {filters.search && <BetaButton variant="icon" aria-label="清除搜尋" disabled={locked} onClick={() => { filters.update('q', ''); input.current?.focus(); }}><X className="icon"/></BetaButton>}
    </div>
    {(filters.search || filters.kind || filters.category) && <>
      <BetaButton variant="quiet" className="beta-music-filter-toggle" aria-expanded={showFilters} disabled={locked} onClick={() => setShowFilters(!showFilters)}>篩選<ChevronDown className="icon"/></BetaButton>
      {showFilters && <div className="beta-music-filters"><BetaSelect label="詞條類型" value={filters.kind} disabled={locked}
        options={[["", '全部類型'], ['main', '領域'], ['sub', '細分']]} onChange={value => filters.update('kind', value)}/>
        {filters.kind !== 'main' && <BetaSelect label="細分類別" value={filters.category} disabled={locked}
          options={[["", '全部分類'], ...filters.categories.map(category => [category, category] as const)]} onChange={value => filters.update('category', value)}/>}</div>}
    </>}
    {catalogError && <div className="beta-music-notice"><p role="alert">詞庫更新失敗，已選喜好仍保留。</p><BetaButton variant="quiet" disabled={locked} onClick={retryCatalog}>重試詞庫</BetaButton></div>}
    {filters.search.trim() && <section className="beta-music-results" aria-label="搜尋結果">
      {results.slice(0, limit).map(entry => <BetaButton key={entry.id} variant="plain" className="beta-music-result" disabled={locked}
        aria-label={'加入 ' + entry.name} onClick={() => form.toggle(entry, false)}><span className="beta-music-term"><strong>{entry.name}</strong><MusicTranslation entry={entry}/></span>
        <small>{entry.kind === 'main' ? '領域' : '細分'}</small><Plus className="icon"/></BetaButton>)}
      {!results.length && <p>{filters.filtered.length ? '符合的詞條都已加入。' : '沒有符合的詞條。'}</p>}
      {results.length > limit && <BetaButton variant="quiet" disabled={locked} onClick={() => setLimit(limit + 8)}>更多結果</BetaButton>}
    </section>}
    <DraftFeedback form={form.record} navigation={false} placement="inline" showProgress/>
    <div className="beta-music-selections" aria-label="已選喜好">{(['main', 'sub'] as const).map(kind => {
      const chosen = selected.filter(row => kind === 'main' ? row.entry?.kind === 'main' : row.entry?.kind !== 'main');
      return chosen.length > 0 && <section className="sheet" key={kind}><h2>{kind === 'main' ? '領域' : '細分'}<small>{kind === 'main' ? form.mainCount + '/5' : form.subCount + '/15'}</small></h2>
        {chosen.map(({ selection, entry }) => <div className="beta-music-selection" data-origin={!!source && source.id===selection.entryId || undefined} key={selection.entryId}>
          <div className="beta-music-term"><strong>{entry?.name ?? '已移除的詞條'}</strong>{entry && <MusicTranslation entry={entry}/>}</div>
          <BetaSelect label={(entry?.name ?? '已移除的詞條') + '喜歡程度'} value={String(selection.level)} disabled={locked}
            icon={<span className="beta-music-degree" aria-hidden="true">{[1, 2, 3, 4].map(level => <i key={level} data-filled={level <= selection.level || undefined}/>)}</span>}
            options={musicLevels.map(level => [String(level.value), level.label] as const)} onChange={value => form.level(selection.entryId, Number(value))}/>
          <BetaButton variant="icon" disabled={locked} aria-label={'移除 ' + (entry?.name ?? '已移除的詞條')} onClick={() => form.remove(selection.entryId)}><X className="icon"/></BetaButton>
        </div>)}</section>;
    })}{!selected.length && <p>尚未選擇喜好。搜尋詞條後即可加入。</p>}</div>
    {form.message && <p className="beta-music-notice" role="status">{form.message}</p>}
    {form.needsRebase && <div className="beta-music-notice"><p>成分版本不同，你的修改仍保留。請先讀取最新版本，再保存。</p></div>}
    {form.reviewed && form.dirty && !form.needsRebase && <details className="beta-music-review"><summary>核對目前已保存的選擇</summary>
      <ul>{form.saved?.selections.map(choice => <li key={choice.entryId}>{entries.find(entry => entry.id === choice.entryId)?.name ?? '已移除的詞條'} · {musicLevels.find(level => level.value === choice.level)?.label}</li>)}</ul>
    </details>}
    {saveVisible && <div ref={saveBar} className="beta-music-save" aria-label="保存成分"><span>共 {form.selected.size}/20 項</span>
      {!form.draft.requestKey && <BetaButton variant="quiet" disabled={locked} onClick={() => form.reset()}>還原修改</BetaButton>}
      <BetaButton disabled={form.unavailable || form.sending || form.record.saving} onClick={() => void (form.needsRebase ? form.rebase() : save())}>
        {form.sending ? form.operation === 'read' ? '正在讀取…' : '正在保存…' : form.needsRebase ? '讀取最新版本' : form.draft.requestKey ? '重試保存' : returnAfterSave ? '保存並返回' : '保存成分'}
      </BetaButton>
    </div>}
    <DraftLeaveConfirmation form={form.record}/>
  </div></BetaShell>;
}
