import {useGroupPage} from './group-page-context';
import {GroupMemberDirectory} from './group-admin';
import { reportOperationFailure } from './operation-failure';
import './kimi/generated/admin.css';
import { useOperationMessage } from './operation-message';
import { displayError, errorText, uiText } from './language';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from './router';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { Avatar, Badge, Button, Field, Select, Disclosure, Checkbox, Tabs } from './kimi-ui';
import { ActionLink } from './action-link';
import { z } from 'zod';
import { AdminUser, AdminUsersQuery, SaveAdminMetadata, SaveAdminRole, SavePanelBlacklist, type Viewer } from '@qgroup/contracts';
import { AdminGate, adminHttp, adminReadHttp, type Access } from './admin';
import { ApiError } from './api';
import { useDurableRecord } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { announceAccountChange } from './account-session';
import { Failure, EmptyNotice, LoadingNotice, PageIntro } from './shared';
type User = z.infer<typeof AdminUser>;
const accessReasons: Record<NonNullable<User['accessReason']>, string> = { blacklisted: uiText('已拉黑'), qq_required: uiText('未綁定 QQ'), pending: uiText('群組資格尚未確認'), removed: uiText('已離開群組'), conflict: uiText('QQ 身份需要核對') };
export function AdminDirectory() { const group=useGroupPage();return <><PageIntro title="使用者管理" /><Link className="back" to="/admin">管理後台</Link>{!group&&<><ActionLink to="/admin/access">准入名單</ActionLink><ActionLink to="/admin/blocked-visits">受限訪問紀錄</ActionLink></>}<AdminGate>{(viewer, access) => access.authMethod==='group'?<GroupMemberDirectory/>:<Directory key={access.scope} viewer={viewer} access={access} />}</AdminGate></>; }
export function AdminAccessPage() {
  const group = useGroupPage();
  const [params, setParams] = useSearchParams();
  const requested = params.get('access');
  const filter = requested === 'blocked' || requested === 'not_allowed' ? requested : 'allowed';
  function switchTab(value: string) { const next = new URLSearchParams(params); next.set('access', value); next.set('offset', '0'); setParams(next); }
  return <><PageIntro title={group ? '成員／權限' : '准入名單'} /><Link className="back" to="/admin">管理後台</Link>{!group&&<><ActionLink to="/admin/users">使用者管理</ActionLink><ActionLink to="/admin/blocked-visits">受限訪問紀錄</ActionLink></>}<AdminGate>{(viewer, access) => access.authMethod==='group' ? <GroupMemberDirectory/> : <Tabs label="准入狀態" value={filter} onChange={switchTab} items={[{value:'allowed',label:'已放行'},{value:'not_allowed',label:'未放行'},{value:'blocked',label:'已拉黑'}]}><Directory key={access.scope+':'+filter} viewer={viewer} access={access} accessFilter={filter} /></Tabs>}</AdminGate></>;
}
export function Directory({ viewer, access, accessFilter = 'all' }: { viewer: Viewer; access: Access; accessFilter?: 'all'|'allowed'|'not_allowed'|'blocked' }) {
  const location = useLocation(), go = useNavigate();
  const [params] = useSearchParams(); const search = params.get('search') ?? ''; const unionid = accessFilter === 'all' ? params.get('unionid') ?? 'all' : 'all'; const offset = Number(params.get('offset') ?? 0);
  const [input, setInput] = useState(search); useEffect(() => setInput(search), [search]);
  const query = new URLSearchParams({ search, unionid, offset: String(offset), access: accessFilter });
  const users = useQuery({ queryKey: ['private', viewer.scope, 'admin-users', access.scope, query.toString()], queryFn: () => {
    const parsed = AdminUsersQuery.safeParse({ search, unionid, offset: String(offset), access: accessFilter });
    if (!parsed.success) throw displayError(parsed.error, '操作資料格式有誤，請重新載入頁面後再試。');
    return adminReadHttp(viewer).requestContract('GET /api/v2/admin/users', { query: parsed.data });
  } });
  function navigate(nextOffset = 0, nextSearch = input, nextFilter = unionid) {
    const next = new URLSearchParams(params);
    next.set('search', nextSearch); next.set('unionid', nextFilter); next.set('offset', String(nextOffset));
    go({ search: next.toString(), hash: location.hash });
  }
  return <><form className="directory-search admin-directory-search" onSubmit={event=>{event.preventDefault();navigate();}}><Field label="搜尋使用者"><input type="search" value={input} onChange={event=>setInput(event.target.value)}/></Field>{accessFilter==='all'&&<Field label="QQ／UnionID 狀態"><Select id="admin-union-status" value={unionid} onChange={event=>navigate(0,search,event.target.value)}>{[['all',uiText('全部')],['bound',uiText('已取得 UnionID')],['missing',uiText('QQ 已綁定、缺少 UnionID')],['unbound',uiText('未綁定 QQ')]].map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select></Field>}<Button type="submit" disabled={Array.from(input.trim()).length>100}>搜尋</Button>{accessFilter!=='all'&&<Button variant="secondary" loading={users.isFetching} onClick={()=>void users.refetch()}>重新整理名單</Button>}</form>
    {users.isPending?<LoadingNotice>正在讀取使用者…</LoadingNotice>:users.error?<Failure error={users.error} retry={()=>void users.refetch()}/>:<><p className="settings-help" role="status">共 {users.data.total} 個帳號{users.data.admission&&<> · 核對時間：{new Date(users.data.admission.checkedAt).toLocaleString()}</>}</p>{users.data.admission?.mode==='off'?<p role="status">{accessFilter==='not_allowed'?'群組准入尚未啟用，未放行名單僅列已拉黑帳號。':'群組准入尚未啟用，無法查詢已放行名單。'}</p>:users.data.admission&&!users.data.admission.available?<p role="alert">{accessFilter==='not_allowed'?'群組核對暫停，以下僅列可確認的未放行帳號；暫時無法核對的帳號不會列入。請稍後重新整理。':'群組核對暫停，已保存的放行資格不會清除。請稍後重新整理。'}</p>:users.data.admission?.mode==='observe'&&<p role="status">目前為觀察模式，此名單僅顯示已確認的群組資格。</p>}<div className="table-scroll" role="region" aria-label="成員列表，可橫向捲動" tabIndex={0}><table className="data-table admin-members-table"><thead><tr><th>成員</th><th>帳號 ID</th><th>角色</th><th>QQ／UnionID</th><th>{accessFilter==='not_allowed'?'未放行原因':accessFilter==='allowed'?'最近群內確認':accessFilter==='blocked'?'拉黑時間':'建立時間'}</th><th>操作</th></tr></thead><tbody>{users.data.users.map(user=><tr key={user.id}><td><Link className="admin-member-name" aria-label={user.nickname||uiText('未設定稱呼')} to={'/admin/users/'+encodeURIComponent(user.id)}><Avatar size="sm" user={{name:user.nickname||uiText('未設定稱呼'),avatar:(user.nickname||'未').slice(0,1),color:'var(--moss)'}}/><strong>{user.nickname||uiText('未設定稱呼')}</strong></Link></td><td>{user.id}</td><td><Badge tone={user.isAdmin?'green':'neutral'}>{user.isAdmin?'管理員':'一般會員'}</Badge>{user.blocked&&<Badge tone="neutral">已拉黑</Badge>}</td><td>{user.identities.map((identity,index)=><div key={index}>{identity.provider}：{identity.displayName} · {identity.unionidBound?uiText('已取得 UnionID'):'缺少 UnionID'}</div>)}{!user.identities.length&&'未綁定'}{user.manualQQ&&<div>人工 QQ（未認證）：{user.manualQQ}</div>}{user.note&&<Disclosure   title={<>內部備註</>}><p className="preserve-lines">{user.note}</p></Disclosure>}</td><td>{accessFilter==='not_allowed'?(user.accessReason?accessReasons[user.accessReason]:'—'):accessFilter==='all'?user.createdAt:(accessFilter==='allowed'?user.groupConfirmedAt:user.blacklistedAt)?new Date((accessFilter==='allowed'?user.groupConfirmedAt:user.blacklistedAt)!).toLocaleString():'—'}</td><td><ActionLink size="sm" to={'/admin/users/'+encodeURIComponent(user.id)}>管理</ActionLink></td></tr>)}</tbody></table></div>{!users.data.users.length&&<EmptyNotice>沒有符合條件的帳號。</EmptyNotice>}<div className="pagination"><Button variant="secondary" disabled={offset<=0} onClick={()=>navigate(Math.max(0,offset-20),search)}>上一頁</Button><Button variant="secondary" disabled={offset+20>=users.data.total} onClick={()=>navigate(offset+20,search)}>下一頁</Button></div></>}
  </>;
}
export function AdminUserPage() {
  const { id = '' } = useParams();
  return <><PageIntro title="帳號管理" /><Link to="/admin/music">核對成分關聯</Link><Link className="back" to="/admin/users">回到使用者管理</Link><AdminGate>{(viewer, access) => <UserLoader key={access.scope + ':' + id} id={id} viewer={viewer} access={access} />}</AdminGate></>;
}
function UserLoader({ id, viewer, access }: { id: string; viewer: Viewer; access: Access }) {
  const user = useQuery({ queryKey: ['private', viewer.scope, 'admin-user', access.scope, id], queryFn: () => adminReadHttp(viewer).requestContract('GET /api/v2/admin/users/:id', { params: { id } }), refetchOnWindowFocus: false });
  return user.isPending ? <LoadingNotice>正在讀取帳號…</LoadingNotice> : user.error ? <Failure error={user.error} retry={() => void user.refetch()} /> : <UserEditor viewer={viewer} access={access} initial={user.data} />;
}
const Pending = z.discriminatedUnion('kind', [z.object({ kind: z.literal('role'), input: SaveAdminRole, key: z.string().uuid() }).strict(), z.object({ kind: z.literal('metadata'), input: SaveAdminMetadata, key: z.string().uuid() }).strict(), z.object({ kind: z.literal('blacklist'), input: SavePanelBlacklist, key: z.string().uuid() }).strict()]);
const Draft = z.object({ note: z.string(), manualQQ: z.string(), revision: z.number().int().min(0), pending: Pending.optional() }).strict();
function UserEditor({ viewer, access, initial }: { viewer: Viewer; access: Access; initial: User }) {
  const client = useQueryClient();
  const storageKey = 'qgroup:rebuild:admin-user:v1:' + viewer.scope + ':' + access.scope + ':' + initial.id;
  const [user,setUser]=useState(initial),[confirmed,setConfirmed]=useState(false),[blockConfirmed,setBlockConfirmed]=useState(false),[,setMessage]=useOperationMessage();
  const record=useDurableRecord<z.infer<typeof Draft>>({key:storageKey,scope:viewer.scope,
    seed:()=>({note:user.note,manualQQ:user.manualQQ,revision:user.metadataRevision}),parse:raw=>{const value=Draft.parse(JSON.parse(raw));return !value.pending&&value.note===user.note&&value.manualQQ===user.manualQQ?{...value,revision:user.metadataRevision}:value;},
    dirty:value=>value.note!==user.note||value.manualQQ!==user.manualQQ,pending:value=>!!value.pending});
  const {value:draft,replace:setDraft,busy,setBusy,active,dirty,locked,unavailable,begin,persist}=record;
  useEffect(()=>setConfirmed(false),[record.epoch]);
  const history = useInfiniteQuery({ queryKey: ['private', viewer.scope, 'admin-role-history', access.scope, initial.id], initialPageParam: null as number | null,
    queryFn: ({ pageParam }) => adminReadHttp(viewer).requestContract('GET /api/v2/admin/users/:id/role-history', { params: { id: initial.id }, query: { before: pageParam || undefined } }), getNextPageParam: page => page.nextCursor ?? undefined });
  async function save(kind:'role'|'metadata'|'blacklist'){
    if(busy||unavailable)return;
    if(!draft.pending&&kind==='role'&&(!confirmed||access.currentUserId===user.id))return;
    if(!draft.pending&&kind==='blacklist'&&(!blockConfirmed||!user.blocked&&access.currentUserId===user.id))return;
    const metadata=SaveAdminMetadata.safeParse({note:draft.note,manualQQ:draft.manualQQ,revision:draft.revision,confirm:true});
    if(!draft.pending&&kind==='metadata'&&!metadata.success)return;
    const operation=draft.pending??(kind==='blacklist'?{kind,key:crypto.randomUUID(),input:{blocked:!user.blocked,revision:user.blockRevision,confirm:true as const}}:kind==='role'?{kind,key:crypto.randomUUID(),input:{isAdmin:!user.isAdmin,revision:user.revision,confirm:true as const}}:{kind,key:crypto.randomUUID(),input:metadata.data!});
    const pending={...draft,pending:operation};
    if(!begin())return;if(!await persist(pending)||!active.current){if(active.current)setBusy(false);return;}
    setDraft(pending);setMessage('');let accepted=false;
    try{
      if(operation.kind==='role')await adminHttp(viewer,access).requestContract('POST /api/v2/admin/users/:id/role',{params:{id:initial.id},body:operation.input,requestId:operation.key,requestScope:viewer.scope});
      else if(operation.kind==='blacklist')await adminHttp(viewer,access).requestContract('POST /api/v2/admin/users/:id/blacklist',{params:{id:initial.id},body:operation.input,requestId:operation.key,requestScope:viewer.scope});
      else await adminHttp(viewer,access).requestContract('POST /api/v2/admin/users/:id/metadata',{params:{id:initial.id},body:operation.input,requestId:operation.key,requestScope:viewer.scope});
      accepted=true;
      const latest=await adminReadHttp(viewer).requestContract('GET /api/v2/admin/users/:id',{params:{id:initial.id}});
      const updated=operation.kind==='metadata'?{note:latest.note,manualQQ:latest.manualQQ,revision:latest.metadataRevision}:{...draft,pending:undefined};
      if(!active.current)return;if(!await persist(updated,false,uiText("操作已成功，但本機未能記錄結果；請重新讀取結果。")))throw Error('storage');
      setDraft(updated);setUser(latest);setConfirmed(false);setBlockConfirmed(false);
      client.setQueryData(['private',viewer.scope,'admin-user',access.scope,initial.id],latest);
      void history.refetch();announceAccountChange();void client.invalidateQueries({queryKey:['private',viewer.scope,'admin-users']});
      setMessage(operation.kind==='blacklist'?uiText("拉黑狀態已保存，請核對目前狀態。"):operation.kind==='role'?uiText("管理權限已保存，請核對目前狀態。"):uiText("備註已保存，請核對目前資料。"));
    }catch(error){
      if(!active.current)return;
      if(!accepted&&error instanceof ApiError&&error.status<500&&error.status!==429){const next={...pending,pending:undefined};if(await persist(next))setDraft(next);setConfirmed(false);setMessage(errorText(error), 'error');}
      else reportOperationFailure(setMessage, error, accepted, uiText('重試修改'));
    }finally{if(active.current)setBusy(false);}
  }
  async function rebase(){
    if(locked||!begin())return;
    try{
      const latest=await adminReadHttp(viewer).requestContract('GET /api/v2/admin/users/:id',{params:{id:initial.id}}),next={...draft,revision:latest.metadataRevision};
      if(!active.current||!await persist(next))return;setUser(latest);setDraft(next);setConfirmed(false);setMessage(uiText("已取得目前資料，你的備註輸入仍保留；請核對後再保存。"));
    }catch(error){if(active.current)setMessage(error instanceof Error?errorText(error):uiText("讀取失敗"), 'error');}finally{if(active.current)setBusy(false);}
  }
  return <>
    <Surface className="detail auth-panel"><Heading level={2}>{user.nickname || uiText('未設定稱呼')}</Heading><Text>帳號 ID：{user.id}</Text><Text>建立時間：{user.createdAt}</Text><Text role="status">管理權限：{user.isAdmin ? '管理員' : '一般會員'} · 版本 {user.revision}</Text>{user.identities.map((identity, index) => <Text key={index}>{identity.provider}：{identity.displayName} · {identity.unionidBound ? uiText('已取得 UnionID') : '缺少 UnionID'}</Text>)}
    <Checkbox className="consent" disabled={locked || access.currentUserId === user.id} checked={confirmed} onChange={event => setConfirmed(event.target.checked)} label={<><span>確認{user.isAdmin ? '撤銷' : '授予'}此帳號的管理權</span></>} />{access.currentUserId === user.id && <Text>不能撤銷目前登入帳號的管理權，請由其他管理員操作。</Text>}<Button disabled={!confirmed || locked} loading={busy} onClick={() => void save('role')}>{user.isAdmin ? '撤銷管理權' : '授予管理權'}</Button></Surface>
    <Surface className="detail auth-panel"><Heading level={2}>看板存取</Heading><Text role="status">{user.blocked?'已拉黑':'正常'} · 版本 {user.blockRevision}</Text><Text>拉黑後禁止此帳號使用所有看板及成分功能，所有裝置立即生效；解除拉黑後仍需符合群組准入條件；原資料保留。</Text><Checkbox className="consent" disabled={locked||!user.blocked&&access.currentUserId===user.id} checked={blockConfirmed} onChange={event=>setBlockConfirmed(event.target.checked)} label={<span>確認{user.blocked?'解除拉黑':'拉黑'}此帳號</span>}/><Button disabled={locked||!blockConfirmed} loading={busy} onClick={()=>void save('blacklist')}>{user.blocked?'解除拉黑':'拉黑帳號'}</Button></Surface>
    <Surface className="detail auth-panel"><Heading level={2}>內部備註與人工 QQ</Heading><Text>僅供後台核對；人工 QQ 未經認證，不能用於登入或成分認領。</Text><form className="form-layout" onSubmit={event => { event.preventDefault(); void save('metadata'); }}><Field className="account-field" label={<>人工 QQ</>}><input value={draft.manualQQ} disabled={locked} onChange={event => record.change({ ...draft, manualQQ: event.target.value })} inputMode="numeric" /></Field><Field className="form-span-full" label="內部備註"><textarea id="admin-user-note" value={draft.note} disabled={locked} onChange={event => record.change({ ...draft, note: event.target.value })} rows={5} /></Field><Text>備註最多 1000 字；QQ 可留空，或填 5–12 位數字。</Text><div className="form-actions"><Button type="submit" loading={busy} disabled={locked || !dirty || !SaveAdminMetadata.safeParse({ note: draft.note, manualQQ: draft.manualQQ, revision: draft.revision, confirm: true }).success}>保存備註</Button></div></form></Surface>
    {draft.pending ? <Button disabled={busy || unavailable} onClick={() => void save(draft.pending!.kind)}>重試修改</Button> : <Button variant="secondary" disabled={locked} onClick={() => void rebase()}>核對目前資料，保留輸入</Button>}
    <DraftFeedback form={record}/>
    <ActionLink to={'/admin/blocked-visits?userId='+encodeURIComponent(initial.id)}>此帳號訪問紀錄</ActionLink>
    <Surface className="detail auth-panel"><Heading level={2}>管理角色歷史</Heading>{history.isPending ? <LoadingNotice>正在讀取歷史…</LoadingNotice> : history.error ? <Failure error={history.error} retry={() => void history.refetch()} /> : history.data.pages[0]!.history.length ? <ol>{history.data.pages.flatMap(page => page.history).map(row => <li key={row.id}>{row.createdAt} · {row.actor} · {row.before ? '管理員' : '一般會員'} → {row.after ? '管理員' : '一般會員'} · 版本 {row.revision}</li>)}</ol> : <Text>尚無角色變更紀錄。</Text>}{history.hasNextPage && <Button variant="secondary" loading={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>較早角色紀錄</Button>}</Surface>
  </>;
}
