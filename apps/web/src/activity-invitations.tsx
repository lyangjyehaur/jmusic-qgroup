import { ManagementEntry } from './beta-management-entry';
import {InvitationPage,PrivateLink} from './beta-invitation';
import {BetaButton,BetaTextarea,BetaInput} from './beta-ui';
import {BetaCheckbox} from './beta-fields';
import {pageBinding} from './page-binding';
import { reportOperationFailure } from './operation-failure';
import { invalidateActivityLists } from './activity-list-cache';
import './kimi/generated/activity.css';
import { useOperationMessage } from './operation-message';
import { errorText, uiText } from './language';
import {BetaSurface} from './beta-dialog';
import { useContext, useEffect, useState } from 'react';
import { useDurableRecord } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { Link, useParams } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { Button, Field, Checkbox } from './kimi-ui';
import { z } from 'zod';
import { AcceptActivityInvitation, ActivityInvitations, IssueActivityInvitations, RegistrationPerson } from '@qgroup/contracts';
import { ApiError } from './api';
import { scopedHttp } from './http';
import { authHttp } from './auth-session';
import { MemberAccess, type Member } from './member-access';
import { Failure, EmptyNotice, LoadingNotice, WarningNotice, PageIntro } from './shared';
const guest=()=>({isSelf:false,name:'',note:'',payerKind:'self' as const});
const Pending=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('issue'),key:z.string().uuid(),input:IssueActivityInvitations}).strict(),
  z.object({kind:z.literal('accept'),key:z.string().uuid(),input:AcceptActivityInvitation}).strict(),
]);
const Draft=z.object({revision:z.number().int().min(0),people:z.array(RegistrationPerson).min(1).max(20),reason:z.string(),pending:Pending.optional()}).strict();
type DraftValue=z.infer<typeof Draft>;
const empty=(revision=0):DraftValue=>({revision,people:[guest()],reason:''});
function useDraft(viewer:Member,id:string,mode:string,revision=0){
  const storageKey='qgroup:rebuild:activity-draft:invitations:v1:'+viewer.scope+':'+id+':'+mode;
  const seed=():DraftValue=>empty(revision);
  const record=useDurableRecord({key:storageKey,scope:viewer.scope,seed,parse:raw=>{
    const value=Draft.parse(JSON.parse(raw));if(value.pending&&(value.pending.kind!==(mode==='issue'?'issue':'accept')))throw Error('operation target');
    return JSON.stringify({...value,revision})===JSON.stringify(empty(revision))?seed():value;
  },dirty:value=>JSON.stringify({...value,revision})!==JSON.stringify(empty(revision)),pending:value=>!!value.pending});
  const {value:draft,replace:setDraft,active,busy,setBusy,locked,readError,persist,begin,unavailable}=record;
  const [message,setMessage]=useOperationMessage(),[confirm,setConfirm]=useState(false);
  function reset(){setConfirm(false);}
  useEffect(reset,[record.epoch]);
  function edit(patch:Partial<DraftValue>){record.change({...draft,...patch});reset();setMessage('');}
  const beta=useContext(BetaSurface);
  const guard=<><DraftFeedback placement={beta?'inline':'floating'} form={{...record,message:message||record.message}}/></>;
  return {dirty:record.dirty,active,draft,setDraft,busy,setBusy,message,setMessage,confirm,setConfirm,locked,readError,persist,begin,unavailable,epoch:record.epoch,edit,guard};
}
export function ActivityInvitationsPage(){
  const {id=''}=useParams();return <><PageIntro title="補報名邀請"/><div className="page-actions"><Link to={'/activities/'+encodeURIComponent(id)}>回到活動</Link><Link to={'/activities/'+encodeURIComponent(id)+'/registration'}>管理報名與撤銷邀請</Link></div><MemberAccess>{viewer=><InvitationLoader key={viewer.scope+':'+id} viewer={viewer} id={id}/>}</MemberAccess></>;
}
export function BetaInvitations(){
  const {id='',token}=useParams();
  return <InvitationPage title={token?'接受補報名邀請':'補報名邀請'}>
    {viewer=>token?<InvitationRecipient key={token} id={id} token={token} viewer={viewer} beta/>:<ManagementEntry viewer={viewer} id={id}><InvitationLoader key={id} id={id} viewer={viewer} beta/></ManagementEntry>}
  </InvitationPage>;
}
function InvitationLoader({viewer,id,beta}:{viewer:Member;id:string;beta?:boolean}){
  const query=useQuery({queryKey:['private',viewer.scope,'activity-invitations',id],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/invitations', { params: { id: id } }),refetchOnMount:beta?'always':true,refetchOnWindowFocus:false});
  return query.isPending||(beta&&query.isFetching&&!query.isFetchedAfterMount)?<LoadingNotice>正在讀取邀請…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<InvitationEditor viewer={viewer} beta={beta} initial={query.data}/>;
}
function InvitationEditor({viewer,initial,beta}:{viewer:Member;beta?:boolean;initial:z.infer<typeof ActivityInvitations>}){
  const [data,setData]=useState(initial),s=useDraft(viewer,initial.id,'issue',initial.revision),client=useQueryClient(),stale=s.draft.revision!==data.revision;
  const [composing,setComposing]=useState(!initial.people.length);
  const latest=()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/invitations', { params: { id: data.id } });
  function update(fresh:typeof data){setData(fresh);client.setQueryData(['private',viewer.scope,'activity-invitations',data.id],fresh);}
  async function rebase(){if(s.locked||!s.begin())return;try{const fresh=await latest();if(!s.active.current)return;const next={...s.draft,revision:fresh.revision};if(!await s.persist(next))return;update(fresh);s.setDraft(next);s.setConfirm(false);s.setMessage(uiText("已取得最新資料；原輸入保留，請重新確認。"));}catch(error){if(s.active.current)s.setMessage(error instanceof Error?errorText(error):uiText("讀取失敗"), 'error');}finally{if(s.active.current)s.setBusy(false);}}
  async function submit(){
    if(s.busy||s.unavailable)return;let operation=s.draft.pending;
    if(!operation){if((!beta&&!s.confirm)||stale||data.blocker||!data.canIssue)return;const parsed=IssueActivityInvitations.safeParse({revision:s.draft.revision,people:s.draft.people,reason:s.draft.reason,confirm:true});
      if(!parsed.success){s.setMessage(uiText("請填寫 1–20 位受邀者稱呼、備註及邀請原因；稱呼最多 24 字、備註 100 字、原因 200 字。"), 'error');return;}operation={kind:'issue',key:crypto.randomUUID(),input:parsed.data};
    }
    if(operation.kind!=='issue')return;const pending={...s.draft,pending:operation};if(!s.begin())return;if(!await s.persist(pending)||!s.active.current){if(s.active.current)s.setBusy(false);return;}s.setDraft(pending);s.setMessage('');let accepted=false;
    try{await authHttp(viewer).requestContract('POST /api/v2/activities/:id/invitations', { params: { id: data.id }, body: operation.input, requestId: operation.key, requestScope: viewer.scope });accepted=true;const fresh=await latest();if(!s.active.current)return;const next=empty(fresh.revision);if(!await s.persist(next,false,uiText("操作已成功，但本機未能記錄結果；請重新讀取結果。")))throw Error('storage');s.setDraft(next);update(fresh);s.setConfirm(false);setComposing(false);s.setMessage(uiText("邀請已建立。"), 'success');void client.invalidateQueries({queryKey:['private',viewer.scope,'activity-registration',data.id]});}
    catch(error){if(!s.active.current)return;if(!accepted&&error instanceof ApiError&&error.status<500&&error.status!==429){const next={...pending,pending:undefined};if(await s.persist(next))s.setDraft(next);s.setConfirm(false);s.setMessage(errorText(error), 'error');}else reportOperationFailure(s.setMessage, error, accepted, uiText('重試邀請'));}finally{if(s.active.current)s.setBusy(false);}
  }
  if(beta){
    const base='/beta/activities/'+encodeURIComponent(data.id);
    const updatePerson=(index:number,patch:{name?:string;note?:string})=>s.edit({people:s.draft.people.map((p,i)=>index===i?{...p,...patch}:p)});
    const editing=composing||s.dirty;
    const complete=s.draft.reason.trim()&&s.draft.people.every(p=>p.name.trim());
    return <>
      <p className="invite-event">{data.title}</p>
      <section className="invite-fields">
        {data.blocker&&<p role="alert">{data.blocker}</p>}
        {!data.canIssue&&<p>只有名單管理者可以建立補報名邀請。</p>}
        {data.canIssue&&!editing&&!data.blocker&&<BetaButton variant="secondary" disabled={s.locked} onClick={()=>setComposing(true)}>新增邀請</BetaButton>}
        {((data.canIssue&&editing)||s.draft.pending)&&<form onSubmit={e=>{e.preventDefault();void submit();}}>
          {s.draft.people.map((person,index)=><div className="invite-guest invite-fields" key={index}>
            {s.draft.people.length>1&&<div className="row"><strong>受邀者 {index+1}</strong>
              <BetaButton variant="quiet" disabled={s.locked} aria-label={'移除受邀者 '+(index+1)} onClick={()=>s.edit({people:s.draft.people.filter((_,i)=>i!==index)})}>移除</BetaButton></div>}
            <label>受邀者稱呼<BetaInput disabled={s.locked} maxLength={48} value={person.name} onChange={e=>updatePerson(index,{name:e.target.value})}/></label>
            <details open={person.note?true:undefined}><summary>公開備註</summary>
              <BetaTextarea aria-label="公開備註" rows={2} disabled={s.locked} maxLength={200} value={person.note} onChange={e=>updatePerson(index,{note:e.target.value})}/>
            </details>
          </div>)}
          <BetaButton variant="quiet" disabled={s.locked||s.draft.people.length>=20} onClick={()=>s.edit({people:[...s.draft.people,guest()]})}>新增受邀者</BetaButton>
          <label>邀請原因<BetaTextarea rows={2} disabled={s.locked} maxLength={400} value={s.draft.reason} onChange={e=>s.edit({reason:e.target.value})}/></label>
          <p className="invite-note">每人一條一次性連結。對方登入並接受安排後才分配名額。</p>
          {stale&&<p role="alert">活動或名單已有更新，請核對最新資料。</p>}
          <BetaButton type="submit" disabled={s.busy||s.unavailable||(!s.draft.pending&&(!complete||stale||!!data.blocker||!data.canIssue))}>{s.draft.pending?'重試邀請':'建立邀請'}</BetaButton>
          {!!data.people.length&&!s.dirty&&<BetaButton variant="quiet" disabled={s.locked} onClick={()=>setComposing(false)}>返回邀請名單</BetaButton>}
        </form>}
        {s.guard}
        {!s.draft.pending&&data.canIssue&&(stale||s.dirty)&&<BetaButton variant="quiet" disabled={s.locked} onClick={()=>void rebase()}>核對最新資料，保留輸入</BetaButton>}
      </section>
      {!editing&&!!data.people.length&&<section><h2>尚未接受 · {data.people.length}</h2>
        <ul className="invite-list">{data.people.map(person=><li key={person.id}>
          <div className="row"><strong>{person.name}</strong>
            <Link className="quiet" to={base+'?view=roster&person='+encodeURIComponent(person.id)} state={{betaFrom:base+'/invitations',rosterPanel:data.id,rosterSearch:'?view=roster&person='+encodeURIComponent(person.id)}}>管理或撤銷</Link>
          </div>
          {person.note&&<p>{person.note}</p>}
          <PrivateLink key={person.token} to={base+'/invitations/'+encodeURIComponent(person.token)} label={'受邀者連結（'+person.name+'）'}/>
        </li>)}</ul>
        <BetaButton variant="quiet" disabled={s.locked} onClick={()=>void rebase()}>重新整理</BetaButton>
      </section>}
    </>;
  }
  return <><Surface className="detail activity-editor"><Heading level={2}>{data.title}</Heading>{data.blocker&&<WarningNotice>{data.blocker}</WarningNotice>}{!data.canIssue&&<WarningNotice>只有名單管理者可以建立補報名邀請。</WarningNotice>}
    {(data.canIssue||s.draft.pending)&&<form className="form-layout" noValidate onSubmit={event=>{event.preventDefault();void submit();}}><fieldset className="form-fields" disabled={s.locked}><legend>受邀者</legend>{s.draft.people.map((person,index)=><fieldset key={index} className="form-card form-fields registration-person"><legend>受邀者 {index+1}</legend><Field label="稱呼"><input id={'invite-name-'+index} maxLength={48} value={person.name} onChange={event=>s.edit({people:s.draft.people.map((p,i)=>i===index?{...p,name:event.target.value}:p)})}/></Field><Field className="form-span-full" label="公開備註"><textarea id={'invite-note-'+index} rows={2} maxLength={200} value={person.note} onChange={event=>s.edit({people:s.draft.people.map((p,i)=>i===index?{...p,note:event.target.value}:p)})}/></Field>{s.draft.people.length>1&&<Button variant="ghost" onClick={()=>s.edit({people:s.draft.people.filter((_,i)=>i!==index)})}>移除受邀者 {index+1}</Button>}</fieldset>)}<Button variant="secondary" disabled={s.draft.people.length>=20} onClick={()=>s.edit({people:[...s.draft.people,guest()]})}>新增受邀者</Button><Field className="form-span-full" label="邀請原因"><textarea id="invite-reason" rows={2} maxLength={400} value={s.draft.reason} onChange={event=>s.edit({reason:event.target.value})}/></Field><WarningNotice>邀請不占名額；對方須登入後接受目前安排。每份連結只可使用一次。</WarningNotice>{stale&&<WarningNotice announce>活動或名單已有更新，請先核對最新資料。</WarningNotice>}<Checkbox className="consent" checked={s.confirm} disabled={stale||!!data.blocker||!data.canIssue} onChange={event=>s.setConfirm(event.target.checked)} label={<><span>已核對受邀者與原因，確認建立邀請</span></>} /></fieldset><div className="form-actions"><Button type="submit" loading={s.busy} disabled={s.unavailable||(!s.draft.pending&&(!s.confirm||stale||!!data.blocker||!data.canIssue))}>{s.draft.pending?'重試邀請':'建立邀請'}</Button></div></form>}{!s.draft.pending&&<Button variant="secondary" disabled={s.locked} onClick={()=>void rebase()}>核對最新資料，保留輸入</Button>}{s.guard}</Surface>
    <Surface className="detail"><Heading level={2}>未接受的邀請</Heading>{!data.people.length?<EmptyNotice>目前沒有可由此帳號管理的待接受邀請。</EmptyNotice>:<ul className="invitation-list">{data.people.map(person=><li key={person.id}><Text>{person.name}{person.note?' · '+person.note:''}</Text><Link to={'/activities/'+encodeURIComponent(data.id)+'/invitations/'+encodeURIComponent(person.token)}>受邀者連結（{person.name}）</Link><Text className="invitation-url">{location.origin+'/activities/'+encodeURIComponent(data.id)+'/invitations/'+encodeURIComponent(person.token)}</Text><Link to={'/activities/'+encodeURIComponent(data.id)+'/registration?person='+encodeURIComponent(person.id)}>撤銷此邀請（{person.name}）</Link></li>)}</ul>}</Surface></>;
}
export function AcceptActivityInvitationPage(){
  const {id='',token=''}=useParams();return <><PageIntro title="接受補報名邀請"/><MemberAccess>{viewer=><InvitationRecipient key={viewer.scope+':'+id+':'+token} viewer={viewer} id={id} token={token}/>}</MemberAccess></>;
}
function InvitationRecipient({viewer,id,token,beta}:{viewer:Member;beta?:boolean;id:string;token:string}){
  const s=useDraft(viewer,id,'accept:'+token),[waiting,setWaiting]=useState(false),[done,setDone]=useState(false),client=useQueryClient();
  const query=useQuery({queryKey:['private',viewer.scope,'activity-invitation',id,token],queryFn:()=>(pageBinding(viewer)?scopedHttp(viewer).requestContract('GET /api/v2/groups/:groupId/activities/:id/invitations/:token',{params:{groupId:pageBinding(viewer)!.client.id,id,token}}):scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/invitations/:token', { params: { id, token } })),refetchOnWindowFocus:false,enabled:!done}),data=query.data;
  useEffect(()=>{s.setConfirm(false);setWaiting(false);},[data?.revision,data?.conditionsVersion,data?.status,s.epoch]);
  async function submit(){
    if(s.busy||s.unavailable)return;let operation=s.draft.pending;
    if(!operation){if(!data||!s.confirm||data.blocker||(data.status==='waiting'&&!waiting))return;operation={kind:'accept',key:crypto.randomUUID(),input:{revision:data.revision,conditionsVersion:data.conditionsVersion,acceptConditions:true,acceptWaiting:waiting,confirm:true}};}
    if(operation.kind!=='accept')return;const pending={...s.draft,pending:operation};if(!s.begin())return;if(!await s.persist(pending)||!s.active.current){if(s.active.current)s.setBusy(false);return;}s.setDraft(pending);s.setMessage('');let accepted=false;
    try{await authHttp(viewer).requestContract('POST /api/v2/activities/:id/invitations/:token/accept', { params: { id: id, token }, body: operation.input, requestId: operation.key, requestScope: viewer.scope });accepted=true;if(!s.active.current)return;if(!await s.persist(empty(),false,uiText("操作已成功，但本機未能記錄結果；請重新讀取結果。")))throw Error('storage');s.setDraft(empty());s.setConfirm(false);setDone(true);s.setMessage(uiText("已接受邀請並保存報名。"), 'success');invalidateActivityLists(client,viewer.scope);for(const key of ['activity','activity-roster','activity-invitations','activity-registration'])void client.invalidateQueries({queryKey:['private',viewer.scope,key,id]});}
    catch(error){if(!s.active.current)return;if(!accepted&&error instanceof ApiError&&error.status<500&&error.status!==429){const next={...pending,pending:undefined};if(await s.persist(next))s.setDraft(next);s.setConfirm(false);setWaiting(false);s.setMessage(errorText(error), 'error');}else reportOperationFailure(s.setMessage, error, accepted, uiText('重試邀請'));}finally{if(s.active.current)s.setBusy(false);}
  }
  async function refresh(){if(s.locked)return;s.setConfirm(false);setWaiting(false);await query.refetch();}
  const arrangement=data&&<dl><dt>受邀稱呼</dt><dd>{data.name}</dd><dt>接受帳號</dt><dd>{viewer.nickname}</dd><dt>目前安排</dt><dd>第 {data.conditionsVersion} 版</dd><dt>時間</dt><dd>{data.arrangement.starts_at.replace('T',' ')}（{data.arrangement.timezone||'未指定時區'}）</dd><dt>持續時間</dt><dd>{data.arrangement.duration_hours===null?'未設定':data.arrangement.duration_hours+' 小時'}</dd><dt>地點</dt><dd>{data.arrangement.location}</dd><dt>退出期限</dt><dd>{data.arrangement.withdrawal_deadline.replace('T',' ')}</dd>{data.arrangement.fee_policy&&<><dt>費用規則</dt><dd className="preserve-lines">{data.arrangement.fee_policy}</dd></>}{data.arrangement.description&&<><dt>注意事項</dt><dd className="preserve-lines">{data.arrangement.description}</dd></>}<dt>目前分配</dt><dd>{data.status==='confirmed'?'正式':'候補'}</dd></dl>;
  if(beta)return <section className="sheet">
    {!done&&query.isPending&&<LoadingNotice>正在讀取受邀安排…</LoadingNotice>}
    {!done&&query.error&&!s.draft.pending&&<Failure error={query.error} retry={()=>void refresh()}/>}
    {!done&&data&&<>
      <h2>{data.title}</h2>
      {arrangement}
      {data.blocker&&<p role="alert">{data.blocker}</p>}
      <p className="invite-note">請確認邀請屬於本人。接受後以目前帳號報名，由本人付款。</p>
      {data.status==='waiting'&&<BetaCheckbox disabled={s.locked||!!data.blocker} value={waiting} onChange={v=>{setWaiting(v);s.setConfirm(false);}} label="目前需要候補，我接受候補"/>}
      <BetaCheckbox disabled={s.locked||!!data.blocker||(data.status==='waiting'&&!waiting)} value={s.confirm} onChange={s.setConfirm}
        label={'已核對本人身分與第 '+data.conditionsVersion+' 版安排、費用，確認接受邀請'}/>
    </>}
    {!done&&(data||s.draft.pending)&&<BetaButton disabled={s.busy||s.unavailable||(!s.draft.pending&&(!s.confirm||!data||!!data.blocker))} onClick={()=>void submit()}>{s.draft.pending?'重試邀請':'接受邀請'}</BetaButton>}
    {s.guard}
    {!done&&!s.draft.pending&&data&&<BetaButton variant="quiet" disabled={s.locked} onClick={()=>void refresh()}>核對最新安排與名額</BetaButton>}
    {done&&<Link className="btn" to={'/beta/activities/'+encodeURIComponent(id)}>查看活動與報名</Link>}
  </section>;
  return <Surface className="detail activity-editor">{!done&&query.isPending&&<LoadingNotice>正在讀取受邀安排…</LoadingNotice>}{!done&&query.error&&!s.draft.pending&&<Failure error={query.error} retry={()=>void refresh()}/>}{!done&&data&&<><Heading level={2}>{data.title}</Heading>{arrangement}{data.blocker&&<WarningNotice>{data.blocker}</WarningNotice>}</>}
    {!done&&(data||s.draft.pending)&&<form className="form-layout" onSubmit={event=>{event.preventDefault();void submit();}}><fieldset className="form-fields" disabled={s.locked||!!data?.blocker}><legend className="sr-only">本人接受邀請</legend><WarningNotice>請確認這份邀請屬於本人。接受後以目前帳號建立本人報名，付款歸屬為參加者本人。</WarningNotice>{data?.status==='waiting'&&<Checkbox className="consent" checked={waiting} onChange={event=>{setWaiting(event.target.checked);s.setConfirm(false);}} label={<><span>目前需要候補，我接受候補</span></>} />}<Checkbox className="consent" checked={s.confirm} disabled={!data||(data.status==='waiting'&&!waiting)} onChange={event=>s.setConfirm(event.target.checked)} label={<><span>已核對本人身分與第 {data?.conditionsVersion??'原'} 版安排、費用，確認接受邀請</span></>} /></fieldset><div className="form-actions"><Button type="submit" loading={s.busy} disabled={s.unavailable||(!s.draft.pending&&(!s.confirm||!data||!!data.blocker))}>{s.draft.pending?'重試邀請':'接受邀請'}</Button></div></form>}
    {!done&&!s.draft.pending&&data&&<Button variant="secondary" disabled={s.locked} onClick={()=>void refresh()}>核對最新安排與名額</Button>}{s.guard}{done&&<Link to={'/activities/'+encodeURIComponent(id)}>查看活動與報名</Link>}
  </Surface>;
}
