import {GroupPolicySetting} from './group-admin';
import {pageBinding} from './page-binding';
import './kimi/generated/admin.css';
import { useState } from 'react';
import { Link } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Viewer } from '@qgroup/contracts';
import { RegistrationSettings } from '@qgroup/contracts';
import { z } from 'zod';
import { Surface, Text } from 'yahha-ui';
import { AdminGate, type Access } from './admin';
import { createWebHttpClient } from './http';
import { Button, Checkbox } from './kimi-ui';
import { Failure, LoadingNotice, PageIntro } from './shared';
import { errorText, uiText } from './language';

export function AdminMusicAccess() {
  return <><PageIntro title="成分門檻" back={<Link className="back-link" to="/admin">管理後台</Link>}/><AdminGate>{(viewer, access) => access.authMethod==='group'?<GroupPolicySetting field="musicAccessRequired"/>:<Loader key={access.scope} viewer={viewer} access={access}/>}</AdminGate></>;
}
function Loader({ viewer, access }: { viewer: Viewer; access: Access }) {
  const settings = useQuery({ queryKey: ['private', viewer.scope, 'admin-music-access', access.scope], queryFn: () => (pageBinding(viewer)?.http??createWebHttpClient({ context: () => ({ scope: viewer.scope }) })).requestContract('GET /api/v2/admin/music-access', {}), refetchOnWindowFocus: false });
  const [read, setRead] = useState(0);
  const reload = async () => { if ((await settings.refetch()).isSuccess) setRead(value => value + 1); };
  return settings.isPending ? <LoadingNotice>正在讀取成分門檻…</LoadingNotice> : settings.error ? <Failure error={settings.error} retry={() => void reload()}/> : <Form key={settings.data.revision + ':' + read} viewer={viewer} initial={settings.data} reload={reload}/>;
}
function Form({ viewer, initial, reload }: { viewer: Viewer; initial: z.infer<typeof RegistrationSettings>; reload: () => Promise<void> }) {
  const client = useQueryClient(), [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [blocked, setBlocked] = useState(false), [error, setError] = useState('');
  async function save() {
    if (!confirmed || busy || blocked) return;
    setBusy(true); setError(''); let completed = false;
    try {
      await (pageBinding(viewer)?.http??createWebHttpClient({ context: () => ({ scope: viewer.scope, csrf: viewer.csrf, adminCsrf: initial.adminCsrf }) })).requestContract('POST /api/v2/admin/music-access', { body: { enabled: !initial.enabled, revision: initial.revision, confirm: true } });
      completed = true;
      await client.invalidateQueries({ queryKey: ['private'], predicate: query => query.queryKey[2] === 'music-access' || query.queryKey[2] === 'search' });
      await reload();
    } catch (failure) { setBlocked(true); setError(completed ? uiText("設定已保存。畫面更新失敗，請重新讀取設定。") : failure instanceof Error ? errorText(failure) : uiText('未收到設定修改的回覆。請重新讀取設定。')); }
    finally { setBusy(false); }
  }
  return <Surface className="detail auth-panel"><Text role="status">成分必填：{initial.enabled ? '已開啟' : '已關閉'}</Text>
    <Text>開啟後，須登入並保存至少一個成分詞條，才能查看活動、報名及同好資料。既有已保存成分可直接沿用，QQ 與性別仍為選填。</Text>
    <Checkbox checked={confirmed} disabled={busy || blocked} onChange={event => setConfirmed(event.target.checked)} label={initial.enabled ? '確認關閉成分門檻' : '確認開啟，未保存成分的人須先填寫才能查看與報名'}/>
    <div className="onboarding-actions"><Button disabled={!confirmed || blocked} loading={busy} onClick={() => void save()}>{initial.enabled ? '關閉成分門檻' : '開啟成分門檻'}</Button><Button variant="secondary" disabled={busy} onClick={() => void reload()}>重新讀取設定</Button></div>
    {error && <Text role="alert">{error}</Text>}
  </Surface>;
}
