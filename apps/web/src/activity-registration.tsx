import { useParticipantView } from './activity-action-context';
import { BetaDialog } from './beta-dialog';
import { CompanionFields } from './beta-companion-fields';
import { MyArrangements } from './beta-my-arrangements';
import { BetaButton, BetaTextarea } from './beta-ui';
import { betaRosterDestination } from './beta-roster-navigation';
import { betaChildState } from './beta-navigation';
import { useBetaActionFocus } from './beta-action-focus';
import { useReviewState } from './beta-review-state';
import { reportOperationFailure } from './operation-failure';
import { invalidateActivityLists } from './activity-list-cache';
import './kimi/generated/activity.css';
import { useOperationMessage } from './operation-message';
import { errorText, uiText, displayLocale } from './language';
import { useDurableRecord, useDurableValue } from './durable-record';
import { DraftFeedback } from './draft-feedback';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from './router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Heading, Surface, Text } from 'yahha-ui';
import { Badge, Field, Disclosure, IconButton, Select, Checkbox, Modal } from './kimi-ui';
import { Button } from './beta-compatible-button';
import { BetaCheckbox, BetaSelect } from './beta-fields';
import { UserRoundPlus, MessageSquarePlus, PencilLine, Check, Clock3, ChevronDown, CalendarDays, MapPin, Plus, X } from 'lucide-react';
import { z } from 'zod';
import { type ActivityView, type ActivityRoster, ChangeRegistration, RegistrationAction, RegistrationContext, RegistrationPreview, RegistrationValues, SubmitRegistration } from '@qgroup/contracts';
import { ApiError } from './api';
import { scopedHttp } from './http';
import { authHttp } from './auth-session';
import { MemberAccess, type Member } from './member-access';
import { Failure, EmptyNotice, LoadingNotice, WarningNotice, PageIntro } from './shared';
import { useActivityAction } from './activity-action-context';
import { activityDisplayDate, activityDisplayTimeParts } from './activity-summary';
type Context=z.infer<typeof RegistrationContext>;
type Person=Context['people'][number];
type Action=z.infer<typeof RegistrationAction>;
const statusLabels:Record<string,string>={confirmed:uiText("正式"),waiting:uiText("候補"),tentative:uiText("待確認"),invited:uiText("受邀待接受"),withdrawn:uiText("已退出")};
const labels:Record<Action,string>={edit:uiText("修改報名資料"),confirm:uiText("確認參加"),split:uiText("改為分開排隊"),withdraw:uiText("退出報名"),approve:uiText("同意退出申請"),reject:uiText("拒絕退出申請")};
const Pending=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('signup'),key:z.string().uuid(),input:SubmitRegistration}).strict(),
  z.object({kind:z.literal('person'),key:z.string().uuid(),personId:z.string().min(1),input:ChangeRegistration}).strict(),
]);
// Local drafts may be incomplete. Server contracts validate only at preview / submit.
const Draft=z.object({revision:z.number().int().min(0),values:z.object({people:z.array(z.object({isSelf:z.boolean(),name:z.string(),note:z.string(),payerKind:z.enum(['self','manager'])})).min(1).max(20),queueMode:z.enum(['individual','together']),intent:z.enum(['registered','tentative'])}),personId:z.string(),action:RegistrationAction,name:z.string(),note:z.string(),payerKind:z.enum(['self','manager']),reason:z.string(),pending:Pending.optional()}).strict();
type DraftValue=z.infer<typeof Draft>;
const companion=()=>({isSelf:false,name:'',note:'',payerKind:'manager' as const});
const empty=(data:Pick<Context,'revision'|'selfRegistered'>):DraftValue=>({revision:data.revision,values:{people:data.selfRegistered?[companion()]:[{isSelf:true,name:'',note:'',payerKind:'self'}],queueMode:'individual',intent:'registered'},personId:'',action:'edit',name:'',note:'',payerKind:'self',reason:''});
function actions(person:Person|undefined):Action[]{return person?[...(person.canChange?['edit' as const,...(person.status==='tentative'?['confirm' as const]:[]),...(person.status==='waiting'&&person.queueMode==='together'?['split' as const]:[])]:[]),...(person.canWithdraw?['withdraw' as const]:[]),...(person.canDecide?['approve' as const,'reject' as const]:[])]:[];}
function preferredAction(person:Person|undefined,preset:string|null):Action{
  const available=actions(person),parsed=RegistrationAction.safeParse(preset);
  return parsed.success&&available.includes(parsed.data)?parsed.data:available[0]??'edit';
}
export function ActivityRegistrationPage({manage=false}:{manage?:boolean}){
  const {id=''}=useParams(),inActivity=useActivityAction();
  return <><PageIntro title={manage?'管理報名':'新增報名'}/>{!inActivity&&<div className="page-actions"><Link to={'/activities/'+encodeURIComponent(id)}>回到活動</Link><Link to={'/activities/'+encodeURIComponent(id)+(manage?'/signup':'/registration')}>{manage?'新增本人／同行報名':'管理現有報名'}</Link><Link to={'/activities/'+encodeURIComponent(id)+'/invitations'}>補報名邀請</Link><Link to={'/activities/'+encodeURIComponent(id)+'/claims'}>代報認領</Link></div>}<MemberAccess>{viewer=><Loader key={viewer.scope+':'+id+':'+manage} viewer={viewer} id={id} manage={manage}/>}</MemberAccess></>;
}
function Loader({viewer,id,manage}:{viewer:Member;id:string;manage:boolean}){
  return <ActivityRegistrationContent viewer={viewer} id={id} manage={manage}/>;
}
export function ActivityRegistrationContent({viewer,id,manage,stayOnComplete=false,onDone,requestPerson}:{requestPerson?:string;onDone?:(()=>void)|undefined;viewer:Member;id:string;manage:boolean;stayOnComplete?:boolean}){
  const query=useQuery({queryKey:['private',viewer.scope,'activity-registration',id],
    queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/registration',{params:{id}}),
    refetchOnMount:onDone?'always':true,refetchOnWindowFocus:false});
  // The detail cache may predate a new invitation. Seed the editor only once
  // its target has been checked, without remounting it on later refreshes.
  if(query.isPending||(onDone&&query.isFetching&&!query.isFetchedAfterMount))return <LoadingNotice>正在讀取報名資料…</LoadingNotice>;
  return query.error?<Failure error={query.error} retry={()=>void query.refetch()}/>:<Editor viewer={viewer} initial={query.data} manage={manage} stayOnComplete={stayOnComplete} onDone={onDone} requestPerson={requestPerson}/>;
}
export function ActivitySelfRegistration({viewer,initial,waiting=false}:{viewer:Member;initial:Context;waiting?:boolean}) {
  return <Editor viewer={viewer} initial={initial} manage={false} quick waiting={waiting}/>;
}
const ArrangementReview=lazy(()=>import('./activity-conditions').then(module=>({default:module.ArrangementReview})));
type BetaOptions={join?:boolean;event:ActivityView;self:z.infer<typeof ActivityRoster>['participants'][number]|undefined};
export function BetaRegistration({viewer,waiting,...beta}:BetaOptions & {viewer:Member;waiting:boolean}) {
  const id=beta.event.id;
  const query=useQuery({queryKey:['private',viewer.scope,'activity-registration',id],
    queryFn:()=>scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/registration',{params:{id}})});
  if(query.isPending)return <LoadingNotice>正在讀取報名資料…</LoadingNotice>;
  if(query.error)return <Failure error={query.error} retry={()=>void query.refetch()}/>;
  return <JoinRegistration key={viewer.scope+":"+id} viewer={viewer} initial={query.data} waiting={waiting} beta={beta}/>;
}
// Older bot links shared the full signup draft. Never submit a fresh request
// over a pending result or silently discard a party/tentative draft.
function JoinRegistration({viewer,initial,waiting,beta}:{viewer:Member;initial:Context;waiting:boolean;beta:BetaOptions}){
  const full=useDurableValue({
    key:registrationKey(viewer.scope,initial.id,'signup'),scope:viewer.scope,
    seed:()=>empty(initial),parse:raw=>Draft.parse(JSON.parse(raw)),
    pending:value=>!!value.pending,dirty:value=>!blankSignup(initial,value),
  });
  if(full.loading)return <LoadingNotice>正在確認報名資料…</LoadingNotice>;
  if((!initial.selfRegistered||beta.join||full.hasPending)&&(full.dirty||full.readError))return <>
    <p>{full.hasPending?'上次報名結果尚未確認，請先核對。':full.readError||'完整報名表有未完成的草稿。'}</p>
    <Link className="btn big" to={betaRosterDestination('/activities/'+encodeURIComponent(initial.id)+'/signup')}>繼續上次報名</Link>
  </>;
  return <Editor viewer={viewer} initial={initial} manage={false} quick waiting={waiting} beta={beta}/>;
}
function registrationKey(scope:string,id:string,mode:'beta-self'|'manage'|'signup'){
  return 'qgroup:rebuild:activity-draft:registration:v1:'+scope+':'+id+':'+mode;
}
function blankSignup(data:Pick<Context,'revision'|'selfRegistered'>,value:DraftValue){
  const normalized=JSON.stringify({...value,revision:data.revision});
  // Opening the inline companion fields alone is not an edit. This also
  // recognizes empty placeholders saved by older QQ links.
  const baseline=empty({...data,selfRegistered:false});
  return [baseline,empty({...data,selfRegistered:true}),{
    ...baseline,values:{...baseline.values,people:[...baseline.values.people,companion()]},
  }].some(blank=>normalized===JSON.stringify(blank));
}
// Read only the current account and group's draft. Only the open editor
// owns a navigation blocker or can retry a pending operation.
export function RegistrationRecovery({viewer,id,mode,link}:{viewer:Member;id:string;mode:'signup'|'manage';link:(to:string)=>{to:string}}){
  const record=useDurableValue<DraftValue|null>({
    key:registrationKey(viewer.scope,id,mode),scope:viewer.scope,seed:()=>null,
    parse:raw=>Draft.parse(JSON.parse(raw)),pending:value=>!!value?.pending,
    dirty:value=>!!value&&(mode==='manage'?!!value.personId:!blankSignup({revision:value.revision,selfRegistered:false},value)),
  });
  if(record.loading||(!record.dirty&&!record.readError))return null;
  const manage=mode==='manage';
  const target=betaRosterDestination('/activities/'+encodeURIComponent(id)+(manage?'/registration?preset=recover':'/signup'));
  return <Link className="quiet" aria-haspopup="dialog" {...link(target)}>
    {record.hasPending?'核對上次操作結果':record.readError?'檢查本機原稿':'繼續編輯'} · {manage?'管理報名':'新增報名'}
  </Link>;
}
function when(value:string,timezone:string|null){
  if(!/(?:Z|[+-]\d{2}:\d{2})$/.test(value)||!timezone)return value.replace('T',' ');
  try{return new Intl.DateTimeFormat(displayLocale(),{dateStyle:'medium',timeStyle:'short',timeZone:timezone}).format(new Date(value));}catch{return value;}
}
const payerOptions=[['self',uiText('參加者本人')],['manager',uiText('代報管理人')]] as const;
function RegistrationChoice<T extends string>({beta,id,label,value,options,disabled,onChange}:{
  beta:boolean;id:string;label:string;value:T;options:readonly (readonly [T,string])[];
  disabled:boolean;onChange:(value:T)=>void;
}){
  return beta?<div className="beta-condition-field"><span>{label}</span>
    <BetaSelect label={label} disabled={disabled} value={value} options={options} onChange={onChange}/>
  </div>:<Field label={label}><Select id={id} value={value} disabled={disabled} onChange={event=>onChange(event.target.value as T)}>
    {options.map(([key,text])=><option key={key} value={key}>{text}</option>)}
  </Select></Field>;
}

function NoteInput({value,locked,onChange,autoFocus=true}:{value:string;locked:boolean;onChange:(value:string)=>void;autoFocus?:boolean}){
  return <label className="note-input">
    <span className="row"><span>報名備註 · 活動內可見</span><span>{value.length}/100</span></span>
    <BetaTextarea autoFocus={autoFocus} rows={2} aria-label="報名備註（活動內可見）" placeholder="例如：會晚 10 分鐘到" maxLength={100} disabled={locked}
      value={value} onChange={e=>onChange(e.target.value)}/>
  </label>;
}
function Editor({viewer,initial,manage,quick=false,waiting=false,beta,stayOnComplete=false,onDone,requestPerson}:{requestPerson?:string;onDone?:(()=>void)|undefined;beta?:BetaOptions;viewer:Member;initial:Context;manage:boolean;quick?:boolean;waiting?:boolean;stayOnComplete?:boolean}){
  const navigate=useNavigate(),inActivity=useActivityAction(),location=useLocation();
  const conditionsHref=(suffix='')=>{const path='/activities/'+encodeURIComponent(initial.id)+'/conditions'+suffix;return beta||stayOnComplete?betaRosterDestination(path):path;};
  const conditionsState=beta||stayOnComplete?betaChildState(location.state):undefined;
  const [routeSearch]=useSearchParams(),search=requestPerson?new URLSearchParams({person:requestPerson,preset:'approve'}):routeSearch;
  const client=useQueryClient(),storageKey=registrationKey(viewer.scope,initial.id,beta?'beta-self':manage?'manage':'signup');
  const participant=useParticipantView();
  const [source,setData]=useState(initial),[message,setMessage]=useOperationMessage(),[confirm,setConfirm]=useState(false),[partial,setPartial]=useState(false),[preview,setPreview]=useState<z.infer<typeof RegistrationPreview>|null>(null);
  const data=participant?{...source,people:source.people.filter(p=>p.isMe||p.managedByMe).map(p=>({...p,canDecide:false}))}:source;
  const tentative=stayOnComplete&&!manage&&search.get('preset')==='tentative';
  const withdrawal=stayOnComplete&&manage&&search.get('preset')==='withdraw';
  const party=stayOnComplete&&!manage&&search.get('preset')==='party';
  const allocation=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(stayOnComplete&&preview){
      allocation.current?.focus({preventScroll:true});
      allocation.current?.scrollIntoView({block:'nearest'});
    }
  },[stayOnComplete,preview]);
  const [showNote,setShowNote]=useState(false);
  const [completionMessage,setCompletionMessage]=useState('');
  const [waitlistPreview,setWaitlistPreview]=useState<z.infer<typeof RegistrationPreview>|null>(null);
  const seed=():DraftValue=>{
    const next=empty(data);
    if(beta)return next;
    if(!manage){if(search.get('preset')==='party')next.values.people=party&&!data.selfRegistered?[...next.values.people,companion()]:[companion()];if(search.get('preset')==='tentative')next.values.intent='tentative';}
    else {const requested=data.people.find(item=>item.id===search.get('person'));
      const person=stayOnComplete&&(search.has('person')||search.get('preset')==='recover')?requested:requested??(
      withdrawal?data.people.find(item=>item.isMe):data.people.length===1?data.people[0]:undefined);if(person)Object.assign(next,{personId:person.id,name:person.name,note:person.note,payerKind:person.payerKind,action:preferredAction(person,search.get('preset'))});}
    return next;
  };
  const isClean=(value:DraftValue)=>{
    if(value.pending)return false;
    if(beta&&value.revision===data.revision&&value.personId&&!value.reason&&data.people.some(p=>p.isMe&&p.id===value.personId&&p.note===value.note))return true;
    const normalized=JSON.stringify({...value,revision:data.revision});
    const person=manage?data.people.find(person=>person.id===value.personId):undefined;
    const selectedBaseline=person?{...empty(data),personId:person.id,name:person.name,note:person.note,payerKind:person.payerKind,action:preferredAction(person,null)}:null;
    // URL presets and resolved signup placeholders contain no user edits.
    // A blank companion placeholder can outlive signup, then self withdrawal.
    return (!manage&&blankSignup(data,value))||[empty(data),seed(),...(selectedBaseline?[selectedBaseline]:[])]
      .some(blank=>normalized===JSON.stringify(blank));
  };
  const record=useDurableRecord({key:storageKey,scope:viewer.scope,seed,parse:raw=>{
    const saved=Draft.parse(JSON.parse(raw));if(saved.pending&&!beta&&((saved.pending.kind==='person')!==manage))throw Error('operation target');
    return isClean(saved)?seed():saved;
  },needsRestore:raw=>!isClean(Draft.parse(JSON.parse(raw))),dirty:value=>!isClean(value),pending:value=>!!value.pending,
    // The dialog continues this same scoped draft; don't block its own entry.
    blocking:quick?({nextLocation})=>nextLocation.pathname!=='/activities/'+encodeURIComponent(data.id)+'/signup':undefined});
  useReviewState(record);
  const {value:draft,replace:setDraft,active,busy,setBusy,readError,persist}=record;
  const locked=record.locked,stale=draft.revision!==data.revision;
  const signupFocus=useRef<HTMLButtonElement>(null),statusFocus=useRef<HTMLDivElement>(null),
    noteFocus=useRef<HTMLButtonElement>(null),noteEditor=useRef<HTMLDivElement>(null),
    leaveFocus=useRef<HTMLButtonElement>(null),confirmationFocus=useRef<HTMLHeadingElement>(null),
    retryFocus=useRef<HTMLButtonElement>(null),latestFocus=useRef<HTMLButtonElement>(null);
  const focusAfterAction=useBetaActionFocus(!!beta,!busy&&!record.saving&&!record.unavailable);
  const noteAutoFocus=useRef(true),reviewExit=useRef(false);
  const [deferredReview,setDeferredReview]=useState('');
  useEffect(()=>{
    if(!busy&&initial.revision>data.revision){
      if(isClean(draft))setDraft(beta&&initial.selfRegistered!==data.selfRegistered?empty(initial):{...draft,revision:initial.revision});
      setData(initial);
    }
  },[initial,data.revision,busy,draft]);
  useEffect(()=>{
    if(onDone&&!tentative&&completionMessage&&!record.busy&&!record.saving&&!record.dirty&&record.blocker.state==='unblocked'){
      onDone();
    }
    if(inActivity&&!stayOnComplete&&completionMessage&&!record.busy&&!record.saving&&!record.dirty&&record.blocker.state==='unblocked')void navigate('/activities/'+encodeURIComponent(data.id),{replace:true});
  },[onDone,tentative,inActivity,stayOnComplete,completionMessage,record.busy,record.saving,record.dirty,record.blocker.state,navigate,data.id]);
  const selected=data.people.find(person=>person.id===draft.personId),availableActions=actions(selected).filter(a=>!requestPerson||a==='approve'||a==='reject'),available=manage?availableActions.includes(draft.action):!data.signupBlocker;
  const reasonRequired=!!selected&&(selected.requiresReason||(draft.action==='withdraw'&&selected.needsWithdrawalRequest)||['approve','reject'].includes(draft.action));
  const mixed=!!preview?.allocation.some(person=>person.status==='confirmed')&&preview.allocation.some(person=>person.status==='waiting');
  useEffect(()=>{setConfirm(false);setPartial(false);setPreview(null);setWaitlistPreview(null);},[record.epoch,data.revision]);
  function edit(patch:Partial<DraftValue>){record.change({...draft,...patch});setConfirm(false);setPartial(false);setPreview(null);setWaitlistPreview(null);setMessage('');}
  function choose(personId:string){const person=data.people.find(item=>item.id===personId);edit({personId,name:person?.name??'',note:person?.note??'',payerKind:person?.payerKind??'self',action:preferredAction(person,search.get('preset')),reason:''});}
  async function latest(){return scopedHttp(viewer).requestContract('GET /api/v2/activities/:id/registration', { params: { id: data.id } });}
  function update(fresh:Context){setData(fresh);client.setQueryData(['private',viewer.scope,'activity-registration',data.id],fresh);}
  async function rebase(){
    if(locked||!record.begin())return;
    try{const fresh=await latest();if(!active.current)return;const next={...draft,revision:fresh.revision};if(!await persist(next))return;update(fresh);setDraft(next);setConfirm(false);setPartial(false);setPreview(null);setMessage(beta&&draft.personId?uiText('已更新名單，請核對備註後再保存。'):quick?uiText('已讀取最新安排，備註已保留；核對後可直接報名。'):uiText("已取得最新名單與安排；輸入仍保留，請重新預覽或核對後確認。"));}
    catch(error){if(active.current)setMessage(error instanceof Error?errorText(error):uiText("讀取失敗"), 'error');}finally{if(active.current)setBusy(false);}
  }
  async function makePreview(){
    if(locked||stale)return;const values=RegistrationValues.safeParse(draft.values);if(!values.success){setMessage(uiText("請填寫 1–20 位參加者；稱呼最多 24 字、備註最多 100 字，本人只能一位。"), 'error');return;}
    if(!record.begin())return;if(!await persist(draft)||!active.current){if(active.current)setBusy(false);return;}setConfirm(false);setPartial(false);setPreview(null);setMessage('');
    try{const result=await authHttp(viewer).requestContract('POST /api/v2/activities/:id/registration/preview', { params: { id: data.id }, body: {...values.data,revision:draft.revision} });if(active.current)setPreview(result);}
    catch(error){if(active.current)setMessage(error instanceof Error?errorText(error):uiText("預覽失敗"), 'error');}finally{if(active.current)setBusy(false);}
  }
  const selfExit=withdrawal&&selected?.isMe&&draft.action==='withdraw'&&selected.canWithdraw;
  // A person sheet has one explicit, action-specific submit.
  const directEdit=stayOnComplete&&manage&&(draft.action==='edit'||!!onDone);
  const otherPerson=!!onDone&&manage&&!!draft.personId&&(search.has('person')?draft.personId!==search.get('person'):withdrawal&&!selected?.isMe);
  async function submit(confirmPreview=false){
    if(busy||record.unavailable)return;let operation=draft.pending;
    if(otherPerson)return;
    if(!operation){
      if((!confirm&&!(!manage&&(beta||stayOnComplete)&&confirmPreview&&preview)&&!directEdit&&!selfExit)||!available||stale)return;
      if(manage){
        if(!selected)return;
        const input=ChangeRegistration.safeParse({revision:draft.revision,action:draft.action,name:draft.name,note:draft.note,payerKind:draft.payerKind,reason:draft.reason,confirm:true});
        if(!input.success){setMessage(uiText("請檢查稱呼、備註與原因的長度。"), 'error');return;}
        if(reasonRequired&&!input.data.reason){setMessage(uiText("此操作必須填寫原因。"), 'error');return;}
        operation={kind:'person',key:crypto.randomUUID(),personId:selected.id,input:input.data};
      }else{
        if(!preview||(mixed&&!partial))return;
        const input=SubmitRegistration.safeParse({...draft.values,revision:draft.revision,previewToken:preview.token,conditionsVersion:preview.conditionsVersion,acceptConditions:true,acceptPartial:partial,confirm:true});
        if(!input.success){setMessage(uiText("報名資料不完整，請重新預覽。"));return;}
        operation={kind:'signup',key:crypto.randomUUID(),input:input.data};
      }
    }
    await send(operation);
  }
  function retryLabel(operation:z.infer<typeof Pending>){
    if(beta&&operation.kind==='person'&&operation.input.action==='edit')return uiText('重試保存備註');
    if(beta&&operation.kind==='person'&&operation.input.action==='withdraw')return uiText('重試退出');
    return uiText('重試報名');
  }
  async function send(operation:z.infer<typeof Pending>,started=false){
    const pending={...draft,pending:operation};if(!started&&!record.begin())return;
    noteAutoFocus.current=false;
    focusAfterAction(()=>retryFocus.current??latestFocus.current??
      (operation.kind==='person'&&operation.input.action==='edit'?
        noteEditor.current?.querySelector('textarea')??noteFocus.current:
        statusFocus.current??signupFocus.current??leaveFocus.current));
    if(!await persist(pending)||!active.current){if(active.current)setBusy(false);return;}setDraft(pending);setMessage('');let accepted=false;
    try{
      if(operation.kind==='signup')await authHttp(viewer).requestContract('POST /api/v2/activities/:id/registration', { params: { id: data.id }, body: operation.input, requestId: operation.key, requestScope: viewer.scope });
      else await authHttp(viewer).requestContract('POST /api/v2/activities/:id/attendees/:personId/registration', { params: { id: data.id, personId: operation.personId }, body: operation.input, requestId: operation.key, requestScope: viewer.scope });accepted=true;
      const fresh=await latest();if(!active.current)return;const next=empty(fresh);if(!await persist(next,false,uiText("操作已成功，但本機未能記錄結果；請重新讀取結果。")))throw Error('storage');
      const submitted=operation.kind==='signup'&&operation.input.people.length===1&&operation.input.people[0]!.isSelf?fresh.people.filter(person=>person.isMe):fresh.people.filter(person=>!data.people.some(previous=>previous.id===person.id));
      const resultMessage=beta&&operation.kind==='person'&&operation.input.action==='edit'?
        (operation.input.note?uiText('已更新報名備註。'):uiText('已清除報名備註。')):
        (beta||withdrawal&&selected?.isMe)&&operation.kind==='person'&&operation.input.action==='withdraw'?
          (fresh.people.some(person=>person.id===operation.personId&&person.withdrawalRequested)?uiText('退出申請已提交，等待管理者處理。'):
            data.people.find(person=>person.id===operation.personId)?.status==='waiting'?uiText('已離開候補。'):uiText('已退出報名。')):
        operation.kind!=='signup'?uiText('報名操作已保存。'):(stayOnComplete||beta)&&operation.input.intent==='tentative'?uiText('已登記待確認，尚未占用名額。'):submitted.some(person=>person.status==='waiting')?(submitted.some(person=>person.status==='confirmed')?uiText('報名已保存；部分人員為候補，請核對名單。'):uiText('已加入候補，尚未取得正式名額。')):uiText('報名已保存。');
      setDraft(next);update(fresh);setShowNote(false);setConfirm(false);setPartial(false);setPreview(null);setWaitlistPreview(null);setMessage(resultMessage, 'success');
      invalidateActivityLists(client,viewer.scope);for(const key of ['activity','activity-roster','activity-lifecycle','activity-conditions','activity-attendance','activity-history','settlement-context'])void client.invalidateQueries({queryKey:['private',viewer.scope,key,data.id]});
      if(manage){
        void client.invalidateQueries({queryKey:['private',viewer.scope,'inbox-todos']});
        void client.invalidateQueries({queryKey:['private',viewer.scope,'activity-invitations',data.id]});
      }
      if(inActivity)setCompletionMessage(resultMessage);
    }catch(error){
      if(!active.current)return;
      if(!accepted&&error instanceof ApiError&&error.status<500&&error.status!==429){const next={...pending,pending:undefined};if(await persist(next))setDraft(next);setConfirm(false);setPartial(false);setPreview(null);setMessage(errorText(error), 'error');}
      else reportOperationFailure(setMessage, error, accepted, retryLabel(operation));
    }finally{if(active.current)setBusy(false);}
  }
  const showQueueMode=!stayOnComplete||draft.values.people.length>1||draft.values.queueMode==='together';
  const tentativeSelf=tentative&&draft.values.intent==='tentative'&&draft.values.people.length===1&&draft.values.people[0]!.isSelf;
  const selfOnly=draft.values.people.length===1&&draft.values.people[0]!.isSelf&&draft.values.queueMode==='individual'&&draft.values.intent==='registered';
  async function directSignup(){
    if(busy||record.unavailable)return;
    if(draft.pending){await submit();return;}
    if(locked||stale||data.signupBlocker||(!selfOnly&&!tentativeSelf))return;
    const values=RegistrationValues.safeParse(draft.values);
    if(!values.success){setMessage(uiText('報名備註最多 100 字，請縮短後再提交。'));return;}
    if(!record.begin())return;
    noteAutoFocus.current=false;
    focusAfterAction(()=>retryFocus.current??latestFocus.current??confirmationFocus.current??statusFocus.current??signupFocus.current);
    try{
      if(!await persist(draft)||!active.current)return;
      setMessage('');
      // Use the existing server allocation/token protocol within the same click.
      // No business write occurs until the complete request is stored durably.
      const allocation=await authHttp(viewer).requestContract('POST /api/v2/activities/:id/registration/preview',{params:{id:data.id},body:{...values.data,revision:draft.revision}});
      if(!active.current)return;
      if(tentativeSelf&&allocation.allocation.some(p=>p.status!=='tentative')){setMessage(uiText('名額分配已變更，請重新核對。'),'error');return;}
      if(allocation.allocation.some(person=>person.status==='waiting')){setWaitlistPreview(allocation);return;}
      const input=SubmitRegistration.parse({...values.data,revision:draft.revision,previewToken:allocation.token,conditionsVersion:allocation.conditionsVersion,acceptConditions:true,acceptPartial:false,confirm:true});
      await send({kind:'signup',key:crypto.randomUUID(),input},true);
    }catch(error){if(active.current)setMessage(error instanceof Error?errorText(error):uiText('報名失敗，請重試。'), 'error');}
    finally{if(active.current)setBusy(false);}
  }
  async function joinWaitlist(){
    if(!waitlistPreview||locked||stale||!selfOnly||!available||!record.begin())return;
    focusAfterAction(()=>retryFocus.current??latestFocus.current??statusFocus.current??signupFocus.current);
    try{
      const input=SubmitRegistration.parse({...draft.values,revision:draft.revision,previewToken:waitlistPreview.token,conditionsVersion:waitlistPreview.conditionsVersion,acceptConditions:true,acceptPartial:false,confirm:true});
      setWaitlistPreview(null);
      await send({kind:'signup',key:crypto.randomUUID(),input},true);
    }catch(error){if(active.current)setMessage(error instanceof Error?errorText(error):uiText('加入候補失敗，請重試。'), 'error');}
    finally{if(active.current)setBusy(false);}
  }
  if(beta){
    const {event,self,join}=beta, own=data.people.find(person=>person.isMe);
    const base='/activities/'+encodeURIComponent(data.id);
    const companionLink=!data.signupBlocker&&<Link className="note-trigger" to={betaRosterDestination(base+'/signup?preset=party')} state={{...conditionsState,companionFrom:data.id}}><UserRoundPlus className="icon"/>新增同行</Link>;
    const needsReason=own?.needsWithdrawalRequest||own?.requiresReason;
    const feedback=<DraftFeedback placement="inline" form={{...record,message:message||record.message}}/>;
    if(record.unavailable)return <>{record.loading&&<LoadingNotice>正在讀取報名資料…</LoadingNotice>}{feedback}</>;
    if(draft.pending)return <><BetaButton ref={retryFocus} className="big" disabled={busy} onClick={()=>void submit()}>{retryLabel(draft.pending)}</BetaButton>{feedback}</>;
    if(stale||event.conditionsVersion!==data.conditionsVersion)return <>
      <p>活動安排或名單已有更新，請重新核對。</p>
      <BetaButton ref={latestFocus} className="big" disabled={busy} onClick={()=>{
        focusAfterAction(()=>latestFocus.current??noteEditor.current?.querySelector('textarea')??statusFocus.current??signupFocus.current);
        void client.invalidateQueries({queryKey:['private',viewer.scope,'activity',data.id]});void rebase();
      }}>讀取最新安排</BetaButton>{feedback}</>;
    if(draft.personId&&draft.personId!==own?.id)return <>
      <p>原報名已變更，這份備註無法套用到其他報名。</p>
      <p className="para">{draft.note}</p>
      <BetaButton variant="quiet" disabled={!record.canDiscard} onClick={()=>void record.discard()}>捨棄這份備註</BetaButton>{feedback}</>;
    const rules=join?<details className="signup-rules">
      <summary>活動說明與費用規則</summary>
      {event.description&&<p>{event.description}</p>}
      {event.feePolicy&&<p>費用規則：{event.feePolicy}</p>}
      <p>報名截止於 {activityDisplayDate(event.deadline,event.timezone)}。{when(data.arrangement.withdrawal_deadline,data.arrangement.timezone)} 後退出需申請。</p>
      <p>報名即同意第 {data.conditionsVersion} 版活動安排{event.feePolicy?'與費用規則':''}。</p>
      <Link className="quiet" to={conditionsHref()} state={conditionsState}>查看完整安排與版本</Link>
    </details>:<details className="signup-rules">
      <summary>報名須知</summary>
      <p>{when(data.arrangement.withdrawal_deadline,data.arrangement.timezone)} 後退出需申請。</p>
      <p>報名即同意第 {data.conditionsVersion} 版活動安排{event.feePolicy?'與費用規則':''}。</p>
    </details>;
    if(waitlistPreview)return <>
      <h2 ref={confirmationFocus} tabIndex={-1}>加入候補？</h2><p>目前沒有正式名額，遞補後才算報名成功。</p>{rules}
      <BetaButton className="big" disabled={locked} onClick={()=>void joinWaitlist()}>確認加入候補</BetaButton>
      <BetaButton variant="quiet" disabled={busy} onClick={()=>{focusAfterAction(()=>signupFocus.current);setWaitlistPreview(null);}}>返回</BetaButton>{feedback}</>;
    const companions=data.people.filter(p=>p.managedByMe&&p.isGuest&&!p.isMe);
    const guestList=companions.length>0&&<details className="beta-my-guests" open={join||!own||undefined}>
      <summary>我的同行 · {companions.length} 人</summary>
      {companions.map((p,index)=><Link key={p.id} state={{...conditionsState,companionFrom:data.id}}
        to={betaRosterDestination(base+'/registration?'+new URLSearchParams({person:p.id,preset:'edit'}))}>
        <span>{index+1} · {p.name}</span><small>{p.withdrawalRequested?'退出申請中':statusLabels[p.status]??p.status}</small>
      </Link>)}
    </details>;
    if(own&&record.dirty&&!draft.personId&&draft.values.people.some(p=>!p.isSelf&&(p.name||p.note))){
      return <><p>本人已報名，請核對尚未提交的同行資料。</p>
        {draft.values.people.filter(p=>!p.isSelf).map((p,i)=><p key={i}>{p.name} {p.note}</p>)}
        <BetaButton variant="quiet" disabled={!record.canDiscard} onClick={()=>void record.discard()}>捨棄這份草稿</BetaButton>{feedback}</>;
    }
    if(own){
      const queue=own.status==='waiting';
      const reviewRequired=self?.id===own.id&&['pending','declined'].includes(self.confirmationState);

      const editing=showNote||draft.personId===own.id;
      const note=draft.personId===own.id?draft.note:own.note;
      const cancelNote=()=>{focusAfterAction(()=>noteFocus.current);setShowNote(false);if(draft.personId)edit({personId:'',note:'',reason:''});};
      const saveNote=()=>{
        if(locked||!own.canChange||stale||note===own.note)return;
        const input=ChangeRegistration.safeParse({revision:draft.revision,action:'edit',name:own.name,note,payerKind:own.payerKind,reason:draft.reason,confirm:true});
        if(!input.success){setMessage(uiText('請檢查備註與原因長度。'),'error');return;}
        if(own.requiresReason&&!input.data.reason.trim()){setMessage(uiText('請填寫修改原因。'),'error');return;}
        void send({kind:'person',personId:own.id,key:crypto.randomUUID(),input:input.data});
      };
      const leave=own.needsWithdrawalRequest?'申請退出':queue?'離開候補':'退出報名';
      if(confirm&&own.canWithdraw&&!own.withdrawalRequested){
        const title=own.needsWithdrawalRequest?'申請退出這場活動？':queue?'離開候補？':'退出這場活動？';
        const cancel=()=>{reviewExit.current=false;focusAfterAction(()=>leaveFocus.current);edit({reason:''});};
        const content=<>
        {own.needsWithdrawalRequest?<p>已過退出期限，需等待管理者同意。</p>:
          reviewExit.current&&<p>退出後需重新排隊，同行的報名不變。</p>}
        {needsReason&&<label className="review-reason">退出原因<BetaTextarea maxLength={200} value={draft.reason} disabled={locked} onChange={e=>record.change({...draft,reason:e.target.value})}/></label>}
        <BetaButton className="big" disabled={locked||(!!needsReason&&!draft.reason.trim())} onClick={()=>{
          const input=ChangeRegistration.safeParse({revision:data.revision,action:'withdraw',name:own.name,note:own.note,payerKind:own.payerKind,reason:draft.reason,confirm:true});
          if(!input.success){setMessage(uiText('請檢查報名資料及原因長度。'),'error');return;}
          void send({kind:'person',personId:own.id,key:crypto.randomUUID(),input:input.data});
        }}>{own.needsWithdrawalRequest?'送出退出申請':'確認退出'}</BetaButton>
        <BetaButton variant="quiet" disabled={busy} onClick={cancel}>保留報名</BetaButton>{feedback}</>;
        return reviewExit.current?<BetaDialog title={title} className="beta-review-dialog" closeLabel="取消退出" locked={busy} onClose={cancel}>
          <strong>{data.title}</strong>{content}
        </BetaDialog>:<><h2 ref={confirmationFocus} tabIndex={-1}>{title}</h2>{content}</>;
      }
      const reviewKey=own.id+':'+data.conditionsVersion;
      const reviewHref=conditionsHref('?'+new URLSearchParams({person:own.id}));
      const reviewLink=<Link className="btn big" to={reviewHref} state={conditionsState}>確認新安排</Link>;
      return <>
        {join&&rules}
        <div className="beta-registration-heading">
        <div className="success" data-status={own.status} ref={statusFocus} tabIndex={-1}>{own.status==='confirmed'?<Check className="icon"/>:<Clock3 className="icon"/>}{queue&&self?.waitingPosition?'候補第 '+self.waitingPosition+' 位':own.status==='confirmed'?'已報名':statusLabels[own.status]}</div>
        {!editing&&own.status==='confirmed'&&!reviewRequired&&<span className="beta-registration-name">{own.name}</span>}
        </div>
        {queue&&<p>尚未取得正式名額。</p>}
        {!editing&&reviewRequired&&(self?.confirmationState==='pending'&&!own.withdrawalRequested&&!record.dirty?
          <Suspense fallback={reviewLink}><ArrangementReview key={reviewKey} viewer={viewer} id={data.id}
            deferred={deferredReview===reviewKey} defer={()=>setDeferredReview(reviewKey)}
            personId={own.id} version={data.conditionsVersion} title={data.title} href={reviewHref} leaveLabel={leave}
            onLeave={own.canWithdraw&&!locked?()=>{reviewExit.current=true;setDeferredReview('');setConfirm(true);}:undefined}/>
          </Suspense>:reviewLink)}
        {!editing&&!reviewRequired&&own.status==='tentative'&&own.canChange&&<Link className="btn big" to={betaRosterDestination(base+'/registration?'+new URLSearchParams({person:own.id,preset:'confirm'}))} state={{...conditionsState,companionFrom:data.id}}>確認參加</Link>}
        {!editing&&!reviewRequired&&!own.withdrawalRequested&&own.status==='confirmed'&&self?.id===own.id&&
          <>
            {!join&&<time className="beta-my-start" dateTime={event.startsAt}>{activityDisplayDate(event.startsAt,event.timezone)}</time>}
            <MyArrangements viewer={viewer} event={event} personId={own.id}/>
          </>}
        {!editing&&guestList}
        <div className="beta-registration-tools">
        {editing?<div className="note-edit" ref={noteEditor}>
          <NoteInput value={note} locked={locked||!own.canChange} autoFocus={noteAutoFocus.current} onChange={value=>edit({personId:own.id,note:value})}/>
          {own.requiresReason&&<label>修改原因<BetaTextarea value={draft.reason} maxLength={200} disabled={locked} onChange={e=>edit({personId:own.id,note,reason:e.target.value})}/></label>}
          {!own.canChange&&<p>目前不能修改報名備註。</p>}
          <div className="row note-controls">
            <BetaButton variant="quiet" disabled={busy} onClick={cancelNote}>取消</BetaButton>
            <BetaButton disabled={locked||!own.canChange||note===own.note||!!(own.requiresReason&&!draft.reason.trim())} onClick={saveNote}>保存備註</BetaButton>
          </div>
        </div>:own.canChange?<BetaButton ref={noteFocus} variant="plain" className="note-trigger" onClick={()=>{noteAutoFocus.current=true;setShowNote(true);}} disabled={locked}>
          <PencilLine className="icon"/><span>{own.note?'修改備註':'新增備註'}</span>
        </BetaButton>:!own.note&&<p>目前不能修改報名備註。</p>}
        {!editing&&companionLink}</div>
        {!editing&&own.note&&<p className="own-note">{own.note}</p>}
        {!editing&&(!join||own.withdrawalRequested||own.canWithdraw)&&<div className="row signup-bottom">{!join&&rules}
          {own.withdrawalRequested?<p>退出申請已提交，等待管理者處理。</p>:own.canWithdraw&&<BetaButton ref={leaveFocus} variant="quiet" disabled={locked} onClick={()=>{reviewExit.current=false;focusAfterAction(()=>confirmationFocus.current);setConfirm(true);}}>{leave}</BetaButton>}
        </div>}
        {feedback}</>;
    }
    const {people,queueMode,intent}=draft.values;
    if(data.signupBlocker||data.selfRegistered)return <>{guestList}{join&&rules}<p>{data.signupBlocker||'請核對目前的報名資料。'}</p>
      <Link className="quiet" to={betaRosterDestination(base+'/registration')} state={conditionsState}>查看我的報名</Link>{feedback}</>;
    if(preview){
      const waitingOnly=preview.allocation.every(p=>p.status==='waiting');
      return <>
        <h2 ref={confirmationFocus} tabIndex={-1}>{waitingOnly?'加入候補？':intent==='tentative'?'登記待確認？':people.some(p=>p.isSelf)?'確認報名':'確認代報（不含本人）'}</h2>
        {preview.allocation.map((p,i)=><div className="row join-person" key={i}><span>{p.name}{people[i]?.isSelf&&'（本人）'}</span><b data-status={p.status}>{statusLabels[p.status]}</b></div>)}
        {waitingOnly&&<p>候補尚未取得正式名額，遞補後才算報名成功。</p>}
        {mixed&&<BetaCheckbox disabled={locked} value={partial} onChange={setPartial} label="接受部分正式、部分候補的分配"/>}
        {rules}
        <BetaButton className="big" disabled={locked||(mixed&&!partial)} onClick={()=>void submit(true)}>
          {busy?'處理中…':waitingOnly?'確認加入候補':intent==='tentative'?'確認登記待確認':people.length===1?'確認報名':'確認報名 '+people.length+' 位'}
        </BetaButton>
        <BetaButton variant="quiet" disabled={busy} onClick={()=>{setPreview(null);setPartial(false);focusAfterAction(()=>signupFocus.current);}}>返回修改</BetaButton>
        {feedback}
      </>;
    }
    const me=people.find(p=>p.isSelf),guests=people.filter(p=>!p.isSelf);
    const noteOpen=showNote||!!me?.note;
    function updatePeople(next:typeof people,heldNote=draft.note){
      const solo=next.length===1;
      edit({note:heldNote,values:{...draft.values,people:next,queueMode:solo?'individual':queueMode,
        intent:solo&&next[0]?.isSelf?'registered':intent}});
    }
    function setNote(note:string){updatePeople(people.map(p=>p.isSelf?{...p,note}:p));}
    const withSelf=()=>[{...empty({...data,selfRegistered:false}).values.people[0]!,note:draft.note},...guests];
    return <>
      {guestList}
      {join?rules:<div className="beta-registration-heading signup-heading">
        <h2>{waiting?'目前已滿額':'參加活動'}</h2>
        {!!event.capacity&&!waiting&&event.capacity>event.confirmed&&<span className="beta-registration-name">剩餘 {event.capacity-event.confirmed} 個名額</span>}
      </div>}
      {event.minimumParticipants>event.confirmed&&event.phase==='scheduled'&&<p>{event.minimumParticipants} 人成團，開始時人數不足會自動取消。</p>}
      {!join&&<p className="signup-deadline">報名截止於 {activityDisplayDate(event.deadline,event.timezone)}</p>}
      {me&&noteOpen&&<NoteInput value={me.note} locked={locked} autoFocus={noteAutoFocus.current} onChange={setNote}/>}
      {!!guests.length&&<div className="beta-inline-party">
        <div className="row"><strong>{me?'本人 ＋ 同行 '+guests.length+' 人':'代報 '+guests.length+' 人'}</strong>
          <BetaButton variant="quiet" disabled={locked||(!me&&people.length>=20)}
            onClick={()=>me?updatePeople(guests,me.note):updatePeople(withSelf(),'')}>{me?'只幫別人報名':'加上我自己'}</BetaButton>
        </div>
        {guests.map((guest,index)=><div className="join-guest" key={index}>
          <CompanionFields inline person={guest} index={index} prefix="quick" disabled={locked}
            change={patch=>updatePeople(people.map(p=>p===guest?{...p,...patch}:p))}/>
          <BetaButton variant="icon" aria-label={'移除同行 '+(index+1)} disabled={locked} onClick={()=>{
            const next=people.filter(p=>p!==guest);
            if(next.length)updatePeople(next);
            else updatePeople(withSelf().slice(0,1),'');
          }}><X className="icon"/></BetaButton>
        </div>)}
        <details className="beta-party-options" open={queueMode==='together'||intent==='tentative'||undefined}>
          <summary>{queueMode==='together'?'整組一起參加':intent==='tentative'?'待確認':'排隊與參加意願'}<ChevronDown className="icon" aria-hidden/></summary>
          {people.length>1&&<BetaSelect label="排隊方式" value={queueMode} disabled={locked}
            options={[['individual','逐人分配名額'],['together','整組一起參加']]} onChange={queueMode=>edit({values:{...draft.values,queueMode}})}/>}
          {people.length>1&&<p>整組名額不足時全組候補，並阻擋後方候補。逐人分配可能部分正式、部分候補。</p>}
          <BetaSelect label="參加意願" disabled={locked} value={intent} options={[['registered','確認參加'],['tentative','待確認（不占名額）']]}
            onChange={intent=>edit({values:{...draft.values,intent}})}/>
        </details>
      </div>}
      <div className="beta-registration-tools signup-options">
        {me&&<BetaButton variant="plain" className="note-trigger" disabled={locked} onClick={()=>{
          noteAutoFocus.current=true;setShowNote(!noteOpen);if(noteOpen)setNote('');
        }}>{noteOpen?<><X className="icon"/>移除備註</>:<><MessageSquarePlus className="icon"/>新增備註</>}</BetaButton>}
        <BetaButton variant="plain" className="note-trigger" disabled={locked||people.length>=20}
          onClick={()=>updatePeople([...people,companion()])}><UserRoundPlus className="icon"/>{guests.length?'再新增一人':'新增同行'}</BetaButton>
      </div>
      <BetaButton ref={signupFocus} className="big" disabled={locked||guests.some(p=>!p.name.trim())} onClick={()=>{
        if(selfOnly&&(!join||!waiting))void directSignup();
        else {focusAfterAction(()=>confirmationFocus.current);void makePreview();}
      }}>{busy?'處理中…':guests.length?'預覽 '+people.length+' 人名額':waiting?join?'查看候補':'加入候補':'我要報名'}</BetaButton>
      {!join&&<div className="row signup-bottom signup-info">{rules}</div>}
      {message&&<BetaButton variant="quiet" disabled={locked} onClick={()=>void rebase()}>讀取最新安排</BetaButton>}{feedback}
    </>;
  }
  const waitlistDialog=waitlistPreview&&<Modal title="確認加入候補" closeLabel="取消加入候補" onClose={()=>setWaitlistPreview(null)} footer={<><Button variant="secondary" onClick={()=>setWaitlistPreview(null)}>返回修改</Button><Button loading={busy} disabled={locked||stale} onClick={()=>void joinWaitlist()}>確認加入候補</Button></>}>
    <div className="waitlist-confirmation-copy">
    <p>目前沒有可分配的正式名額，這次只加入候補。遞補成功後才是正式報名。</p>
    <p><strong>{data.title}</strong></p><p>{when(data.arrangement.starts_at,data.arrangement.timezone)} · {data.arrangement.location}</p>
    {data.arrangement.fee_policy&&<p className="preserve-lines">費用規則：{data.arrangement.fee_policy}</p>}
    <p>確認即接受第 {waitlistPreview.conditionsVersion} 版安排與費用規則。</p>
    </div>
  </Modal>;
  const consent=manage?(stayOnComplete&&draft.action==='confirm'?uiText('已核對此人的報名，確認依新隊序分配名額'):uiText('已核對此人的報名，確認')+labels[draft.action]):uiText('已核對第 ')+data.conditionsVersion+uiText(' 版安排、費用與逐人分配，代表本人及代報者接受安排');
  const arrangement=<Surface className="detail">{!stayOnComplete&&<Heading level={2}>{data.title}</Heading>}<dl><dt>目前安排</dt><dd>第 {data.conditionsVersion} 版</dd><dt>時間</dt><dd>{when(data.arrangement.starts_at,data.arrangement.timezone)}（{data.arrangement.timezone||'未指定時區'}）</dd><dt>持續時間</dt><dd>{data.arrangement.duration_hours===null?'未設定':data.arrangement.duration_hours+' 小時'}</dd><dt>地點</dt><dd>{data.arrangement.location}</dd><dt>退出期限</dt><dd>{when(data.arrangement.withdrawal_deadline,data.arrangement.timezone)}</dd>{data.arrangement.fee_policy&&<><dt>費用規則</dt><dd className="preserve-lines">{data.arrangement.fee_policy}</dd></>}{data.arrangement.description&&<><dt>注意事項</dt><dd className="preserve-lines">{data.arrangement.description}</dd></>}</dl><Link to={conditionsHref()} state={conditionsState}>查看完整安排與版本</Link></Surface>;
  if(quick){
    if((data.selfRegistered||data.signupBlocker)&&!draft.pending&&!record.dirty&&!record.needsRestore&&!readError&&!record.storageError)return message?<DraftFeedback form={{...record,message}}/>:null;
    return <div className="activity-self-registration">
      {stale&&!draft.pending&&<WarningNotice announce>活動或名單已有更新；請讀取最新安排，備註會保留。</WarningNotice>}
      {selfOnly||draft.pending?.kind==='signup'&&draft.pending.input.people.length===1&&draft.pending.input.people[0]!.isSelf?<form noValidate onSubmit={event=>{event.preventDefault();void directSignup();}}><fieldset disabled={locked}>
        <legend className="sr-only">本人報名</legend><Disclosure className="self-signup-notes"  title={<>報名備註與規則</>}><Field label="報名備註（活動內可見）"><textarea id="self-signup-note" rows={2} maxLength={100} value={draft.values.people[0]?.note??''} onChange={event=>edit({values:{...draft.values,people:[{...draft.values.people[0]!,note:event.target.value}]}})}/></Field><Text>退出期限：{when(data.arrangement.withdrawal_deadline,data.arrangement.timezone)}。期限後退出需申請。</Text></Disclosure>
      </fieldset><Button type="submit" loading={busy} disabled={record.unavailable||(!draft.pending&&(stale||!!data.signupBlocker||data.selfRegistered))}>{draft.pending?'重試報名':waiting?'本人加入候補':'本人報名'}</Button>
      <p className="self-signup-consent">提交即接受第 {data.conditionsVersion} 版安排與費用規則；候補會另行確認。<Link to={conditionsHref()} state={conditionsState}>查看安排</Link></p></form>:<Link to={'/activities/'+encodeURIComponent(data.id)+'/signup?preset=party'}>繼續原同行／代報名</Link>}
      {!draft.pending&&(stale||message)&&<Button variant="secondary" disabled={locked} onClick={()=>void rebase()}>讀取最新安排，保留備註</Button>}
      <DraftFeedback form={{...record,message:message||record.message}} showProgress={false} restoreHint={uiText('有未完成的報名資料；恢復後可繼續，尚未提交報名。')}/>
      {waitlistDialog}
    </div>;
  }
  if(!manage){
    const schedule=activityDisplayTimeParts({startsAt:data.arrangement.starts_at,durationHours:data.arrangement.duration_hours,timezone:data.arrangement.timezone},'compact');
    const me=data.people.find(person=>person.isMe);
    const setIdentity=(index:number,value:string)=>edit({values:{...draft.values,people:draft.values.people.map((p,i)=>
      i===index?{...p,isSelf:value==='self',payerKind:value==='self'?'self':'manager'}:p)}});
    const managePath=me?'/activities/'+encodeURIComponent(data.id)+'/registration?'+new URLSearchParams({person:me.id,preset:'edit'}):'';
    if(tentative&&me&&!record.dirty&&!record.unavailable&&!record.storageError)return <section className="sheet task-stack">
      <h2>{me.status==='tentative'?'已登記待確認':me.status==='waiting'?'已加入候補':'你已報名'}</h2>
      {me.status==='tentative'&&<p>目前不占名額，確定參加時依當時隊序分配。</p>}
      {me.status==='tentative'&&me.canChange&&<Link className="btn" to={betaRosterDestination('/activities/'+encodeURIComponent(data.id)+'/registration?'+new URLSearchParams({person:me.id,preset:'confirm'}))}>改為確認參加</Link>}
      <Link className={me.status==='tentative'&&me.canChange?'quiet':'btn'} to={'/beta/activities/'+encodeURIComponent(data.id)+'?view=join'}>查看我的報名</Link>
      <Link className="quiet" to={betaRosterDestination('/activities/'+encodeURIComponent(data.id)+'/signup?preset=party')}>新增同行</Link>
    </section>;
    return <div className="activity-signup">
      {stayOnComplete?<details className="beta-party-rules">
        <summary>報名須知 · 第 {data.conditionsVersion} 版</summary>
        {data.arrangement.description&&<p className="preserve-lines">{data.arrangement.description}</p>}
        {data.arrangement.fee_policy&&<p className="preserve-lines">費用規則：{data.arrangement.fee_policy}</p>}
        <p>{when(data.arrangement.withdrawal_deadline,data.arrangement.timezone)} 後退出需申請。</p>
        <Link to={conditionsHref()} state={conditionsState}>查看完整安排與版本</Link>
      </details>:<section className="signup-context" aria-label="活動安排">
        {!stayOnComplete&&<><div className="signup-event-heading"><Heading level={2}>{data.title}</Heading><Badge>第 {data.conditionsVersion} 版</Badge></div>
        <div className="signup-event-meta"><div><CalendarDays size={16} aria-hidden="true"/><div><span>{schedule.date}</span><span>{schedule.startClock&&<>{schedule.startClock}–{schedule.endText} · </>}{schedule.duration}</span></div></div><div><MapPin size={16} aria-hidden="true"/><span>{data.arrangement.location}</span></div></div>
        </>}
        {stayOnComplete&&<p>{data.arrangement.location} · 第 {data.conditionsVersion} 版安排</p>}
        {(data.arrangement.description||data.arrangement.fee_policy)&&<div className="signup-notices">{data.arrangement.description&&<Text className="preserve-lines">注意事項：{data.arrangement.description}</Text>}{data.arrangement.fee_policy&&<Text className="preserve-lines">費用規則：{data.arrangement.fee_policy}</Text>}</div>}
        <Disclosure className="signup-rules" title="報名規則與版本">
          <Text>退出期限：{activityDisplayDate(data.arrangement.withdrawal_deadline,data.arrangement.timezone)}。期限後退出需申請。</Text>
          <Link to={conditionsHref()} state={conditionsState}>查看完整安排與版本</Link>
        </Disclosure>
      </section>}
      <form className="registration-form signup-form" noValidate onSubmit={event=>{event.preventDefault();void (selfOnly||tentativeSelf?directSignup():submit(stayOnComplete));}}>
        <fieldset className="signup-fields" disabled={locked}><legend className="sr-only">新增逐人報名</legend>
          {stayOnComplete&&draft.values.intent==='tentative'&&<p className="task-hint">待確認不占名額。確定參加時，才依當時隊序分配。</p>}
          {stayOnComplete&&draft.values.intent==='registered'&&tentative&&<WarningNotice>已載入正式報名資料，請核對參加意願。</WarningNotice>}
          {!party&&data.selfRegistered&&<div className="signup-existing"><span>本人已報名，可新增同行。</span>{me&&<Link to={stayOnComplete?betaRosterDestination(managePath):managePath} state={conditionsState}>管理本人報名</Link>}</div>}
          {!(stayOnComplete&&preview)&&<>
          <div className="signup-people">{draft.values.people.map((person,index)=><section key={index} className="registration-person signup-person" aria-label={'參加者 '+(index+1)}>
            {(!stayOnComplete||(!party&&!data.selfRegistered)||draft.values.people.length>1||person.isSelf)&&<div className="signup-person-heading"><span className="signup-person-number" aria-hidden="true">{index+1}</span>
              {stayOnComplete?(
                !person.isSelf&&(data.selfRegistered||draft.values.people.some((p,i)=>i!==index&&p.isSelf))
                  ?<strong>同行／代報</strong>
                  :<BetaSelect label="身分" disabled={locked} value={person.isSelf?'self':'guest'} options={[['guest',uiText('同行／代報')],['self',uiText('本人')+'（'+data.nickname+'）']]}
                    onChange={value=>setIdentity(index,value)}/>
              ):<Select id={'signup-person-'+index} aria-label="身分" value={person.isSelf?'self':'guest'} onChange={event=>setIdentity(index,event.target.value)}>
                <option value="guest">同行／代報</option><option value="self" disabled={data.selfRegistered||draft.values.people.some((p,i)=>i!==index&&p.isSelf)}>本人（{data.nickname}）</option>
              </Select>}
              {draft.values.people.length>1&&<IconButton type="button" label={'移除參加者 '+(index+1)} onClick={()=>edit({values:{...draft.values,people:draft.values.people.filter((_,i)=>i!==index)}})}><X size={16}/></IconButton>}</div>}
            {person.isSelf?<Disclosure className="signup-person-notes" open={!!person.note||undefined} title="報名備註"><Field label="公開備註"><textarea id={'signup-note-'+index} rows={2} maxLength={200} value={person.note} onChange={event=>edit({values:{...draft.values,people:draft.values.people.map((p,i)=>i===index?{...p,note:event.target.value}:p)}})}/></Field></Disclosure>:stayOnComplete?
            <CompanionFields person={person} index={index} disabled={locked}
              change={patch=>edit({values:{...draft.values,people:draft.values.people.map((p,i)=>i===index?{...p,...patch}:p)}})}/>:
            <div className="signup-person-fields">
              <Field label="稱呼" required><input id={'signup-name-'+index} autoComplete="off" maxLength={48} value={person.name} onChange={event=>edit({values:{...draft.values,people:draft.values.people.map((p,i)=>i===index?{...p,name:event.target.value}:p)}})}/></Field>
              <RegistrationChoice beta={stayOnComplete} id={'signup-payer-'+index} label="付款歸屬" disabled={locked} value={person.payerKind} options={payerOptions}
                onChange={payerKind=>edit({values:{...draft.values,people:draft.values.people.map((p,i)=>i===index?{...p,payerKind}:p)}})}/>
              <Field className="signup-note-field" label="公開備註"><textarea id={'signup-note-'+index} rows={2} maxLength={200} value={person.note} onChange={event=>edit({values:{...draft.values,people:draft.values.people.map((p,i)=>i===index?{...p,note:event.target.value}:p)}})}/></Field>
            </div>}
          </section>)}</div>
          <Button type="button" variant="secondary" startIcon={<Plus size={16}/>} disabled={draft.values.people.length>=20} onClick={()=>edit({values:{...draft.values,people:[...draft.values.people,companion()]}})}>{party?'再新增一人':'新增同行'}</Button>
          <Disclosure className="registration-options signup-options" open={draft.values.people.length>1||draft.values.queueMode==='together'||(!tentative&&draft.values.intent==='tentative')||undefined} title={!showQueueMode?'參加意願':'排隊與參加意願'}><div className="signup-option-fields">
            {showQueueMode&&<RegistrationChoice beta={stayOnComplete} id="signup-mode" label="排隊方式" disabled={locked} value={draft.values.queueMode}
              options={[['individual',uiText('逐人分配名額')],['together',uiText('整組一起參加')]]} onChange={queueMode=>edit({values:{...draft.values,queueMode}})}/>}
            <RegistrationChoice beta={stayOnComplete} id="signup-intent" label="參加意願" disabled={locked} value={draft.values.intent}
              options={[['registered',uiText('確認參加')],['tentative',uiText('待確認（不占名額）')]]} onChange={intent=>edit({values:{...draft.values,intent}})}/>
          </div><Text>{showQueueMode&&'整組名額不足時全組候補，並阻擋後方候補；分開排隊可能部分正式、部分候補。'}待確認不占名額。</Text></Disclosure>
          </>}
          {!selfOnly&&preview&&<section className="signup-preview" ref={allocation} tabIndex={stayOnComplete?-1:undefined} aria-label="報名預覽"><Heading level={3}>逐人分配</Heading><ul>{preview.allocation.map((person,index)=><li key={index}><span>{person.name} · </span><Badge tone={person.status==='confirmed'?'green':person.status==='waiting'?'amber':'neutral'}>{statusLabels[person.status]}</Badge></li>)}</ul>{stayOnComplete?<>{mixed&&<BetaCheckbox disabled={locked} value={partial} onChange={value=>{setPartial(value);setConfirm(false);}} label="接受部分正式、部分候補的分配"/>}
            <p className="task-hint">確認後，代表以上人員接受第 {preview.conditionsVersion} 版安排與費用規則。</p></>:<>{mixed&&<Checkbox className="consent" checked={partial} onChange={event=>{setPartial(event.target.checked);setConfirm(false);}} label="接受部分正式、部分候補的分配"/>}<Checkbox className="consent" disabled={!available||stale||(mixed&&!partial)} checked={confirm} onChange={event=>setConfirm(event.target.checked)} label={consent}/></>}</section>}
        </fieldset>
        <div className="signup-submit">
          {stale&&!draft.pending&&<WarningNotice announce>活動或名單已有更新，請先核對最新資料。</WarningNotice>}
          {data.signupBlocker&&<WarningNotice>{data.signupBlocker}</WarningNotice>}
          <div className="signup-submit-actions">
            {stayOnComplete&&preview&&!draft.pending&&<Button type="button" variant="secondary" disabled={locked} onClick={()=>{setPreview(null);setConfirm(false);setPartial(false);requestAnimationFrame(()=>document.getElementById('signup-name-0')?.focus());}}>返回修改</Button>}
            {(!stayOnComplete||!preview)&&!selfOnly&&!tentativeSelf&&!draft.pending&&<Button type="button" variant={preview?'secondary':'primary'} loading={busy} disabled={locked||!!data.signupBlocker||stale} onClick={()=>void makePreview()}>{preview?'重新預覽逐人分配':party?'預覽報名':'預覽逐人分配'}</Button>}
            {(selfOnly||tentativeSelf||preview||draft.pending)&&<Button type="submit" loading={busy} disabled={!!readError||record.unavailable||(!draft.pending&&(!available||stale||(!selfOnly&&!tentativeSelf&&(stayOnComplete?mixed&&!partial:!confirm))))}>{draft.pending?'重試報名':tentativeSelf?'登記待確認':selfOnly?'本人報名':stayOnComplete?'確認分配並報名':'提交報名'}</Button>}
          </div>
          {selfOnly&&!stayOnComplete&&<p className="signup-consent">提交即接受第 {data.conditionsVersion} 版安排與費用規則；候補會另行確認。</p>}
          {!draft.pending&&(stale||message)&&<Button type="button" variant="text" disabled={locked} onClick={()=>void rebase()}>核對最新資料，保留輸入</Button>}
        </div>
      </form>
      <DraftFeedback placement={onDone?'inline':'floating'} form={{...record,message:message||record.message}}/>
      {waitlistDialog}
    </div>;
  }
  const exitOnly=withdrawal&&(!selected||draft.action==='withdraw'||!selected.canWithdraw);
  if(requestPerson&&!record.loading&&!draft.pending&&!otherPerson&&(!selected?.canDecide||!selected.withdrawalRequested))
    return <p role="status">申請已更新，請重新核對。</p>;
  if(onDone&&manage&&(otherPerson||!selected&&!record.loading&&!draft.pending))return <>
    {otherPerson?<WarningNotice>有另一位參加者的未完成操作。<Link className="quiet" to={betaRosterDestination('/activities/'+encodeURIComponent(data.id)+'/registration?preset=recover')}>核對原稿</Link></WarningNotice>:
      !completionMessage&&<EmptyNotice>這筆報名已不在可管理的名單內。</EmptyNotice>}
    <DraftFeedback placement="inline" form={{...record,message:message||record.message}}/>
  </>;
  return <>{onDone?null:inActivity?<>{!stayOnComplete&&<div className="registration-context"><strong>{data.title}</strong><span>第 {data.conditionsVersion} 版安排</span></div>}<Disclosure className="registration-arrangement" title={stayOnComplete?<>核對第 {data.conditionsVersion} 版安排</>:<>核對完整活動安排</>}>{arrangement}</Disclosure></>:arrangement}
    <Surface className="detail activity-editor">{!inActivity&&<Heading level={2}>報名資料</Heading>}
      {stale&&!draft.pending&&<WarningNotice announce>活動或名單已有更新，請先核對最新資料。</WarningNotice>}
      {!data.people.length&&<EmptyNotice>目前沒有可由此帳號管理的有效報名。</EmptyNotice>}
      {(data.people.length>0||draft.pending||draft.personId)&&<form className="form-layout registration-form" noValidate onSubmit={event=>{event.preventDefault();void submit();}}><fieldset className="form-fields editor-fields" disabled={locked}><legend className="sr-only">管理逐人報名</legend>
        <>
          {withdrawal&&draft.personId&&!exitOnly&&<WarningNotice>有其他未完成的報名操作，請先核對原稿。</WarningNotice>}
          {onDone&&selected&&<div className="beta-selected-person">
            <strong>{data.people.indexOf(selected)+1}. {selected.name}</strong>
            <span>{statusLabels[selected.status]}{selected.withdrawalRequested?' · 退出申請中':''}</span>
          </div>}
          <div className="registration-command-fields">
          {!onDone&&<RegistrationChoice beta={false} id="registration-person" label="報名者" disabled={locked} value={draft.personId} onChange={choose}
            options={[['',uiText('請選擇')],...data.people.map((p,i)=>[p.id,(i+1)+'. '+p.name] as const),...(draft.personId&&!selected?[[draft.personId,uiText('原報名目前不可操作')] as const]:[])]}/>}
          {draft.personId&&!exitOnly&&(stayOnComplete&&available&&selected?<div className="beta-personal-actions" role="group" aria-label="報名操作">
            {availableActions.map(action=><BetaButton key={action} variant="quiet" aria-pressed={draft.action===action} disabled={locked} onClick={()=>edit({action})}>{labels[action]}</BetaButton>)}
          </div>:<RegistrationChoice<Action> beta={stayOnComplete} id="registration-action" label="報名操作" value={draft.action} disabled={locked} onChange={action=>edit({action})}
            options={[...availableActions.map(action=>[action,labels[action]] as const),...(!availableActions.includes(draft.action)?[[draft.action,labels[draft.action]+uiText('（目前不可操作）')] as const]:[])]}/>)}
          </div>
          {!onDone&&selected&&<p className="registration-current-state">{selected.name}{selfExit&&'（本人）'} · {statusLabels[selected.status]??selected.status}{selected.withdrawalRequested?' · 退出申請中':''} · 付款：{selected.payerName}</p>}
          {exitOnly&&selected&&!selected.canWithdraw&&<p>{selected.withdrawalRequested?'正在等待退出審核。':'目前無法退出這筆報名。'}</p>}
          {draft.personId&&(!exitOnly||draft.action==='withdraw')&&<>
          {selected?.withdrawalReason&&<Text>退出原因／處理結果：{selected.withdrawalReason}</Text>}
          {draft.action==='edit'&&<>{selected?.isGuest&&<Field label="同行稱呼"><input id="registration-name" disabled={!selected?.isGuest} maxLength={48} value={draft.name} onChange={event=>edit({name:event.target.value})}/></Field>}<Field className="form-span-full" label="公開備註"><textarea id="registration-note" rows={2} maxLength={200} value={draft.note} onChange={event=>edit({note:event.target.value})}/></Field>{selected?.isGuest&&<RegistrationChoice beta={stayOnComplete} id="registration-payer" label="付款歸屬" disabled={locked||!!selected.paymentLocked} value={draft.payerKind} options={payerOptions} onChange={payerKind=>edit({payerKind})}/>}{selected?.paymentLocked&&<WarningNotice>已保留認領前的付款責任；更正請從結算核對並留版本。</WarningNotice>}</>}
          {draft.action==='confirm'&&<WarningNotice>{selected?.queueMode==='together'?'同組待確認人員一起確認，取得新的隊序。':'確認後取得新的隊序。'}待確認期間不占名額。</WarningNotice>}
          {draft.action==='split'&&<WarningNotice>保留這組的原隊序，改為逐人分配；較早整組仍可能阻擋遞補。</WarningNotice>}
          {draft.action==='withdraw'&&<WarningNotice>{selected?.needsWithdrawalRequest?'已過退出期限，正式名額保留至名單管理者同意退出。':selfExit&&selected.status==='waiting'?'離開候補後，重新報名需重新排隊。':'退出後保留原報名紀錄；重新報名需重新排隊。'}</WarningNotice>}
          {['approve','reject'].includes(draft.action)&&<WarningNotice>處理退出申請會通知原管理人；費用與退款仍依公布結算。</WarningNotice>}
          {reasonRequired?<Field className="form-span-full" label={<> 原因{reasonRequired?'（必填）':'（選填）'} </>}><textarea id="registration-reason" rows={2} maxLength={400} value={draft.reason} onChange={event=>edit({reason:event.target.value})}/></Field>:<Disclosure className="registration-reason" open={!!draft.reason||undefined} title="操作原因（選填）"><Field className="form-span-full" label={<> 原因{reasonRequired?'（必填）':'（選填）'} </>}><textarea id="registration-reason" rows={2} maxLength={400} value={draft.reason} onChange={event=>edit({reason:event.target.value})}/></Field></Disclosure>}</>}
        </>
        {draft.personId&&!selfExit&&!directEdit&&(!exitOnly||draft.action==='withdraw')&&(stayOnComplete?<BetaCheckbox disabled={locked||!available||stale} value={confirm} onChange={setConfirm} label={consent}/>:<Checkbox className="consent" disabled={!available||stale} checked={confirm} onChange={event=>setConfirm(event.target.checked)} label={<><span>{consent}</span></>} />)}
      </fieldset>{(draft.personId||draft.pending)&&(!exitOnly||draft.action==='withdraw'||draft.pending)&&<div className="form-actions"><Button type="submit" loading={busy} disabled={!!readError||(!draft.pending&&((!confirm&&!directEdit&&!selfExit)||!available||stale))}>{draft.pending?'重試報名':!stayOnComplete?'提交報名操作':draft.action==='edit'?'保存報名資料':draft.action==='withdraw'&&selected?.needsWithdrawalRequest?'送出退出申請':draft.action==='confirm'?'確認參加並排隊':selfExit&&selected.status==='waiting'?'確認離開候補':'確認'+labels[draft.action]}</Button></div>}</form>}
      {!draft.pending&&(!inActivity||stale||(message&&!completionMessage))&&<Button variant="secondary" disabled={locked} onClick={()=>void rebase()}>核對最新資料，保留輸入</Button>}
      <DraftFeedback placement={onDone?'inline':'floating'} form={{...record,message:message||record.message}}/>
    </Surface></>;
}
