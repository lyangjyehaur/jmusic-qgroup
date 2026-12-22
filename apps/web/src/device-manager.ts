import { useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Viewer } from '@qgroup/contracts';
import { pageBinding } from './page-binding';
import { useOperationMessage } from './operation-message';
import { errorText, uiText, displayLocale } from './language';
import { createWebHttpClient } from './http';
import { authHttp } from './auth-session';
import { usePageSessionQuery } from './shared';
import { useDeviceLink } from './device-link-local';
import { deviceSlot } from './device-link-record';

export function displayTime(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString(displayLocale(), { hour12: false }) : uiText('時間未記錄');
}
export const actionLabels: Record<string, string> = {
  music_onboarding: uiText("成分設定進度"), qq_login: uiText("QQ 登入"), qq_bound: uiText("綁定 QQ"), name_registered: uiText("建立帳號"), nickname_changed: uiText("修改站內稱呼"), account_switched: uiText("切換帳號"), music_claimed: uiText("找回原成分"),
  device_link_issued: uiText("產生裝置連結"), device_link_accepted: uiText("接受裝置授權"), device_revoked: uiText("撤銷裝置授權"), device_links_revoked: uiText("撤銷未使用連結"),
};

export function useDeviceManager(viewer: Extract<Viewer,{authenticated:true}>) {
  const sessionQuery=usePageSessionQuery();
  const queryClient = useQueryClient();
  const [authorize, setAuthorize] = useState(false);
  const record=useDeviceLink(deviceSlot(viewer.scope)),issued=record.value?.token?record.value:null;
  const active=record.active;
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useOperationMessage();
  const devices = useQuery({ queryKey: ['private', viewer.scope, 'devices'], queryFn: () => (pageBinding(viewer)?.http??createWebHttpClient({ context: () => ({ scope: viewer.scope }) })).requestContract('GET /api/v2/me/devices', {}) });
  const history = useInfiniteQuery({ queryKey: ['private', viewer.scope, 'account-history'], initialPageParam: null as number | null,
    queryFn: ({ pageParam }) => (pageBinding(viewer)?.http??createWebHttpClient({ context: () => ({ scope: viewer.scope }) })).requestContract('GET /api/v2/me/account-history', { query: { before: pageParam ? pageParam : undefined } }),
    getNextPageParam: page => page.nextCursor ?? undefined });
  async function refresh() {
    await Promise.all([queryClient.invalidateQueries({ queryKey: ['private', viewer.scope, 'devices'] }), queryClient.invalidateQueries({ queryKey: ['private', viewer.scope, 'account-history'] })]);
  }
  async function current(){
    const fresh=await queryClient.fetchQuery({...sessionQuery,staleTime:0});
    if(!fresh.authenticated||fresh.scope!==viewer.scope)throw Error('帳號已變更，請重新讀取目前帳號。');
    await record.check();return fresh;
  }
  async function issue() {
    if(!authorize||record.value||!record.begin())return;
    setBusy(true);setMessage('');let sent=false,accepted=false;
    try {
      const capturedAt=Date.now();
      // Reserve issuance before HTTP: another tab cannot generate a competing link.
      await record.save({token:null,capturedAt,expiresAt:capturedAt+600000});
      const fresh=await current();if(!active.current)return;sent=true;
      const result=await authHttp(fresh).requestContract('POST /api/v2/me/devices/link',{body:{confirm:true,authorizeOwnDevice:true}});accepted=true;
      if(!active.current)return;
      await record.save({token:result.token,capturedAt,expiresAt:Math.min(Date.parse(result.expiresAt),capturedAt+600000)});
      setAuthorize(false);await refresh();
    } catch(error) {
      if(active.current)setMessage(accepted?uiText("裝置連結已產生，但顯示失敗。請先撤銷未使用連結，再重新產生。"):sent?uiText("未收到裝置連結。請先撤銷未使用連結，再重新產生。"):uiText("無法保存或核對裝置操作，尚未產生連結。")+(!accepted&&error instanceof Error?' '+errorText(error):''), accepted?'success':'error');
    } finally {record.end();if(active.current)setBusy(false);}
  }
  async function revoke(deviceId?:string) {
    if(!record.begin())return;setBusy(true);setMessage('');let accepted=false;
    try {
      const fresh=await current();if(!active.current)return;
      if(deviceId)await authHttp(fresh).requestContract('POST /api/v2/me/devices/revoke',{body:{confirm:true,deviceId}});
      else await authHttp(fresh).requestContract('POST /api/v2/me/devices/revoke-link',{body:{confirm:true}});accepted=true;
      if(!active.current)return;
      await record.save(null);setSelected(null);setAuthorize(false);setMessage(deviceId?uiText("已撤銷該裝置的此帳號授權；其他帳號保留。"):uiText("已撤銷此帳號的未使用連結。"), 'success');await refresh();
    } catch(error) {if(active.current)setMessage(accepted?uiText("授權已撤銷。畫面更新失敗，請重新載入頁面。"):error instanceof Error?errorText(error):uiText("未收到撤銷授權的回覆。請重新讀取裝置列表。"), accepted?'success':'error');}
    finally {record.end();if(active.current)setBusy(false);}
  }
  async function copy(){
    if(!issued||busy)return;
    try{await current();if(!active.current)return;if(!navigator.clipboard)throw Error();await navigator.clipboard.writeText(link);if(active.current)setMessage(uiText("已複製裝置連結。"), 'success');}
    catch{if(active.current)setMessage(uiText("無法複製，請重新核對有效連結；可選取上方連結手動複製。"), 'error');}
  }
  const link = issued ? location.origin + '/me/devices/accept#token=' + issued.token : '';
  function clearDamaged() {
    return record.save(null).catch(()=>setMessage(uiText("無法清除本機連結，請重新讀取。"), 'error'));
  }
  return { authorize, setAuthorize, record, issued, selected, setSelected, busy, message, setMessage,
    devices, history, refresh, issue, revoke, copy, link, clearDamaged };
}
