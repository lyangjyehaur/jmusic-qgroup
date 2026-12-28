import './kimi/generated/activity.css';
import { ActivityLink as Link } from './activity-operation-link';
import { uiText } from './language';
import { useState } from 'react';
import { useParams } from './router';
import { useQuery } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { Button } from './kimi-ui';
import { ActivityRoomOverview, type Viewer } from '@qgroup/contracts';
import type { z } from 'zod';
import { scopedHttp } from './http';
import { Failure, EmptyNotice, LoadingNotice, WarningNotice, PageIntro, useSession } from './shared';
type Overview = z.infer<typeof ActivityRoomOverview>;
const base = (id: string) => '/activities/' + encodeURIComponent(id);
const statuses: Record<string, string> = {
  waiting: uiText("候補"),
  tentative: uiText("待確認"),
  withdrawn: uiText("已退出"),
};
function People({ people }: { people: Overview['unassigned'] }) {
  return (
    <ul>
      {people.map((p) => (
        <li key={p.id}>
          {p.name}
          {p.is_me ? ' · 我' : p.managed_guest ? ' · 我代報' : ''}
          {statuses[p.status] ? ' · ' + statuses[p.status] : ''}
        </li>
      ))}
    </ul>
  );
}
export function RoomOverviewContent({ data: d }: { data: Overview }) {
  const mine = d.rooms.find((r) => r.id === d.my_room_id);
  return (
    <>
      {d.historical && (
        <WarningNotice>
          預分歷史的姓名與本人標示依目前名單顯示；已退出者顯示「名單已變更」。結算帳單保留發布時姓名。
        </WarningNotice>
      )}
      {d.has_self && d.rooms.length > 0 && (
        <Text>
          <strong>我的包間：{mine ? mine.name : '待分配'}</strong>
          {d.self_waiting && d.kind === 'plan' ? ' · 候補預分，不代表正式名額' : ''}
        </Text>
      )}
      {!d.rooms.length ? (
        <EmptyNotice>{d.kind === 'actual' ? '這版結算沒有按包間分配。' : '尚未安排包間。'}</EmptyNotice>
      ) : (
        <div className="event-grid">
          {d.rooms.map((room) => (
            <section
              className={'room-overview-card' + (room.id === d.my_room_id ? ' room-overview-mine' : '')}
              key={room.id}
              aria-label={room.name}
            >
              <Heading level={3}>
                {room.name} · {room.people.length} 人
              </Heading>
              <Text>店家付款／收款人：{room.payer_name}</Text>
              {room.people.length ? <People people={room.people} /> : <Text>尚無人員</Text>}
            </section>
          ))}
        </div>
      )}
      {d.rooms.length > 0 && d.unassigned.length > 0 && (
        <section aria-label="未分配人員">
          <Heading level={3}>待分配 · {d.unassigned.length} 人</Heading>
          <People people={d.unassigned} />
        </section>
      )}
      {d.rooms.length > 0 && (
        <WarningNotice>
          {d.kind === 'actual'
            ? '以上是本版結算確認的實際包間。'
            : '預分安排不代表正式名額或已經付款，最終按核對後的實際包間結算。'}
        </WarningNotice>
      )}
    </>
  );
}
export function ActivityRoomOverviewSection({ eventId, viewer, compact = false }: { eventId: string; viewer: Viewer; compact?: boolean }) {
  const query = useQuery({
    queryKey: ['private', viewer.scope, 'room-overview', eventId],
    queryFn: () =>
      scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/rooms/overview', { params: { id: eventId } }),
  });
  if(compact&&!query.error&&!query.data?.rooms.length)return null;
  return (
    <Surface className="plain-section" id="rooms" role="region" aria-label="包間安排">
      <div className="roster-title">
        <Heading level={2}>{query.data?.kind === 'actual' ? '實際包間' : '預分包間'}</Heading>
        <Button variant="secondary" loading={query.isFetching} onClick={() => void query.refetch()}>
          更新包間
        </Button>
      </div>
      {query.isPending ? (
        <LoadingNotice>正在讀取包間…</LoadingNotice>
      ) : query.error ? (
        <Failure error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          <RoomOverviewContent data={query.data} />
          <div className="page-actions">
            {query.data.can_manage && <Link to={base(eventId) + '/rooms'}>分配預分包間</Link>}
            <Link to={base(eventId) + '/rooms/history'}>預分安排歷史</Link>
            {viewer.authenticated && <Link to={'/tools/room-lab?'+new URLSearchParams({eventId})}>自由分房試算</Link>}
            {query.data.kind === 'actual' && (
              <Link to={base(eventId) + '/settlement?version=' + query.data.version}>查看本版結算</Link>
            )}
          </div>
        </>
      )}
    </Surface>
  );
}
export function RoomPlanHistoryPage() {
  const { id = '' } = useParams(),
    session = useSession();
  return (
    <>
      <PageIntro title="預分安排歷史" />
      <div className="page-actions">
        <Link to={base(id) + '#rooms'}>回到活動包間</Link>
        <Link to={base(id) + '/settlement'}>結算與實際包間歷史</Link>
      </div>
      {session.error ? (
        <Failure error={session.error} retry={() => void session.refetch()} />
      ) : !session.data ? (
        <LoadingNotice>正在確認帳號…</LoadingNotice>
      ) : (
        <History key={session.data.scope + ':' + id} id={id} viewer={session.data} />
      )}
    </>
  );
}
export function useRoomHistory(id:string,viewer:Viewer) {
  const [before, setBefore] = useState<number | undefined>(),
    [selected, setSelected] = useState<number | undefined>();
  const query = useQuery({
    queryKey: ['private', viewer.scope, 'room-plan-history', id, before],
    queryFn: () =>
      scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/rooms/history', { params: { id }, query: { before: before || undefined } }),
  });
  const snapshot = useQuery({
    queryKey: ['private', viewer.scope, 'room-plan-version', id, selected],
    enabled: selected !== undefined,
    queryFn: () =>
      scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/rooms/history/:version', { params: { id, version: String(selected) } }),
  });
  return {before,setBefore,selected,setSelected,query,snapshot};
}

function History({ id, viewer }: { id: string; viewer: Viewer }) {
  const {before,setBefore,selected,setSelected,query,snapshot}=useRoomHistory(id,viewer);
  return (
    <>
      {query.isPending ? (
        <LoadingNotice>正在讀取歷史…</LoadingNotice>
      ) : query.error ? (
        <Failure error={query.error} retry={() => void query.refetch()} />
      ) : (
        <Surface className="detail">
          <Heading level={2}>{query.data.title}</Heading>
          {query.data.revisions.length ? (
            <ul>
              {query.data.revisions.map((r) => (
                <li key={r.version}>
                  <Button
                    variant="ghost"
                    aria-pressed={r.version === selected}
                    onClick={() => setSelected(r.version)}
                  >
                    預分第 {r.version} 版 · {r.room_count} 間
                  </Button>
                  <Text>{r.created_at}</Text>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNotice>尚無預分安排版本。</EmptyNotice>
          )}
          <div className="pagination">
            {before && <Button onClick={() => setBefore(undefined)}>最新版本</Button>}
            {query.data.next_before && (
              <Button onClick={() => setBefore(query.data.next_before!)}>更早的版本</Button>
            )}
          </div>
        </Surface>
      )}
      {selected !== undefined &&
        (snapshot.isPending ? (
          <LoadingNotice>正在讀取原安排…</LoadingNotice>
        ) : snapshot.error ? (
          <Failure error={snapshot.error} retry={() => void snapshot.refetch()} />
        ) : (
          <Surface className="detail" role="region" aria-label="歷史包間安排">
            <Heading level={2}>預分第 {snapshot.data.version} 版</Heading>
            <RoomOverviewContent data={snapshot.data} />
          </Surface>
        ))}
    </>
  );
}
