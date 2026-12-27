import { reportOperationFailure } from './operation-failure';
import './kimi/generated/music.css';
import { useOperationMessage } from './operation-message';
import { MusicQQPrompt } from './music-qq-prompt';
import { errorText, uiText } from './language';
import { useEffect, useState } from 'react';
import { useDurableRecord } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { sameDraftValue } from './draft-equality';
import { Link } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Surface, Text } from 'yahha-ui';
import { Button, Field, Select, Checkbox } from './kimi-ui';
import { z } from 'zod';
import { MusicFields, SaveMusicFields } from '@qgroup/contracts';
import { ApiError } from './api';
import { scopedHttp } from './http';
import { authHttp } from './auth-session';
import { refreshProfileName } from './profile-name-cache';
import { MusicMemberAccess, type Member } from './member-access';
import { Failure, LoadingNotice, PageIntro } from './shared';
type Fields = z.infer<typeof MusicFields>;
const GenderChoice = z.enum(['', 'female', 'male', 'custom']);
const Draft = z.object({ profileId: z.string(), musicEpoch: z.number().int().min(0), revision: z.number().int().min(0), name: z.string(), note: z.string(), genderChoice: GenderChoice, genderCustom: z.string(), genderPublic: z.boolean(), pending: z.object({ key: z.string().uuid(), input: SaveMusicFields }).strict().optional() }).strict();
type DraftValue = z.infer<typeof Draft>;
function draftFor(fields: Fields, epoch: number): DraftValue {
  const builtIn = ['', 'female', 'male'].includes(fields.gender);
  return { profileId: fields.profileId, musicEpoch: epoch, revision: fields.revision, name: fields.name, note: fields.note, genderChoice: builtIn ? GenderChoice.parse(fields.gender) : 'custom', genderCustom: builtIn ? '' : fields.gender, genderPublic: fields.genderPublic };
}
const valueOf = (draft: DraftValue) => ({ profileId: draft.profileId, musicEpoch: draft.musicEpoch, revision: draft.revision, name: draft.name, note: draft.note, gender: draft.genderChoice === 'custom' ? draft.genderCustom : draft.genderChoice, genderPublic: draft.genderPublic });
export function MusicFieldsPage() {
  return <><PageIntro title="成分資料" back={<Link className="back-link" to="/me/music">回到我的成分</Link>}/><MusicMemberAccess purpose={uiText("編輯成分資料")}>{viewer => <Loader key={viewer.scope + ':' + viewer.musicEpoch} viewer={viewer} />}</MusicMemberAccess></>;
}
function Loader({ viewer }: { viewer: Member }) {
  const query = useQuery({ queryKey: ['private', viewer.scope, 'music-fields', viewer.musicEpoch], queryFn: () => scopedHttp(viewer).requestContract('GET /api/v2/me/music/fields', {}), refetchOnWindowFocus: false });
  return query.isPending ? <LoadingNotice>正在讀取成分資料…</LoadingNotice> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : <Editor viewer={viewer} initial={query.data} />;
}
export function useMusicFields({ viewer, initial }: { viewer: Member; initial: Fields }) {
  const client = useQueryClient(); const storageKey = 'qgroup:rebuild:music:fields:v1:' + viewer.scope + ':' + viewer.musicEpoch + ':' + initial.profileId;
  const [saved, setSaved] = useState(initial), [message, setMessage] = useOperationMessage(), [comparison, setComparison] = useState(false);
  const isDirty=(value:DraftValue)=>!sameDraftValue({...valueOf(value),revision:0},{...valueOf(draftFor(saved,viewer.musicEpoch)),revision:0});
  const record = useDurableRecord({key:storageKey,scope:viewer.scope,seed:()=>draftFor(saved,viewer.musicEpoch),parse:raw=>{
    const value=Draft.parse(JSON.parse(raw));if(value.profileId!==initial.profileId||value.musicEpoch!==viewer.musicEpoch||value.pending&&(value.pending.input.profileId!==value.profileId||value.pending.input.musicEpoch!==value.musicEpoch))throw Error('profile target');return !value.pending&&!isDirty(value)?draftFor(saved,viewer.musicEpoch):value;
  },dirty:isDirty,pending:value=>!!value.pending});
  const {value:draft,replace:setDraft,busy,setBusy,active,dirty,locked,persist,begin,unavailable}=record;
  useEffect(()=>setComparison(false),[record.epoch]);
  function edit(patch: Partial<DraftValue>) { record.change({ ...draft, ...patch }); setMessage(''); }
  async function save() {
    if (busy || unavailable) return false;
    const input = SaveMusicFields.safeParse(valueOf(draft)); if (!input.success) { setMessage(uiText("請檢查欄位內容。"), 'error'); return false; }
    const operation = draft.pending ?? { key: crypto.randomUUID(), input: input.data }; const pending = { ...draft, pending: operation };
    if(!begin())return false;if(!await persist(pending)||!active.current){if(active.current)setBusy(false);return false;}
    setDraft(pending);setMessage('');let accepted=false;
    try {
      const result = await authHttp(viewer).requestContract('PUT /api/v2/me/music/fields', { body: operation.input, requestId: operation.key, requestScope: viewer.scope }); accepted = true;
      const latest = await scopedHttp(viewer).requestContract('GET /api/v2/me/music/fields', {});
      const next = draftFor(latest, viewer.musicEpoch);if(!active.current)return false;if(!await persist(next,false,uiText("操作已成功，但本機未能記錄結果；請重新讀取結果。")))throw Error('storage'); setDraft(next); setSaved(latest); setComparison(false);
      client.setQueryData(['private', viewer.scope, 'music-fields', viewer.musicEpoch], latest);
      void client.invalidateQueries({ queryKey: ['private', viewer.scope, 'music'] });
      void client.invalidateQueries({ queryKey: ['private', viewer.scope, 'member-music'] });
      void client.invalidateQueries({ queryKey: ['private', viewer.scope, 'music-matches'] });
      void client.invalidateQueries({ queryKey: ['private', viewer.scope, 'music-circles'] });
      void client.invalidateQueries({ queryKey: ['private', viewer.scope, 'music-comparison'] });
      void client.invalidateQueries({ queryKey: ['private', viewer.scope, 'music-share'] });
      void client.invalidateQueries({ queryKey: ['private', viewer.scope, 'music-trend-members'] });
      void client.invalidateQueries({ queryKey: ['private', viewer.scope, 'music-entry-members'] });
      void client.invalidateQueries({ queryKey: ['music-catalog'] }); refreshProfileName(client, viewer.scope);
      setMessage(result.revision === latest.revision ? uiText("成分資料已保存。") : uiText("已保存，資料已再次變更；請核對目前內容。"), result.revision === latest.revision ? 'success' : 'info');
      return true;
    } catch (error) {
      if(!active.current)return false;
      if (!accepted && error instanceof ApiError && error.status < 500 && error.status !== 429) { const next={...pending,pending:undefined};if(await persist(next))setDraft(next); setMessage(errorText(error), 'error'); }
      else reportOperationFailure(setMessage, error, accepted, uiText('重試保存資料'));
      return false;
    } finally { if(active.current)setBusy(false); }
  }
  async function rebase() {
    if(locked||!begin())return;
    try {
      const latest = await scopedHttp(viewer).requestContract('GET /api/v2/me/music/fields', {});
      if (latest.profileId !== draft.profileId) throw new Error('目前成分已改變，請保留原稿後重新開啟目前成分。');
      const next = { ...draft, revision: latest.revision }; if(!active.current||!await persist(next))return;setDraft(next); setSaved(latest); setComparison(true); setMessage(uiText("已取得目前資料；輸入仍保留，請核對後再保存。"));
    } catch (error) { if(active.current)setMessage(error instanceof Error ? errorText(error) : uiText("讀取失敗"), 'error'); } finally { if(active.current)setBusy(false); }
  }
  return {saved, message, comparison, record, draft, dirty, locked, busy, unavailable, edit, save, rebase};
}
function Editor({ viewer, initial }: { viewer: Member; initial: Fields }) {
  const {saved, message, comparison, record, draft, dirty, locked, busy, unavailable, edit, save, rebase} = useMusicFields({viewer,initial});
  return <>
    {comparison && <Surface aria-label="目前已保存的成分資料"><h2>目前已保存的成分資料</h2><dl><dt>成分稱呼</dt><dd>{saved.name}</dd><dt>性別</dt><dd>{saved.gender === 'female' ? '女' : saved.gender === 'male' ? '男' : saved.gender || '不填'} · {saved.genderPublic ? '公開' : '不公開'}</dd><dt>私人留言</dt><dd>{saved.note || '未填寫'}</dd></dl></Surface>}
    <div className="settings-grid music-profile-settings"><section className="form-section"><div className="section-heading"><div><h2>我的 QQ</h2></div></div><MusicQQPrompt viewer={viewer} showNumber/><div className="settings-navigation"><Link to="/me/music/contact">聯絡 QQ</Link></div></section><Surface className="form-section"><div className="section-heading"><span>資料</span><div><h2>資料與可見性</h2></div></div><form className="form-layout" onSubmit={event => { event.preventDefault(); void save(); }}>
      <Field label="成分稱呼"><input value={draft.name} maxLength={Math.max(48, initial.name.length)} disabled={locked} onChange={event => edit({ name: event.target.value })} aria-describedby="music-name-help" /></Field><Text id="music-name-help">1–24 字。修改會同步站內稱呼與活動名冊，不必重新報名。</Text>
      <Field label="性別"><Select id="music-gender" value={draft.genderChoice === 'custom' ? '' : draft.genderChoice} disabled={locked} onChange={event => { const choice = GenderChoice.parse(event.target.value); edit({ genderChoice: choice, genderPublic: choice ? draft.genderPublic : false }); }}><option value="">不填</option><option value="female">女</option><option value="male">男</option></Select></Field>
      <Checkbox className="consent" checked={draft.genderPublic} disabled={locked || !draft.genderChoice} onChange={event => edit({ genderPublic: event.target.checked })} label={<><span>在成分卡公開性別</span></>} /><Text>未公開的性別不會提供給其他成分會員。</Text>
      <Field className="form-span-full" label="私人留言"><textarea id="music-private-note" rows={3} maxLength={Math.max(280, initial.note.length)} value={draft.note} disabled={locked} onChange={event => edit({ note: event.target.value })} aria-describedby="music-note-help" /></Field><Text id="music-note-help">最多 140 字，可清空。成分會員的所選排序推薦首位可顯示你的留言；成分卡與比較頁僅對預設排序將你列為首位的會員顯示。資料較少的推薦不顯示留言。</Text>
      <div className="form-actions">{dirty && !draft.pending && <Button type="button" variant="secondary" disabled={locked} onClick={() => void rebase()}>核對目前成分資料，保留輸入</Button>}<Button type="submit" loading={busy} disabled={!dirty || unavailable}>{draft.pending ? '重試保存資料' : '保存成分資料'}</Button></div>
    </form>
      <DraftFeedback form={{...record,message:message||record.message}}/>
    </Surface></div></>;
}
