import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useSession, sessionQuery, Failure } from './shared';
import { createWebHttpClient } from './http';
import { Button, Field, Select } from './kimi-ui';
import { errorText } from './language';

export default function GroupAccessPage() {
  const session=useSession(),client=useQueryClient(),viewer=session.data;
  const [group,setGroup]=useState(''),[code,setCode]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[confirmed,setConfirmed]=useState(false);
  const http=createWebHttpClient({context:()=>({scope:viewer?.scope,csrf:viewer?.csrf})});
  const challenge=useQuery({queryKey:['private',viewer?.scope,'group-binding'],enabled:!!viewer?.authenticated,queryFn:()=>http.requestContract('GET /api/v2/group-access/challenge',{}),refetchInterval:viewer?.authenticated?5000:false});
  async function start() {
    setBusy(true);setError('');setConfirmed(false);
    try {const value=await http.requestContract('POST /api/v2/group-access/challenge',{body:{groupRef:group||viewer!.groupAccess!.groups[0]!.ref,confirm:true}});setCode(value.code??'');await challenge.refetch();}
    catch(e){setError(errorText(e instanceof Error?e:Error('未能取得驗證碼')));}finally{setBusy(false);}
  }
  async function finish() {
    if(!challenge.data?.memberRef||!confirmed)return;
    setBusy(true);setError('');
    try{await http.requestContract('POST /api/v2/group-access/confirm',{body:{codeHash:challenge.data.codeHash,memberRef:challenge.data.memberRef,confirm:true}});setCode('');await client.invalidateQueries({queryKey:sessionQuery.queryKey});await challenge.refetch();}
    catch(e){setError(errorText(e instanceof Error?e:Error('未能確認綁定')));}finally{setBusy(false);}
  }
  const access=viewer?.groupAccess;
  return <main className="main"><h1>群資格</h1>
    {!viewer?.authenticated?<><p>請先使用 QQ 登入，再由群成員完成綁定。</p><Link to="/login">QQ 登入</Link></>:<>
      <p>{access?.reason==='left'?'已離群，重新入群並完成同步後可恢復。':access?.reason==='revoked'?'管理員已撤銷放行，請聯絡管理員。':access?.reason==='unconfirmed'?'群資格待確認，請待同步恢復後重試。':access?.reason==='eligible'?'群資格已確認。':'請在指定群發送一次性驗證碼，再回到此頁確認。'}</p>
      {access?.mode==='observe'&&<p>目前只驗證綁定流程，尚未啟用全站群資格限制。</p>}
      {access?.groups.map(g=><p key={g.ref}>{g.label}：{({unbound:'未綁定',present:'在群',left:'已離群',revoked:'已撤銷',unconfirmed:'待確認'})[g.state]}{g.qqTail&&`（QQ 尾碼 ${g.qqTail}）`}</p>)}
      {!!access?.groups.length&&<><Field label="綁定群組"><Select value={group||access.groups[0]!.ref} onChange={e=>{setGroup(e.target.value);setCode('');setConfirmed(false);}}>{access.groups.map(g=><option key={g.ref} value={g.ref}>{g.label}</option>)}</Select></Field>
      <Button loading={busy} onClick={()=>void start()}>取得新驗證碼</Button>
      {code&&challenge.data?.status==='pending'&&<><p>在所選群發送以下命令，五分鐘內有效：</p><code>綁定 {code}</code><p>每次取得新碼會使上一個碼失效。不要轉交他人。</p></>}
      {challenge.data?.status==='observed'&&challenge.data.groupRef===(group||access.groups[0]!.ref)&&<><p>收到群成員 QQ 尾碼 {challenge.data.qqTail} 的驗證。此操作授權群成員綁定目前站內帳號，不能證明與網站 OAuth 是同一 QQ。</p><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>確認這是要綁定的群成員</label><Button disabled={!confirmed||busy} onClick={()=>void finish()}>確認綁定</Button></>}
      <Link to="/me/accounts">切換或登出帳號</Link></>}
    </>}
    <Button variant="secondary" loading={session.isFetching} onClick={()=>{setError('');void session.refetch();void challenge.refetch();}}>重新確認資格</Button>
    {challenge.error&&<Failure error={challenge.error} retry={()=>void challenge.refetch()}/>} {error&&<p role="alert">{error}</p>}
    {access?.allowed&&<Link to="/activities">活動</Link>}
  </main>;
}
