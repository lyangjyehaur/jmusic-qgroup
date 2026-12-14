import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AdminGate, adminReadHttp, type Access } from './admin';
import { createWebHttpClient } from './http';
import type { Viewer } from '@qgroup/contracts';
import { Button } from './kimi-ui';
import { Failure, PageIntro } from './shared';
import { errorText } from './language';
export function AdminGroupAccessPage(){return <><PageIntro title="群資格管理"/><Link to="/admin">管理後台</Link><AdminGate>{(viewer,access)=><Content viewer={viewer} access={access}/>}</AdminGate></>;}
function Content({viewer,access}:{viewer:Viewer;access:Access}){
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  const data=useQuery({queryKey:['private',viewer.scope,'admin-group-access',access.scope],queryFn:()=>adminReadHttp(viewer).requestContract('GET /api/v2/admin/group-access',{})});
  async function revoke(userId:string,groupRef:string,revoked:boolean,revision:number){
    if(!window.confirm(revoked?'撤銷此帳號的群資格放行？':'恢復自動依群資格判斷？'))return;
    setBusy(true);setError('');try{await createWebHttpClient({context:()=>({scope:viewer.scope,csrf:viewer.csrf,adminCsrf:access.adminCsrf})}).requestContract('POST /api/v2/admin/group-access/revoke',{body:{userId,groupRef,revoked,revision,confirm:true}});await data.refetch();}catch(e){setError(errorText(e instanceof Error?e:Error('未能更新資格')));}finally{setBusy(false);}
  }
  return <section><Link to="/admin/blocked-visits">統一訪問紀錄</Link><Button loading={data.isFetching} onClick={()=>void data.refetch()}>重新整理</Button>{error&&<p role="alert">{error}</p>}{data.error&&<Failure error={data.error} retry={()=>void data.refetch()}/>}
    {data.data&&<><p>模式：{data.data.mode}</p><h2>同步狀態</h2>{data.data.sources.length?data.data.sources.map(s=><p key={s.sequence}>{s.online?'線上':'離線'}；{s.gap?'事件缺口，暫停放行':'序號連續'}；{new Date(s.updated_at).toLocaleString()}</p>):<p>尚未收到同步。</p>}
      <h2>帳號綁定</h2><table><thead><tr><th>帳號</th><th>QQ 尾碼</th><th>資格</th><th>操作</th></tr></thead><tbody>{data.data.bindings.map(b=><tr key={b.userId+b.groupRef}><td><Link to={'/admin/users/'+encodeURIComponent(b.userId)}>{b.nickname}</Link></td><td>{b.qqTail}</td><td>{({present:'在群',left:'已離群',revoked:'已撤銷',unconfirmed:'待確認'} as Record<string,string>)[b.state]}</td><td><Button disabled={busy} onClick={()=>void revoke(b.userId,b.groupRef,!b.revoked,b.revision)}>{b.revoked?'恢復資格判斷':'撤銷放行'}</Button></td></tr>)}</tbody></table>
      {!data.data.bindings.length&&<p>尚無綁定。</p>}<h2>最近成員事件</h2>{data.data.events.length?data.data.events.map(e=><p key={e.sequence}>{new Date(e.event_at).toLocaleString()} {e.kind} {e.member_ref}</p>):<p>尚未收到成員事件。</p>}<h2>管理紀錄</h2>{data.data.audit.map(a=><p key={a.id}>{new Date(a.created_at).toLocaleString()} {a.user_id} {a.action} {a.actor}</p>)}</>}
  </section>;
}
