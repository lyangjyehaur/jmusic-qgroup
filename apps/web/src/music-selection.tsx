import {pageBinding} from './page-binding';
import { reportOperationFailure } from './operation-failure';
import './music-save-dock.css';
import './kimi/generated/music.css';
import { useMusicCatalogQuery } from './music-catalog-query';
import { useOperationMessage } from './operation-message';
import { errorText, uiText } from './language';
import { createContext, useContext, useEffect, useState } from 'react';
import { useLocation, useSearchParams } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { MusicCatalog, Profile, SaveProfile, Selection, type MusicProfile } from '@qgroup/contracts';
import { ApiError } from './api';
import { createWebHttpClient } from './http';
import { Failure, LoadingNotice, useSession } from './shared';
import { musicPeopleReturn, musicTrendReturn } from './music-return';
import { announceAccountChange } from './account-session';
import { useDurableRecord } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { DraftLeaveConfirmation } from './draft-navigation';
import type { Member } from './member-access';
import { DiscoveryLayer } from './discovery-dialog';
import { MusicSaveDock, musicSaveDockVisible } from './music-save-dock';
import { FeedbackLayer } from './feedback-layer';
import { MusicLevelPicker } from './music-level-picker';
import { sameMusicSelections } from './draft-equality';
type CatalogEntry = z.infer<typeof MusicCatalog>['entries'][number];
const isWorkspace = (pathname: string) => pathname === '/search' || pathname === '/music' || pathname === '/music/trends' || pathname === '/me/music' || pathname === '/me/music/share' || /^\/music\/entries\/[^/]+$/.test(pathname) || pathname === '/people' || /^\/people\/m_[a-f0-9]{24,40}(?:\/compare)?$/.test(pathname);
const Draft = z.object({ profileId: z.string().nullable().default(null), musicEpoch: z.number().int().min(0).default(0), revision: z.number().int().min(0), selections: z.array(Selection).max(20), requestKey: z.string().uuid().optional() }).strict();
type DraftValue = z.infer<typeof Draft>;
function useMusicSelection({ viewer, initial, entries }: { viewer: Member; initial: MusicProfile; entries: CatalogEntry[] }) {
  const http=(pageBinding(viewer)?.http??createWebHttpClient({context:()=>({scope:viewer.scope,csrf:viewer.csrf})}));
  const storageKey = 'qgroup:rebuild:music:v1:' + viewer.scope;
  const [saved,setSaved]=useState(initial),[message,setMessage]=useOperationMessage();
  const [conflict,setConflict]=useState(false),[reviewed,setReviewed]=useState(false);
  const [operation,setOperation]=useState<'save'|'read'|null>(null);
  const [levelEntryId,setLevelEntryId]=useState<string|null>(null);
  const location=useLocation();
  useEffect(()=>setLevelEntryId(null),[location.key]);
  const fallback=(profile:MusicProfile):DraftValue=>({profileId:profile?.id??null,musicEpoch:viewer.musicEpoch,revision:profile?.revision??0,selections:profile?.selections??[]});
  const record=useDurableRecord<DraftValue>({key:storageKey,scope:viewer.scope,seed:()=>fallback(saved),parse:raw=>{
    const value=Draft.parse(JSON.parse(raw)),baseline=fallback(initial);
    if(value.musicEpoch!==viewer.musicEpoch)throw Error('music epoch');
    const sameSavedChoices=!value.requestKey&&value.profileId===baseline.profileId&&sameMusicSelections(value.selections,baseline.selections);
    const untouchedBlank=!value.requestKey&&value.profileId===null&&value.revision===0&&!value.selections.length;
    if(sameSavedChoices||untouchedBlank)return baseline;
    // First-time drafts keep their null target until explicit rebase; replaced profiles stay blocked.
    if(value.profileId!==null&&value.profileId!==baseline.profileId)throw Error('profile target');return value;
  },dirty:value=>value.profileId!==(saved?.id??null)||value.musicEpoch!==viewer.musicEpoch||!sameMusicSelections(value.selections,saved?.selections??[]),pending:value=>!!value.requestKey,
  blocking:({nextLocation})=>!isWorkspace(nextLocation.pathname)});
  const {value:draft,replace:setDraft,busy:sending,setBusy:setSending,active:mounted,dirty,locked,unavailable,begin,persist}=record;
  const [params]=useSearchParams(),from=params.get('from');
  const validReturn=from==='/welcome'?from:from&&/^\/(?:beta\/)?activities\/[^/?#]+(?:#participants)?$/.test(from)?from:musicPeopleReturn(from)??musicTrendReturn(from);
  const [returnTo,setReturnTo]=useState(validReturn);
  useEffect(()=>{if(validReturn)setReturnTo(validReturn);},[validReturn]);
  const queryClient=useQueryClient();
  // A term can explicitly create a blank profile while this controller stays mounted.
  useEffect(()=>{
    if(dirty||locked||record.saving||!initial||(saved&&(initial.id!==saved.id||initial.revision<=saved.revision)))return;
    record.change(fallback(initial));setSaved(initial);
  },[initial,saved,dirty,locked,record.saving]);
  const selected=new Map(draft.selections.map(s=>[s.entryId,s.level])),mainCount=entries.filter(e=>e.kind==='main'&&selected.has(e.id)).length,subCount=entries.filter(e=>e.kind==='sub'&&selected.has(e.id)).length;
  // A resumed draft can already be stale before its first save. Pending requests
  // must always confirm the original operation, even if a newer revision exists.
  const latestKnown=initial&&(initial.revision>(saved?.revision??-1))?initial:saved;
  const needsRebase=!draft.requestKey&&(conflict||draft.profileId!==(latestKnown?.id??null)||draft.revision!==(latestKnown?.revision??0));
  function edit(next:DraftValue){record.change(next);setMessage('');}
  function toggle(entry:CatalogEntry){
    if(locked)return;
    if(selected.has(entry.id))setLevelEntryId(entry.id);
    else if((entry.kind==='main'&&mainCount>=5)||(entry.kind==='sub'&&subCount>=15)||selected.size>=20)setMessage(uiText("領域最多 5 項、細分最多 15 項，合計最多 20 項。"));
    else {
      edit({...draft,selections:[...draft.selections,{entryId:entry.id,level:3}]});
      setLevelEntryId(entry.id);
    }
  }
  async function save(){
    if(unavailable||sending||needsRebase)return;
    const parsed=SaveProfile.safeParse({profileId:draft.profileId,musicEpoch:draft.musicEpoch,revision:draft.revision,selections:draft.selections});
    if(!parsed.success){setMessage(uiText("請至少選擇一個詞條，再保存。"), 'error');return;}
    const pending={...draft,requestKey:draft.requestKey??crypto.randomUUID()};
    if(!begin())return;setOperation('save');if(!await persist(pending)||!mounted.current){if(mounted.current){setSending(false);setOperation(null);}return;}setDraft(pending);setMessage('');let accepted=false;
    try{
      const result=await http.requestContract('PUT /api/v2/me/music',{body:parsed.data,requestId:pending.requestKey,requestScope:viewer.scope});accepted=true;
      await queryClient.cancelQueries({queryKey:['private',viewer.scope,'music',draft.musicEpoch]});
      const latest=await http.requestNarrowed('GET /api/v2/me/music',{},Profile.unwrap());
      if(!mounted.current)return;const next=fallback(latest);if(!await persist(next,false,uiText("操作已成功，但本機未能記錄結果；請重新讀取結果。")))throw Error('storage');
      setSaved(latest);setDraft(next);setConflict(false);setReviewed(false);queryClient.setQueryData(['private',viewer.scope,'music',draft.musicEpoch],latest);
      for(const key of ['music-catalog','music-trend'])void queryClient.invalidateQueries({queryKey:[key]});
      for(const key of ['onboarding','music-trend-members','music-entries','music-entry-members','member-music','profile-card-comparison','music-matches','music-circles','music-comparison','music-share'])void queryClient.invalidateQueries({queryKey:['private',viewer.scope,key]});
      announceAccountChange();setMessage(latest.revision===result.revision?uiText("已保存。"):uiText("已保存，成分已再次變更；請核對目前選擇。"), latest.revision===result.revision ? 'success' : 'info');
    }catch(error){
      if(!mounted.current)return;
      if(!accepted&&error instanceof ApiError&&error.status<500&&error.status!==429){const next={...pending,requestKey:undefined};if(await persist(next))setDraft(next);if(error.code==='REVISION_CONFLICT'){setConflict(true);setMessage('');}else setMessage(errorText(error), 'error');}
      else reportOperationFailure(setMessage, error, accepted, uiText('重試保存'));
    }finally{if(mounted.current){setSending(false);setOperation(null);}}
  }
  async function rebase(){
    if(locked||!begin())return;setOperation('read');setMessage('');
    try{
      const latest=await http.requestContract('GET /api/v2/me/music',{}),session=await http.requestContract('GET /api/v2/session',{});
      if(!mounted.current)return;if(!session.authenticated||session.scope!==viewer.scope)throw Error('目前帳號已變更，請重新整理');
      if(session.musicEpoch!==draft.musicEpoch||draft.profileId!==null&&(latest?.id??null)!==draft.profileId)throw Error('目前成分已改變，請保全原稿後重新開啟目前成分。');
      const next={...draft,profileId:latest?.id??null,revision:latest?.revision??0};if(!await persist(next,false,uiText('無法保存最新版本資訊，尚未更新草稿；請重試讀取。')))return;
      queryClient.setQueryData(['private',viewer.scope,'music',session.musicEpoch],latest);setSaved(latest);setDraft(next);setConflict(false);setReviewed(true);setMessage(uiText("已讀取最新版本，你的勾選已保留。"));
    }catch(error){if(mounted.current)setMessage(error instanceof Error?errorText(error):uiText("讀取失敗，請重試讀取最新版本。"), 'error');}finally{if(mounted.current){setSending(false);setOperation(null);}}
  }
  function level(entryId:string,value:number){if(!locked)edit({...draft,selections:draft.selections.map(s=>s.entryId===entryId?{...s,level:value}:s)});}
  function remove(entryId:string){if(!locked){edit({...draft,selections:draft.selections.filter(s=>s.entryId!==entryId)});if(levelEntryId===entryId)setLevelEntryId(null);}}
  return {viewer,initial,entries,draft,saved,dirty,selected,mainCount,subCount,returnTo,record,
    storageError:record.storageError,readError:record.readError,message,sending,operation,needsRebase,reviewed,blocker:record.blocker,save,rebase,toggle,level,remove,locked,unavailable,levelEntryId,closeLevelPicker:()=>setLevelEntryId(null),reset:()=>{if(!locked){setLevelEntryId(null);setConflict(false);setReviewed(false);edit(fallback(saved));}}};
}
export type MusicSelection = ReturnType<typeof useMusicSelection>;
type Workspace = { state: 'ready'; selection: MusicSelection } | { state: 'pending' | 'guest' } | { state: 'error'; error: Error; retry: () => void };
const Context = createContext<Workspace>({ state: 'pending' });
export const useMusicWorkspace = () => useContext(Context);
export function MusicWorkspace() {
  const musicCatalogQuery=useMusicCatalogQuery();
  const session = useSession(), viewer = session.data?.authenticated ? session.data : null;
  const http=(pageBinding(viewer)?.http??createWebHttpClient({context:()=>({scope:viewer?.scope})}));
  const profile = useQuery({ queryKey: ['private', viewer?.scope, 'music', viewer?.musicEpoch],
    queryFn: () => http.requestContract('GET /api/v2/me/music', {}), enabled: !!viewer, refetchOnMount: 'always' });
  const catalog = useQuery(musicCatalogQuery);
  // A failed public background refresh must not unmount the draft/save controller.
  // Child pages show its read error and retry; private/session failures still gate access.
  const error = session.error ?? profile.error ?? (catalog.data ? null : catalog.error);
  if (viewer && profile.isFetchedAfterMount && profile.data !== undefined && catalog.data && !error) return <ReadyWorkspace
    key={viewer.scope + ':' + viewer.musicEpoch} viewer={viewer} initial={profile.data} entries={catalog.data.entries} />;
  // The ready controller adds selection hooks and a blocker. Mount the interactive
  // outlet only after initialization so it cannot be replaced during the first input.
  if (error) return <Failure error={error} retry={() => {
    void session.refetch(); if (viewer) void profile.refetch(); void catalog.refetch();
  }} />;
  if (session.isPending || viewer) return <LoadingNotice>正在確認成分…</LoadingNotice>;
  return <Context.Provider value={{ state: 'guest' }}><DiscoveryLayer /></Context.Provider>;
}
function ReadyWorkspace(props: { viewer: Member; initial: MusicProfile; entries: CatalogEntry[] }) {
  const selection = useMusicSelection(props);
  useEffect(()=>{document.documentElement.classList.add('music-workspace-active');return()=>document.documentElement.classList.remove('music-workspace-active');},[]);
  const location = useLocation();
  const inline = location.pathname === '/music' && props.entries.some(entry => entry.id === new URLSearchParams(location.search).get('entry'));
  const saveDock = <MusicSaveDock selection={selection}/>;
  return <Context.Provider value={{ state: 'ready', selection }}>
    <DiscoveryLayer feedback={!inline && <MusicWorkspaceFeedback />} selectionActions={!inline && saveDock} auxiliaryDialog={!inline && <MusicLevelPicker selection={selection}/>}/>
  </Context.Provider>;
}
export function MusicWorkspaceFeedback() {
  const workspace = useMusicWorkspace();
  if (workspace.state !== 'ready') return null;
  const { selection } = workspace;
  return <FeedbackLayer>
    <DraftLeaveConfirmation form={selection.record}/>
    {!musicSaveDockVisible(selection)&&<DraftFeedback form={selection.record} navigation={false} showProgress={false}/>}
  </FeedbackLayer>;
}
