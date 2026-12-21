import { reportOperationFailure } from './operation-failure';
import { useOperationMessage } from './operation-message';
import { errorText, uiText } from './language';
import { useState } from 'react';
import { useDurableRecord } from './durable-record';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {pageBinding} from "./page-binding";
import { UpdateGroupNickname, AccountProfile, SaveNickname, type Viewer } from '@qgroup/contracts';
import { ApiError } from './api';
import { createWebHttpClient } from './http';
import { refreshProfileName } from './profile-name-cache';

const Draft = z.object({ nickname: z.string().max(200), revision: z.number().int().min(0), requestKey: z.string().uuid().optional() }).strict();
type Value = z.infer<typeof AccountProfile>;
export function profileClient(viewer:Viewer) {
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
export function useNicknameEditor({viewer,initial}:{viewer:Viewer;initial:Value}) {
  const queryClient = useQueryClient();
  const http=profileClient(viewer);
  const storageKey = 'qgroup:rebuild:account-profile:v1:' + viewer.scope;
  const [saved, setSaved] = useState(initial), [message, setMessage] = useOperationMessage(), [needsRebase, setNeedsRebase] = useState(false);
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
      setSaved(latest); setDraft(latest); setNeedsRebase(false);
      queryClient.setQueryData(['private', viewer.scope, 'account-profile'], latest);
      refreshProfileName(queryClient, viewer.scope);
      setMessage(latest.revision === result.revision ? uiText("已保存稱呼。") : uiText("已保存，目前稱呼已再次變更；請核對目前資料。"), latest.revision === result.revision ? 'success' : 'info');
      return latest.revision === result.revision;
    } catch (failure) {
      if(!active.current)return;
      if (!accepted && failure instanceof ApiError && failure.status < 500 && failure.status !== 429) {
        const next={ nickname: pending.nickname, revision: pending.revision };if(await persist(next))setDraft(next);
        if(failure.code==='PROFILE_CHANGED'||failure.code==='REVISION_CONFLICT')setNeedsRebase(true);
        setMessage(errorText(failure), 'error');
      } else reportOperationFailure(setMessage, failure, accepted, uiText('重試修改'));
    } finally { if(active.current)setSending(false); }
  }
  async function rebase() {
    if(locked||!begin())return;
    try {
      const latest = await http.read();
      const next = { nickname: draft.nickname, revision: latest.revision };
      if(!active.current||!await persist(next))return;
      setSaved(latest); setDraft(next); setNeedsRebase(false); setMessage(uiText("已取得目前稱呼；你的輸入仍保留，請核對後再保存。"));
      return true;
    } catch (failure) { if(active.current)setMessage(failure instanceof Error ? errorText(failure) : uiText("讀取失敗"), 'error'); }
    finally { if(active.current)setSending(false); }
  }
  return {saved,draft,message,record,sending,dirty,locked,unavailable,needsRebase,save,rebase,change:(nickname:string)=>{record.change({...draft,nickname});setMessage('');}};
}
