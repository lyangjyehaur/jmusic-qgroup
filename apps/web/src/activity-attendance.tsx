import { RefreshCw } from 'lucide-react';
import { BetaButton, BetaInput, BetaTextarea } from './beta-ui';
import { BetaCheckbox } from './beta-fields';
import { BetaDateField } from './beta-date-field';
import { CompanionFields } from './beta-companion-fields';
import { WorkspaceAvatar } from './beta-workspace-loader';
import { reportOperationFailure } from './operation-failure';
import { invalidateActivityLists } from './activity-list-cache';
import './kimi/generated/activity.css';
import { useOperationMessage } from './operation-message';
import { errorText, uiText } from './language';
import { useDurableRecord } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { useEffect, useState } from 'react';
import { betaChildState } from './beta-navigation';
import { Link, useLocation, useParams, useSearchParams } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { Field, Select, Checkbox } from './kimi-ui';
import { Button } from './beta-compatible-button';
import { z } from 'zod';
import { ActivityAttendance, AddOnsite, AttendanceState, ChangeAttendance, RegistrationPerson } from '@qgroup/contracts';
import { ApiError } from './api';
import { scopedHttp } from './http';
import { authHttp } from './auth-session';
import { MemberAccess, type Member } from './member-access';
import { Failure, EmptyNotice, InfoNotice, LoadingNotice, WarningNotice, PageIntro } from './shared';
const labels:Record<z.infer<typeof AttendanceState>,string>={unknown:uiText("未核對"),present:uiText("出席"),absent:uiText("缺席"),late:uiText("遲到"),left:uiText("早退／已離場")};
const statuses:Record<string,string>={confirmed:uiText("正式"),waiting:uiText("候補"),tentative:uiText("待確認"),withdrawn:uiText("已退出")};
const guest=()=>({isSelf:false,name:'',note:'',payerKind:'manager' as const});
const Pending=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('observe'),key:z.string().uuid(),personId:z.string(),input:ChangeAttendance}).strict(),
  z.object({kind:z.literal('onsite'),key:z.string().uuid(),input:AddOnsite}).strict(),
]);
const Draft=z.object({revision:z.number().int().min(0),mode:z.enum(['observe','onsite']),personId:z.string(),attendance:AttendanceState,note:z.string(),arrivedAt:z.string(),leftAt:z.string(),people:z.array(RegistrationPerson).min(1).max(20),reason:z.string(),pending:Pending.optional()}).strict();
type DraftValue=z.infer<typeof Draft>;
const empty=(revision=0):DraftValue=>({revision,mode:'observe',personId:'',attendance:'unknown',note:'',arrivedAt:'',leftAt:'',people:[guest()],reason:''});
function localTime(value:string|null){return value?new Date(Date.parse(value)+8*3600000).toISOString().slice(0,19):'';}
function useDraft(viewer:Member,data:z.infer<typeof ActivityAttendance>,beta:boolean){
  const [search]=useSearchParams(),{id,revision}=data;
  const storageKey='qgroup:rebuild:activity-draft:attendance:v1:'+viewer.scope+':'+id;
  const seed=():DraftValue=>{
    const next={...empty(revision),mode:search.get('preset')==='onsite'?'onsite' as const:'observe' as const};
    const person=data.people.find(item=>item.id===search.get('person'));
    if(person)Object.assign(next,{mode:'observe',personId:person.id,attendance:person.attendance,note:person.note,arrivedAt:localTime(person.arrivedAt),leftAt:localTime(person.leftAt)});
    return next;
  };
  const pristine=(value:DraftValue)=>{
    const normalized=JSON.stringify({...value,revision});
    if(normalized===JSON.stringify(empty(revision)))return true;
    if(!beta||value.pending)return false;
    if(value.mode==='onsite')return normalized===JSON.stringify({...empty(revision),mode:'onsite'});
    const target=data.people.find(p=>p.id===value.personId);
    return !!target&&normalized===JSON.stringify({...empty(revision),personId:target.id,attendance:target.attendance,
      note:target.note,arrivedAt:localTime(target.arrivedAt),leftAt:localTime(target.leftAt)});
  };
  const record=useDurableRecord({key:storageKey,scope:viewer.scope,seed,parse:raw=>{
    const value=Draft.parse(JSON.parse(raw));if(value.pending&&((value.mode==='onsite')!==(value.pending.kind==='onsite')))throw Error('operation target');
    return pristine(value)?seed():value;
  },needsRestore:raw=>!pristine(Draft.parse(JSON.parse(raw))),dirty:value=>!pristine(value),pending:value=>!!value.pending});
  const {value:draft,replace:setDraft,active,busy,setBusy,locked,readError,persist,begin,unavailable}=record;
  const [message,setMessage]=useOperationMessage(),[confirm,setConfirm]=useState(false),[conditions,setConditions]=useState(false),[excess,setExcess]=useState(false),[queue,setQueue]=useState(false);
  function reset(){setConfirm(false);setConditions(false);setExcess(false);setQueue(false);}
  useEffect(reset,[record.epoch]);
  function edit(patch:Partial<DraftValue>){record.change({...draft,...patch});reset();setMessage('');}
  const guard=<><DraftFeedback form={{...record,message:message||record.message}}/></>;
  return {dirty:record.dirty,active,draft,setDraft,busy,setBusy,setMessage,confirm,setConfirm,conditions,setConditions,excess,setExcess,queue,setQueue,locked,readError,persist,begin,unavailable,edit,reset,guard};
}
export function ActivityAttendancePage(){
  const {id=''}=useParams();return <><PageIntro title="現場出席"/><div className="page-actions"><Link to={'/activities/'+encodeURIComponent(id)}>回到活動</Link><Link to={'/activities/'+encodeURIComponent(id)+'/delegation'}>管理分工</Link></div><MemberAccess>{viewer=><Loader key={viewer.scope+':'+id} viewer={viewer} id={id}/>}</MemberAccess></>;
}
function Loader({viewer,id}:{viewer:Member;id:string}){
  return <ActivityAttendanceContent viewer={viewer} id={id}/>;
}
export function ActivityAttendanceContent({viewer,id,beta=false,finishLink}:{viewer:Member;id:string;beta?:boolean;finishLink?:string|undefined}){
  const query=useQuery({queryKey:['private',viewer.scope,'activity-attendance',id],queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/attendance', { params: { id: id } }),refetchOnWindowFocus:false});
  return query.isPending?<LoadingNotice>正在讀取出席名單…</LoadingNotice>:query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<Editor viewer={viewer} initial={query.data} beta={beta} finishLink={finishLink}/>;
}
function Editor({viewer,initial,beta=false,finishLink}:{viewer:Member;initial:z.infer<typeof ActivityAttendance>;beta?:boolean;finishLink?:string|undefined}){
  const [data,setData]=useState(initial),s=useDraft(viewer,data,beta),client=useQueryClient(),stale=s.draft.revision!==data.revision;
  useEffect(()=>{if(beta){setData(initial);s.reset();}},[beta,initial]);
  const [onlyPending,setOnlyPending]=useState(false);
  const [filter,setFilter]=useState(''),[marking,setMarking]=useState(''),location=useLocation();
  const person=data.people.find(person=>person.id===s.draft.personId),onsite=s.draft.mode==='onsite',excess=!!data.capacity&&data.confirmed+s.draft.people.length>data.capacity;
  const blocked=onsite?!data.canAdd:!data.canObserve||!person,ready=(beta||s.confirm)&&(!onsite||(s.conditions&&(!excess||s.excess)&&(!data.waiting||s.queue)));
  const latest=()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/attendance', { params: { id: data.id } });
  function choose(personId:string){const current=data.people.find(person=>person.id===personId);s.edit({mode:'observe',personId,attendance:current?.attendance??'unknown',note:current?.note??'',arrivedAt:localTime(current?.arrivedAt??null),leftAt:localTime(current?.leftAt??null),reason:''});}
  function update(fresh:typeof data){setData(fresh);client.setQueryData(['private',viewer.scope,'activity-attendance',data.id],fresh);}
  async function rebase(){if(s.locked||!s.begin())return;try{const fresh=await latest();if(!s.active.current)return;const next={...s.draft,revision:fresh.revision};if(!await s.persist(next))return;update(fresh);s.setDraft(next);s.reset();s.setMessage(uiText("已取得最新出席與安排；原輸入保留，請重新核對。"));}catch(error){if(s.active.current)s.setMessage(error instanceof Error?errorText(error):uiText("讀取失敗"), 'error');}finally{if(s.active.current)s.setBusy(false);}}
  async function submit(){
    if(s.busy||s.unavailable)return;let operation=s.draft.pending;
    if(!operation){if(!ready||stale||blocked)return;
      if(onsite){const input=AddOnsite.safeParse({revision:s.draft.revision,conditionsVersion:data.conditionsVersion,people:s.draft.people,reason:s.draft.reason,acceptConditions:s.conditions,allowOverCapacity:s.excess,overrideWaitlist:s.queue,confirm:true});if(!input.success){s.setMessage(uiText("請填寫 1–20 位現場參加者與補錄原因；稱呼最多 24 字、公開備註 100 字、原因 200 字。"), 'error');return;}operation={kind:'onsite',key:crypto.randomUUID(),input:input.data};}
      else{const input=ChangeAttendance.safeParse({revision:s.draft.revision,attendance:s.draft.attendance,note:s.draft.note,arrivedAt:s.draft.arrivedAt?s.draft.arrivedAt+'+08:00':null,leftAt:s.draft.leftAt?s.draft.leftAt+'+08:00':null,reason:s.draft.reason,confirm:true});if(!input.success||(data.reasonRequired&&!input.data.reason)){s.setMessage(uiText("請核對出席狀態、到離場時間及原因；出席備註與原因最多各 200 字，結束或取消後原因必填。"));return;}operation={kind:'observe',key:crypto.randomUUID(),personId:s.draft.personId,input:input.data};}
    }
    await send(s.draft,operation);
  }
  async function send(draft:DraftValue,operation:z.infer<typeof Pending>,quick=false){
    const pending={...draft,pending:operation};
    if(!s.begin())return;
    if(!await s.persist(pending)||!s.active.current){if(s.active.current)s.setBusy(false);return;}
    if(quick)setMarking(draft.personId);
    s.setDraft(pending);
    s.setMessage('');
    let accepted=false;
    try{if(operation.kind==='onsite')await authHttp(viewer).requestContract('POST /api/v2/activities/:id/onsite', { params: { id: data.id }, body: operation.input, requestId: operation.key, requestScope: viewer.scope });
      else await authHttp(viewer).requestContract('POST /api/v2/activities/:id/attendance/:personId', { params: { id: data.id, personId: operation.personId }, body: operation.input, requestId: operation.key, requestScope: viewer.scope });accepted=true;const fresh=await latest();if(!s.active.current)return;const next=empty(fresh.revision);if(!await s.persist(next,false,uiText("操作已成功，但本機未能記錄結果；請重新讀取結果。")))throw Error('storage');s.setDraft(next);update(fresh);s.reset();if(!quick)s.setMessage(operation.kind==='onsite'?uiText("現場補錄已保存。"):uiText("出席紀錄已保存。"), 'success');invalidateActivityLists(client,viewer.scope);for(const key of ['activity','activity-roster','activity-registration','activity-claims','activity-delegation','activity-lifecycle','activity-history'])void client.invalidateQueries({queryKey:['private',viewer.scope,key,data.id]});}
    catch(error){if(!s.active.current)return;if(!accepted&&error instanceof ApiError&&error.status<500&&error.status!==429){const next={...pending,pending:undefined};if(await s.persist(next))s.setDraft(next);s.reset();s.setMessage(errorText(error), 'error');}else reportOperationFailure(s.setMessage, error, accepted, uiText('重試保存出席'));}
    finally{if(s.active.current){setMarking('');s.setBusy(false);}}
  }
  if(beta){
    const d=s.draft;
    type Person=typeof data.people[number];
    const arrived=data.people.filter(p=>p.status==='confirmed'&&['present','late','left'].includes(p.attendance)).length;
    const canMark=(p:Person)=>data.canObserve&&!data.reasonRequired&&p.status==='confirmed'&&
      p.attendance==='unknown'&&!p.arrivedAt&&!p.leftAt;
    function markPresent(p:Person){
      if(s.locked||s.dirty||stale||onsite||d.personId||!canMark(p))return;
      const input=ChangeAttendance.safeParse({revision:data.revision,attendance:'present',note:p.note,arrivedAt:null,leftAt:null,reason:'',confirm:true});
      if(!input.success){s.setMessage(uiText('請點選姓名核對出席紀錄。'),'error');return;}
      const draft={...empty(data.revision),personId:p.id,attendance:input.data.attendance,note:p.note};
      void send(draft,{kind:'observe',key:crypto.randomUUID(),personId:p.id,input:input.data},true);
    }
    const pending=data.people.filter(p=>p.status==='confirmed'&&p.attendance==='unknown');
    const needle=filter.trim().normalize('NFKC').toLowerCase();
    const visible=(onlyPending?pending:data.people).filter(p=>p.name.normalize('NFKC').toLowerCase().includes(needle));
    const extra=(field:'arrivedAt'|'leftAt',label:string)=><div className="task-time">
      <span>{label}</span><BetaDateField kind="datetime" label={label} zone="Asia/Taipei" clearable placeholder="選填"
        value={d[field]} fallback={localTime(data.serverTime)} disabled={s.locked}
        onChange={value=>s.edit({[field]:value?value+':00':''})}/>
    </div>;
    const a=data.arrangement;
    return <section className="sheet task-stack">
      <div className="row">
        {onsite?<strong>正式 {data.confirmed}／{data.capacity||'不限'} · 候補 {data.waiting}</strong>:
          <strong aria-live="polite">已到 {arrived} / 正式 {data.confirmed}</strong>}
        <div className="flex">
        {(onsite||data.canAdd)&&<BetaButton variant="quiet" disabled={s.locked||s.dirty} onClick={()=>s.edit({...empty(data.revision),mode:onsite?'observe':'onsite'})}>
          {onsite?'返回點名':'現場補錄'}
        </BetaButton>}
        <BetaButton variant="icon" aria-label="更新出席名單" title="更新出席名單" disabled={s.busy}
          onClick={()=>void client.invalidateQueries({queryKey:['private',viewer.scope,'activity-attendance',data.id]})}>
          <RefreshCw className="icon" aria-hidden/>
        </BetaButton>
        </div>
      </div>
      {onsite?<>{data.onsiteBlocker&&<WarningNotice>{data.onsiteBlocker}</WarningNotice>}
        <details className="task-details"><summary>核對第 {data.conditionsVersion} 版安排與費用</summary>
          <p>{localTime(a.starts_at).replace('T',' ')}（台北） · {a.duration_hours===null?'時長未定':a.duration_hours+' 小時'} · {a.location}</p>
          <p>退出期限：{localTime(a.withdrawal_deadline).replace('T',' ')}（台北）</p>
          <p className="preserve-lines">費用規則：{a.fee_policy||'未填寫，請先與參加者核對'}</p>
          {a.description&&<p className="preserve-lines">{a.description}</p>}
        </details>
        {d.people.map((item,index)=>{
          const change=(patch:Partial<typeof item>)=>s.edit({people:d.people.map((p,i)=>i===index?{...p,...patch}:p)});
          return <div className="task-stack task-guest" key={index}>
            <div className="row"><strong>現場參加者 {index+1}</strong>
              {d.people.length>1&&<BetaButton variant="quiet" disabled={s.locked} onClick={()=>s.edit({people:d.people.filter((_,i)=>i!==index)})}>移除現場參加者 {index+1}</BetaButton>}
            </div>
            {!data.selfRegistered&&(item.isSelf||!d.people.some(p=>p.isSelf))&&<BetaCheckbox label={'這位是我（'+data.nickname+'）'}
              value={item.isSelf} disabled={s.locked} onChange={isSelf=>change({isSelf,payerKind:isSelf?'self':'manager'})}/>}
            {item.isSelf?<label>公開備註<BetaTextarea rows={2} disabled={s.locked} value={item.note} maxLength={200} onChange={e=>change({note:e.target.value})}/></label>:
              <CompanionFields prefix="onsite" person={item} index={index} disabled={s.locked} change={change}/>}
          </div>;
        })}
        <BetaButton variant="secondary" disabled={s.locked||d.people.length>=20} onClick={()=>s.edit({people:[...d.people,guest()]})}>新增現場參加者</BetaButton>
        <p className="task-hint">補錄會直接取得正式名額並記為已出席，原候補順序不變。實際到場時間另行核對。</p>
      </>:<>
        {data.observationBlocker&&<WarningNotice>{data.observationBlocker}</WarningNotice>}
        {(!d.personId||marking)?<div className="task-person-list">
          {(data.people.length>8||filter||pending.length||onlyPending)?<div className="attendance-search">
            {(data.people.length>8||filter)&&<BetaInput type="search" aria-label="搜尋出席名單" placeholder="搜尋姓名" value={filter} onChange={e=>setFilter(e.target.value)}/>}
            {!!data.confirmed&&<BetaButton variant="quiet" aria-pressed={onlyPending} disabled={s.locked}
              onClick={()=>setOnlyPending(v=>!v)}>未核對 {pending.length}</BetaButton>}
          </div>:null}
          {!!data.people.length&&!visible.length&&<p role="status" className="task-hint">
            {onlyPending&&!pending.length?'正式參加者都已核對。':onlyPending?'未核對名單中沒有符合的人。':'找不到這個名字。'}
          </p>}
          {!data.people.length&&<EmptyNotice>目前沒有可核對出席的人員。</EmptyNotice>}
          {visible.map(p=><div className="task-attendee" key={p.id}>
            <BetaButton variant="plain" aria-label={'核對出席（'+p.name+'）'} disabled={s.locked} onClick={()=>choose(p.id)}>
              <WorkspaceAvatar person={p} size={30}/>
              <span>{p.name}{p.status!=='confirmed'&&' · '+(statuses[p.status]??p.status)}
                {p.isGuest&&<small>{p.payerKind==='manager'?p.payerName+' 代報':'同行者'}</small>}
              </span>
              {!canMark(p)&&<small className={'attendance-'+p.attendance}>{labels[p.attendance]}</small>}
            </BetaButton>
            {canMark(p)&&<BetaButton variant="secondary" aria-label={'標記 '+p.name+' 到場'}
              disabled={s.locked||stale||s.dirty} aria-busy={marking===p.id} onClick={()=>markPresent(p)}>{marking===p.id?'保存中':'到場'}</BetaButton>}
          </div>)}
          {finishLink&&data.phase==='ongoing'&&!s.locked&&!s.dirty&&!stale&&<Link className="quiet" to={finishLink} state={betaChildState(location.state)}>結束活動</Link>}
        </div>:person?<>
          <div className="row"><strong>{person.name} · {statuses[person.status]??person.status}</strong>
            <BetaButton variant="quiet" disabled={s.locked} onClick={()=>choose('')}>{s.dirty?'捨棄修改並返回':'換人'}</BetaButton>
          </div>
          <div className="task-actions" role="group" aria-label="出席狀態">
            {AttendanceState.options.map(state=><BetaButton variant="plain" key={state} aria-pressed={d.attendance===state}
              disabled={s.locked} onClick={()=>s.edit({attendance:state})}>{labels[state]}</BetaButton>)}
          </div>
          <details className="task-details" open={!!d.arrivedAt||!!d.leftAt||d.attendance==='late'||d.attendance==='left'||undefined}>
            <summary>到場與離場時間</summary>
            {extra('arrivedAt','實際到場（台北）')}{extra('leftAt','實際離場（台北）')}
            <p>可留空，不可填將來或先離場再到場。未核對、缺席時請清空時間。</p>
          </details>
          <label>出席備註<BetaTextarea aria-label="出席備註" rows={2} disabled={s.locked} maxLength={400} value={d.note} onChange={e=>s.edit({note:e.target.value})}/></label>
        </>:<WarningNotice>原參加者目前不可核對</WarningNotice>}
      </>}
      {!marking&&(onsite||person)&&<details className="task-details" open={onsite||data.reasonRequired||!!d.reason||undefined}>
        <summary>操作原因{onsite||data.reasonRequired?'（必填）':'（選填）'}</summary>
        <BetaTextarea aria-label={onsite||data.reasonRequired?'操作原因（必填）':'操作原因（選填）'} rows={2} disabled={s.locked} maxLength={400} value={d.reason} onChange={e=>s.edit({reason:e.target.value})}/>
      </details>}
      {stale&&!d.pending&&<WarningNotice announce>活動、出席或安排已有更新，請先核對最新資料。</WarningNotice>}
      {onsite&&<>
        {excess&&<BetaCheckbox value={s.excess} disabled={s.locked} onChange={v=>{s.setExcess(v);s.setConfirm(false);}} label="本次補錄超過人數上限，已協調並確認超額名額"/>}
        {data.waiting>0&&<BetaCheckbox value={s.queue} disabled={s.locked} onChange={v=>{s.setQueue(v);s.setConfirm(false);}} label="仍有候補，已協調並確認本次補錄不按原候補排隊"/>}
        <BetaCheckbox value={s.conditions} disabled={s.locked} onChange={v=>{s.setConditions(v);s.setConfirm(false);}} label={'已與現場參加者核對並接受第 '+data.conditionsVersion+' 版安排與費用規則'}/>
      </>}
      {stale&&!d.pending&&<BetaButton variant="secondary" disabled={s.locked} onClick={()=>void rebase()}>核對最新出席與安排，保留輸入</BetaButton>}
      {!marking&&(onsite||d.personId||d.pending)&&<BetaButton disabled={s.busy||s.unavailable||(!d.pending&&(!ready||stale||blocked))} onClick={()=>void submit()}>
        {d.pending?'重試保存出席':onsite?'保存現場補錄':'保存出席紀錄'}
      </BetaButton>}
      {s.guard}
    </section>;
  }
  return <><Surface className="detail">{!beta&&<Heading level={2}>{data.title}</Heading>}<Text>正式 {data.confirmed}／{data.capacity||'不限'} 人 · 候補 {data.waiting} 人</Text><InfoNotice>出席與正式名額、付款責任分開；更正不改寫已發布帳單。</InfoNotice>{!data.people.length?<EmptyNotice>目前沒有正式參加者或曾核對出席的人員；臨時加入請使用現場補錄。</EmptyNotice>:<ul className="invitation-list">{data.people.map(person=><li key={person.id}><Text>{person.name} · {statuses[person.status]??person.status} · {labels[person.attendance]}</Text><Text>付款歸屬：{person.payerName}（{person.payerKind==='manager'?'代報管理人':'參加者本人'}）</Text>{person.note&&<Text>出席備註：{person.note}</Text>}{person.arrivedAt&&<Text>到場：{localTime(person.arrivedAt).replace('T',' ')}（台北）</Text>}{person.leftAt&&<Text>離場：{localTime(person.leftAt).replace('T',' ')}（台北）</Text>}<Button variant="secondary" disabled={s.locked} onClick={()=>choose(person.id)}>核對出席（{person.name}）</Button></li>)}</ul>}</Surface>
    <Surface className="detail activity-editor"><form className="form-layout" noValidate onSubmit={event=>{event.preventDefault();void submit();}}><fieldset className="form-fields form-fields-paired" disabled={s.locked}><legend>出席與補錄</legend><Field label="現場操作"><Select id="attendance-mode" value={s.draft.mode} onChange={event=>s.edit({mode:event.target.value as DraftValue['mode']})}><option value="observe">核對出席</option><option value="onsite">現場補錄</option></Select></Field>
    {onsite?<>{data.onsiteBlocker&&<WarningNotice>{data.onsiteBlocker}</WarningNotice>}<Heading level={2}>目前安排（第 {data.conditionsVersion} 版）</Heading><dl><dt>時間</dt><dd>{localTime(data.arrangement.starts_at).replace('T',' ')}（台北）</dd><dt>持續時間</dt><dd>{data.arrangement.duration_hours===null?'未設定':data.arrangement.duration_hours+' 小時'}</dd><dt>地點</dt><dd>{data.arrangement.location}</dd><dt>退出期限</dt><dd>{localTime(data.arrangement.withdrawal_deadline).replace('T',' ')}（台北）</dd><dt>費用規則</dt><dd className="preserve-lines">{data.arrangement.fee_policy||'未填寫，請先與參加者核對'}</dd>{data.arrangement.description&&<><dt>注意事項</dt><dd className="preserve-lines">{data.arrangement.description}</dd></>}</dl>
    {s.draft.people.map((person,index)=><fieldset className="form-card form-fields registration-person" key={index}><legend>現場參加者 {index+1}</legend><Checkbox className="consent" checked={person.isSelf} disabled={!person.isSelf&&(data.selfRegistered||s.draft.people.some(person=>person.isSelf))} onChange={event=>s.edit({people:s.draft.people.map((p,i)=>i===index?{...p,isSelf:event.target.checked,payerKind:event.target.checked?'self':p.payerKind}:p)})} label={<><span>這位是我（{data.nickname}）</span></>} />{!person.isSelf&&<Field label="稱呼"><input id={'onsite-name-'+index} maxLength={48} value={person.name} onChange={event=>s.edit({people:s.draft.people.map((p,i)=>i===index?{...p,name:event.target.value}:p)})}/></Field>}<Field className="form-span-full" label="公開備註"><textarea id={'onsite-note-'+index} rows={2} maxLength={200} value={person.note} onChange={event=>s.edit({people:s.draft.people.map((p,i)=>i===index?{...p,note:event.target.value}:p)})}/></Field><Field label="付款歸屬"><Select id={'onsite-payer-'+index} disabled={person.isSelf} value={person.payerKind} onChange={event=>s.edit({people:s.draft.people.map((p,i)=>i===index?{...p,payerKind:event.target.value as 'self'|'manager'}:p)})}><option value="manager">由我代付</option><option value="self">參加者本人</option></Select></Field>{s.draft.people.length>1&&<Button variant="ghost" onClick={()=>s.edit({people:s.draft.people.filter((_,i)=>i!==index)})}>移除現場參加者 {index+1}</Button>}</fieldset>)}<Button variant="secondary" disabled={s.draft.people.length>=20} onClick={()=>s.edit({people:[...s.draft.people,guest()]})}>新增現場參加者</Button><WarningNotice>補錄直接建立正式、已出席及接受目前安排的紀錄，不調整原候補順序；實際到場時間另行核對。</WarningNotice>
    </>:<>{data.observationBlocker&&<WarningNotice>{data.observationBlocker}</WarningNotice>}<Field label="核對對象"><Select id="attendance-person" value={s.draft.personId} onChange={event=>choose(event.target.value)}><option value="">請選擇</option>{data.people.map(person=><option key={person.id} value={person.id}>{person.name} · {statuses[person.status]??person.status}</option>)}{s.draft.personId&&!person&&<option value={s.draft.personId}>原參加者目前不可核對</option>}</Select></Field><Field label="出席狀態"><Select id="attendance-state" value={s.draft.attendance} onChange={event=>s.edit({attendance:event.target.value as DraftValue['attendance']})}>{AttendanceState.options.map(state=><option key={state} value={state}>{labels[state]}</option>)}</Select></Field><div className="activity-fields"><Field label="實際到場（台北）"><input id="attendance-arrived" type="datetime-local" step="1" value={s.draft.arrivedAt} onChange={event=>s.edit({arrivedAt:event.target.value})}/></Field><Field label="實際離場（台北）"><input id="attendance-left" type="datetime-local" step="1" value={s.draft.leftAt} onChange={event=>s.edit({leftAt:event.target.value})}/></Field></div><Text>時間可留空，不可填將來；離場不能早於到場。未核對或缺席時請清空到離場時間。</Text><Field className="form-span-full" label="出席備註"><textarea id="attendance-note" rows={2} maxLength={400} value={s.draft.note} onChange={event=>s.edit({note:event.target.value})}/></Field></>}
    <Field className="form-span-full" label={<>操作原因{onsite||data.reasonRequired?'（必填）':'（選填）'}</>}><textarea id="attendance-reason" rows={2} maxLength={400} value={s.draft.reason} onChange={event=>s.edit({reason:event.target.value})}/></Field>{stale&&<WarningNotice announce>活動、出席或安排已有更新，請先核對最新資料。</WarningNotice>}
    {onsite&&<>{excess&&<Checkbox className="consent" checked={s.excess} onChange={event=>{s.setExcess(event.target.checked);s.setConfirm(false);}} label={<><span>本次補錄超過人數上限，已協調並確認超額名額</span></>} />}{data.waiting>0&&<Checkbox className="consent" checked={s.queue} onChange={event=>{s.setQueue(event.target.checked);s.setConfirm(false);}} label={<><span>仍有候補，已協調並確認本次補錄不按原候補排隊</span></>} />}<Checkbox className="consent" checked={s.conditions} onChange={event=>{s.setConditions(event.target.checked);s.setConfirm(false);}} label={<><span>已與現場參加者核對並接受第 {data.conditionsVersion} 版安排與費用規則</span></>} /></>}
    <Checkbox className="consent" checked={s.confirm} disabled={stale||blocked||(onsite&&(!s.conditions||(excess&&!s.excess)||(!!data.waiting&&!s.queue)))} onChange={event=>s.setConfirm(event.target.checked)} label={<><span>已核對對象、狀態與原因，確認保存現場操作</span></>} /></fieldset><div className="form-actions">{!s.draft.pending&&<Button type="button" variant="secondary" disabled={s.locked} onClick={()=>void rebase()}>核對最新出席與安排，保留輸入</Button>}<Button type="submit" loading={s.busy} disabled={!!s.readError||(!s.draft.pending&&(!ready||stale||blocked))}>{s.draft.pending?'重試保存出席':onsite?'保存現場補錄':'保存出席紀錄'}</Button></div></form>{s.guard}</Surface>
  </>;
}
