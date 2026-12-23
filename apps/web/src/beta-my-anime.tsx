import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MonitorPlay } from 'lucide-react';
import { Link, useLocation, useNavigate, useSearchParams } from './router';
import { BetaPersonalPage } from './beta-personal-page';
import type { Member } from './member-access';
import { BetaButton } from './beta-ui';
import { BetaCheckbox, BetaSelect } from './beta-fields';
import { DiscoveryRow, InterestList } from './beta-discovery';
import { AnimePoster } from './beta-interest-anime';
import { animeSortOptions, animeStatuses, compareAnimeEntries, myAnimeEntries, type AnimeSort } from './beta-anime-library';
import { DraftFeedback } from './draft-feedback';
import { useAnimeRecord } from './use-anime-record';
import { Failure, LoadingNotice } from './shared';
import { scopedHttp } from './http';
import './beta-my-anime.css';

function Library({ viewer }: { viewer: Member }) {
  const location = useLocation(), navigate = useNavigate(), [params, setParams] = useSearchParams();
  const [created, setCreated] = useState<string | null>(null);
  const catalog = useQuery({ queryKey: ['private', viewer.scope, 'anime-catalog'],
    queryFn: ({ signal }) => scopedHttp(viewer).requestContract('GET /api/v2/anime', { signal }), refetchOnMount: 'always' });
  const own = useQuery({ queryKey: ['private', viewer.scope, 'anime'],
    queryFn: ({ signal }) => scopedHttp(viewer).requestContract('GET /api/v2/me/anime', { signal }), refetchOnMount: 'always' });
  const { record, run } = useAnimeRecord(viewer, 'home');
  const mine = own.data;
  const requestedStatus = params.get('status'), status = animeStatuses.some(([key]) => key === requestedStatus) ? requestedStatus! : 'all';
  const entries = useMemo(() => myAnimeEntries(catalog.data?.entries ?? [], own.data?.preferences ?? [], status), [catalog.data, own.data, status]);
  const options = animeSortOptions.filter(([value]) => value !== 'viewers' || catalog.data?.entries.some(entry => entry.viewerCount !== null));
  const requestedSort = params.get('sort'), sort: AnimeSort = options.some(([value]) => value === requestedSort) ? requestedSort as AnimeSort : 'year-new';
  const order = useMemo(() => ({ value: sort, options, compare: compareAnimeEntries(sort) }), [sort, options]);
  const ready = own.isFetchedAfterMount && catalog.isFetchedAfterMount && !own.error && !catalog.error;
  const busy = record.locked || !ready;
  useEffect(() => {
    if (created && !record.dirty && !record.busy && !record.saving) {
      void navigate('/beta/interests/anime/' + encodeURIComponent(created), {
        state: { betaFrom: location.pathname + location.search + location.hash },
      });
    }
  }, [created, record.dirty, record.busy, record.saving, navigate, location]);
  async function retry() {
    const operation = record.value.pending;
    if (!operation) return;
    const result = await run(operation, true);
    if (result && operation.path === 'create') setCreated(result.id);
  }
  function filter(value: string) {
    const next = new URLSearchParams(params);
    next.delete('take');
    if (value === 'all') next.delete('status'); else next.set('status', value);
    setParams(next, { replace: true, preventScrollReset: true, state:location.state });
  }
  return <div className="beta-my-anime">
    <DraftFeedback form={record} placement="inline"/>
    {record.value.pending && !record.busy && <BetaButton variant="secondary" disabled={record.unavailable}
      onClick={() => void retry()}>重試保存</BetaButton>}
    {record.value.mode !== 'none' && <Link className="quiet" to="/me/anime">繼續編輯原稿（舊版）</Link>}
    {own.error ? <Failure error={own.error} retry={() => void own.refetch()}/> : catalog.error ? <Failure error={catalog.error} retry={() => void catalog.refetch()}/>
      : !ready || !mine ? <LoadingNotice>正在讀取我的番劇…</LoadingNotice> : <>
        <div className="beta-anime-sharing">
          <BetaCheckbox label="向登入會員顯示觀看與會唱標記，並參與番劇匹配" value={mine.shared} disabled={busy}
            onChange={shared => void run({ path: 'mine', key: crypto.randomUUID(), input: { command: 'sharing', shared, revision: mine.revision } })}/>
          <p>關閉分享仍會保留個人紀錄。</p>
        </div>
        <InterestList items={entries} label="我的番劇" heading={false} scope={viewer.scope} popularLabel="最多人看"
          placeholder="搜尋番劇或別名" order={order}
          empty={status === 'all' ? '還沒有觀看紀錄，可到探索番劇標記。' : '沒有符合此觀看狀態的紀錄。'}
          tools={<BetaSelect label="觀看狀態篩選" value={status} options={[[ 'all', '全部狀態' ], ...animeStatuses]} disabled={false} onChange={filter}/>}
          render={entry => <DiscoveryRow key={entry.id} to={'/beta/interests/anime/' + encodeURIComponent(entry.id)}
            art={<AnimePoster source={entry.posterUrl}/>} title={entry.title}
            detail={[animeStatuses.find(([key]) => key === entry.preference.status)?.[1],
              entry.preference.liking > 0 ? ['未標記喜好', '喜歡', '很喜歡', '本命'][entry.preference.liking] : '',
              entry.airDate.slice(0, 4), entry.originalTitle !== entry.title ? entry.originalTitle : ''].filter(Boolean).join(' · ')}
            aside={entry.preference.progress === null ? null : entry.preference.progress + (entry.episodes === null ? ' 集' : ' / ' + entry.episodes + ' 集')}/>}/>
        {sort === 'viewers' && <p className="discovery-sort-hint">人數僅計入已分享的正在看、看過與擱置紀錄。</p>}
      </>}
  </div>;
}

export default function BetaMyAnime() {
  const location=useLocation();
  return <BetaPersonalPage title="我的番劇" legacy="/me/anime" action={
    <Link className="quiet" to="/beta/interests/anime" state={{betaFrom:location.pathname+location.search+location.hash}}>
      <MonitorPlay className="icon"/>探索番劇
    </Link>}>{viewer => <Library viewer={viewer}/>}</BetaPersonalPage>;
}
