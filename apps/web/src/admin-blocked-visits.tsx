import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { BlockedVisitsQuery, type Viewer } from '@qgroup/contracts';
import { Button, Field, Select } from './kimi-ui';
import { adminReadHttp, type Access } from './admin';
import { Failure, LoadingNotice } from './shared';

const kinds = { denied: '功能訪問被拒絕', status: '重查受限狀態', login: 'QQ 登入受限帳號', page: '開啟頁面' };
function dateBoundary(value: string, end = false) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year!, month! - 1, day! + Number(end));
  return Number.isFinite(date.getTime()) ? date.toISOString() : value;
}
export function AdminBlockedVisits({ id, viewer, access }: { id: string; viewer: Viewer; access: Access }) {
  const [kind, setKind] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [filter, setFilter] = useState<{ kind?: keyof typeof kinds; from?: string; to?: string }>({});
  const [invalid, setInvalid] = useState(false);
  const visits = useInfiniteQuery({ queryKey: ['private', viewer.scope, 'admin-blocked-visits', access.scope, id, filter], initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => adminReadHttp(viewer).requestContract('GET /api/v2/admin/users/:id/blocked-visits', { params: { id }, query: { ...filter, ...(pageParam ? { before: pageParam } : {}) } }),
    getNextPageParam: page => page.nextCursor ?? undefined, refetchOnWindowFocus: false });
  function search() {
    const result = BlockedVisitsQuery.safeParse({ ...(kind ? { kind } : {}), ...(from ? { from: dateBoundary(from) } : {}), ...(to ? { to: dateBoundary(to, true) } : {}) });
    setInvalid(!result.success);
    if (result.success) { const { before: _, ...next } = result.data; setFilter(next); }
  }
  const rows = visits.data?.pages.flatMap(page => page.visits) ?? [];
  const time = (value: string) => new Date(value).toLocaleString();
  return <Surface className="detail auth-panel" id="blocked-visits"><Heading level={2}>訪問紀錄</Heading>
    <Text>只記錄已辨識的拉黑帳號訪問。保留最近 90 天、全站最多 10000 筆；同一分鐘的相同入口與 IP 合併計數，解除拉黑後仍可查詢保留紀錄。</Text>
    <form className="directory-search" onSubmit={event => { event.preventDefault(); search(); }}>
      <Field label="訪問類型"><Select value={kind} onChange={event => setKind(event.target.value)}><option value="">全部</option>{Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
      <Field label="開始日期"><input type="date" value={from} onChange={event => setFrom(event.target.value)} /></Field>
      <Field label="結束日期"><input type="date" value={to} onChange={event => setTo(event.target.value)} /></Field><Button type="submit">查詢</Button>
      <Button variant="secondary" loading={visits.isFetching} onClick={() => void visits.refetch()}>重新整理紀錄</Button>
    </form>
    {invalid && <p role="alert">請核對開始與結束日期。</p>}
    {visits.isPending ? <LoadingNotice>正在讀取訪問紀錄…</LoadingNotice> : visits.error ? <Failure error={visits.error} retry={() => void visits.refetch()} /> : rows.length ?
      <div className="table-scroll" role="region" aria-label="拉黑帳號訪問紀錄，可橫向捲動" tabIndex={0}><table className="data-table"><thead><tr><th>首次／最後訪問</th><th>類型</th><th>入口</th><th>來源 IP</th><th>次數</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><td>{time(row.firstAt)}{row.lastAt !== row.firstAt && <><br />{time(row.lastAt)}</>}</td><td>{kinds[row.kind]}</td><td>{row.method} {row.path}</td><td>{row.address}</td><td>{row.count}</td></tr>)}</tbody></table></div> : <Text>沒有符合條件的訪問紀錄。此功能啟用前的訪問不會補記。</Text>}
    {visits.hasNextPage && <Button variant="secondary" loading={visits.isFetchingNextPage} onClick={() => void visits.fetchNextPage()}>較早訪問紀錄</Button>}
  </Surface>;
}
