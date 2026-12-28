import {InvitationPage,PrivateLink} from './beta-invitation';
import {BetaButton,BetaTextarea} from './beta-ui';
import {BetaCheckbox,BetaSelect} from './beta-fields';
import {pageBinding} from './page-binding';
import { reportOperationFailure } from './operation-failure';
import './kimi/generated/activity.css';
import { useOperationMessage } from './operation-message';
import { errorText, uiText } from './language';
import {BetaSurface} from './beta-dialog';
import { useContext, useEffect, useState } from 'react';
import { useDurableRecord } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { Link, useParams, useSearchParams } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { Button, Field, Select, Checkbox } from './kimi-ui';
import { z } from 'zod';
import { AttendeeClaimContext, DecideAttendeeClaim, IssueAttendeeClaim, RequestAttendeeClaim } from '@qgroup/contracts';
import { ApiError } from './api';
import { scopedHttp } from './http';
import { authHttp } from './auth-session';
import { MemberAccess, type Member } from './member-access';
import { Failure, EmptyNotice, LoadingNotice, WarningNotice, PageIntro } from './shared';
const Pending=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('issue'),key:z.string().uuid(),input:IssueAttendeeClaim}).strict(),
  z.object({kind:z.literal('decide'),key:z.string().uuid(),claimId:z.string(),input:DecideAttendeeClaim}).strict(),
  z.object({kind:z.literal('request'),key:z.string().uuid(),input:RequestAttendeeClaim}).strict(),
]);
const Draft=z.object({revision:z.number().int().min(0),target:z.string(),decision:z.enum(['approve','reject','revoke']),reason:z.string(),pending:Pending.optional()}).strict();
type DraftValue=z.infer<typeof Draft>;
const empty=(revision=0):DraftValue=>({revision,target:'',decision:'approve',reason:''});
const statuses:Record<string,string>={invited:uiText("待本人申請"),requested:uiText("待管理人核對"),approved:uiText("已通過"),rejected:uiText("已拒絕"),revoked:uiText("已撤銷"),expired:uiText("已過期")};
const rosterStatuses:Record<string,string>={confirmed:uiText("正式"),waiting:uiText("候補"),tentative:uiText("待確認")};
function useClaimDraft(viewer:Member,id:string,mode:string,revision=0,presetTarget=''){
  const storageKey='qgroup:rebuild:activity-draft:claims:v1:'+viewer.scope+':'+id+':'+mode;
  const seed=():DraftValue=>({...empty(revision),target:presetTarget,decision:presetTarget?'revoke':'approve'});
  const record=useDurableRecord({key:storageKey,scope:viewer.scope,seed,parse:raw=>{
    const value=Draft.parse(JSON.parse(raw));if(value.pending&&((value.pending.kind==='request')!==(mode!=='manage')))throw Error('operation target');
    return JSON.stringify({...value,revision})===JSON.stringify(empty(revision))?seed():value;
  },needsRestore:raw=>JSON.stringify({...Draft.parse(JSON.parse(raw)),revision})!==JSON.stringify(empty(revision)),dirty:value=>JSON.stringify({...value,revision})!==JSON.stringify(empty(revision)),pending:value=>!!value.pending});
  const {value:draft,replace:setDraft,active,busy,setBusy,locked,readError,persist,begin,unavailable}=record;
  const [message,setMessage]=useOperationMessage(),[confirm,setConfirm]=useState(false),[identity,setIdentity]=useState(false);
  function resetConfirm(){setConfirm(false);setIdentity(false);}
  useEffect(resetConfirm,[record.epoch]);
  function edit(patch:Partial<DraftValue>){record.change({...draft,...patch});resetConfirm();setMessage('');}
  const beta=useContext(BetaSurface);
  const guard=<><DraftFeedback placement={beta?'inline':'floating'} form={{...record,message:message||record.message}}/></>;
  return {active,draft,setDraft,busy,setBusy,message,setMessage,confirm,setConfirm,identity,setIdentity,resetConfirm,locked,readError,persist,begin,unavailable,epoch:record.epoch,edit,guard};
}
export function ActivityClaimsPage(){
  const {id=''}=useParams();return <><PageIntro title="代報認領"/><div className="page-actions"><Link to={'/activities/'+encodeURIComponent(id)}>回到活動</Link><Link to={'/activities/'+encodeURIComponent(id)+'/registration'}>管理報名</Link></div><MemberAccess>{viewer=><ClaimLoader key={viewer.scope+':'+id} viewer={viewer} id={id}/>}</MemberAccess></>;
}
export function BetaClaims(){
  const {id='',token}=useParams();
  return <InvitationPage title={token?'認領代報名':'代報認領'}>
    {viewer=>token?<ClaimRequester key={token} id={id} token={token} viewer={viewer} beta/>:<ClaimLoader key={id} id={id} viewer={viewer} beta/>}
  </InvitationPage>;
}
function ClaimLoader({viewer,id,beta}:{viewer:Member;id:string;beta?:boolean}){
  const query=useQuery({queryKey:['private',viewer.scope,'activity-claims',id],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/claims', { params: { id: id } }),refetchOnWindowFocus:false});
  return query.isPending?<LoadingNotice>正在讀取認領資料…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<ClaimManager viewer={viewer} beta={beta} initial={query.data}/>;
}
function ClaimManager({viewer,initial,beta}:{viewer:Member;beta?:boolean;initial:z.infer<typeof AttendeeClaimContext>}){
  const [search]=useSearchParams(),preset=initial.people.find(person=>person.id===search.get('person'));
  const [data,setData]=useState(initial),s=useClaimDraft(viewer,initial.id,'manage',initial.revision,preset?'person:'+preset.id:''),client=useQueryClient(),stale=s.draft.revision!==data.revision;
  const person=data.people.find(person=>'person:'+person.id===s.draft.target),claim=data.claims.find(claim=>'claim:'+claim.id===s.draft.target),choices=claim?[...(claim.canDecide?['approve' as const,'reject' as const]:[]),...(claim.canRevoke?['revoke' as const]:[])]:[],available=person?!person.blocker:choices.includes(s.draft.decision),reasonLabel=uiText('認領原因');
  function choose(target:string){const next=data.claims.find(claim=>'claim:'+claim.id===target);s.edit({target,decision:next?.canDecide?'approve':'revoke',reason:''});}
  const latest=()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/claims', { params: { id: data.id } });
  function update(fresh:typeof data){setData(fresh);client.setQueryData(['private',viewer.scope,'activity-claims',data.id],fresh);}
  async function rebase(){if(s.locked||!s.begin())return;try{const fresh=await latest();if(!s.active.current)return;const next={...s.draft,revision:fresh.revision};if(!await s.persist(next))return;update(fresh);s.setDraft(next);s.resetConfirm();s.setMessage(uiText("已取得最新名單與認領狀態；原輸入保留，請重新核對。"));}catch(error){if(s.active.current)s.setMessage(error instanceof Error?errorText(error):uiText("讀取失敗"), 'error');}finally{if(s.active.current)s.setBusy(false);}}
  async function submit(){
    if(s.busy||s.unavailable)return;let operation=s.draft.pending;
    if(!operation){
      if(!s.confirm||!available||stale)return;
      if(person){const input=IssueAttendeeClaim.safeParse({revision:s.draft.revision,attendeeId:person.id,reason:s.draft.reason,confirm:true});if(!input.success){s.setMessage(uiText("請填寫 1–200 字的認領原因。"), 'error');return;}operation={kind:'issue',key:crypto.randomUUID(),input:input.data};}
      else if(claim){const input=DecideAttendeeClaim.safeParse({revision:s.draft.revision,decision:s.draft.decision,reason:s.draft.reason,confirmPerson:s.identity,confirm:true});if(!input.success){s.setMessage(uiText("請填寫 1–200 字的認領原因；通過前須核對申請人身分。"), 'error');return;}operation={kind:'decide',key:crypto.randomUUID(),claimId:claim.id,input:input.data};}else return;
    }
    if(operation.kind==='request')return;const pending={...s.draft,pending:operation};if(!s.begin())return;if(!await s.persist(pending)||!s.active.current){if(s.active.current)s.setBusy(false);return;}s.setDraft(pending);s.setMessage('');let accepted=false;
    try{if(operation.kind==='issue')await authHttp(viewer).requestContract('POST /api/v2/activities/:id/claims', { params: { id: data.id }, body: operation.input, requestId: operation.key, requestScope: viewer.scope });
      else await authHttp(viewer).requestContract('POST /api/v2/activities/:id/claims/:claimId', { params: { id: data.id, claimId: operation.claimId }, body: operation.input, requestId: operation.key, requestScope: viewer.scope });accepted=true;const fresh=await latest();if(!s.active.current)return;const next=empty(fresh.revision);if(!await s.persist(next,false,uiText("操作已成功，但本機未能記錄結果；請重新讀取結果。")))throw Error('storage');s.setDraft(next);update(fresh);s.resetConfirm();s.setMessage(operation.kind==='issue'?uiText("認領邀請已建立。"):uiText("認領處理已保存。"), 'success');void client.invalidateQueries({queryKey:['private',viewer.scope,'inbox-todos']});for(const key of ['activity','activity-roster','activity-registration'])void client.invalidateQueries({queryKey:['private',viewer.scope,key,data.id]});}
    catch(error){if(!s.active.current)return;if(!accepted&&error instanceof ApiError&&error.status<500&&error.status!==429){const next={...pending,pending:undefined};if(await s.persist(next))s.setDraft(next);s.resetConfirm();s.setMessage(errorText(error), 'error');}else reportOperationFailure(s.setMessage, error, accepted, uiText('重試認領'));}finally{if(s.active.current)s.setBusy(false);}
  }
  if(beta){
    const decisions={approve:'通過認領',reject:'拒絕認領',revoke:'撤銷認領邀請'};
    const targets: [string,string][]=[['','選擇同行或申請']];
    const display=(name:string,id:string)=>data.people.filter(p=>p.name===name).length>1||data.claims.some(c=>c.name===name&&c.attendeeId!==id)?name+' · '+id.slice(-6):name;
    for(const item of data.claims)if(item.canDecide||item.canRevoke)
      targets.push(['claim:'+item.id,'核對 · '+display(item.name,item.attendeeId)+' · '+(item.requesterName||statuses[item.status])]);
    for(const p of data.people)targets.push(['person:'+p.id,'邀請 · '+display(p.name,p.id)+' · '+(rosterStatuses[p.status]??p.status)]);
    if(s.draft.target&&!targets.some(([id])=>id===s.draft.target))targets.push([s.draft.target,'原認領目前不可操作']);
    const submitLabel=person?'建立認領邀請':'提交認領處理';
    return <>
      <section className="sheet">
        <h2>{data.title}</h2>
        {targets.length===1&&!s.draft.pending?<p>目前沒有可邀請或處理的代報認領。</p>:
          <form onSubmit={e=>{e.preventDefault();void submit();}}>
            <BetaSelect label="處理對象" value={s.draft.target} disabled={s.locked} options={targets} onChange={choose}/>
            {person&&<>
              <p>付款歸屬 · {person.payerName}</p>
              {person.blocker&&<p role="alert">{person.blocker}</p>}
              <p className="invite-note">連結有效 7 天。本人申請後仍須核對身分。重新邀請會撤銷舊連結與待審申請。</p>
            </>}
            {claim&&<>
              <p>原報名者 · {display(claim.name,claim.attendeeId)}<br/>申請帳號 · {claim.requesterName||'尚未申請'}</p>
              <BetaSelect label="認領操作" disabled={s.locked||!choices.length} value={s.draft.decision}
                options={choices.map(v=>[v,decisions[v]] as const)} onChange={decision=>s.edit({decision})}/>
              {s.draft.decision==='approve'&&<BetaCheckbox value={s.identity} disabled={s.locked||!available}
                onChange={value=>{s.setIdentity(value);s.setConfirm(false);}} label="已核對申請人就是這位參加者"/>}
            </>}
            {s.draft.target&&<>
              <p className="invite-note">認領只移轉身分與管理權。原隊位、同意紀錄與付款責任保留，不合併報名或款項。</p>
              <label>{reasonLabel}<BetaTextarea rows={2} maxLength={400} disabled={s.locked} value={s.draft.reason} onChange={e=>s.edit({reason:e.target.value})}/></label>
              {stale&&<p role="alert">名單或認領狀態已有更新，請核對最新資料。</p>}
              <BetaCheckbox disabled={s.locked||!available||stale||(!person&&s.draft.decision==='approve'&&!s.identity)}
                value={s.confirm} onChange={s.setConfirm} label={'已核對對象、原因與付款責任，確認'+submitLabel}/>
            </>}
            {(s.draft.target||s.draft.pending)&&<BetaButton type="submit" disabled={s.busy||s.unavailable||(!s.draft.pending&&(!available||stale||!s.confirm))}>
              {s.draft.pending?'重試認領':submitLabel}</BetaButton>}
          </form>}
        {s.guard}
        {!s.draft.pending&&<BetaButton variant="quiet" disabled={s.locked} onClick={()=>void rebase()}>{s.draft.target?'核對最新資料，保留輸入':'重新整理'}</BetaButton>}
      </section>
      {!!data.claims.length&&<section><h2>認領紀錄</h2><ul className="sheet invite-list">
        {data.claims.map(c=><li key={c.id}>
          <div className="row"><strong>{display(c.name,c.attendeeId)}</strong><span className="invite-status">{statuses[c.status]??c.status}</span></div>
          {c.requesterName&&<p>申請帳號 · {c.requesterName}</p>}
          <small>期限 · {c.expiresAt.replace('T',' ')}</small>
          {c.token&&<PrivateLink key={c.token} to={'/beta/activities/'+encodeURIComponent(data.id)+'/claims/'+encodeURIComponent(c.token)} label={'本人認領連結（'+c.name+'）'}/>}
          {(c.canDecide||c.canRevoke)&&<BetaButton variant="secondary" disabled={s.locked} onClick={()=>{
            choose('claim:'+c.id);document.querySelector<HTMLElement>('.beta-invitation [role=combobox]')?.focus();
          }}>{c.canDecide?'核對申請':'核對或撤銷'}</BetaButton>}
        </li>)}
      </ul></section>}
    </>;
  }
  return <><Surface className="detail activity-editor"><Heading level={2}>{data.title}</Heading>{!data.people.length&&!data.claims.some(claim=>claim.canDecide||claim.canRevoke)&&!s.draft.pending&&<EmptyNotice>目前沒有可由此帳號邀請或處理的代報認領。</EmptyNotice>}
    {(data.people.length>0||data.claims.some(claim=>claim.canDecide||claim.canRevoke)||s.draft.target||s.draft.pending)&&<form className="form-layout" noValidate onSubmit={event=>{event.preventDefault();void submit();}}><fieldset className="form-fields" disabled={s.locked}><legend className="sr-only">邀請或核對代報認領</legend><Field label="處理對象"><Select id="claim-target" value={s.draft.target} onChange={event=>choose(event.target.value)}><option value="">請選擇</option>{data.people.map(person=><option key={'person:'+person.id} value={'person:'+person.id}>邀請認領：{person.name} · {rosterStatuses[person.status]??person.status}</option>)}{data.claims.filter(claim=>claim.canDecide||claim.canRevoke).map(claim=><option key={'claim:'+claim.id} value={'claim:'+claim.id}>處理認領：{claim.name} · {statuses[claim.status]}</option>)}{s.draft.target&&!person&&!claim&&<option value={s.draft.target}>原認領目前不可操作</option>}</Select></Field>
      {person&&<><Text>付款歸屬：{person.payerName}</Text>{person.blocker&&<WarningNotice>{person.blocker}</WarningNotice>}<WarningNotice>連結有效 7 天；本人申請後仍須管理人核對。重新邀請會撤銷此人的舊認領邀請與待審申請。</WarningNotice></>}
      {claim&&<><Text>報名者：{claim.name} · 申請帳號：{claim.requesterName||'尚未申請'}</Text><Field label="認領操作"><Select id="claim-decision" value={s.draft.decision} onChange={event=>s.edit({decision:event.target.value as DraftValue['decision']})}>{choices.map(decision=><option key={decision} value={decision}>{decision==='approve'?'通過認領':decision==='reject'?'拒絕認領':'撤銷認領邀請'}</option>)}{!choices.includes(s.draft.decision)&&<option value={s.draft.decision}>原操作目前不可執行</option>}</Select></Field>{s.draft.decision==='approve'&&<Checkbox className="consent" checked={s.identity} onChange={event=>{s.setIdentity(event.target.checked);s.setConfirm(false);}} label={<><span>已核對申請人就是這位參加者</span></>} />}</>}
      {s.draft.target&&<><WarningNotice>認領只移轉身分與管理權，保留原隊位、同意與付款責任；不合併重複報名或款項。</WarningNotice><Field className="form-span-full" label={<>{reasonLabel}</>}><textarea id="claim-reason" rows={2} maxLength={400} value={s.draft.reason} onChange={event=>s.edit({reason:event.target.value})}/></Field>{stale&&<WarningNotice announce>活動或認領狀態已有更新，請先核對最新資料。</WarningNotice>}<Checkbox className="consent" disabled={!available||stale||(!person&&s.draft.decision==='approve'&&!s.identity)} checked={s.confirm} onChange={event=>s.setConfirm(event.target.checked)} label={<><span>已核對對象、原因與付款責任，確認{person?'建立認領邀請':'提交認領處理'}</span></>} /></>}
    </fieldset>{(s.draft.target||s.draft.pending)&&<div className="form-actions"><Button type="submit" loading={s.busy} disabled={s.unavailable||(!s.draft.pending&&(!s.confirm||!available||stale))}>{s.draft.pending?'重試認領':person?'建立認領邀請':'提交認領處理'}</Button></div>}</form>}{!s.draft.pending&&<Button variant="secondary" disabled={s.locked} onClick={()=>void rebase()}>核對最新資料，保留輸入</Button>}{s.guard}</Surface>
    <Surface className="detail"><Heading level={2}>認領紀錄</Heading>{!data.claims.length?<EmptyNotice>目前沒有此帳號可查看的認領紀錄。</EmptyNotice>:<ul className="invitation-list">{data.claims.map(claim=><li key={claim.id}><Text>{claim.name} · {statuses[claim.status]??claim.status}{claim.requesterName?' · 申請帳號：'+claim.requesterName:''}</Text><Text>期限：{claim.expiresAt.replace('T',' ')}</Text>{claim.token&&<><Link to={'/activities/'+encodeURIComponent(data.id)+'/claims/'+encodeURIComponent(claim.token)}>本人認領連結（{claim.name}）</Link><Text className="invitation-url">{location.origin+'/activities/'+encodeURIComponent(data.id)+'/claims/'+encodeURIComponent(claim.token)}</Text></>}{(claim.canDecide||claim.canRevoke)&&<Button variant="secondary" disabled={s.locked} onClick={()=>choose('claim:'+claim.id)}>核對或撤銷（{claim.name}）</Button>}</li>)}</ul>}</Surface></>;
}
export function RequestAttendeeClaimPage(){const {id='',token=''}=useParams();return <><PageIntro title="認領代報名"/><MemberAccess>{viewer=><ClaimRequester key={viewer.scope+':'+id+':'+token} viewer={viewer} id={id} token={token}/>}</MemberAccess></>;}
function ClaimRequester({viewer,id,token,beta}:{viewer:Member;beta?:boolean;id:string;token:string}){
  const s=useClaimDraft(viewer,id,'request:'+token),[payment,setPayment]=useState(false),client=useQueryClient(),query=useQuery({queryKey:['private',viewer.scope,'activity-claim-preview',id,token],queryFn:()=>(pageBinding(viewer)?scopedHttp(viewer).requestContract('GET /api/v2/groups/:groupId/activities/:id/claims/preview/:token',{params:{groupId:pageBinding(viewer)!.client.id,id,token}}):scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/claims/preview/:token', { params: { id, token } })),refetchOnWindowFocus:false}),data=query.data,available=data?.state==='open'&&data.claimStatus==='invited'&&!data.duplicate&&!data.isManager;
  useEffect(()=>{s.resetConfirm();setPayment(false);},[data?.state,data?.state==='open'?data.revision:undefined,s.epoch]);
  async function refresh(){if(s.locked)return;s.resetConfirm();setPayment(false);await query.refetch();}
  async function submit(){
    if(s.busy||s.unavailable)return;let operation=s.draft.pending;
    if(!operation){if(!s.confirm||!s.identity||!payment||!available||data?.state!=='open')return;operation={kind:'request',key:crypto.randomUUID(),input:{revision:data.revision,confirmIdentity:true,keepPayment:true,confirm:true}};}
    if(operation.kind!=='request')return;const pending={...s.draft,pending:operation};if(!s.begin())return;if(!await s.persist(pending)||!s.active.current){if(s.active.current)s.setBusy(false);return;}s.setDraft(pending);s.setMessage('');let accepted=false;
    try{await authHttp(viewer).requestContract('POST /api/v2/activities/:id/claims/preview/:token/request', { params: { id: id, token }, body: operation.input, requestId: operation.key, requestScope: viewer.scope });accepted=true;if(!s.active.current)return;if(!await s.persist(empty(),false,uiText("操作已成功，但本機未能記錄結果；請重新讀取結果。")))throw Error('storage');s.setDraft(empty());s.resetConfirm();setPayment(false);s.setMessage(uiText("認領申請已提交，請等待管理人核對。"), 'success');await query.refetch();void client.invalidateQueries({queryKey:['private',viewer.scope,'activity-claims',id]});}
    catch(error){if(!s.active.current)return;if(!accepted&&error instanceof ApiError&&error.status<500&&error.status!==429){const next={...pending,pending:undefined};if(await s.persist(next))s.setDraft(next);s.resetConfirm();setPayment(false);s.setMessage(errorText(error), 'error');}else reportOperationFailure(s.setMessage, error, accepted, uiText('重試認領'));}finally{if(s.active.current)s.setBusy(false);}
  }
  if(beta)return <section className="sheet">
    {query.isPending&&<LoadingNotice>正在讀取認領資料…</LoadingNotice>}
    {query.error&&!s.draft.pending&&<Failure error={query.error} retry={()=>void refresh()}/>}
    {data&&<><h2>{data.title}</h2>
      {data.state==='claimed'?<><p>已認領為 {data.name}，原隊位與付款責任保留。</p>
        <Link className="btn" to={'/beta/activities/'+encodeURIComponent(id)}>查看活動與報名</Link></>:<>
        <dl><dt>原報名者</dt><dd>{data.name} · {rosterStatuses[data.status]??data.status}</dd>
          <dt>申請帳號</dt><dd>{viewer.nickname}</dd><dt>付款歸屬</dt><dd>{data.payerName}（{data.payerKind==='manager'?'原代報管理人':'參加者本人'}）</dd>
          <dt>認領期限</dt><dd>{data.expiresAt.replace('T',' ')}</dd></dl>
        {data.duplicate&&<p role="alert">已有本人報名，請聯絡管理人核對。名額與款項不會自動合併。</p>}
        {data.isManager&&<p>請由被代報者自己的帳號申請認領。</p>}
        {data.claimStatus==='requested'&&<p role="status">{data.requestedByMe?'你的申請正在等待管理人核對。':'此連結已有認領申請，請聯絡管理人核對。'}</p>}
        <p className="invite-note">管理人通過後才可查看私人活動、名單與帳務。</p>
      </>}
    </>}
    {available&&<>
      <BetaCheckbox disabled={s.locked} value={s.identity} onChange={v=>{s.setIdentity(v);s.setConfirm(false);}} label="我就是這位被代報的參加者"/>
      <BetaCheckbox disabled={s.locked} value={payment} onChange={v=>{setPayment(v);s.setConfirm(false);}} label="保留原付款責任、隊位與同意紀錄，不移轉或合併款項"/>
      <BetaCheckbox disabled={s.locked||!s.identity||!payment} value={s.confirm} onChange={s.setConfirm} label="確認以目前帳號提交本人認領申請"/>
    </>}
    {(available||s.draft.pending)&&<BetaButton disabled={s.busy||s.unavailable||(!s.draft.pending&&(!s.confirm||!available))} onClick={()=>void submit()}>{s.draft.pending?'重試認領':'提交認領申請'}</BetaButton>}
    {s.guard}
    {!s.draft.pending&&data&&<BetaButton variant="quiet" disabled={s.locked} onClick={()=>void refresh()}>核對最新認領狀態</BetaButton>}
  </section>;
  return <Surface className="detail activity-editor">{query.isPending&&<LoadingNotice>正在讀取認領資料…</LoadingNotice>}{query.error&&!s.draft.pending&&<Failure error={query.error} retry={()=>void refresh()}/>}{data&&<><Heading level={2}>{data.title}</Heading>{data.state==='claimed'?<><Text>已認領為 {data.name}，原隊位與付款責任保留。</Text><Link to={'/activities/'+encodeURIComponent(id)}>查看活動與報名</Link></>:<><dl><dt>原報名者</dt><dd>{data.name} · {rosterStatuses[data.status]??data.status}</dd><dt>申請帳號</dt><dd>{viewer.nickname}</dd><dt>原付款歸屬</dt><dd>{data.payerName}（{data.payerKind==='manager'?'原代報管理人':'參加者本人'}）</dd><dt>認領期限</dt><dd>{data.expiresAt.replace('T',' ')}</dd></dl>{data.duplicate&&<WarningNotice>你已有本人報名，請先與管理人核對重複項；名額與款項不會自動合併。</WarningNotice>}{data.isManager&&<WarningNotice>請由被代報者自己的帳號申請認領。</WarningNotice>}{data.claimStatus==='requested'&&<WarningNotice>{data.requestedByMe?'你的申請正在等待管理人核對。':'此連結已有認領申請，請聯絡管理人核對。'}</WarningNotice>}<WarningNotice>申請認領不授予私人活動、名單或帳務存取，須待管理人通過。</WarningNotice></>}</>}
    {(available||s.draft.pending)&&<form className="form-layout" onSubmit={event=>{event.preventDefault();void submit();}}><fieldset className="form-fields" disabled={s.locked}><legend className="sr-only">本人與付款確認</legend><Checkbox className="consent" checked={s.identity} onChange={event=>{s.setIdentity(event.target.checked);s.setConfirm(false);}} label={<><span>我就是這位被代報的參加者</span></>} /><Checkbox className="consent" checked={payment} onChange={event=>{setPayment(event.target.checked);s.setConfirm(false);}} label={<><span>保留原付款責任、隊位與同意紀錄，不移轉或合併款項</span></>} /><Checkbox className="consent" disabled={!s.identity||!payment} checked={s.confirm} onChange={event=>s.setConfirm(event.target.checked)} label={<><span>確認以目前帳號提交本人認領申請</span></>} /></fieldset><div className="form-actions"><Button type="submit" loading={s.busy} disabled={s.unavailable||(!s.draft.pending&&(!s.confirm||!available))}>{s.draft.pending?'重試認領':'提交認領申請'}</Button></div></form>}{!s.draft.pending&&data&&<Button variant="secondary" disabled={s.locked} onClick={()=>void refresh()}>核對最新認領狀態</Button>}{s.guard}
  </Surface>;
}
