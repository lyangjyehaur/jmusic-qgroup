import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Link,useNavigate} from './router';
import {useGroupPage} from './group-page-context';
import {Button,Checkbox} from './kimi-ui';
import {Failure,LoadingNotice,ErrorNotice} from './shared';
import {useDurableRecord} from './durable-record';
import {DraftFeedback} from './draft-feedback';
import {ChangeGroupMemberships} from '@qgroup/contracts';
import {z} from 'zod';
import {GroupMembersPending,GroupPolicyPending} from './group-administration-record';
import {useAdministrationOriginals} from './group-administration-recovery';
export function GroupAdminMenu(){
 return <div className="admin-content-grid">{[['成員／權限','/admin/users'],['註冊設定','/admin/registration'],['成分門檻','/admin/music-access'],['成分關聯','/admin/music'],['活動','/activities'],['時間投票','/time-polls'],['音樂詞庫管理','/admin/music-entries'],['找搭子管理','/admin/shouts'],['網站外觀','/admin/appearance'],['重置成分與詞庫','/admin/music-reset'],['bot 設定','/admin/bot'],['bot 投遞紀錄','/admin/bot/deliveries']].map(([label,to])=><Link key={to} className="admin-content-row" to={to!}>{label}</Link>)}</div>;
}
const Pending=GroupMembersPending;
export function GroupMemberDirectory(){
 const page=useGroupPage()!,navigate=useNavigate(),originals=useAdministrationOriginals(),[q,setQ]=useState(''),[number,setNumber]=useState(1),[error,setError]=useState('');
 const members=useQuery({queryKey:['group-members',q,number],queryFn:({signal})=>page.http.requestContract('GET /api/v2/groups/:groupId/admin/members',{params:{groupId:page.client.id},query:{q,page:number},signal}),refetchOnWindowFocus:'always'});
 const record=useDurableRecord<z.infer<typeof Pending>|null>({key:'qgroup:rebuild:admin-user:v1:'+page.viewer.scope+':'+page.client.authorityScope+':members',scope:page.viewer.scope,seed:()=>null,parse:raw=>{const value=Pending.nullable().parse(JSON.parse(raw));return value?.resolved?null:value;},dirty:value=>!!value,pending:value=>!!value});
 const blocked=originals.isPending||!!originals.error||!!originals.data?.some(row=>row.operation==='members');
 async function save(input:z.infer<typeof ChangeGroupMemberships>){
  if(blocked||record.value||!record.begin())return;const pending={key:crypto.randomUUID(),input};setError('');
  try{
   if(!await record.persist(pending)||!record.active.current)return;record.replace(pending);
   await page.http.requestContract('POST /api/v2/groups/:groupId/admin/members',{params:{groupId:page.client.id},groupScope:page.client.authorityScope!,body:pending.input,requestId:pending.key,requestScope:page.viewer.scope});
   if(await record.persist(null)){record.replace(null);navigate(0);}
  }catch(e){if(record.active.current){setError(e instanceof Error?e.message:'尚未確認操作結果');void originals.refetch();}}
  finally{if(record.active.current)record.setBusy(false);}
 }
 return <><DraftFeedback form={record}/><AdministrationOriginals query={originals} operation="members"/>{record.value&&<Link to={'/me/operation-results/'+record.value.key}>唯讀核對原權限操作結果</Link>}<label>搜尋成員<input value={q} disabled={record.locked} onChange={event=>{setQ(event.target.value);setNumber(1);}}/></label>{members.isPending?<LoadingNotice>正在讀取成員…</LoadingNotice>:members.error?<Failure error={members.error} retry={()=>void members.refetch()}/>:<><ul>{members.data.members.map(member=><li key={member.userId}>{member.nickname} · {member.role==='admin'?'管理員':'成員'} · {member.status==='active'?'有效':member.status==='left'?'已離開':'已停用'}<MemberAction member={member} disabled={record.locked||blocked} save={save}/></li>)}</ul><Button disabled={number===1||record.locked} onClick={()=>setNumber(n=>n-1)}>上一頁</Button><Button disabled={!members.data.hasMore||record.locked} onClick={()=>setNumber(n=>n+1)}>下一頁</Button></>}{error&&<ErrorNotice>{error}</ErrorNotice>}</>;
}
function MemberAction({member,disabled,save}:{member:{userId:string;role:'admin'|'member';status:'active'|'left'|'suspended';revision:number};disabled:boolean;save:(input:z.infer<typeof ChangeGroupMemberships>)=>Promise<void>}){const [confirmed,setConfirmed]=useState(false);return <><Checkbox checked={confirmed} disabled={disabled} onChange={event=>setConfirmed(event.target.checked)} label="確認修改此成員的本群權限"/><Button disabled={disabled||!confirmed} onClick={()=>void save({members:[{userId:member.userId,revision:member.revision,status:member.status,role:member.role==='admin'?'member':'admin'}]}).then(()=>setConfirmed(false))}>{member.role==='admin'?'撤銷管理權':'授予管理權'}</Button><Button disabled={disabled||!confirmed} onClick={()=>void save({members:[{userId:member.userId,revision:member.revision,role:member.role,status:member.status==='active'?'suspended':'active'}]}).then(()=>setConfirmed(false))}>{member.status==='active'?'停用資格':'啟用資格'}</Button></>;}

const PolicyPending=GroupPolicyPending;
export function GroupPolicySetting({field}:{field:'nameRegistrationAllowed'|'musicAccessRequired'}){
 const page=useGroupPage()!,navigate=useNavigate(),originals=useAdministrationOriginals(),[confirmed,setConfirmed]=useState(false),[error,setError]=useState('');
 const settings=useQuery({queryKey:['group-policy'],queryFn:({signal})=>page.http.requestContract('GET /api/v2/groups/:groupId/admin/policy',{params:{groupId:page.client.id},signal}),refetchOnWindowFocus:'always'});
 const record=useDurableRecord<z.infer<typeof PolicyPending>|null>({key:'qgroup:rebuild:admin-policy:v1:'+page.viewer.scope+':'+page.client.authorityScope+':'+field,scope:page.viewer.scope,seed:()=>null,parse:raw=>{const value=PolicyPending.nullable().parse(JSON.parse(raw));return value?.resolved?null:value;},dirty:value=>!!value,pending:value=>!!value});
 const blocked=originals.isPending||!!originals.error||!!originals.data?.some(row=>row.operation==='policy');
 async function save(){
  if(blocked||record.value||!settings.data||!record.begin())return;
  const pending={key:crypto.randomUUID(),input:{...settings.data,policy:{...settings.data.policy,[field]:!settings.data.policy[field]}}};setError('');
  try{
   if(!await record.persist(pending)||!record.active.current)return;record.replace(pending);
   await page.http.requestContract('PUT /api/v2/groups/:groupId/admin/policy',{params:{groupId:page.client.id},groupScope:page.client.authorityScope!,body:pending.input,requestId:pending.key,requestScope:page.viewer.scope});
   if(await record.persist(null)){record.replace(null);navigate(0);}
  }catch(e){if(record.active.current){setError(e instanceof Error?e.message:'尚未確認操作結果');void originals.refetch();}}
  finally{if(record.active.current)record.setBusy(false);}
 }
 const label=field==='nameRegistrationAllowed'?'名稱註冊':'成分門檻';
 return <><DraftFeedback form={record}/><AdministrationOriginals query={originals} operation="policy"/>{record.value&&<Link to={'/me/operation-results/'+record.value.key}>唯讀核對原設定操作結果</Link>}{settings.isPending?<LoadingNotice>正在讀取設定…</LoadingNotice>:settings.error?<Failure error={settings.error} retry={()=>void settings.refetch()}/>:<><p>{label}：{settings.data.policy[field]?'已啟用':'已停用'}</p><Checkbox checked={confirmed} disabled={record.locked||blocked} onChange={event=>setConfirmed(event.target.checked)} label={'確認修改本群'+label}/><Button disabled={record.locked||blocked||!confirmed} onClick={()=>void save()}>保存</Button></>}{error&&<ErrorNotice>{error}</ErrorNotice>}</>;
}
function AdministrationOriginals({query,operation}:{query:ReturnType<typeof useAdministrationOriginals>;operation:'policy'|'members'}){
 return query.isPending?<LoadingNotice>正在核對原管理操作…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<>{query.data.filter(row=>row.operation===operation).map(row=><p key={row.key}>{row.damaged?'原管理原稿無法讀取，請先保全原稿。':<Link to={'/me/operation-results/'+row.requestId}>有一筆原管理操作待核對</Link>}</p>)}</>;
}
