import {pageBinding} from './page-binding';
import {useGroupPage} from './group-page-context';
import { reportOperationFailure } from './operation-failure';
import './kimi/generated/account.css';
import { useOperationMessage } from './operation-message';
import { errorText, uiText } from './language';
import { useState } from 'react';
import { useDurableRecord } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { Link } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Surface, Text } from 'yahha-ui';
import { Button, Field } from './kimi-ui';
import { z } from 'zod';
import { AccountProfile, SaveNickname, UpdateGroupNickname, type Viewer } from '@qgroup/contracts';
import { ApiError } from './api';
import { createWebHttpClient } from './http';
import { loginLink } from './auth-session';
import { refreshProfileName } from './profile-name-cache';
import { Failure, LoadingNotice, PageIntro, usePageSessionQuery } from './shared';

const Draft = z.object({ nickname: z.string().max(200), revision: z.number().int().min(0), requestKey: z.string().uuid().optional() }).strict();
type Value = z.infer<typeof AccountProfile>;
function profileClient(viewer:Viewer) {
  const page=pageBinding(viewer),http=page?.http??createWebHttpClient({context:()=>({scope:viewer.scope,csrf:viewer.csrf})});
  return {
    read:async():Promise<Value>=>page?(await http.requestContract('GET /api/v2/groups/:groupId/session',{params:{groupId:page.client.id}})).profile:http.requestContract('GET /api/v2/me/profile',{}),
    save:(body:z.infer<typeof SaveNickname>,requestId:string)=>{
      if(page){
        const groupScope=page.client.authorityScope;
        if(!groupScope)throw Error('本群稱呼須有目前群資格');
        return http.requestContract('PUT /api/v2/groups/:groupId/me/profile',{params:{groupId:page.client.id},body:UpdateGroupNickname.parse(body),requestId,requestScope:viewer.scope,groupScope});
      }
      return http.requestContract('PUT /api/v2/me/profile',{body,requestId,requestScope:viewer.scope});
    },
  };
}
export function AccountProfilePage() {
  const group=useGroupPage();
  const sessionQuery=usePageSessionQuery();
  const session = useQuery(sessionQuery);
  return <><PageIntro title={group?'本群稱呼':'站內稱呼'} back={<Link className="back-link" to="/me/accounts">回到帳號</Link>}/>{session.isPending ? <LoadingNotice>正在確認帳號…</LoadingNotice> : session.error ? <Failure error={session.error} retry={() => void session.refetch()} /> : !session.data.authenticated ? <Link to={loginLink('/me/profile')}>登入</Link> : <ProfileLoader key={session.data.scope} viewer={session.data} />}</>;
}
function ProfileLoader({ viewer }: { viewer: Viewer }) {
  const http=profileClient(viewer);
  const profile = useQuery({ queryKey: ['private', viewer.scope, 'account-profile'], queryFn: http.read });
  return profile.isPending ? <LoadingNotice>正在讀取稱呼…</LoadingNotice> : profile.error ? <Failure error={profile.error} retry={() => void profile.refetch()} /> : <NicknameEditor viewer={viewer} initial={profile.data} />;
}
function NicknameEditor({ viewer, initial }: { viewer: Viewer; initial: Value }) {
  const group=pageBinding(viewer);
  const queryClient = useQueryClient();
  const http=profileClient(viewer);
  const storageKey = 'qgroup:rebuild:account-profile:v1:' + viewer.scope;
  const [saved, setSaved] = useState(initial), [message, setMessage] = useOperationMessage();
  const record = useDurableRecord<z.infer<typeof Draft>>({key:storageKey,scope:viewer.scope,seed:()=>saved,
    parse:raw=>{const value=Draft.parse(JSON.parse(raw));return !value.requestKey&&value.nickname===saved.nickname?{...value,revision:saved.revision}:value;},dirty:value=>value.nickname!==saved.nickname,pending:value=>!!value.requestKey});
  const {value:draft,replace:setDraft,busy:sending,setBusy:setSending,active,dirty,locked,persist,begin,unavailable}=record;
  async function save() {
    if (sending || unavailable) return;
    const parsed = SaveNickname.safeParse({ nickname: draft.nickname, revision: draft.revision });
    if (!parsed.success) { setMessage(uiText("稱呼須為 1–24 字，不能包含控制字元。")); return; }
    const pending = { ...parsed.data, requestKey: draft.requestKey ?? crypto.randomUUID() };
    if(!begin())return;if(!await persist(pending)||!active.current){if(active.current)setSending(false);return;}
    setDraft(pending); setMessage('');let accepted=false;
    try {
      const result = await http.save(parsed.data,pending.requestKey);accepted=true;
      const latest = await http.read();
      if(!active.current)return;if(!await persist(latest,false,uiText("操作已成功，但本機未能記錄結果；請重新讀取結果。")))throw Error('storage');
      setSaved(latest); setDraft(latest);
      queryClient.setQueryData(['private', viewer.scope, 'account-profile'], latest);
      refreshProfileName(queryClient, viewer.scope);
      setMessage(latest.revision === result.revision ? uiText("已保存稱呼。") : uiText("原操作已保存，目前稱呼已再次變更；請核對目前資料。"), latest.revision === result.revision ? 'success' : 'info');
    } catch (failure) {
      if(!active.current)return;
      if (!accepted && failure instanceof ApiError && failure.status < 500 && failure.status !== 429) {
        const next={ nickname: pending.nickname, revision: pending.revision };if(await persist(next))setDraft(next);
        setMessage(errorText(failure), 'error');
      } else reportOperationFailure(setMessage, failure, accepted, uiText('確認修改結果'));
    } finally { if(active.current)setSending(false); }
  }
  async function rebase() {
    if(locked||!begin())return;
    try {
      const latest = await http.read();
      const next = { nickname: draft.nickname, revision: latest.revision };
      if(!active.current||!await persist(next))return;
      setSaved(latest); setDraft(next); setMessage(uiText("已取得目前稱呼；你的輸入仍保留，請核對後再保存。"));
    } catch (failure) { if(active.current)setMessage(failure instanceof Error ? errorText(failure) : uiText("讀取失敗"), 'error'); }
    finally { if(active.current)setSending(false); }
  }
  return <>
    <Surface className="detail auth-panel"><form className="form-layout" onSubmit={event => { event.preventDefault(); void save(); }}>
      <Text>目前稱呼：{saved.nickname}</Text><Field label={group?'本群稱呼':'站內稱呼'}><input value={draft.nickname} maxLength={48} autoComplete="nickname" disabled={locked} onChange={event => { record.change({ ...draft, nickname: event.target.value }); setMessage(''); }} aria-describedby="nickname-help" /></Field>
      <Text id="nickname-help">{group?'1–24 字。修改會同步本群成分稱呼與活動名冊；帳號、其他群、QQ 暱稱、付款歸屬與既有帳單保持原值。':'1–24 字。修改會同步成分稱呼與活動名冊，不更換帳號，也不修改 QQ 暱稱、付款歸屬或既有帳單。'}</Text>
      <div className="form-actions">{dirty && !draft.requestKey && <Button type="button" variant="secondary" disabled={locked} onClick={() => void rebase()}>核對目前稱呼，保留輸入</Button>}<Button type="submit" loading={sending} disabled={!dirty || unavailable || !SaveNickname.safeParse({ nickname: draft.nickname, revision: draft.revision }).success}>{draft.requestKey ? '確認修改結果' : '保存稱呼'}</Button></div>

    </form>
    <DraftFeedback form={{...record,message:message||record.message}}/></Surface>
  </>;
}
