import {pageDraftKey} from './page-binding';
import {decodeViewerDraft} from './page-draft';
import { useMusicCatalogQuery } from './music-catalog-query';
import { reportOperationFailure } from './operation-failure';
import { onboardingQuery } from './onboarding-reminder';
import { musicAccessQuery } from './music-access';
import { refreshProfileName } from './profile-name-cache';
import { useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { AnimePreference, MusicCatalog, Onboarding, OnboardingCommand, SaveMyAnime } from '@qgroup/contracts';
import type { Member } from './member-access';
import { MemberAccess } from './member-access';
import { authHttp } from './auth-session';
import { scopedHttp } from './http';
import { ApiError } from './api';
import { Failure, InfoNotice, LoadingNotice, WarningNotice } from './shared';
import { PageHeader } from './kimi-ui';
import { Button, Checkbox, Field, SearchInput, Select } from './beta-compatible-controls';
import { BetaSurface } from './beta-dialog';
import { useDurableRecord } from './durable-record';
import { openDraft } from './draft-store';
import { DraftFeedback } from './draft-feedback';
import { DraftLeaveConfirmation } from './draft-navigation';
import { sameMusicSelections } from './draft-equality';
import { categoryLabel } from './music-category';
import { MusicTranslation } from './music-name-display';
import { errorText, uiText } from './language';
import { onboardingPath, onboardingReturn } from './onboarding-path';
import { announceAccountChange } from './account-session';
import { createMusicSearchRank } from '@qgroup/domain';
import { OnboardingDraft as Draft, OnboardingOperation as Operation, onboardingDraftKey, type OnboardingValue } from './onboarding-record';
import './onboarding.css';

const failureText = (error: unknown) => error instanceof Error ? errorText(error) : uiText('操作失敗，請重試。');
type State = z.infer<typeof Onboarding>;
type CommandInput = z.infer<typeof OnboardingCommand> extends infer T ? T extends { command: string } ? Omit<T, 'revision' | 'musicEpoch'> : never : never;
const steps = ['identity', 'basics', 'main', 'sub', 'complete', 'anime'] as const;
const stepNames = { identity: uiText('確認成分'), basics: uiText('基本資料'), main: uiText('選擇領域'), sub: uiText('選擇細分'), complete: uiText('基礎完成'), anime: uiText('番劇記錄') };
type Value = OnboardingValue;
type ReturnToOriginal = (destination:string,scope:string)=>void;
function draftFor(state: State, nickname: string, returnTo: string): Value {
  return { profileId: state.profile?.id ?? null, musicEpoch: state.musicEpoch, revision: state.profile?.revision ?? 0,
    fieldsRevision: state.fields?.revision ?? 0, contactRevision: state.contact?.revision ?? 0,
    name: state.fields?.name ?? nickname, gender: state.fields?.gender ?? '', genderPublic: state.fields?.genderPublic ?? false,
    contactQQ: state.contact?.contactQQ ?? '', selections: state.profile?.selections ?? [], returnTo: onboardingReturn(returnTo), viewStep: state.step, entryDraft: null };
}

export function WelcomePage({onReturn,returnAfterMusic=false}:{onReturn?:ReturnToOriginal;returnAfterMusic?:boolean}={}) {
  return <MemberAccess>{viewer => <Loader key={viewer.scope + ':' + viewer.musicEpoch} viewer={viewer} onReturn={onReturn} returnAfterMusic={returnAfterMusic}/>}</MemberAccess>;
}
function Loader({ viewer,onReturn,returnAfterMusic }: { viewer: Member;onReturn?:ReturnToOriginal;returnAfterMusic:boolean }) {
  const musicCatalogQuery=useMusicCatalogQuery();
  const state = useQuery(onboardingQuery(viewer));
  const access = useQuery(musicAccessQuery(viewer));
  const editorDraft = useQuery({ queryKey: ['private', viewer.scope, 'onboarding-editor-draft', viewer.musicEpoch], queryFn: async () => {
    const row = await openDraft(pageDraftKey(viewer,'qgroup:rebuild:music:v1:' + viewer.scope), viewer.scope);
    if (!row.raw) return false;
    try {
      const value = decodeViewerDraft(row.raw,viewer,raw=>z.object({ musicEpoch: z.number(), selections: z.array(z.object({ entryId: z.string(), level: z.number() })), requestKey: z.string().optional() }).parse(JSON.parse(raw)),value=>!!value.requestKey);
      return value.musicEpoch === viewer.musicEpoch && (!!value.requestKey || !sameMusicSelections(value.selections, state.data?.profile?.selections ?? []));
    } catch { return true; }
  }, enabled: !!state.data });
  const catalog = useQuery(musicCatalogQuery);
  if (state.isPending || catalog.isPending || access.isPending) return <LoadingNotice>正在讀取成分引導…</LoadingNotice>;
  if (state.error || catalog.error || access.error) return <Failure error={state.error ?? catalog.error ?? access.error!} retry={() => { void state.refetch(); void catalog.refetch(); void access.refetch(); }}/>;
  return <>{editorDraft.data && <WarningNotice announce>一般編輯頁仍有成分原稿或待確認操作。<Link to="/me/music">回編輯頁核對</Link></WarningNotice>}<Wizard viewer={viewer} initial={state.data} entries={catalog.data.entries} required={access.data.enabled} onReturn={onReturn} returnAfterMusic={returnAfterMusic}/></>;
}
function Wizard({ viewer, initial, entries, required,onReturn,returnAfterMusic }: { viewer: Member; initial: State; entries: z.infer<typeof MusicCatalog>['entries']; required: boolean;onReturn?:ReturnToOriginal;returnAfterMusic:boolean }) {
  const beta=useContext(BetaSurface)!==null;
  const [params] = useSearchParams(), navigate = useNavigate(), client = useQueryClient();
  const requestedReturn = params.get('returnTo'), [saved, setSaved] = useState(initial), [message, setMessage] = useState('');
  const [step, setStepState] = useState<State['step']>(initial.step), [search, setSearch] = useState(''), [creating, setCreating] = useState(false), [newName, setNewName] = useState(''), [newCategory, setNewCategory] = useState('其他');
  const [animeSearch, setAnimeSearch] = useState('');
  const heading = useRef<HTMLHeadingElement>(null), [visibleChoices, setVisibleChoices] = useState(36), choiceId = useId(), choiceFocus = useRef<string | null>(null);
  useEffect(() => { heading.current?.focus(); }, [step]);
  useEffect(() => setVisibleChoices(36), [step, search]);
  const [serverChanged, setServerChanged] = useState(false);
  const currentState = useRef(saved); currentState.current = saved;
  function updateSaved(next: State) { currentState.current = next; setSaved(next); }
  const baseline = () => draftFor(saved, viewer.nickname, requestedReturn ?? (beta?'/beta/activities':'/activities'));
  const dirty = (value: Value) => {
    const before = draftFor(saved, viewer.nickname, value.returnTo);
    return value.entryDraft !== null || value.profileId !== before.profileId || value.name !== before.name || value.gender !== before.gender || value.genderPublic !== before.genderPublic || value.contactQQ !== before.contactQQ || !sameMusicSelections(value.selections, before.selections);
  };
  const leaving = useRef(false);
  const record = useDurableRecord<Value>({ blocking: () => !leaving.current, key: onboardingDraftKey(viewer.scope, viewer.musicEpoch), scope: viewer.scope, seed: baseline,
    parse: raw => {
      const value = Draft.parse(JSON.parse(raw));
      if (value.musicEpoch !== viewer.musicEpoch) throw Error('music epoch');
      const recovered = !value.pending && value.profileId === null && saved.profile !== null && value.viewStep === 'identity'
        && value.name === viewer.nickname && !value.gender && !value.genderPublic && !value.contactQQ && !value.selections.length && !value.entryDraft;
      if (recovered) return draftFor(saved, viewer.nickname, requestedReturn ?? value.returnTo);
      return !value.pending && !dirty(value) ? { ...draftFor(saved, viewer.nickname, requestedReturn ?? value.returnTo), viewStep: value.viewStep } : value;
    },
    dirty, pending: value => !!value.pending });
  const draft = record.value, locked = record.locked || serverChanged;
  useEffect(() => {
    if (!choiceFocus.current) return;
    const button = document.getElementById(choiceId + '-' + choiceFocus.current);
    choiceFocus.current = null;
    (button ?? heading.current)?.focus();
  }, [draft.selections, choiceId]);
  const current = useRef(draft); current.current = draft;
  function replace(value: Value) { current.current = value; record.replace(value); }
  useEffect(() => { if (!record.loading) { setStepState(draft.viewStep); setCreating(!!draft.entryDraft); setNewName(draft.entryDraft?.name ?? ''); setNewCategory(draft.entryDraft?.category ?? '其他'); } }, [record.loading, record.epoch]);
  function setStep(value: State['step']) { record.change({ ...draft, viewStep: value, entryDraft: null }); setStepState(value); setSearch(''); setCreating(false); }
  useEffect(() => {
    if (initial.revision === saved.revision && initial.profile?.revision === saved.profile?.revision) return;
    if (record.dirty || record.busy) { if (!record.busy) setServerChanged(true); return; }
    updateSaved(initial); record.change(draftFor(initial, viewer.nickname, draft.returnTo)); setStep(initial.step);
  }, [initial]);
  const mine = useQuery({ queryKey: ['private', viewer.scope, 'music-entries', viewer.musicEpoch], queryFn: () => scopedHttp(viewer).requestContract('GET /api/v2/me/music/entries', {}), enabled: step === 'main' || step === 'sub' });
  const animeCatalog = useQuery({ queryKey: ['private', viewer.scope, 'anime-catalog'], queryFn: () => scopedHttp(viewer).requestContract('GET /api/v2/anime', {}), enabled: step === 'anime' });
  const anime = useQuery({ queryKey: ['private', viewer.scope, 'anime'], queryFn: () => scopedHttp(viewer).requestContract('GET /api/v2/me/anime', {}), enabled: step === 'anime' });
  const rank = useMemo(() => createMusicSearchRank(entries), [entries]);
  const kind = step === 'main' ? 'main' : 'sub', selected = new Map(draft.selections.map(row => [row.entryId, row.level]));
  const mainCount = entries.filter(entry => entry.kind === 'main' && selected.has(entry.id)).length, subCount = entries.filter(entry => entry.kind === 'sub' && selected.has(entry.id)).length;
  const matches = entries.filter(entry => entry.kind === kind && (!search.trim() || Number.isFinite(rank(entry.id, search)))).sort((a, b) => search.trim() ? rank(a.id, search) - rank(b.id, search) : b.count - a.count);
  const choices = matches.filter(entry => !selected.has(entry.id));
  const chosen = draft.selections.flatMap(row => {
    const entry = entries.find(entry => entry.id === row.entryId && entry.kind === kind);
    return entry ? [entry] : [];
  });
  const similar = entries.filter(entry => newName.trim() && Number.isFinite(rank(entry.id, newName))).slice(0, 5);
  const returnTo = onboardingReturn(requestedReturn ?? draft.returnTo);
  function edit(patch: Partial<Value>) { record.change({ ...draft, ...patch, returnTo }); setMessage(''); }
  function toggle(id: string, keyboard: boolean) {
    if (locked) return;
    if (selected.has(id)) { choiceFocus.current = keyboard ? id : null; edit({ selections: draft.selections.filter(row => row.entryId !== id) }); }
    else if ((kind === 'main' ? mainCount >= 5 : subCount >= 15) || selected.size >= 20) setMessage(uiText('領域最多 5 項、細分最多 15 項，合計最多 20 項。'));
    else { choiceFocus.current = keyboard ? id : null; edit({ selections: [...draft.selections, { entryId: id, level: 3 }] }); }
  }
  async function run(operation: z.infer<typeof Operation>, patch?: (value: Value, next: State, result: unknown) => Value) {
    if (!record.begin()) return false;
    const before = current.current;
    const pending = before.pending ?? { ...operation, key: crypto.randomUUID() }, original = { ...before, returnTo, pending };
    let accepted = false; setMessage('');
    try {
      if (!await record.persist(original) || !record.active.current) return false;
      replace(original);
      const http = authHttp(viewer);
      const result = pending.kind === 'onboarding' ? await http.requestContract('POST /api/v2/me/onboarding', { body: pending.input, requestId: pending.key, requestScope: viewer.scope })
        : pending.kind === 'selections' ? await http.requestContract('PUT /api/v2/me/music', { body: pending.input, requestId: pending.key, requestScope: viewer.scope })
        : pending.kind === 'entry' ? await http.requestContract('POST /api/v2/me/music/entries', { body: pending.input, requestId: pending.key, requestScope: viewer.scope })
        : await http.requestContract('POST /api/v2/me/anime', { body: pending.input, requestId: pending.key, requestScope: viewer.scope });
      accepted = true;
      const next = await scopedHttp(viewer).requestContract('GET /api/v2/me/onboarding', {});
      if (!record.active.current) return false;
      const baseline = draftFor(next, viewer.nickname, returnTo);
      let value: Value = { ...original, profileId: baseline.profileId, revision: baseline.revision,
        fieldsRevision: baseline.fieldsRevision, contactRevision: baseline.contactRevision, pending: undefined };
      if (pending.kind === 'selections') value.selections = baseline.selections;
      if (pending.kind === 'onboarding') {
        if (pending.input.command !== 'reminder') value.viewStep = next.step;
        if (pending.input.command === 'basics') value = { ...value, name: baseline.name, gender: baseline.gender,
          genderPublic: baseline.genderPublic, contactQQ: baseline.contactQQ };
      }
      if (patch) value = patch(value, next, result);
      if (pending.kind === 'entry') {
        value = { ...value, entryDraft: null };
        const id = (result as { id: string }).id;
        if (!value.selections.some(row => row.entryId === id)) value = { ...value, selections: [...value.selections, { entryId: id, level: 3 }] };
      }
      if (!await record.persist(value, false, uiText('操作已成功，但本機記錄失敗。請重新載入頁面。'))) throw Error('storage');
      updateSaved(next); replace(value); setServerChanged(false);
      if (pending.kind === 'onboarding') setStepState(value.viewStep);
      if (pending.kind === 'entry') { setCreating(false); setSearch(''); setNewName(''); }
      client.setQueryData(onboardingQuery(viewer).queryKey, next);
      void client.invalidateQueries({ queryKey: ['music-catalog'] });
      for (const key of ['music', 'music-fields', 'music-contact', 'music-entries', 'member-music', 'music-share', 'music-matches', 'music-circles', 'anime']) void client.invalidateQueries({ queryKey: ['private', viewer.scope, key] });
      if (pending.kind === 'onboarding' && pending.input.command === 'basics') refreshProfileName(client, viewer.scope);
      else if (pending.kind === 'selections' || pending.kind === 'onboarding') announceAccountChange();
      setMessage(uiText('已保存。')); return true;
    } catch (error) {
      if (!record.active.current) return false;
      if (!accepted && error instanceof ApiError && error.status < 500 && error.status !== 429) {
        const value = { ...original, pending: undefined }; if (await record.persist(value)) replace(value);
        if (['ONBOARDING_CHANGED', 'REVISION_CONFLICT', 'MUSIC_FIELDS_CHANGED', 'CONTACT_CHANGED', 'PROFILE_ERASED'].includes(error.code)) setServerChanged(true);
        setMessage(failureText(error));
      } else reportOperationFailure(setMessage, error, accepted, uiText('重試'));
      return false;
    } finally { if (record.active.current) record.setBusy(false); }
  }
  function command(input: CommandInput) {
    return run({ kind: 'onboarding', input: OnboardingCommand.parse({ ...input, revision: currentState.current.revision, musicEpoch: viewer.musicEpoch }) });
  }
  async function progress(nextStep: State['step']) {
    if (required && nextStep === 'complete' && !draft.selections.length) { setMessage(uiText('請至少選擇一個領域或細分詞條，再保存成分。')); return; }
    if (record.locked || serverChanged) return;
    let value = current.current;
    const baseline = draftFor(currentState.current, viewer.nickname, returnTo);
    if (value.name !== baseline.name || value.gender !== baseline.gender || value.genderPublic !== baseline.genderPublic || value.contactQQ !== baseline.contactQQ) {
      if (!await command({ command: 'basics', profileId: value.profileId, fieldsRevision: value.fieldsRevision,
        contactRevision: value.contactRevision, name: value.name, gender: value.gender,
        genderPublic: value.genderPublic, contactQQ: value.contactQQ, confirm: true })) return;
    }
    value = current.current;
    if (!sameMusicSelections(value.selections, currentState.current.profile?.selections ?? [])) {
      if (!value.selections.length) { setMessage(uiText('請至少保留一個詞條，或還原已保存的選擇。')); return; }
      if (!await run({ kind: 'selections', input: { profileId: value.profileId, musicEpoch: viewer.musicEpoch, revision: value.revision, selections: value.selections } })) return;
    }
    return command({ command: 'progress', step: nextStep });
  }
  async function rebase() {
    if (!record.begin()) return;
    try {
      const next = await scopedHttp(viewer).requestContract('GET /api/v2/me/onboarding', {});
      if (next.musicEpoch !== draft.musicEpoch || draft.profileId !== null && next.profile?.id !== draft.profileId) { setMessage(uiText('目前成分已改變。請保全原稿後重新開啟引導。')); return; }
      const value = { ...draft, profileId: next.profile?.id ?? null, revision: next.profile?.revision ?? 0, fieldsRevision: next.fields?.revision ?? 0, contactRevision: next.contact?.revision ?? 0 };
      if (await record.persist(value)) { updateSaved(next); replace(value); setServerChanged(false); client.setQueryData(onboardingQuery(viewer).queryKey, next); setMessage(uiText('已核對最新資料，原輸入保留；請確認後再保存。')); }
    } catch (error) { setMessage(failureText(error)); } finally { if (record.active.current) record.setBusy(false); }
  }
  async function leaveToOriginal() {
    if (leaving.current || !await record.canLeave() || leaving.current) return;
    leaving.current = true;
    if(onReturn)onReturn(returnTo,viewer.scope);
    else void navigate(returnTo, { replace: true });
  }
  async function finish() {
    if (required && !saved.profile?.selections.length) { setMessage(uiText('請先保存至少一個成分詞條，再返回原頁面。')); return; }
    if (!await command({ command: 'finish' })) return;
    await leaveToOriginal();
  }
  const returnedAfterMusic=useRef(false);
  useEffect(()=>{
    if(!returnAfterMusic||step!=='complete'||locked||record.dirty||!saved.profile?.selections.length)return;
    if(saved.status==='completed'){void leaveToOriginal();return;}
    if(returnedAfterMusic.current)return;
    returnedAfterMusic.current=true;
    void finish();
  },[returnAfterMusic,step,locked,record.dirty,saved.status,saved.profile?.selections.length]);
  const currentIndex = steps.indexOf(step);
  function choice(entry: z.infer<typeof MusicCatalog>['entries'][number]) {
    const active = selected.has(entry.id);
    return <div className={'onboarding-choice' + (active ? ' selected' : '')} key={entry.id}>
      <Button id={choiceId + '-' + entry.id} className="onboarding-choice-toggle" variant="ghost" aria-label={entry.name} aria-pressed={active} disabled={locked} onClick={event => toggle(entry.id, event.detail === 0)}>
        <span className="onboarding-choice-mark" aria-hidden="true">{active ? <Check size={14}/> : <Plus size={14}/>}</span>
        <span className="onboarding-choice-copy"><strong>{entry.name}</strong><MusicTranslation entry={entry}/>{entry.kind === 'sub' && <small>{categoryLabel(entry.category)}</small>}</span>
      </Button>
      {active && <div className="onboarding-choice-level"><span>喜歡程度</span><Select aria-label={entry.name + '喜歡程度'} value={selected.get(entry.id)} disabled={locked} onChange={event => edit({ selections: draft.selections.map(row => row.entryId === entry.id ? { ...row, level: Number(event.target.value) } : row) })}><option value="4">本命</option><option value="3">常聽</option><option value="2">聽過一些</option><option value="1">只聽過幾首</option></Select></div>}
    </div>;
  }
  return <div className={beta?'onboarding-page':'kimi page onboarding-page'}>{beta?<h1>成分設定</h1>:<PageHeader title="成分設定"/>}
    {required && (beta?<p className="beta-gate-help">保存至少一個領域或細分詞條後，即可查看與報名。聯絡 QQ、性別及番劇記錄均為選填。</p>:<InfoNotice>為減少無關人員打擾、維持日音交流與活動秩序，請先填寫成分。保存至少一個領域或細分詞條後，即可返回原頁面查看與報名。QQ、性別及番劇記錄均為選填。</InfoNotice>)}
    <nav aria-label="成分設定進度">{beta?<p className="beta-onboarding-progress">{currentIndex<4?`第 ${currentIndex+1} / 4 步`:step==='anime'?'番劇（選填）':'基礎設定已完成'}</p>:<ol className="onboarding-steps">{steps.slice(0, 4).map((value, index) => <li key={value} aria-current={step === value ? 'step' : undefined} className={index < currentIndex ? 'done' : ''}><span>{index + 1}</span>{stepNames[value]}</li>)}</ol>}</nav>
    <section className="onboarding-panel" aria-labelledby="onboarding-title"><h2 id="onboarding-title" tabIndex={-1} ref={heading}>{stepNames[step]}</h2>
      {step === 'identity' && <><p>{saved.profile ? '目前已關聯成分：' + (saved.fields?.name ?? viewer.nickname) + '。' : '以前填過成分，可以先找回並關聯原資料。'}</p><div className="onboarding-actions"><Link className="button button-primary" to={'/me/music/recover?' + new URLSearchParams({ from: onboardingPath(returnTo) })} onClick={async event => { event.preventDefault(); if (await record.canLeave()) { leaving.current = true; void navigate('/me/music/recover?' + new URLSearchParams({ from: onboardingPath(returnTo) })); } }}>找回舊成分</Link><Button variant="secondary" disabled={locked} onClick={() => void command({ command: 'progress', step: 'basics' })}>{saved.profile ? '沿用目前成分' : '首次填寫成分'}</Button></div><Link to="/contact">忘記口令或關聯有誤，聯絡管理員</Link></>}
      {step === 'basics' && <form className="form-layout" onSubmit={event => { event.preventDefault(); void command({ command: 'basics', profileId: draft.profileId, fieldsRevision: draft.fieldsRevision, contactRevision: draft.contactRevision, name: draft.name, gender: draft.gender, genderPublic: draft.genderPublic, contactQQ: draft.contactQQ, confirm: true } as Omit<Extract<z.infer<typeof OnboardingCommand>, { command: 'basics' }>, 'revision' | 'musicEpoch'>); }}>
        <Field label="成分稱呼"><input autoComplete="nickname" value={draft.name} disabled={locked} onChange={event => edit({ name: event.target.value })}/></Field><p className="field-hint">QQ 暱稱與群名片不一致時，可填寫群友熟悉的暱稱，方便辨識；修改會同步站內稱呼與活動名冊，不必重新報名。</p>
        <Field label="聯絡 QQ（選填）"><input inputMode="numeric" value={draft.contactQQ} maxLength={24} disabled={locked || saved.contact?.source === 'legacy'} onChange={event => edit({ contactQQ: event.target.value })}/></Field><p className="field-hint">填寫後同好可用 QQ 查詢與比較成分；此欄位不驗證登入身份。{saved.contact?.source === 'legacy' && uiText('舊 QQ 須由管理員更正。')}</p>
        <Field label="性別（選填）"><Select aria-label="性別（選填）" value={['', 'female', 'male'].includes(draft.gender) ? draft.gender : ''} disabled={locked} onChange={event => edit({ gender: event.target.value, genderPublic: event.target.value ? draft.genderPublic : false })}><option value="">不填</option><option value="female">女</option><option value="male">男</option></Select></Field>
        <p className="field-hint">性別可作為分房安排的參考，也可以不填。</p>
        <Checkbox checked={draft.genderPublic} disabled={locked || !draft.gender} onChange={event => edit({ genderPublic: event.target.checked })} label="在成分卡公開性別"/>
        <p className="field-hint">未公開的性別不會提供給其他成分會員。</p>
        {!saved.profile && <p className="field-hint">繼續會建立新成分；如有舊資料，請先找回。</p>}
        <div className="onboarding-actions"><Button variant="secondary" type="button" disabled={locked} onClick={() => setStep('identity')}>上一步</Button><Button type="submit" disabled={locked}>保存並選擇領域</Button></div>
      </form>}
      {(step === 'main' || step === 'sub') && <>
        <p className="field-hint">{step === 'main' ? `已選 ${mainCount}／5 個領域` : `已選 ${subCount}／15 個細分`}，合計 {selected.size}／20 項。{required ? '領域與細分合計至少選一項。' : '可少選或略過。'}</p>
        <SearchInput label={step === 'main' ? '搜尋領域' : '搜尋細分'} value={search} onChange={setSearch} placeholder="搜尋原名、譯名或別名" disabled={locked}/>
        {chosen.length > 0 && <section className="onboarding-selected" aria-label={step === 'main' ? '已選領域' : '已選細分'}><h3>{step === 'main' ? '已選領域' : '已選細分'}<span>{chosen.length}</span></h3><div className="onboarding-selected-choices">{chosen.map(choice)}</div></section>}
        <div className="onboarding-choices">{choices.slice(0, visibleChoices).map(choice)}</div>
        <div className="onboarding-catalog-actions">{choices.length > visibleChoices && <Button variant="secondary" disabled={locked} onClick={() => setVisibleChoices(value => value + 36)}>顯示更多（剩餘 {choices.length - visibleChoices} 項）</Button>}
        {!matches.length && <p>沒有符合的詞條，可以換個名稱搜尋或自行新增。</p>}
        <Button variant="secondary" disabled={locked} onClick={() => { setCreating(true); setNewName(search); edit({ entryDraft: { kind, name: search, category: newCategory } }); }}><Plus size={15} aria-hidden="true"/>新增{step === 'main' ? '領域' : '細分'}</Button></div>
        {creating && <form className="onboarding-create form-layout" onSubmit={event => { event.preventDefault(); if (!mine.data) return; if ((kind === 'main' ? mainCount >= 5 : subCount >= 15) || selected.size >= 20) { setMessage(uiText('選擇已達上限，請先移除一項再新增。')); return; } void run({ kind: 'entry', input: { command: 'create', profileId: draft.profileId, musicEpoch: viewer.musicEpoch, name: newName, kind, category: kind === 'main' ? '领域' : newCategory, confirm: true } }); }}>
          <Field label={step === 'main' ? '新領域名稱' : '新細分名稱'}><input value={newName} disabled={locked} onChange={event => { setNewName(event.target.value); edit({ entryDraft: { kind, name: event.target.value, category: newCategory } }); }} maxLength={48}/></Field>
          {kind === 'sub' && <Field label="細分類別"><Select aria-label="細分類別" value={newCategory} disabled={locked} onChange={event => { setNewCategory(event.target.value); edit({ entryDraft: { kind, name: newName, category: event.target.value } }); }}>{mine.data?.categories.map(category => <option key={category} value={category}>{categoryLabel(category)}</option>)}</Select></Field>}
          {similar.length > 0 && <div><p>可能已有相關詞條：</p><div className="onboarding-actions">{similar.map(entry => <Button key={entry.id} variant="secondary" disabled={locked} onClick={() => { if (!selected.has(entry.id) && ((entry.kind === 'main' ? mainCount >= 5 : subCount >= 15) || selected.size >= 20)) { setMessage(uiText('選擇已達上限，請先移除一項。')); return; } edit({ entryDraft: null, viewStep: entry.kind === 'main' ? 'main' : 'sub', selections: selected.has(entry.id) ? draft.selections : [...draft.selections, { entryId: entry.id, level: 3 }] }); setStepState(entry.kind === 'main' ? 'main' : 'sub'); setCreating(false); }}>{entry.name}</Button>)}</div></div>}
          {mine.error && <Failure error={mine.error} retry={() => void mine.refetch()}/>}
          <p className="field-hint">{mine.data ? `已自建 ${mine.data.createdCounts[kind]}／${mine.data.limits[kind]} 項；新詞條會加入共用詞庫及你的選擇。` : '正在核對自建額度…'}</p>
          <div className="onboarding-actions"><Button type="button" variant="secondary" disabled={record.busy} onClick={() => { setCreating(false); edit({ entryDraft: null }); }}>取消新增</Button><Button type="submit" disabled={locked || !newName.trim() || !mine.data || mine.data.createdCounts[kind] >= mine.data.limits[kind]}>新增並選取</Button></div>
        </form>}
        <div className="onboarding-actions onboarding-bottom"><Button variant="secondary" disabled={locked} onClick={() => { setSearch(''); setCreating(false); setStep(step === 'main' ? 'basics' : 'main'); }}>上一步</Button><Button disabled={locked} onClick={() => { setSearch(''); void progress(step === 'main' ? 'sub' : 'complete'); }}>{step === 'main' ? mainCount ? '保存並選擇細分' : '略過領域，選擇細分' : subCount ? '保存基礎成分' : required && !selected.size ? '選擇詞條後完成' : '略過細分，完成基礎設定'}</Button></div>
        {record.dirty && <Button variant="text" disabled={locked} onClick={() => edit({ selections: saved.profile?.selections ?? [] })}>還原已保存的選擇</Button>}
      </>}
      {step === 'complete' && <><p>{saved.profile?.selections.length ? `已保存 ${saved.profile.selections.length} 項成分。` : required ? '尚未保存成分，請繼續編輯並至少選擇一個詞條。' : '目前未選擇詞條，可以稍後再填。'}</p><div className="onboarding-actions"><Button variant="secondary" disabled={locked} onClick={() => setStep(saved.basicsDone ? 'main' : saved.profile ? 'basics' : 'identity')}>繼續編輯成分</Button><Button variant="secondary" disabled={locked || required && !saved.profile?.selections.length} onClick={() => void command({ command: 'progress', step: 'anime' })}>繼續填番劇（選填）</Button><Button disabled={locked || required && !saved.profile?.selections.length} onClick={() => void finish()}>完成並返回</Button></div></>}
      {step === 'anime' && <>
        <p className="field-hint">先標記想看、正在看或看過的作品；進度與會唱歌曲可稍後補充。</p>
        <SearchInput label="搜尋番劇" value={animeSearch} onChange={setAnimeSearch} placeholder="搜尋番劇名稱或別名" disabled={locked}/>
        {animeCatalog.isPending || anime.isPending ? <LoadingNotice>正在讀取番劇…</LoadingNotice> : animeCatalog.error || anime.error ? <Failure error={animeCatalog.error ?? anime.error!} retry={() => { void animeCatalog.refetch(); void anime.refetch(); }}/> : animeCatalog.data && anime.data && <>
          <Checkbox label="向登入會員分享觀看與會唱標記，並參與番劇匹配" checked={anime.data.shared} disabled={locked} onChange={event => void run({ kind: 'anime', input: { command: 'sharing', revision: anime.data.revision, shared: event.target.checked } })}/>
          <div className="onboarding-anime-list">{animeCatalog.data.entries.filter(entry => [entry.title, entry.originalTitle, ...entry.aliases].some(name => name.toLowerCase().includes(animeSearch.toLowerCase()))).map(entry => {
            const preference = anime.data.preferences.find(row => row.entryId === entry.id) ?? AnimePreference.parse({ entryId: entry.id, status: 'unknown', liking: 0, progress: null, revision: 0 });
            return <div key={entry.id} className="onboarding-anime-row"><Link to={'/anime/' + entry.id}>{entry.title}</Link><Select aria-label={entry.title + '觀看狀態'} disabled={locked} value={preference.status} onChange={event => void run({ kind: 'anime', input: SaveMyAnime.parse({ ...preference, command: 'watch', status: event.target.value }) })}><option value="unknown">未標記</option><option value="planned">想看</option><option value="watching">正在看</option><option value="completed">看過</option><option value="paused">擱置</option><option value="dropped">棄番</option></Select><Select aria-label={entry.title + '喜歡程度'} disabled={locked} value={preference.liking} onChange={event => void run({ kind: 'anime', input: { ...preference, command: 'watch', liking: Number(event.target.value) } })}><option value="0">未評價</option><option value="1">普通</option><option value="2">喜歡</option><option value="3">很喜歡</option></Select></div>;
          })}</div>{!animeCatalog.data.entries.length && <p>番劇庫尚無作品，可以搜尋公開資料或手動新增。</p>}
        </>}
        <div className="onboarding-actions"><Link className="button button-secondary" to="/anime/new">找不到作品，新增番劇</Link><Link to="/me/anime">補充觀看進度與會唱歌曲</Link><Button disabled={locked || required && !saved.profile?.selections.length} onClick={() => void finish()}>完成並返回</Button></div>
      </>}
      {serverChanged && <><WarningNotice announce>資料已在其他頁面或裝置更新，請先核對。</WarningNotice><Button variant="secondary" disabled={record.busy || !!draft.pending} onClick={() => void rebase()}>核對最新資料，保留輸入</Button></>}
      {draft.pending && <Button loading={record.busy} disabled={record.unavailable} onClick={() => void run(draft.pending!)}>重試</Button>}
      {message && <p role="status" aria-live="polite">{message}</p>}
      <DraftFeedback form={record} navigation={false} placement={beta?'inline':'floating'}/><DraftLeaveConfirmation form={record}/>
    </section>
    {!required && step !== 'complete' && step !== 'anime' && <div className="onboarding-exit"><Button variant="text" disabled={locked} onClick={async () => { if (await command({ command: 'reminder', reminder: 'snoozed' })) await leaveToOriginal(); }}>稍後填寫，返回原頁面</Button><Button variant="text" disabled={locked} onClick={() => void finish()}>略過設定</Button></div>}
  </div>;
}

