import {pageBinding} from './page-binding';
import { reportOperationFailure } from './operation-failure';
import './kimi/generated/admin.css';
import { useOperationMessage } from './operation-message';
import { botKindLabels } from './bot-kind-labels';
import { errorText, uiText } from './language';
import { useEffect, useRef, useState } from 'react';
import { Link } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { Button, Checkbox, Select, Disclosure, RadioGroup } from './kimi-ui';
import { z } from 'zod';
import { BOT_DEFAULT_WELCOME_TITLE, BOT_DEFAULT_WELCOME_MESSAGE, BotPolicy, BotPolicyCommand, BotPolicyView, type BotKind, type Viewer } from '@qgroup/contracts';
import { BOT_DEFAULT_TEMPLATE, BOT_TEMPLATE_LIMITS, validateBotPolicy } from '@qgroup/domain';
import { AdminGate, adminHttp, adminReadHttp, type Access } from './admin';
import { ApiError } from './api';
import { Failure, LoadingNotice, PageIntro, WarningNotice } from './shared';
import { Field } from './settlement-controls';
import { useDurableRecord } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { sameDraftValue } from './draft-equality';
const policyLabels: Record<keyof BotPolicy, string> = {
  enabled: uiText("主動通知"),
  replies_enabled: uiText("群內回覆"),
  dry_run: uiText("發送模式"),
  broadcast_kinds: uiText("通知類型"),
  schedule_enabled: uiText("排程提醒"),
  deadline_hours: uiText("截止提醒"),
  estimated_over_delay_minutes: uiText("結束提醒"),
  quiet_enabled: uiText("勿擾開關"),
  quiet_start: uiText("勿擾開始"),
  quiet_end: uiText("勿擾結束"),
  timezone: uiText("勿擾時區"),
  min_interval_seconds: uiText("發送間隔"),
  welcome_title: uiText("歡迎標題"),
  welcome_message: uiText("入群歡迎訊息"),
  welcome_mention: uiText("提及新成員"),
  templates: uiText("消息模板"),
  groups: uiText("群政策"),
};
const stateLabels: Record<string, string> = {
  joined: uiText("已加入"),
  removed: uiText("已退出"),
  seen: uiText("曾收到事件"),
  unknown: uiText("尚未回報"),
  group_not_allowed: uiText("群未獲授權"),
  replies_disabled: uiText("已停用群回覆"),
  dry_run: uiText("模擬模式"),
  bot_author: uiText("忽略機器人訊息"),
  duplicate: uiText("重複事件"),
  save: uiText("保存"),
  revert: uiText("恢復前版"),
  baseline: uiText("基線"),
};
function policyValue(key: keyof BotPolicy, value: BotPolicy[keyof BotPolicy]) {
  if (key === 'dry_run') return value === null ? uiText('沿用部署設定') : value ? uiText('模擬') : uiText('實際發送');
  if (typeof value === 'boolean') return value ? uiText('啟用') : uiText('停用');
  if (key === 'broadcast_kinds')
    return (value as BotKind[]).map((kind) => botKindLabels[kind]).join('、') || uiText('無');
  if (key === 'groups' && value === null) return uiText('沿用部署目標群');
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}
const Value = z
  .object({
    ...BotPolicy.shape,
    deadline_hours: z.string(),
    estimated_over_delay_minutes: z.string(),
    min_interval_seconds: z.string(),
    quiet_start: z.string(),
    quiet_end: z.string(),
    timezone: z.string(),
    templates: z.record(z.string(), z.string()),
    groups: z
      .array(
        z
          .object({
            id: z.string(),
            name: z.string(),
            replies: z.boolean(),
            broadcast: z.boolean(),
            welcome: z.boolean(),
          })
          .strict(),
      )
      .nullable(),
  })
  .strict();
type Value = z.infer<typeof Value>;
const valueOf = (config: BotPolicy): Value => ({
  ...config,
  groups: config.groups?.map((group) => ({ ...group, welcome: group.welcome ?? false })) ?? null,
  deadline_hours: String(config.deadline_hours),
  estimated_over_delay_minutes: String(config.estimated_over_delay_minutes),
  min_interval_seconds: String(config.min_interval_seconds),
});
function policyOf(value: Value) {
  for (const key of ['deadline_hours', 'estimated_over_delay_minutes', 'min_interval_seconds'] as const)
    if (!/^\d+$/.test(value[key])) throw Error('提醒與發送間隔必須填寫整數。');
  return validateBotPolicy({
    ...value,
    deadline_hours: Number(value.deadline_hours),
    estimated_over_delay_minutes: Number(value.estimated_over_delay_minutes),
    min_interval_seconds: Number(value.min_interval_seconds),
  });
}
const Draft = z
  .object({
    revision: z.number().int().nonnegative(),
    value: Value,
    dirty: z.boolean(),
    command: z.enum(['save', 'revert']),
    pending: z.object({ key: z.string().uuid(), input: BotPolicyCommand }).strict().optional(),
  })
  .strict()
  .refine((draft) => {
    if (!draft.pending) return true;
    try {
      return JSON.stringify(commandOf(draft)) === JSON.stringify(draft.pending.input);
    } catch {
      return false;
    }
  });
type Draft = z.infer<typeof Draft>;
function commandOf(draft: { revision: number; value: Value; command: 'save' | 'revert' }) {
  return BotPolicyCommand.parse(
    draft.command === 'save'
      ? {
          command: 'save',
          revision: draft.revision,
          config: policyOf(draft.value),
          confirm: true,
        }
      : { command: 'revert', revision: draft.revision, confirm: true },
  );
}
export function AdminBotPage() {
  return (
    <>
      <PageIntro title="bot 設定" />
      <Link className="back" to="/admin">
        管理後台
      </Link>
      <AdminGate>
        {(viewer, access) => (
          <Manager key={viewer.scope + ':' + access.scope} viewer={viewer} access={access} />
        )}
      </AdminGate>
    </>
  );
}
function Manager({ viewer, access }: { viewer: Viewer; access: Access }) {
  const client = useQueryClient(),
    storageKey = 'qgroup:rebuild:admin-bot:v1:' + viewer.scope + ':' + access.scope;
  const [message, setMessage] = useOperationMessage(),
    [confirmed, setConfirmed] = useState(false),
    [kind, setKind] = useState<BotKind>('activity_published'),
    [rich, setRich] = useState(false),
    [preview, setPreview] = useState<{
      signature: string;
      text: string;
      markdown: string | null;
    } | null>(null);
  const catalog = useQuery({
    queryKey: ['private', viewer.scope, 'admin-bot', access.scope],
    queryFn: ({ signal }) =>
      readBotPolicy(viewer,signal),
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  });
  const blank = (fresh: z.infer<typeof BotPolicyView>): Draft => ({
    revision: fresh.revision, value: valueOf(fresh.config), dirty: false, command: 'save',
  });
  const record = useDurableRecord<Draft | null>({
    key: storageKey, scope: viewer.scope,
    seed: () => catalog.data ? blank(catalog.data) : null,
    parse: raw => {const draft=Draft.nullable().parse(JSON.parse(raw));return draft&&!draft.dirty&&!draft.pending?(catalog.data?blank(catalog.data):null):draft;},
    dirty: isDirty, serialize: draft => JSON.stringify(draft && {...draft,dirty:isDirty(draft)}), pending: draft => !!draft?.pending,
    blocking: ({ nextLocation, currentLocation }) => nextLocation.pathname !== currentLocation.pathname,
  });
  function isDirty(draft: Draft | null) {
    if (!draft) return false;
    if (draft.command === 'revert') return true;
    if (!catalog.data) return draft.dirty;
    const normalize = (value: Value) => ({...value,broadcast_kinds:[...value.broadcast_kinds].sort()});
    return !sameDraftValue(normalize(draft.value), normalize(valueOf(catalog.data.config)));
  }
  const { value: draft, replace: setDraft, busy, setBusy, active, unavailable, locked, begin, persist,
    readError, storageError } = record;
  const dirty = record.dirty, stale = !!draft && !!catalog.data && catalog.data.revision !== draft.revision;
  useEffect(() => { setConfirmed(false); setPreview(null); setMessage(''); }, [record.epoch]);
  useEffect(() => {
    if (catalog.data && !dirty && !busy && !unavailable) {
      const next = blank(catalog.data);
      if (JSON.stringify(draft) !== JSON.stringify(next)) setDraft(next);
    }
  }, [catalog.data, dirty, busy, unavailable, draft]);
  function failed(error: unknown) {
    if (error instanceof ApiError && [401, 403].includes(error.status))
      void client.invalidateQueries({ queryKey: ['private', viewer.scope, 'admin-session'] });
  }
  useEffect(() => { failed(catalog.error); }, [catalog.error, client, viewer.scope]);
  function edit(patch: Partial<Value>) {
    if (locked || !draft) return;
    record.change({
      ...draft,
      value: { ...draft.value, ...patch },
      dirty: true,
      command: 'save',
    });
    setConfirmed(false);
    setMessage('');
    setPreview(null);
  }
  async function rebase() {
    if (locked || !draft || !begin()) return;
    try {
      const latest = await readBotPolicy(viewer);
      const next = { ...draft, revision: latest.revision };
      if (!active.current || !await persist(next)) return;
      setDraft(next); client.setQueryData(['private', viewer.scope, 'admin-bot', access.scope], latest);
      setConfirmed(false); setPreview(null);
      setMessage(uiText("已讀取最新版，原輸入保留；請核對差異後重新確認。"));
    } catch (error) {
      if (active.current) { setMessage(error instanceof Error ? errorText(error) : uiText("無法讀取設定"), 'error'); failed(error); }
    } finally { if (active.current) setBusy(false); }
  }
  async function send() {
    if (!draft || unavailable || (!draft.pending && (!confirmed || stale || !!catalog.error))) return;
    let operation = draft.pending;
    try { operation ??= { key: crypto.randomUUID(), input: commandOf(draft) }; }
    catch (error) {
      setMessage(error instanceof z.ZodError ? uiText("請檢查時間、時區、群標識、唯一通知群及模板欄位。") : error instanceof Error ? errorText(error) : uiText("設定格式不符"), 'error');
      return;
    }
    if (!begin()) return;
    setMessage('');
    const pending = { ...draft, pending: operation };
    let accepted = false;
    try {
      if (!await persist(pending) || !active.current) return;
      setDraft(pending); setMessage('');
      await adminHttp(viewer, access).requestContract('POST /api/v2/admin/bot', {
        body: operation.input, requestId: operation.key, requestScope: viewer.scope,
      });
      accepted = true;
      const latest = await readBotPolicy(viewer);
      if (!active.current) return;
      const next = blank(latest);
      if (!await persist(next, false, uiText("設定已保存，但無法保存本機確認狀態；請保留原操作並核對結果。"))) return;
      setDraft(next); setConfirmed(false); setPreview(null);
      client.setQueryData(['private', viewer.scope, 'admin-bot', access.scope], latest);
      setMessage(uiText("bot 設定已保存。"), 'success');
    } catch (error) {
      if (!active.current) return;
      if (!accepted && error instanceof ApiError && error.status < 500 && error.status !== 429) {
        const next = { ...pending, pending: undefined };
        if (await persist(next, false, uiText("無法保存拒絕結果；原操作仍保留，請重新核對。"))) setDraft(next);
        setConfirmed(false); setPreview(null); setMessage(errorText(error), 'error');
        void catalog.refetch();
      } else reportOperationFailure(setMessage, error, accepted, uiText('確認原操作結果'));
      failed(error);
    } finally { if (active.current) setBusy(false); }
  }
  async function discard() {
    if (locked || !begin()) return;
    try {
      const next = catalog.data ? blank(catalog.data) : null;
      if (!await persist(next) || !active.current) return;
      setDraft(next); setConfirmed(false); setPreview(null); setMessage('');
      void catalog.refetch();
    } finally { if (active.current) setBusy(false); }
  }
  const signature = JSON.stringify([draft?.value, kind]),
    currentSignature = useRef(signature);
  currentSignature.current = signature;
  async function showPreview() {
    if (!draft || locked || !begin()) return;
    setMessage('');
    const stamp = signature;
    try {
      if (!await persist(draft) || !active.current) return;
      const result = await adminHttp(viewer, access).requestContract('POST /api/v2/admin/bot/preview',
        { body: { config: policyOf(draft.value), kind } });
      if (active.current && currentSignature.current === stamp) setPreview({ ...result, signature: stamp });
    } catch (error) {
      if (active.current)
        setMessage(
          error instanceof z.ZodError
            ? uiText("請先檢查設定欄位。")
            : error instanceof Error
              ? errorText(error)
              : uiText("無法預覽"),
          'error',
        );
      failed(error);
    } finally {
      if (active.current) setBusy(false);
    }
  }
  const value = draft?.value,
    templateKey = kind + (rich ? '@md' : ''),
    groups = value?.groups;
  return (
    <>
      <Link to="/admin/bot/deliveries">投遞紀錄</Link>

      {catalog.data&&'bindingReviewRequired' in catalog.data&&catalog.data.bindingReviewRequired&&<WarningNotice>QQ 綁定已變更，請核對本群設定並保存。</WarningNotice>}<DraftFeedback form={{...record,message:message||record.message}} />
      {storageError && <Button disabled={busy || !!readError || record.loading} onClick={() => void persist(draft)}>重試保存原稿</Button>}
      {catalog.isPending || !catalog.isFetchedAfterMount ? (
        <LoadingNotice>正在讀取 bot 設定…</LoadingNotice>
      ) : catalog.error ? (
        <Failure error={catalog.error} retry={() => void catalog.refetch()} />
      ) : (
        <Surface className="detail auth-panel">
          <Text>
            設定版本：{catalog.data.revision} · worker 已讀版本：
            {catalog.data.runtime.applied_revision ?? '尚未回報'}
          </Text>
          <Text>
            最後讀取設定：{catalog.data.runtime.checked_at ?? '尚未回報'}
            。此紀錄不代表連線或投遞成功。
          </Text>
        </Surface>
      )}
      {draft && value && (
        <Surface className="detail auth-panel" role="region" aria-label="bot 設定核對">
          <fieldset className="form-fields form-fields-paired" disabled={locked || draft.command === 'revert'}>
            <Checkbox className="consent" checked={value.enabled} onChange={(e) => edit({ enabled: e.target.checked })} label={<>

              <span>啟用主動通知</span>
            </>} />
            <Checkbox className="consent" checked={value.replies_enabled} onChange={(e) => edit({ replies_enabled: e.target.checked })} label={<>

              <span>啟用群內指令回覆</span>
            </>} />
            <Field label="發送模式">
              <Select value={value.dry_run === null ? 'inherit' : value.dry_run ? 'simulate' : 'live'} onChange={(e) =>
                  edit({
                    dry_run: e.target.value === 'inherit' ? null : e.target.value === 'simulate',
                  })
                }>
                <option value="inherit">沿用部署設定</option>
                <option value="simulate">模擬</option>
                <option value="live">實際發送</option>
              </Select>
            </Field>
            <Text>模擬紀錄不算已送出；切換為實際發送不重播舊模擬紀錄。</Text>
            <Heading level={2}>通知類型</Heading>
            <div className="form-choice-grid">
            {Object.entries(botKindLabels).map(([key, label]) => (
              <Checkbox className="consent" key={key} checked={value.broadcast_kinds.includes(key as BotKind)} onChange={(e) =>
                    edit({
                      broadcast_kinds: e.target.checked
                        ? [...value.broadcast_kinds, key as BotKind]
                        : value.broadcast_kinds.filter((k) => k !== key),
                    })
                  } label={<>

                <span>{label}</span>
              </>} />
            ))}
            </div>
            <Heading level={2}>提醒與發送時間</Heading>
            <Checkbox className="consent" checked={value.schedule_enabled} onChange={(e) => edit({ schedule_enabled: e.target.checked })} label={<>

              <span>啟用排程提醒</span>
            </>} />
            <Field label="報名截止前幾小時提醒">
              <input
                type="number"
                min="1"
                max="720"
                value={value.deadline_hours}
                onChange={(e) => edit({ deadline_hours: e.target.value })}
              />
            </Field>
            <Field label="預計結束後延遲提醒（分鐘）">
              <input
                type="number"
                min="0"
                max="1440"
                value={value.estimated_over_delay_minutes}
                onChange={(e) => edit({ estimated_over_delay_minutes: e.target.value })}
              />
            </Field>
            <Field label="主動發送最小間隔（秒）">
              <input
                type="number"
                min="0"
                max="3600"
                value={value.min_interval_seconds}
                onChange={(e) => edit({ min_interval_seconds: e.target.value })}
              />
            </Field>
            <Checkbox className="consent" checked={value.quiet_enabled} onChange={(e) => edit({ quiet_enabled: e.target.checked })} label={<>

              <span>啟用勿擾時段</span>
            </>} />
            <Field label="勿擾開始">
              <input
                type="time"
                value={value.quiet_start}
                onChange={(e) => edit({ quiet_start: e.target.value })}
              />
            </Field>
            <Field label="勿擾結束">
              <input
                type="time"
                value={value.quiet_end}
                onChange={(e) => edit({ quiet_end: e.target.value })}
              />
            </Field>
            <Field label="勿擾時區">
              <input value={value.timezone} onChange={(e) => edit({ timezone: e.target.value })} />
            </Field>
            <Heading level={2}>群政策</Heading>
            <Checkbox className="consent" checked={groups === null} onChange={(e) =>
                  edit({
                    groups: e.target.checked
                      ? null
                      : (catalog.data?.group_status.groups
                          .filter((g) => g.configured)
                          .map(({ id, name, replies, broadcast, welcome }) => ({
                            id,
                            name,
                            replies,
                            broadcast,
                            welcome,
                          })) ?? []),
                  })
                } label={<>

              <span>沿用部署目標群</span>
            </>} />
            <Text>
              群標識使用 group_openid，不是 QQ
              群號。關閉沿用後，空清單會停用所有群回覆與主動通知。主動通知只能選一群；換群會作廢舊待送通知。
            </Text>
            {groups?.map((group, index) => (
              <div className="auth-panel" key={index} role="group" aria-label={'群政策 ' + (index + 1)}>
                <Field label={'群標識 ' + (index + 1)}>
                  <input
                    value={group.id}
                    onChange={(e) =>
                      edit({
                        groups: groups.map((g, i) => (i === index ? { ...g, id: e.target.value } : g)),
                      })
                    }
                  />
                </Field>
                <Field label={'群名稱 ' + (index + 1)}>
                  <input
                    value={group.name}
                    onChange={(e) =>
                      edit({
                        groups: groups.map((g, i) => (i === index ? { ...g, name: e.target.value } : g)),
                      })
                    }
                  />
                </Field>
                <Checkbox className="consent" checked={group.replies} onChange={(e) =>
                      edit({
                        groups: groups.map((g, i) => (i === index ? { ...g, replies: e.target.checked } : g)),
                      })
                    } label={<>

                  <span>允許此群回覆</span>
                </>} />
                <Checkbox className="consent" checked={group.welcome} onChange={(e) =>
                      edit({
                        groups: groups.map((g, i) => (i === index ? { ...g, welcome: e.target.checked } : g)),
                      })
                    } label={<>

                  <span>新成員入群時發送歡迎訊息</span>
                </>} />
                <RadioGroup className="broadcast-target" label="主動通知目標" classNames={{legend:'sr-only'}}
                    options={[{value:String(index),label:uiText('主動通知此群')}]} value={group.broadcast?String(index):''}
                    name="broadcast-target" onValueChange={() =>
                      edit({
                        groups: groups.map((g, i) => ({
                          ...g,
                          broadcast: i === index,
                        })),
                      })
                    }
                  />
                <Button
                  variant="secondary"
                  onClick={() => edit({ groups: groups.filter((_, i) => i !== index) })}
                >
                  移除群政策 {index + 1}
                </Button>
              </div>
            ))}
            {groups !== null && (
              <div className="page-actions">
                <Button
                  variant="secondary"
                  disabled={!groups || groups.length >= 100}
                  onClick={() =>
                    edit({
                      groups: [...(groups ?? []), { id: '', name: '', replies: true, broadcast: false, welcome: false }],
                    })
                  }
                >
                  新增群政策
                </Button>
                <Button
                  variant="secondary"
                  disabled={!groups?.some((g) => g.broadcast)}
                  onClick={() =>
                    edit({
                      groups: groups?.map((g) => ({ ...g, broadcast: false })) ?? [],
                    })
                  }
                >
                  停用主動通知目標
                </Button>
              </div>
            )}
            <Heading level={2}>入群歡迎訊息</Heading>
            <Field className="form-span-full" label="歡迎標題">
              <input required maxLength={80} value={value.welcome_title??BOT_DEFAULT_WELCOME_TITLE}
                onChange={(e) => edit({ welcome_title: e.target.value })} />
            </Field>
            <Checkbox className="consent" checked={value.welcome_mention} onChange={(e) =>
                  edit({ welcome_mention: e.target.checked })
                } label={<>

              <span>提及新成員</span>
            </>} />
            <Field className="form-span-full" label="歡迎訊息">
              <textarea
                rows={8}
                maxLength={500}
                value={value.welcome_message}
                onChange={(e) => edit({ welcome_message: e.target.value })}
              />
            </Field>
            <Text>正文以普通文字顯示，保留換行與空行。啟用按鈕時省略重複入口連結；無按鈕時補上幫助指令提示。</Text>
            <Button variant="secondary" onClick={() => edit({
              welcome_title: BOT_DEFAULT_WELCOME_TITLE, welcome_message: BOT_DEFAULT_WELCOME_MESSAGE,
            })}>使用預設歡迎文案</Button>
            <Text>須同時啟用主動通知、群歡迎開關與群主的主動發言權限。</Text>
            <Heading level={2}>消息模板</Heading>
            <Field label="模板類型">
              <Select value={kind} onChange={(e) => {
                  setKind(e.target.value as BotKind);
                  setPreview(null);
                }}>
                {Object.entries(botKindLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Checkbox className="consent" checked={rich} onChange={(e) => setRich(e.target.checked)} label={<>

              <span>Markdown 模板</span>
            </>} />
            <Field className="form-span-full" label="自訂模板">
              <textarea
                rows={6}
                value={value.templates[templateKey] ?? ''}
                onChange={(e) => {
                  const templates = { ...value.templates };
                  if (e.target.value) templates[templateKey] = e.target.value;
                  else delete templates[templateKey];
                  edit({ templates });
                }}
              />
            </Field>
            <Text>留空使用系統模板；自訂須保留 {'{url}'}，最多 2000 字。Markdown 仍需部署啟用。</Text>
            <Disclosure   title={<>可用變數</>}>

              <Text>
                {Object.keys(BOT_TEMPLATE_LIMITS)
                  .map((key) => '{' + key + '}')
                  .join(' ')}
                。普通文字預設：{BOT_DEFAULT_TEMPLATE}
              </Text>
            </Disclosure>
            <Button variant="secondary" onClick={() => void showPreview()}>
              預覽模板
            </Button>
            <Text>預覽使用合成資料，不發送訊息。</Text>
          </fieldset>
          {preview?.signature === signature && (
            <div role="region" aria-label="模板預覽">
              <Heading level={3}>普通文字</Heading>
              <pre className="preserve-lines">{preview.text}</pre>
              <Heading level={3}>Markdown 原文</Heading>
              <pre className="preserve-lines">{preview.markdown ?? '使用普通文字'}</pre>
            </div>
          )}
          {stale && !draft.pending && <Text role="alert">設定已有更新，請核對最新版後重新確認。</Text>}
          {dirty && !draft.pending && catalog.data && (
            <Disclosure   title={<>核對目前保存的設定</>}>

              <dl>
                {(Object.keys(policyLabels) as (keyof BotPolicy)[]).map((key) => (
                  <div key={key}>
                    <dt>{policyLabels[key]}</dt>
                    <dd className="preserve-lines">{policyValue(key, catalog.data.config[key])}</dd>
                  </div>
                ))}
              </dl>
            </Disclosure>
          )}

          {draft.command === 'revert' && (
            <Text role="alert">將恢復上一版設定並追加新版本；不回放已投遞或模擬紀錄。</Text>
          )}
          <Checkbox className="consent" checked={confirmed} disabled={locked || stale || !!catalog.error} onChange={(e) => setConfirmed(e.target.checked)} label={<>

            <span>我已核對發送模式、群政策與設定變更</span>
          </>} />
          <div className="page-actions">
            <Button
              loading={busy}
              disabled={
                busy || unavailable ||
                !!storageError ||
                (!draft.pending && (!dirty || !confirmed || stale || !!catalog.error))
              }
              onClick={() => void send()}
            >
              {draft.pending
                ? '確認原操作結果'
                : draft.command === 'revert'
                  ? '確認恢復上一版'
                  : '確認 bot 設定'}
            </Button>
            <Button variant="secondary" disabled={locked || !dirty} onClick={() => void rebase()}>
              核對最新版，保留輸入
            </Button>
            <Button
              variant="secondary"
              disabled={locked || !dirty}
              onClick={() => void discard()}
            >
              放棄原稿
            </Button>
            <Button
              variant="secondary"
              disabled={locked || dirty || !catalog.data || catalog.data.revision < 1 || !!catalog.error}
              onClick={() => {
                record.change({ ...draft, command: 'revert', dirty: true });
                setConfirmed(false); setPreview(null);
              }}
            >
              恢復上一版
            </Button>
          </div>
        </Surface>
      )}
      {catalog.data && !catalog.error && (
        <>
          <Surface className="detail auth-panel">
            <Heading level={2}>群狀態</Heading>
            {catalog.data.group_status.groups.map((group) => (
              <div key={group.id}>
                <Text>
                  {group.name || group.id} · {stateLabels[group.membership] ?? group.membership} ·{' '}
                  {group.configured ? '已設定' : '未授權'}
                </Text>
                <Text>
                  群標識：{group.id} · 最後事件：
                  {group.last_event || '尚未回報'} · {group.last_seen ?? '尚未回報'}
                </Text>
                {!group.configured && groups !== null && !groups?.some((g) => g.id === group.id) && (
                  <Button
                    variant="secondary"
                    disabled={locked || !groups || groups.length >= 100}
                    onClick={() =>
                      edit({
                        groups: [
                          ...(groups ?? []),
                          {
                            id: group.id,
                            name: group.name,
                            replies: false,
                            broadcast: false,
                            welcome: false,
                          },
                        ],
                      })
                    }
                  >
                    加入政策 {group.id}
                  </Button>
                )}
              </div>
            ))}
            {!catalog.data.group_status.groups.length && <Text>尚未發現群；可手動新增已核對的群標識。</Text>}
            {catalog.data.group_status.ignores.map((row, index) => (
              <Text key={index}>
                {row.created_at} · {row.group_id} · {stateLabels[row.reason] ?? row.reason}
              </Text>
            ))}
          </Surface>
          <Surface className="detail auth-panel">
            <Heading level={2}>設定歷史</Heading>
            {catalog.data.history.map((row) => (
              <Text key={row.revision}>
                第 {row.revision} 版 · {row.created_at} · {stateLabels[row.action] ?? row.action} ·{' '}
                {row.changes.map((key) => policyLabels[key as keyof BotPolicy] ?? key).join('、') || '基線'}
              </Text>
            ))}
          </Surface>
        </>
      )}
    </>
  );
}

function readBotPolicy(viewer:Viewer,signal?:AbortSignal){const page=pageBinding(viewer);return page?page.http.requestContract('GET /api/v2/groups/:groupId/admin/bot',{params:{groupId:page.client.id},signal}):adminReadHttp(viewer).requestContract('GET /api/v2/admin/bot',{signal});}
