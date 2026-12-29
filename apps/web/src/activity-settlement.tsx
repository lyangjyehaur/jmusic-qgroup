import './kimi/generated/activity.css';
import { useActivityAction } from './activity-action-context';
import { displayLocale, errorText, uiText } from './language';
import { DraftFeedback } from './draft-feedback';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Link, useParams, useSearchParams } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { Disclosure, Checkbox, Select } from './kimi-ui';
import { Button } from './beta-compatible-button';
import { commonSplit } from './beta-settlement-split';
import { BetaButton } from './beta-ui';
import { BetaCheckbox } from './beta-fields';
import { RefreshCw } from 'lucide-react';
import { z } from 'zod';
import { SaveSettlement, SettlementBill, SettlementContext, SettlementHistory, SettlementInput, SettlementPreview, StoredSettlementSnapshot, type Viewer } from '@qgroup/contracts';
import { scopedHttp } from './http';
import { authHttp } from './auth-session';
import { Failure, EmptyNotice, LoadingNotice, WarningNotice, PageIntro, useSession } from './shared';
import { MemberAccess, type Member } from './member-access';
import { useReviewedDraft } from './reviewed-draft';
import { normalizedRoomMembers, sameDraftValue } from './draft-equality';
import { SettlementEditorValue as Editable,settlementCalculation as calculation,settlementPersonValue,settlementPersonSeed,updateSettlementPerson,includeSettlementPerson,settlementMode,type SettlementEditorInput as EditableInput } from './settlement-editor-record';
import { requireLegacyAvailable } from './legacy-local-availability';
import { Field, money, newSettlementId, PayerSelect, RoomFields, type Payer } from './settlement-controls';
import { PaymentAssetImage, preparePaymentImage } from './payment-image';
import { paymentKindLabels } from './payment-codes';
const base = (id: string) => '/activities/' + encodeURIComponent(id);
type Context = z.infer<typeof SettlementContext>;
type Invoice = z.infer<typeof StoredSettlementSnapshot>;
const modeLabels = {
    shares: uiText("共同份數"),
    equal: uiText("人數均分"),
    weights: uiText("指定比例"),
    fixed: uiText("固定金額"),
    duration: uiText("參與時長"),
  },
  kindLabels = { expense: uiText("消費"), refund: uiText("店家退款"), discount: uiText("減免") };
export function SettlementSnapshotView({ snapshot: s, eventId, compact=false, reviewing=false }: { snapshot: Invoice; eventId?: string; compact?:boolean;reviewing?:boolean }) {
  const { id: routeId = '' } = useParams();
  const id = eventId ?? routeId;
  return (
    <>
      {!compact&&<Text>
        消費淨額 {money(s.total_cents)} · {s.people.length} 人{s.collector ? ' · 收款人 ' + s.collector.name : ''}
      </Text>}
      {compact?!reviewing&&<p className="task-hint">以下為發布時的明細。</p>:<WarningNotice>
        以下金額凍結於本版發布時，後續收退款請到<Link to={base(id) + '/finance'}>收付款帳本</Link>核對。
        {s.rooms?.length ? '各包間分開核對，不能互相抵款。' : ''}
      </WarningNotice>}
      <Disclosure open={compact?undefined:true} title={<>逐人費用與付款歸屬</>}>

        {s.people.map((p) => (
          <Disclosure key={p.id}  title={<>
              {p.label} · {money(p.due_cents)} · {p.share} 份
            </>}>

            <ul>
              {p.allocations.map((a) => (
                <li key={a.item_id}>
                  {s.items.find((i) => i.id === a.item_id)?.name}：{money(a.amount_cents)}
                </li>
              ))}
            </ul>
            <Text>付款歸屬：{p.payments.map((v) => v.label + ' ' + money(v.amount_cents)).join('、')}</Text>
            <Text>
              出席：{p.attendance === 'absent' ? '缺席' : p.attendance === 'present' ? '出席' : '未確認'} · 接受約定：
              {p.accepted_conditions_version ? '第 ' + p.accepted_conditions_version + ' 版' : '尚未接受'}
            </Text>
            {p.accepted_arrangement && (
              <Disclosure   title={<>本版採用的費用約定</>}>

                <Text>{p.accepted_arrangement.fee_policy || '未填費用約定'}</Text>
                <Text>
                  {p.accepted_arrangement.location} · {p.accepted_arrangement.starts_at}
                </Text>
                {p.accepted_arrangement.description && <Text>{p.accepted_arrangement.description}</Text>}
              </Disclosure>
            )}
            {p.reason && <Text>核對原因：{p.reason}</Text>}
          </Disclosure>
        ))}
      </Disclosure>
      <Disclosure   title={<>費用項目</>}>

        {s.items.map((i) => (
          <Disclosure key={i.id}  title={<>
              {i.name} · {kindLabels[i.kind]} · {money(i.amount_cents)} · {modeLabels[i.mode]}
            </>}>

            {i.reason && <Text>分攤依據：{i.reason}</Text>}
            <ul>
              {i.breakdown.map((a) => (
                <li key={a.person_id}>
                  {s.people.find((p) => p.id === a.person_id)?.label}：{money(a.amount_cents)}
                  {a.weight !== undefined ? ' · 比例 ' + a.weight : ''}
                  {a.minutes !== undefined ? ' · ' + a.minutes + ' 分鐘' : ''}
                </li>
              ))}
            </ul>
            {i.has_receipt && <Text>本項附有消費憑證，請查看本版原圖。</Text>}
          </Disclosure>
        ))}
      </Disclosure>
      {s.room_balances?.length ? (
        s.room_balances.map((r) => (
          <Disclosure key={r.id}  title={<>
              {r.name} · {money(r.total_cents)} · 收款人 {r.payer_label ?? r.payer_name}
            </>}>

            <ul>
              {r.transfers.map((t, i) => (
                <li key={i}>
                  {t.from_name} → {t.to_name}：{money(t.amount_cents)}
                </li>
              ))}
            </ul>
          </Disclosure>
        ))
      ) : s.balances ? (
        <Disclosure   title={<>發布時待補／應退</>}>

          <ul>
            {s.balances.map((p) => (
              <li key={p.id}>
                {p.label}：應付 {money(p.due_cents)} · 已投入 {money(p.contributed_cents)} ·{' '}
                {p.balance_cents < 0 ? '應退／待償還 ' + money(-p.balance_cents) : '待補 ' + money(p.balance_cents)}
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : (
        <Disclosure   title={<>付款人應付合計</>}>

          <ul>{s.payers.map((p) => <li key={p.id}>{p.label} · {money(p.amount_cents)}</li>)}</ul>
          <WarningNotice>本版未保存收付款快照，待補與退款請到收付款帳本核對。</WarningNotice>
        </Disclosure>
      )}
      {!compact&&s.note && <Text className="preserve-lines">備註：{s.note}</Text>}
      <Disclosure   title={<>本版變更</>}>

        <ul>
          {s.changes.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
        {s.reason && <Text>原因：{s.reason}</Text>}
      </Disclosure>
      <Text>{s.rounding_rule}</Text>
    </>
  );
}
function billTime(stamp:string){
  const time=new Date(stamp);
  return Number.isNaN(time.getTime())?stamp:new Intl.DateTimeFormat(displayLocale(),{
    dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Taipei',
  }).format(time);
}

function assetLabel(detail:Invoice|null){
  // Old per-head bills lack attachment metadata. Keep the original link for them.
  if(!detail)return '查看結算原圖';
  const codes=detail.payment_codes.length>0||!!detail.qr_digest;
  const receipts=detail.items.some(item=>item.has_receipt);
  return codes&&receipts?'查看本版收款碼與消費憑證':codes?'查看收款碼':receipts?'查看消費憑證':null;
}

export function SettlementBillView({ bill, id, assetsHref, overview }: { bill: z.infer<typeof SettlementBill>; id: string; assetsHref?:string; overview?:ReactNode }) {
  const label=assetLabel(bill.detail);
  return (
    <Surface className="detail">
      <Heading level={2}>
        第 {bill.version} 版 · {bill.mode === 'detailed' ? '逐人結算' : '舊人均帳單'}
      </Heading>
      {assetsHref?<div className="beta-bill-overview">
        {overview}
        {bill.detail?.collector&&<span>收款人 · {bill.detail.collector.name}</span>}
        {!!bill.detail?.rooms?.length&&<p className="task-hint">各包間分開核對，不能互相抵款。</p>}
        {bill.detail?.note&&<p className="preserve-lines">{bill.detail.note}</p>}
        {label&&<Link className="btn" to={assetsHref}>{label}</Link>}
        <small>{bill.actor_name} · <time dateTime={bill.updated_at}>{billTime(bill.updated_at)}</time></small>
      </div>:<Text>{bill.actor_name} · {bill.updated_at}</Text>}
      {bill.detail ? assetsHref?<details className="task-details beta-bill-details">
        <summary>分攤明細 · {bill.detail.people.length} 人 · {money(bill.detail.total_cents)}</summary>
        <SettlementSnapshotView snapshot={bill.detail} eventId={id} compact/>
      </details>:<SettlementSnapshotView snapshot={bill.detail} eventId={id}/> : (
        <>
          <Text>
            總額 {bill.total_amount} 元 · {bill.headcount} 人 · 人均 {bill.per_person_amount} 元
          </Text>
          <Text>四捨五入差額：{bill.rounding_difference_cents} 分</Text>
          {bill.note && <Text>{bill.note}</Text>}
        </>
      )}
      {!assetsHref&&<Link to={base(id) + '/settlement/images?version=' + bill.version}>查看本版收款碼與消費憑證</Link>}
    </Surface>
  );
}
export function ActivitySettlementPage() {
  const { id = '' } = useParams(),
    session = useSession();
  return (
    <>
      <PageIntro title="逐人結算" />
      <div className="page-actions">
        <Link to={base(id)}>回到活動</Link>
        <Link to={base(id) + '/finance'}>收付款帳本</Link>
        <Link to={base(id) + '/settlement/images'}>結算原圖</Link>
      </div>
      {session.error ? (
        <Failure error={session.error} retry={() => void session.refetch()} />
      ) : session.data ? (
        <SettlementLoader key={session.data.scope + ':' + id} id={id} viewer={session.data} />
      ) : (
        <LoadingNotice>正在確認帳號…</LoadingNotice>
      )}
    </>
  );
}
function SettlementLoader({ id, viewer }: { id: string; viewer: Viewer }) {
  const embedded=useActivityAction();
  const query = useQuery({
      queryKey: ['private', viewer.scope, 'settlement', id],
      queryFn: () => scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/settlement', { params: { id } }),
    }),
    history = useQuery({
      queryKey: ['private', viewer.scope, 'settlement-history', id],
      queryFn: () => scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/settlement/history', { params: { id } }),
    }),
    [search, setSearch] = useSearchParams(),
    [extra, setExtra] = useState<z.infer<typeof SettlementHistory>['revisions']>([]),
    [next, setNext] = useState<number | null | undefined>(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    version = Number(search.get('version')),
    selected = useQuery({
      queryKey: ['private', viewer.scope, 'settlement-version', id, version],
      queryFn: () => scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/settlement/history/:version', { params: { id, version: String(version) } }),
      enabled: !!search.get('version') && Number.isSafeInteger(version) && version > 0,
    });
  async function more() {
    const cursor = next === undefined ? history.data?.next_before : next;
    if (!cursor || busy) return;
    setBusy(true);
    try {
      const page = await scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/settlement/history', { params: { id }, query: { before: cursor } });
      setExtra([...extra, ...page.revisions]);
      setNext(page.next_before);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? errorText(e) : uiText("讀取失敗"));
    } finally {
      setBusy(false);
    }
  }
  if (query.isPending) return <LoadingNotice>正在讀取結算…</LoadingNotice>;
  if (query.error) return <Failure error={query.error} retry={() => void query.refetch()} />;
  const bill = search.get('version') ? selected.data : query.data.bill;
  return (
    <>
      {!embedded&&<Heading level={2}>{query.data.title}</Heading>}
      {query.data.can_manage && (
        <div className="page-actions">
          <Link to={base(id) + '/settlement/edit'}>核對並發布逐人結算</Link>
          <Link to={base(id) + '/rooms'}>預分包間</Link>
        </div>
      )}
      {search.get('version') && (!Number.isSafeInteger(version) || version <= 0) ? (
        <Text role="alert">版本格式不正確，請重新選擇。</Text>
      ) : selected.error ? (
        <Failure error={selected.error} retry={() => void selected.refetch()} />
      ) : bill ? (
        <SettlementBillView bill={bill} id={id} />
      ) : (
        selected.isFetching ? <LoadingNotice>正在讀取版本…</LoadingNotice> : <EmptyNotice>尚未發布結算。</EmptyNotice>
      )}
      {history.error ? (
        <Failure error={history.error} retry={() => void history.refetch()} />
      ) : (
        history.data &&
        history.data.revisions.length > 0 && (
          <Surface className="detail">
            <Heading level={2}>結算歷史</Heading>
            <div className="page-actions">
              <Button variant="secondary" onClick={() => setSearch({})}>
                最新版本
              </Button>
              {[...history.data.revisions, ...extra].map((row) => (
                <Button
                  key={row.version}
                  variant="secondary"
                  aria-pressed={bill?.version === row.version}
                  onClick={() => setSearch({ version: String(row.version) })}
                >
                  第 {row.version} 版 · {row.total_amount} 元
                </Button>
              ))}
            </div>
            {(next === undefined ? history.data.next_before : next) && (
              <Button loading={busy} onClick={() => void more()}>
                載入較早版本
              </Button>
            )}
            {error && <Text role="alert">{error}</Text>}
          </Surface>
        )
      )}
    </>
  );
}
function blank(ctx: Context): EditableInput {
  const prior = ctx.bill?.detail,
    version = ctx.bill?.version ?? 0,
    rooms = prior?.input.rooms ?? ctx.rooms;
  return {
    revision: ctx.revision,
    base_version: version,
    reviewed_roster: false,
    convert_legacy: false,
    people: ctx.people
      .filter((p) => p.status === 'confirmed' || prior?.people.some((q) => q.id === p.id))
      .map(
        (p) =>
          prior?.input.people.find((q) => q.id === p.id) ?? {
            id: p.id,
            share: '1',
            reason: '',
            payment_mode: 'shares',
            payments: [{ payer_id: p.payer_id, share: '1' }],
          },
      ),
    items: prior?.input.items.map((i) => ({
      id: i.id,
      name: i.name,
      kind: i.kind,
      amount: i.amount,
      scope: i.scope,
      mode: i.mode,
      reason: i.reason,
      allocations: i.allocations,
      receipt: i.receipt_digest ? { version, item_id: i.id } : null,
    })) ?? [
      {
        id: newSettlementId(),
        name: '消費',
        amount: '',
        kind: 'expense',
        scope: 'common',
        mode: 'shares',
        reason: '',
        allocations: [],
        receipt: null,
      },
    ],
    custom_payers: prior?.input.custom_payers ?? [],
    ...(rooms.length
      ? {
          rooms: rooms.map((r) => ({
            id: r.id,
            name: r.name,
            payer_id: r.payer_id,
            person_ids: r.person_ids,
            amount: 'amount' in r ? String(r.amount) : '',
            merchant_mode: ctx.room_record_ids.includes(r.id) ? 'recorded' : 'unpaid',
          })),
        }
      : {}),
    merchant_payment: rooms.length
      ? undefined
      : {
          mode: ctx.has_merchant_records ? 'recorded' : 'unpaid',
          method: 'other',
          merchant: '',
          note: '',
          reason: '',
          occurred_at: new Date().toISOString().slice(0, 19) + '+00:00',
        },
    room_payment_details: {
      method: 'other',
      note: '',
      reason: '',
      occurred_at: new Date().toISOString().slice(0, 19) + '+00:00',
    },
    note: prior?.note ?? '',
    reason: '',
    payment_codes:
      ctx.bill?.publisher_key === ctx.collector.id
        ? (prior?.payment_codes ?? []).map((c) => ({ kind: c.kind, version }))
        : [],
    group_notice: false,
  };
}
export function ActivitySettlementEditor() {
  const { id = '' } = useParams();
  return (
    <>
      <PageIntro title="核對逐人結算" />
      <div className="page-actions">
        <Link to={base(id) + '/settlement'}>查看已發布結算</Link>
        <Link to={base(id) + '/rooms'}>預分包間</Link>
        <Link to={base(id) + '/finance'}>收付款帳本</Link>
      </div>
      <MemberAccess>{(viewer) => <ContextLoader key={viewer.scope + ':' + id} id={id} viewer={viewer} />}</MemberAccess>
    </>
  );
}
export type SettlementEditorHost = {onCloseDraft?:()=>void;onComplete?:()=>void;onLoading?:(busy:boolean)=>void;closeHandler?:RefObject<(()=>Promise<boolean|undefined>)|null>};
export function ActivitySettlementEditorContent({ id, viewer, ...host }: { id:string;viewer:Member } & SettlementEditorHost) {
  const query = useQuery({
    queryKey: ['private', viewer.scope, 'settlement-context', id],
    queryFn: () => scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/settlement/context', { params: { id } }),
    refetchOnWindowFocus: false,
  });
  useLayoutEffect(()=>{if(query.isPending)host.onLoading?.(true);else if(query.error)host.onLoading?.(false);},[host.onLoading,query.isPending,query.error]);
  return query.isPending ? (
    <LoadingNotice>正在讀取核對名冊…</LoadingNotice>
  ) : query.error ? (
    <Failure error={query.error} retry={() => void query.refetch()} />
  ) : (
    <Editor initial={query.data} viewer={viewer} {...host}/>
  );
}
const ContextLoader=ActivitySettlementEditorContent;
function SettlementGroup({beta,title,children,attention=false}:{beta:boolean;title:string;children:ReactNode;attention?:boolean}){
  const group=useRef<HTMLDetailsElement>(null);
  useLayoutEffect(()=>{if(attention&&group.current)group.current.open=true;},[attention]);
  if(!beta)return <>{children}</>;
  return <details ref={group} className="beta-split-group">
    <summary>{title}</summary><div className="beta-split-fields">{children}</div>
  </details>;
}

function Editor({ initial, viewer, onComplete, onLoading, closeHandler, onCloseDraft }: { initial: Context; viewer: Member } & SettlementEditorHost) {
  const beta=!!onCloseDraft;
  const review=useRef<HTMLDivElement>(null),summary=useRef<HTMLElement>(null),editor=useRef<HTMLHeadingElement>(null);
  const comparable=(value:EditableInput)=>({...value,
    people:[...value.people].sort((a,b)=>a.id.localeCompare(b.id)),
    retained_people:[...(value.retained_people??[])].filter(person=>{const source=initial.people.find(row=>row.id===person.id);return !source||!sameDraftValue(person,settlementPersonSeed(source));}).sort((a,b)=>a.id.localeCompare(b.id)),
    rooms:normalizedRoomMembers(value.rooms),retained_rooms:normalizedRoomMembers(value.retained_rooms),
  });
  const endpoint = base(initial.id) + '/settlement',
    client = useQueryClient(),
    form = useReviewedDraft({
      retryLabel: uiText('重試發布結算'),
      key: 'qgroup:rebuild:activity-draft:settlement:v1:' + viewer.scope + ':' + initial.id,
      viewer,
      initial,
      blank,
      valueSchema: Editable,
      sameValue: (value,baseline) => sameDraftValue(comparable(value),comparable(baseline)),
      saveSchema: SaveSettlement,
      send: (input, requestId) => authHttp(viewer).requestContract('POST /api/v2/activities/:id/settlement', { params: { id: initial.id }, body: input, requestId, requestScope: viewer.scope }),
      beforeSubmit:()=>requireLegacyAvailable(viewer.scope,endpoint+'/edit'),
      preserveBeforeSubmit:true,
      latest: () => scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/settlement/context', { params: { id: initial.id } }),
      fromPending: ({ preview_token, confirm, ...value }):EditableInput => {
        void preview_token;
        void confirm;
        return value;
      },
      matches: (value, input) => {
        const parsed = SettlementInput.safeParse(calculation(value));
        const { preview_token, confirm, ...rest } = input;
        void preview_token;
        void confirm;
        return parsed.success && JSON.stringify(parsed.data) === JSON.stringify(rest);
      },
      after: (fresh) => {
        client.setQueryData(['private', viewer.scope, 'settlement-context', initial.id], fresh);
        for (const name of [
          'settlement',
          'settlement-history',
          'settlement-asset-versions',
          'room-overview',
          'room-plan',
          'finance',
          'activity-history',
          'inbox-todos',
          'notification-count',
        ])
          void client.invalidateQueries({ queryKey: ['private', viewer.scope, name] });
        onComplete?.();
      },
    }),
    value = form.draft.value,
    ctx = form.data;
  useLayoutEffect(()=>{onLoading?.(form.loading||form.busy);},[onLoading,form.loading,form.busy]);
  useLayoutEffect(()=>{if(!closeHandler)return;closeHandler.current=form.canLeave;return()=>{closeHandler.current=null;};},[closeHandler,form.canLeave]);
  const [preview, setPreview] = useState<z.infer<typeof SettlementPreview> | null>(null),
    [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    setPreview(null);
    setConfirmed(false);
  }, [form.epoch]);
  const edit = (patch: Partial<EditableInput>) => {
      const changedRoster=beta&&(patch.people||patch.rooms||patch.custom_payers);
      form.edit({ ...value, ...patch, ...(changedRoster?{reviewed_roster:false}:{}) });
      setPreview(null);
      setConfirmed(false);
    },
    payers: Payer[] = [
      ...ctx.payers.filter((p) => !value.custom_payers.some((c) => c.id === p.id)),
      ...value.custom_payers.map((p, i) => ({ ...p, label: p.name || uiText('額外付款人 ') + (i + 1) })),
    ],
    stale = value.revision !== ctx.revision || value.base_version !== (ctx.bill?.version ?? 0)||!!value.legacySource?.reviewRequired,
    allowed = ['ended', 'cancelled'].includes(ctx.lifecycle),
    included = ctx.people.filter((p) => value.people.some((v) => v.id === p.id));
  const first=value.items[0];
  const simple=beta&&value.rooms===undefined&&value.items.length===1&&first?.kind==='expense'&&
    first.scope==='common'&&first.mode==='shares'&&!first.reason&&first.name==='消費';
  const split=beta&&!value.rooms&&!stale&&included.length===value.people.length?
    commonSplit(included.map(p=>settlementPersonValue(value,p)),value.items):null;
  const needsReason=(p:Context['people'][number])=>{
    const row=value.people.find(v=>v.id===p.id);
    return !!row&&!row.reason.trim()&&(Number(row.share)!==1||p.status!=='confirmed'||p.attendance==='absent'||
      p.withdrawal_requested||p.confirmation_state!=='accepted'||
      !!row.payments&&(row.payments.length!==1||row.payments[0]?.payer_id!==p.payer_id));
  };
  const unresolved=beta?included.filter(needsReason):[];
  const charges=<ItemFields value={value} people={included} change={(items)=>edit({items})} image={image} amountAbove={!!simple}/>;
  useLayoutEffect(()=>{
    if(beta&&preview&&!form.draft.pending){
      summary.current?.focus({preventScroll:true});
      summary.current?.scrollIntoView({block:'start'});
    }
  },[beta,preview,form.draft.pending]);
  const publicationNotice=<WarningNotice>結算分攤與實際付款分別核對；發布不會自動轉帳。結算名單、付款歸屬及附圖會對有權查看活動的人公開。</WarningNotice>;
  function revise(){
    setPreview(null);setConfirmed(false);
    requestAnimationFrame(()=>{editor.current?.focus({preventScroll:true});editor.current?.scrollIntoView({block:'start'});});
  }
  function refresh(){
    void form.refresh((old,fresh)=>({
      ...old,revision:fresh.revision,base_version:fresh.bill?.version??0,reviewed_roster:false,
      ...(old.legacySource?{legacySource:{...old.legacySource,reviewRequired:false}}:{}),
    }));
  }
  async function check() {
    if (form.locked || stale || !allowed) return;
    if(unresolved.length){
      const row=editor.current?.closest('.activity-editor')?.querySelector('.settlement-person')?.closest('details');
      if(row){row.open=true;row.querySelector('summary')?.focus();row.scrollIntoView({block:'center'});}
      form.setMessage(uiText('請先補上核對原因：')+unresolved.map(p=>p.label).join('、'),'error');
      return;
    }
    if(beta&&!value.reviewed_roster){
      review.current?.querySelector<HTMLElement>('[role=checkbox]')?.focus({preventScroll:true});
      review.current?.scrollIntoView({block:'center'});
      form.setMessage(uiText('請先核對名單、出席與付款歸屬。'));
      return;
    }
    if (value.rooms !== undefined && !value.rooms.length) {
      form.setMessage(uiText("請新增實際包間，或改用費用項目結算。"));
      return;
    }
    const parsed = SettlementInput.safeParse(calculation(value));
    if (!parsed.success) {
      form.setMessage(uiText("請核對名單、金額、付款人及分攤依據；金額最多七位整數、兩位小數。"));
      return;
    }
    form.setBusy(true);
    setPreview(null);
    setConfirmed(false);
    try {
      const p = await authHttp(viewer).requestContract('POST /api/v2/activities/:id/settlement/preview', { params: { id: initial.id }, body: parsed.data });
      if (form.active.current) {
        setPreview(p);
        form.setMessage('');
      }
    } catch (e) {
      if (form.active.current) form.setMessage(e instanceof Error ? errorText(e) : uiText("預覽失敗"), 'error');
    } finally {
      if (form.active.current) form.setBusy(false);
    }
  }
  async function image(file: File, apply: (value: string) => void) {
    if (form.locked) return;
    form.setBusy(true);
    try {
      const result = await preparePaymentImage(file);
      if (form.active.current) apply(result);
    } catch (e) {
      if (form.active.current) form.setMessage(e instanceof Error ? errorText(e) : uiText("圖片讀取失敗"), 'error');
    } finally {
      if (form.active.current) form.setBusy(false);
    }
  }
  function person(id: string, patch: Partial<EditableInput['people'][number]>) {
    const source=ctx.people.find(p=>p.id===id);if(source)edit(updateSettlementPerson(value,source,patch));
  }
  return (
    <Surface className="detail activity-editor">
      {beta?<div className="row beta-settlement-title">
        <h3 ref={editor} tabIndex={-1}>{ctx.title}</h3>
        {!preview&&!stale&&!form.draft.pending&&<BetaButton variant="icon" aria-label="核對最新名冊與帳本，保留輸入" title="核對最新名冊與帳本，保留輸入" disabled={form.locked} onClick={refresh}><RefreshCw className="icon"/></BetaButton>}
      </div>:<Heading level={2}>{ctx.title}</Heading>}
      {beta&&<DraftFeedback placement="inline" form={form}/>}
      {value.legacySource&&<WarningNotice announce>已帶入舊結算原稿；原名冊版本 {value.legacySource.baseRevision??'未記錄'}、原結算版本 {value.legacySource.baseVersion??'未記錄'}。{value.legacySource.reviewRequired?'請先核對最新名冊與帳本，原輸入保留。':''}{value.legacySource.notes.map((note,i)=><Text key={i}>{note.field}：{note.original||'未填'}。{note.message}</Text>)}</WarningNotice>}
      {!allowed && <WarningNotice>實際結束或取消活動後才能發布結算；目前可保留核對原稿。</WarningNotice>}
      {(!beta||(form.draft.pending&&!preview))&&publicationNotice}
      <form className="form-layout"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (form.draft.pending) void form.submit();
          else if (preview && confirmed && !stale && allowed)
            void form.submit(
              SaveSettlement.parse({ ...calculation(value), preview_token: preview.preview_token, confirm: true }),
            );
        }}
      >
        <fieldset className="form-fields" hidden={beta&&!!preview} disabled={form.locked}>
          <legend className={beta?'sr-only':undefined}>逐人核對</legend>
          {beta&&value.rooms===undefined&&<>
            {simple&&<label className="beta-charge-total">消費總額
              <span>¥<input aria-label="費用金額" inputMode="decimal" placeholder="0.00" value={first.amount}
                onChange={e=>edit({items:[{...first,amount:e.target.value}]})}/></span>
            </label>}
            {split&&<div className="beta-split-estimate" aria-live="polite">
              <span>{included.length} 人 · {simple?'預計每人':'合計 '+money(split.total)+' · 每人'}</span>
              <strong>{money(split.min)}{split.min!==split.max&&' – '+money(split.max)}</strong>
            </div>}
            <SettlementGroup beta attention={!simple} title={(simple?'調整費用、分攤與憑證':'費用與分攤 · '+value.items.length+' 項')+(value.items.some(i=>i.receipt)?' · 已附圖':'')}>{charges}</SettlementGroup>
          </>}
          <SettlementGroup beta={beta} title={'名單與付款歸屬 · '+included.length+' 人'+(unresolved.length?' · '+unresolved.length+' 人需核對':'')} attention={!!unresolved.length}>


          {ctx.people.map((p) => {
            const selected=value.people.some(v=>v.id===p.id),current = settlementPersonValue(value,p);
            return (
              <Disclosure key={p.id} className="settlement-person"  title={<>
                  {p.label}{beta&&selected&&split?' · '+money(split.byId.get(p.id)!):''} ·{' '}
                  {p.status === 'confirmed'
                    ? '正式'
                    : p.status === 'withdrawn'
                      ? '已退出'
                      : p.status === 'waiting'
                        ? '候補'
                        : '待定'}
                  {p.attendance === 'absent' ? ' · 缺席' : ''}
                  {p.withdrawal_requested ? ' · 申請退出' : ''}
                  {p.confirmation_state !== 'accepted' ? ' · 約定待核對' : ''}
                  {beta&&selected&&current.share!=='1'&&' · '+current.share+' 份'}
                  {beta&&needsReason(p)&&<span className="beta-reason-needed"> · 補原因</span>}
                </>}>

                <Checkbox className="consent" checked={selected} disabled={p.status === 'confirmed'&&selected} onChange={(e) =>
                      edit(includeSettlementPerson(value,p,e.target.checked))
                    } label={<>

                  <span>列入本版結算</span>
                </>} />
                <Text>
                  管理人 {p.manager_name} · 原付款人 {ctx.payers.find((v) => v.id === p.payer_id)?.label} · 接受約定{' '}
                  {p.accepted_conditions_version ?? '尚未接受'}
                </Text>
                {p.accepted_arrangement && (
                  <Disclosure   title={<>已接受的費用約定</>}>

                    <Text>{p.accepted_arrangement.fee_policy || '未填費用約定'}</Text>
                    <Text>
                      {p.accepted_arrangement.starts_at} · {p.accepted_arrangement.location}
                    </Text>
                  </Disclosure>
                )}
                {!selected&&<WarningNotice>未列入本版；以下份數與付款設定只保留於原稿，勾選後才採用。</WarningNotice>}
                {current && (
                  <>
                    {beta&&selected&&<div className="task-actions" role="group" aria-label={p.label+' 的共同份數'}>
                      {([['1','一份'],['0.5','半份'],['0','免 A']] as const).map(([share,label])=>
                        <BetaButton key={share} variant="plain" aria-pressed={current.share===share}
                          onClick={()=>person(p.id,{share})}>{label}</BetaButton>)}
                    </div>}
                    <Field label="共同份數（0 表示免 A）">
                      <input
                        inputMode="decimal"
                        value={current.share}
                        onChange={(e) => person(p.id, { share: e.target.value })}
                      />
                    </Field>
                    <Field className="form-span-full" label="核對原因">
                      <textarea
                        rows={2}
                        value={current.reason}
                        onChange={(e) => person(p.id, { reason: e.target.value })}
                      />
                    </Field>
                    <Field label="付款歸屬分配方式">
                      <Select value={current.payment_mode} onChange={(e) => person(p.id, { payment_mode: e.target.value as 'shares' | 'fixed' })}>
                        <option value="shares">依比例分配</option>
                        <option value="fixed">固定付款金額</option>
                      </Select>
                    </Field>
                    {(current.payments ?? []).map((payment, index) => (
                      <fieldset className="form-card form-fields form-fields-paired" key={index}>
                        <legend>付款歸屬 {index + 1}</legend>
                        <PayerSelect
                          label="付款人"
                          value={payment.payer_id}
                          payers={payers}
                          change={(payer_id) =>
                            person(p.id, {
                              payments: current.payments!.map((v, i) => (i === index ? { ...v, payer_id } : v)),
                            })
                          }
                        />
                        <Field label={current.payment_mode === 'fixed' ? '付款金額' : '付款比例'}>
                          <input
                            inputMode="decimal"
                            value={(current.payment_mode === 'fixed' ? payment.amount : payment.share) ?? ''}
                            onChange={(e) =>
                              person(p.id, {
                                payments: current.payments!.map((v, i) =>
                                  i === index
                                    ? { ...v, [current.payment_mode === 'fixed' ? 'amount' : 'share']: e.target.value }
                                    : v,
                                ),
                              })
                            }
                          />
                        </Field>
                        <Button
                          variant="ghost"
                          disabled={current.payments!.length <= 1}
                          onClick={() => person(p.id, { payments: current.payments!.filter((_, i) => i !== index) })}
                        >
                          移除付款歸屬 {index + 1}
                        </Button>
                      </fieldset>
                    ))}
                    <Button
                      variant="secondary"
                      disabled={(current.payments?.length ?? 0) >= 20}
                      onClick={() =>
                        person(p.id, { payments: [...(current.payments ?? []), { payer_id: '', share: '1' }] })
                      }
                    >
                      新增付款歸屬
                    </Button>
                  </>
                )}
              </Disclosure>
            );
          })}
          {value.people.some((p) => !ctx.people.some((q) => q.id === p.id)) && (
            <WarningNotice announce actions={<><Button
                onClick={() => edit({ people: value.people.filter((p) => ctx.people.some((q) => q.id === p.id)) })}
              >
                移除已失效名單
              </Button></>}>
              原稿含已不在目前名冊的人員，請核對後移除。

            </WarningNotice>
          )}
          <Disclosure   title={<>額外付款人 · {value.custom_payers.length}</>}>

            {value.custom_payers.map((p, index) => (
              <div className="form-inline-remove" key={p.id}>
                <Field label={uiText('額外付款人 ') + (index + 1) + ' 稱呼'}>
                  <input
                    value={p.name}
                    onChange={(e) =>
                      edit({
                        custom_payers: value.custom_payers.map((v) =>
                          v.id === p.id ? { ...v, name: e.target.value } : v,
                        ),
                      })
                    }
                  />
                </Field>
                <Button
                  variant="ghost"
                  onClick={() => edit({ custom_payers: value.custom_payers.filter((v) => v.id !== p.id) })}
                >
                  移除額外付款人 {index + 1}
                </Button>
              </div>
            ))}
            <Button
              variant="secondary"
              disabled={value.custom_payers.length >= 50}
              onClick={() =>
                edit({ custom_payers: [...value.custom_payers, { id: 'custom:' + newSettlementId(), name: '' }] })
              }
            >
              新增額外付款人
            </Button>
          </Disclosure>
          </SettlementGroup>
          <SettlementGroup beta={beta} title={value.rooms?'依實際包間結算':'包間、店家款項與收款碼'+(value.payment_codes.length?' · '+value.payment_codes.length+' 張':'')} attention={!!value.rooms||value.merchant_payment?.mode==='paid'||value.merchant_payment?.mode===''}>
          <Field label="結算方式">
            <Select disabled={!ctx.is_owner} value={value.rooms !== undefined ? 'rooms' : 'items'} onChange={(e) =>
                edit(
                  settlementMode(value,e.target.value==='rooms',{mode:ctx.has_merchant_records?'recorded':'unpaid',method:'other',merchant:'',note:'',reason:''})
                )
              }>
              <option value="items">依費用項目</option>
              <option value="rooms">依實際包間</option>
            </Select>
          </Field>
          {value.rooms !== undefined ? (
            <>
              <WarningNotice>每位結算人員都須分配一個實際包間，包含免 A 者。預分包間不代表已付款。</WarningNotice>
              <RoomFields
                rooms={value.rooms}
                people={included}
                payers={payers}
                actual
                arrange={ctx.is_owner}
                change={(rooms) => edit({ rooms })}
                create={() => ({
                  id: newSettlementId(),
                  name: '',
                  payer_id: '',
                  person_ids: [],
                  amount: '',
                  merchant_mode: 'unpaid',
                })}
              />
              {value.rooms.some((r) => r.merchant_mode === 'paid') && (
                <MerchantDetails
                  payment={value.room_payment_details ?? { method: 'other', note: '', reason: '' }}
                  change={(room_payment_details) => edit({ room_payment_details })}
                />
              )}
            </>
          ) : (
            <>
              {!beta&&charges}
              {!beta&&<Heading level={3}>店家款項</Heading>}
              <Field label="店家款項狀態">
                <Select value={value.merchant_payment?.mode ?? 'unpaid'} onChange={(e) =>
                    edit({
                      merchant_payment: {
                        method: 'other',
                        merchant: '',
                        note: '',
                        reason: '',
                        ...value.merchant_payment,
                        mode: e.target.value as 'paid' | 'unpaid' | 'recorded',
                      },
                    })
                  }>
                  {value.merchant_payment?.mode===''&&<option value="">請核對款項狀態</option>}
                  <option value="unpaid">尚未付款</option>
                  <option value="paid">已付款，這次登記</option>
                  <option value="recorded">已登記到帳本</option>
                </Select>
              </Field>
              {value.merchant_payment?.mode === 'paid' && (
                <>
                  <Field label="實際付款金額">
                    <input
                      inputMode="decimal"
                      value={value.merchant_payment.amount ?? ''}
                      onChange={(e) =>
                        edit({ merchant_payment: { ...value.merchant_payment!, amount: e.target.value } })
                      }
                    />
                  </Field>
                  <PayerSelect
                    label="實際付款人"
                    value={value.merchant_payment.payer_id ?? ''}
                    payers={payers}
                    change={(payer_id) => edit({ merchant_payment: { ...value.merchant_payment!, payer_id } })}
                  />
                  <Field label="店家">
                    <input
                      value={value.merchant_payment.merchant}
                      onChange={(e) =>
                        edit({ merchant_payment: { ...value.merchant_payment!, merchant: e.target.value } })
                      }
                    />
                  </Field>
                  <MerchantDetails
                    payment={value.merchant_payment}
                    change={(payment) => edit({ merchant_payment: { ...value.merchant_payment!, ...payment } })}
                  />
                </>
              )}
              <PaymentCodes
                viewer={viewer}
                value={value}
                change={(payment_codes) => edit({ payment_codes })}
                image={image}
              />
            </>
          )}
          </SettlementGroup>
          <SettlementGroup beta={beta} title={'備註與群通知'+(value.group_notice?' · 已啟用':'')} attention={!!ctx.bill||!!value.note||!!value.reason||value.group_notice}>
          <Field className="form-span-full" label="結算備註（最多 1000 字）">
            <textarea value={value.note} rows={3} onChange={(e) => edit({ note: e.target.value })} />
          </Field>
          <Field className="form-span-full" label="發布／修改原因（最多 300 字）">
            <textarea value={value.reason} rows={2} onChange={(e) => edit({ reason: e.target.value })} />
          </Field>
          {ctx.bill?.mode === 'legacy' && (
            <Checkbox className="consent" checked={value.convert_legacy} onChange={(e) => edit({ convert_legacy: e.target.checked })} label={<>

              <span>確認將舊人均帳單轉為逐人結算；歷史版本保留。</span>
            </>} />
          )}
          <Checkbox className="consent" checked={value.group_notice} onChange={(e) => edit({ group_notice: e.target.checked })} label={<>

            <span>
              允許群通知包含逐人金額、付款歸屬{value.rooms !== undefined ? '' : '及本版收款碼'}
              ；請確認群成員可查看這些資料。
            </span>
          </>} />
          </SettlementGroup>
          {beta?<div ref={review} className="beta-settlement-check">
            <BetaCheckbox disabled={form.locked} value={value.reviewed_roster} onChange={checked=>edit({reviewed_roster:checked})} label="已逐人核對名單、費用約定、出席與付款歸屬。"/>
          </div>:<Checkbox className="consent" checked={value.reviewed_roster} onChange={(e)=>edit({reviewed_roster:e.target.checked})} label={<span>已逐人核對名單、費用約定、出席與付款歸屬。</span>}/>}
          {stale && <WarningNotice announce>原稿使用較舊版本，請保留輸入並核對最新版。</WarningNotice>}
          {!beta&&<Button variant="secondary" disabled={stale || !allowed} onClick={() => void check()}>預覽逐人結算</Button>}
        </fieldset>
        {preview && (
          <section className="settlement-review" ref={summary} tabIndex={beta?-1:undefined} aria-label="逐人結算預覽">
            <Heading level={3}>第 {preview.base_version + 1} 版預覽</Heading>
            {beta?<div className="beta-split-preview">
              <div className="beta-split-estimate">
                <span>{preview.snapshot.people.length} 人 · 消費淨額</span>
                <strong>{money(preview.snapshot.total_cents)}</strong>
              </div>
              <ul>{preview.snapshot.people.map(p=><li key={p.id}>
                <span>{p.label}{p.share!=='1'&&' · '+p.share+' 份'}</span>
                <strong>{money(p.due_cents)}</strong>
                {(p.payments.length!==1||p.payments[0]?.label!==p.label||p.payments[0]?.payer_id!==p.payer_id)&&
                  <small>付款人　{p.payments.map(v=>v.label+' '+money(v.amount_cents)).join('、')}</small>}
              </li>)}</ul>
              {preview.snapshot.note&&<p className="preserve-lines">{preview.snapshot.note}</p>}
              <SettlementGroup beta title="查看分攤依據與帳務明細"><SettlementSnapshotView snapshot={preview.snapshot} compact reviewing/></SettlementGroup>
            </div>:<SettlementSnapshotView snapshot={preview.snapshot} />}
            <PreviewAssets viewer={viewer} id={ctx.id} value={value} />
            {preview.group_preview && (
              <Disclosure open  title={<>群通知明細預覽</>}>

                <Text className="preserve-lines">{preview.group_preview}</Text>
              </Disclosure>
            )}
            {beta&&publicationNotice}
            {beta?<div className="beta-settlement-check">
              <BetaCheckbox disabled={form.locked} value={confirmed} onChange={setConfirmed} label="已核對本版金額、圖片與群通知，確認發布。"/>
            </div>:<Checkbox className="consent" checked={confirmed} disabled={form.locked} onChange={(e)=>setConfirmed(e.target.checked)} label={<span>已核對本版金額、圖片與群通知，確認發布。</span>}/>}
          </section>
        )}
        {beta?(!form.readError&&!form.needsRestore&&!form.loading&&<div className="form-actions beta-settlement-actions">
          {form.draft.pending?<Button type="submit" loading={form.busy}>重試發布結算</Button>
            :stale?<Button type="button" disabled={form.locked} onClick={refresh}>核對最新名冊與帳本，保留輸入</Button>
            :!allowed?<Button type="button" disabled={form.locked} onClick={onCloseDraft}>保留原稿並返回</Button>
            :!preview?<Button type="button" loading={form.busy} disabled={form.locked} onClick={()=>void check()}>預覽逐人結算</Button>
            :<>
              <Button variant="secondary" type="button" disabled={form.locked} onClick={revise}>返回修改</Button>
              <Button type="submit" loading={form.busy} disabled={form.locked||!confirmed}>發布逐人結算</Button>
            </>}
        </div>):<div className="form-actions"><Button type="button" variant="secondary" disabled={form.locked} onClick={refresh}>
        核對最新名冊與帳本，保留輸入
      </Button><Button
          type="submit"
          loading={form.busy}
          disabled={!!form.readError || (!form.draft.pending && (!preview || !confirmed || stale || !allowed))}
        >
          {form.draft.pending ? '重試發布結算' : '發布逐人結算'}
        </Button></div>}
      </form>

      {!beta&&<DraftFeedback form={form} />}
    </Surface>
  );
}
function ItemFields({
  value,
  people,
  change,
  image,
  amountAbove,
}: {
  amountAbove:boolean;
  value: EditableInput;
  people: Context['people'];
  change: (items: EditableInput['items']) => void;
  image: (file: File, apply: (raw: string) => void) => Promise<void>;
}) {
  const edit = (id: string, patch: Partial<EditableInput['items'][number]>) =>
    change(value.items.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  return (
    <>
      <Heading level={3}>費用項目</Heading>
      {value.items.map((item, index) => (
        <fieldset className="form-card form-fields form-fields-paired" key={item.id}>
          <legend>費用 {index + 1}</legend>
          <Field label="費用名稱">
            <input value={item.name} onChange={(e) => edit(item.id, { name: e.target.value })} />
          </Field>
          <Field label="類別">
            <Select value={item.kind} onChange={(e) => edit(item.id, { kind: e.target.value as typeof item.kind })}>
              {Object.entries(kindLabels).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          {!amountAbove&&<Field label="費用金額">
            <input
              inputMode="decimal"
              value={item.amount}
              onChange={(e) => edit(item.id, { amount: e.target.value })}
            />
          </Field>}
          <Field label="分攤範圍">
            <Select value={item.scope} onChange={(e) => edit(item.id, { scope: e.target.value as 'common' | 'selected' })}>
              <option value="common">所有本版人員</option>
              <option value="selected">指定人員</option>
            </Select>
          </Field>
          <Field label="分攤方式">
            <Select value={item.mode} onChange={(e) => edit(item.id, { mode: e.target.value as typeof item.mode })}>
              {Object.entries(modeLabels).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field className="form-span-full" label="分攤依據">
            <textarea rows={2} value={item.reason} onChange={(e) => edit(item.id, { reason: e.target.value })} />
          </Field>
          {(item.scope === 'selected' || ['fixed', 'weights', 'duration'].includes(item.mode)) && (
            <Disclosure open  title={<>分配數值／人員</>}>

              {people.map((p) => {
                const a = item.allocations.find((a) => a.person_id === p.id),
                  selected = item.scope === 'common' || !!a;
                const update = (patch: Partial<NonNullable<typeof a>>) =>
                  edit(item.id, {
                    allocations: [
                      ...item.allocations.filter((v) => v.person_id !== p.id),
                      { person_id: p.id, ...a, ...patch },
                    ],
                  });
                return (
                  <div className="settlement-allocation-row" key={p.id}>
                    <Checkbox className="consent" checked={selected} disabled={item.scope === 'common'} onChange={(e) =>
                          edit(item.id, {
                            allocations: e.target.checked
                              ? [...item.allocations, { person_id: p.id }]
                              : item.allocations.filter((v) => v.person_id !== p.id),
                          })
                        } label={<>

                      <span>{p.label}</span>
                    </>} />
                    {selected && item.mode === 'fixed' && (
                      <Field label={p.label + ' 固定金額'}>
                        <input
                          inputMode="decimal"
                          value={a?.amount ?? ''}
                          onChange={(e) => update({ amount: e.target.value })}
                        />
                      </Field>
                    )}
                    {selected && item.mode === 'weights' && (
                      <Field label={p.label + ' 比例'}>
                        <input
                          inputMode="decimal"
                          value={a?.weight ?? ''}
                          onChange={(e) => update({ weight: e.target.value })}
                        />
                      </Field>
                    )}
                    {selected && item.mode === 'duration' && (
                      <Field label={p.label + ' 分鐘（0–1440）'}>
                        <input
                          type="number"
                          min={0}
                          max={1440}
                          value={a?.minutes ?? ''}
                          onChange={(e) =>
                            update({ minutes: e.target.value === '' ? undefined : Number(e.target.value) })
                          }
                        />
                      </Field>
                    )}
                  </div>
                );
              })}
            </Disclosure>
          )}
          <Field className="form-span-full" label="消費憑證（最多三項附圖）">
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void image(file, (receipt) => edit(item.id, { receipt }));
              }}
            />
          </Field>
          {item.receipt && (
            <>
              <Text>
                {typeof item.receipt === 'string' ? '已選擇新憑證' : '沿用第 ' + item.receipt.version + ' 版憑證'}
              </Text>
              {typeof item.receipt === 'string' && (
                <img
                  className="payment-asset-thumb"
                  alt={'新消費憑證 · ' + item.name}
                  src={'data:image/png;base64,' + item.receipt}
                />
              )}
              <Button variant="ghost" onClick={() => edit(item.id, { receipt: null })}>
                移除本項憑證
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            disabled={value.items.length <= 1}
            onClick={() => change(value.items.filter((v) => v.id !== item.id))}
          >
            移除費用 {index + 1}
          </Button>
        </fieldset>
      ))}
      <Button
        variant="secondary"
        disabled={value.items.length >= 50}
        onClick={() =>
          change([
            ...value.items,
            {
              id: newSettlementId(),
              name: '',
              amount: '',
              kind: 'expense',
              scope: 'common',
              mode: 'shares',
              reason: '',
              allocations: [],
              receipt: null,
            },
          ])
        }
      >
        新增費用
      </Button>
    </>
  );
}
type PaymentDetails = NonNullable<EditableInput['room_payment_details']>;
function MerchantDetails({ payment, change }: { payment: PaymentDetails; change: (payment: PaymentDetails) => void }) {
  return (
    <>
      <Field label="實際付款時間（含時區）">
        <input
          value={payment.occurred_at ?? ''}
          onChange={(e) => change({ ...payment, occurred_at: e.target.value })}
        />
      </Field>
      <Field label="付款方式">
        <Select value={payment.method} onChange={(e) => change({ ...payment, method: e.target.value as PaymentDetails['method'] })}>
          {Object.entries({ wechat: uiText('微信'), alipay: uiText('支付寶'), qq: 'QQ', cash: uiText('現金'), other: uiText('其他') }).map(
            ([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ),
          )}
        </Select>
      </Field>
      <Field label="付款備註">
        <textarea value={payment.note} onChange={(e) => change({ ...payment, note: e.target.value })} />
      </Field>
      <Field label="付款依據">
        <textarea value={payment.reason} onChange={(e) => change({ ...payment, reason: e.target.value })} />
      </Field>
    </>
  );
}
function PaymentCodes({
  viewer,
  value,
  change,
  image,
}: {
  viewer: Member;
  value: EditableInput;
  change: (codes: EditableInput['payment_codes']) => void;
  image: (file: File, apply: (raw: string) => void) => Promise<void>;
}) {
  const library = useQuery({
    queryKey: ['private', viewer.scope, 'payment-codes'],
    queryFn: () => scopedHttp(viewer).requestContract('GET /api/v2/me/payment-codes', {}),
  });
  return (
    <Disclosure   title={<>本版收款碼 · {value.payment_codes.length} 張</>}>

      {library.error && <Failure error={library.error} retry={() => void library.refetch()} />}
      <Link to="/me/payment-codes">管理我的收款碼</Link>
      {(['wechat', 'alipay', 'other'] as const).map((kind) => {
        const current = value.payment_codes.find((p) => p.kind === kind),
          update = (choice: EditableInput['payment_codes'][number] | null) =>
            change([...value.payment_codes.filter((p) => p.kind !== kind), ...(choice ? [choice] : [])]);
        return (
          <fieldset className="form-fields form-fields-paired" key={kind}>
            <legend>{paymentKindLabels[kind]}</legend>
            <Field label={paymentKindLabels[kind] + '收款碼來源'}>
              <Select value={current && 'code_id' in current ? current.code_id : current ? 'selected' : ''} onChange={(e) => {
                  const id = e.target.value;
                  if (!id) update(null);
                  else if (id !== 'selected') update({ kind, code_id: id });
                }}>
                <option value="">不附收款碼</option>
                {current && !('code_id' in current) && (
                  <option value="selected">
                    {'version' in current ? '沿用第 ' + current.version + ' 版' : '新上傳圖片'}
                  </option>
                )}
                {library.data?.codes
                  .filter((p) => p.kind === kind)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name || paymentKindLabels[kind]}
                    </option>
                  ))}
                {current && 'code_id' in current && !library.data?.codes.some((p) => p.id === current.code_id) && (
                  <option value={current.code_id}>原收款碼目前不可用，請重新選擇</option>
                )}
              </Select>
            </Field>
            <Field label={'上傳' + paymentKindLabels[kind] + '收款碼'}>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void image(file, (raw) => update({ kind, name: '', image: raw }));
                }}
              />
            </Field>
            {current && 'image' in current && (
              <>
                <Field label="收款方式名稱">
                  <input value={current.name} onChange={(e) => update({ ...current, name: e.target.value })} />
                </Field>
                <img
                  className="payment-asset-thumb"
                  alt={paymentKindLabels[kind] + '新收款碼'}
                  src={'data:image/png;base64,' + current.image}
                />
              </>
            )}
            {current && (
              <Button variant="ghost" onClick={() => update(null)}>
                移除{paymentKindLabels[kind]}收款碼
              </Button>
            )}
          </fieldset>
        );
      })}
    </Disclosure>
  );
}
export function PreviewAssets({ viewer, id, value }: { viewer: Member; id: string; value: Pick<EditableInput, 'payment_codes' | 'rooms' | 'items'> }) {
  const library = useQuery({
    queryKey: ['private', viewer.scope, 'payment-codes'],
    queryFn: () => scopedHttp(viewer).requestContract('GET /api/v2/me/payment-codes', {}),
  });
  return (
    <>
      {value.payment_codes.map((code) => (
        <Disclosure key={code.kind} open  title={<>{paymentKindLabels[code.kind]}收款碼</>}>

          {'image' in code ? (
            <img className="payment-asset-thumb" alt="本版收款碼預覽" src={'data:image/png;base64,' + code.image} />
          ) : (
            <PaymentAssetImage
              url={
                'version' in code
                  ? '/api/v2' + base(id) + '/settlement/history/' + code.version + '/payment-codes/' + code.kind
                  : (library.data?.codes.find((c) => c.id === code.code_id)?.url ??
                    '/api/v2/me/payment-codes/' + code.code_id + '/image')
              }
              scope={viewer.scope}
              label="本版收款碼預覽"
            />
          )}
        </Disclosure>
      ))}
      {(value.rooms?.length ? [] : value.items)
        .filter((item) => item.receipt)
        .map((item) => (
          <Disclosure key={item.id} open  title={<>{item.name} · 消費憑證</>}>

            {typeof item.receipt === 'string' ? (
              <img
                className="payment-asset-thumb"
                alt="本版消費憑證預覽"
                src={'data:image/png;base64,' + item.receipt}
              />
            ) : (
              item.receipt && (
                <PaymentAssetImage
                  url={
                    '/api/v2' +
                    base(id) +
                    '/settlement/history/' +
                    item.receipt.version +
                    '/receipts/' +
                    item.receipt.item_id
                  }
                  scope={viewer.scope}
                  label="本版消費憑證預覽"
                />
              )
            )}
          </Disclosure>
        ))}
    </>
  );
}
