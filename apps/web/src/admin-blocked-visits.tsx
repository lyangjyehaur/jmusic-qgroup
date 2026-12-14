import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { AllBlockedVisitsQuery, type Viewer } from '@qgroup/contracts';
import { Button, Field, Select } from './kimi-ui';
import { AdminGate, adminReadHttp, type Access } from './admin';
import { displayError } from './language';
import { Failure, LoadingNotice, PageIntro } from './shared';

const kinds = { denied: '功能訪問被拒絕', status: '重查受限狀態', login: 'QQ 登入受限帳號', page: '開啟頁面' };
function dateBoundary(value: string, end = false) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year!, month! - 1, day! + Number(end));
  return Number.isFinite(date.getTime()) ? date.toISOString() : value;
}
export function AdminBlockedVisitsPage() {
  return <><PageIntro title="訪問紀錄" /><Link className="back" to="/admin">管理後台</Link><AdminGate>{(viewer, access) => <AdminBlockedVisits key={access.scope} viewer={viewer} access={access} />}</AdminGate></>;
}
export function AdminBlockedVisits({ viewer, access }: { viewer: Viewer; access: Access }) {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(''), [kind, setKind] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [invalid, setInvalid] = useState(false);
  const userId = params.get('userId') ?? '';
  useEffect(() => { setSearch(params.get('search') ?? ''); setKind(params.get('kind') ?? ''); setFrom(params.get('from') ?? ''); setTo(params.get('to') ?? ''); }, [params]);
  function filters(search: string, kind: string, from: string, to: string, userId: string) {
    return AllBlockedVisitsQuery.safeParse({ search, ...(userId ? { userId } : {}), ...(kind ? { kind } : {}), ...(from ? { from: dateBoundary(from) } : {}), ...(to ? { to: dateBoundary(to, true) } : {}) });
  }
  const filter = filters(params.get('search') ?? '', params.get('kind') ?? '', params.get('from') ?? '', params.get('to') ?? '', userId);
  const visits = useInfiniteQuery({ queryKey: ['private', viewer.scope, 'admin-blocked-visits', access.scope, params.toString()], initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => {
      if (!filter.success) throw displayError(filter.error, '請核對帳號、訪問類型與日期。');
      return adminReadHttp(viewer).requestContract('GET /api/v2/admin/blocked-visits', { query: { ...filter.data, ...(pageParam ? { before: pageParam } : {}) } });
    }, getNextPageParam: page => page.nextCursor ?? undefined, refetchOnWindowFocus: false });
  function apply() {
    const result = filters(search, kind, from, to, userId); setInvalid(!result.success);
    if (result.success) { const next = new URLSearchParams(); if (userId) next.set('userId', userId); if (search.trim()) next.set('search', search.trim()); if (kind) next.set('kind', kind); if (from) next.set('from', from); if (to) next.set('to', to); setParams(next); }
  }
  const rows = visits.data?.pages.flatMap(page => page.visits) ?? [];
  const time = (value: string) => new Date(value).toLocaleString();
  return <Surface className="detail auth-panel" id="blocked-visits"><Heading level={2}>訪問紀錄</Heading>
    <Text>集中顯示拉黑、未綁定與群資格受限的訪問，永久保留；同一分鐘的相同入口與 IP 合併計數。解除拉黑後仍可查詢，帳號關閉時清除。</Text>
    <form className="directory-search" onSubmit={event => { event.preventDefault(); apply(); }}>
      <Field label="搜尋帳號"><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="帳號 ID、稱呼或人工 QQ" /></Field>
      <Field label="訪問類型"><Select value={kind} onChange={event => setKind(event.target.value)}><option value="">全部</option>{Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
      <Field label="開始日期"><input type="date" value={from} onChange={event => setFrom(event.target.value)} /></Field>
      <Field label="結束日期"><input type="date" value={to} onChange={event => setTo(event.target.value)} /></Field><Button type="submit">查詢</Button>
      <Button variant="secondary" loading={visits.isFetching} onClick={() => void visits.refetch()}>重新整理紀錄</Button>
      <Button variant="secondary" onClick={() => { setInvalid(false); setParams({}); }}>查看全部紀錄</Button>
    </form>
    {userId && <Text>篩選帳號：{userId}</Text>}
    {invalid && <p role="alert">請核對帳號、訪問類型與開始／結束日期。</p>}
    {visits.isPending ? <LoadingNotice>正在讀取訪問紀錄…</LoadingNotice> : visits.error ? <Failure error={visits.error} retry={() => void visits.refetch()} /> : rows.length ?
      <div className="table-scroll" role="region" aria-label="拉黑帳號訪問紀錄，可橫向捲動" tabIndex={0}><table className="data-table"><thead><tr><th>帳號</th><th>首次／最後訪問</th><th>類型</th><th>入口</th><th>來源 IP</th><th>次數</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><td>{row.userId ? <Link to={'/admin/users/' + encodeURIComponent(row.userId)}>{row.nickname || '未設定稱呼'}</Link> : '未登入'}<br />{row.userId}<br />{!row.reason || row.reason === 'blacklist' ? (row.blocked ? '已拉黑' : '已解除拉黑') : ({login_required:'未登入',binding_required:'未綁定',left:'已退群',revoked:'已撤銷',unconfirmed:'資格待確認'} as Record<string,string>)[row.reason]}</td><td>{time(row.firstAt)}{row.lastAt !== row.firstAt && <><br />{time(row.lastAt)}</>}</td><td>{kinds[row.kind]}</td><td>{row.method} {row.path}</td><td>{row.address}</td><td>{row.count}</td></tr>)}</tbody></table></div> : <Text>沒有符合條件的訪問紀錄。此功能啟用前的訪問不會補記。</Text>}
    {visits.hasNextPage && <Button variant="secondary" loading={visits.isFetchingNextPage} onClick={() => void visits.fetchNextPage()}>較早訪問紀錄</Button>}
  </Surface>;
}
