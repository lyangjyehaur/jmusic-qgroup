import {useComposeFields,useComposeTransfer,type ComposeSwitch} from './beta-compose-transfer';
import {betaPersonalReturn} from './beta-personal-navigation';
import {useEffect,useRef,useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {Heart,ArrowRight,CalendarClock,Ticket,ChevronRight} from 'lucide-react';
import type {Viewer} from '@qgroup/contracts';
import {BetaBack} from './beta-shell';
import {BetaButton} from './beta-ui';
import {BetaDialog} from './beta-dialog';
import {betaActivities,betaLoginLink} from './beta-navigation';
import {Link,useLocation,useNavigate,useSearchParams} from './router';
import {authHttp} from './auth-session';
import {ApiError} from './api';
import {Failure,LoadingNotice} from './shared';
import {useDurableRecord} from './durable-record';
import {DraftFeedback} from './draft-feedback';
import {errorText,uiText} from './language';
import {invalidateActivityLists} from './activity-list-cache';
import {ModePicker,ResumeActivity} from './beta-compose-fields';
import {PlanEditor} from './beta-plan-editor';
import {PlanSummary,Results,PlanHistory} from './beta-plan-results';
import {count,clockText,optionDay,datePoll,editorSchema,initial,planKey,usePlan,usePlans,type Draft,type Mode,type Command,type Plan} from './beta-planning';
import './beta-plans.css';

export function PlanningCreate({viewer,children}:{viewer:Viewer;children:(bridge?:ComposeSwitch)=>React.ReactNode}){
 const [params]=useSearchParams(),navigate=useNavigate(),location=useLocation(),ready=usePlans(viewer);
 const session=useRef<ComposeSwitch['session']['current']>({});
 const selected=params.get('plan');
 const survey=selected==='survey'||selected==='interest'||selected==='poll';
 if(!viewer.authenticated||params.has('copyFrom'))return children();
 if(!ready.data?.pages[0]?.enabled){
  if(survey)return ready.isPending?<LoadingNotice>正在讀取活動…</LoadingNotice>:
   ready.error?<Failure error={ready.error} retry={()=>void ready.refetch()}/>:<p>目前尚未開放意向調查。</p>;
  return children();
 }
 function switchMode(mode:'formal'|'survey'){
  const next=new URLSearchParams(params);
  if(mode==='formal')next.delete('plan');else next.set('plan','survey');
  void navigate({search:next.toString()},{replace:true,state:location.state});
 }
 const bridge={session,go:switchMode};
 return survey?<Workspace key={viewer.scope} viewer={viewer} mode={selected==='poll'?'poll':'interest'} bridge={bridge}/>:children(bridge);
}

export function PlanningDetail({viewer,id,formal}:{viewer:Viewer;id:string;formal:(history?:React.ReactNode)=>React.ReactNode}){
 const query=usePlan(viewer,id),from=betaPersonalReturn(useLocation().state?.betaFrom,betaActivities);
 const back=<BetaBack to={from} label={null}>{from.startsWith('/beta/inbox')?'收件匣':from==='/beta/me'?'我的':'活動列表'}</BetaBack>;
 if(!viewer.authenticated)return <>{back}<Link className="btn" to={betaLoginLink(betaActivities+'/'+id)}>登入查看活動</Link></>;
 if(query.isPending)return <LoadingNotice>正在讀取活動…</LoadingNotice>;
 if(!query.data)return <>{back}<Failure error={query.error} retry={()=>void query.refetch()}/></>;
 const p=query.data.plans[0];
 if(!p)return formal();
 if(p.published)return formal(<PlanHistory plan={p}/>);
 return <>{back}
  <Workspace key={viewer.scope+id+p.round.mode} viewer={viewer} plan={p} mode={p.round.mode}/></>;
}

function Workspace({viewer,plan:p,mode,bridge}:{viewer:Viewer;plan?:Plan;mode:Mode;bridge?:ComposeSwitch}){
 const client=useQueryClient(),navigate=useNavigate();
 const [replying,setReplying]=useState(false);
 const [next,setNext]=useState(false),[editing,setEditing]=useState(!p),[cancel,setCancel]=useState(false);
 const [confirm,setConfirm]=useState<'close'|'withdraw'>(),[destination,setDestination]=useState('');
 const [local,setLocal]=useState<{choices:number[]|null;ballot:number;slotCount:number}>();
 const transfer=useComposeTransfer('survey',bridge);
 const form=useDurableRecord<Draft>({blocking:transfer.blocks,key:'qgroup:rebuild:activity-planning:v1:'+viewer.scope+':'+(p?.id??'new'),
  scope:viewer.scope,seed:()=>initial(mode,p),parse:raw=>{
   const loaded=editorSchema.parse(JSON.parse(raw)),cmd=loaded.pending?.command;
   if(cmd&&(cmd.action==='create'?!!p:cmd.id!==p?.id))throw Error('Unexpected planning target');
   return loaded.dirty||cmd?loaded:initial(mode,p);
  },
  dirty:d=>d.dirty,pending:d=>!!d.pending});
 const d=form.value,locked=form.locked;
 useEffect(()=>{if(destination&&!form.dirty&&!form.busy)void navigate(destination,{replace:true,state:{betaFrom:betaActivities}})},[destination,form.dirty,form.busy,navigate]);
 async function send(command:Command){
  if(!form.begin())return;
  const pending=d.pending??{key:crypto.randomUUID(),command},saved={...d,pending};
  try{
   if(!await form.persist(saved)||!form.active.current)return;
   form.replace(saved);
   const res=await authHttp(viewer).requestContract('POST /api/v2/activity-plans',{body:pending.command,requestId:pending.key,requestScope:viewer.scope});
   if(!form.active.current)return;
   const clean=initial(mode,p);
   if(!await form.persist(clean))return;
   form.replace(clean);setEditing(false);setNext(false);setConfirm(undefined);setLocal(undefined);
   const action=command.action;
   form.setMessage(action==='respond'?(command.choices===null?uiText('已撤回回覆'):command.mode==='interest'||command.choices==='interested'?uiText('已記錄興趣，尚未正式報名。'):uiText('已保存時間回覆，尚未正式報名。')):
    action==='close'?uiText('調查已結束'):(action==='append'?uiText('已新增候選'):uiText('已發布'))+(res.notified?' · '+uiText('已通知 ')+res.notified+uiText(' 人'):''),'success');
   if(action==='publish')invalidateActivityLists(client,viewer.scope);
   void client.invalidateQueries({queryKey:['private',viewer.scope,'inbox-todos']});
   await client.invalidateQueries({queryKey:planKey(viewer)});
   if(!p)setDestination(betaActivities+'/'+res.id);
  }catch(e){
   if(!form.active.current)return;
   if(e instanceof ApiError&&e.status<500&&e.status!==429){
    const unlocked={...d,pending:undefined};
    if(await form.persist(unlocked))form.replace(unlocked);
    form.setMessage(errorText(e),'error');
    if(e.status===409){setLocal(undefined);setConfirm(undefined);void client.invalidateQueries({queryKey:planKey(viewer)})}
   }else form.setMessage(uiText('尚未確認結果，請重試原操作。'),'error');
  }finally{if(form.active.current)form.setBusy(false)}
 }
 function start(m:Mode,index?:number){
  form.change(initial(m,p,index));setNext(false);setEditing(true);window.scrollTo(0,0);
 }
 function leave(){
  if(!p){void navigate(betaActivities);return}
  if(form.dirty)setCancel(true);else setEditing(false);
 }
 function edit(patch:Partial<Draft>){form.change({...d,...patch,dirty:true})}
 const switchForm=useComposeFields(transfer,form,d,edit);
 const picker=bridge&&<ModePicker survey change={switchForm}/>;
 const feedback=<DraftFeedback form={{...form,needsRestore:false}} placement="inline"/>;
 if(form.loading)return <LoadingNotice>正在讀取本機草稿…</LoadingNotice>;
 if(form.needsRestore)return <>{picker}<ResumeActivity title={d.title} category={d.category} location={d.location}
  when={d.mode==='formal'?d.time.day+' '+d.time.start:d.mode==='poll'&&d.slots.length?d.slots.length+(d.dateOnly?uiText(' 個候選日期'):uiText(' 個候選時段')):d.range||uiText('日期待定')}>
  <div className="resume-actions">
   <BetaButton disabled={form.busy} onClick={()=>{form.restore();setEditing(true)}}>繼續編輯</BetaButton>
   <BetaButton variant="quiet" disabled={!form.canDiscard} onClick={()=>setCancel(true)}>捨棄草稿</BetaButton>
  </div>{feedback}{cancel&&discardDialog()}</ResumeActivity></>;
 function discardDialog(){
  return <BetaDialog title="捨棄未發布的設定？" closeLabel="關閉捨棄確認" locked={form.busy} onClose={()=>setCancel(false)}
   footer={<><BetaButton onClick={()=>setCancel(false)}>繼續編輯</BetaButton><BetaButton variant="secondary" onClick={async()=>{
    if(await form.discard()){setCancel(false);setEditing(!p)}
   }}>確認捨棄</BetaButton></>}><p>原活動和已提交的回覆不受影響。</p></BetaDialog>;
 }
 if(d.pending&&!form.busy)return <div className="sheet resume-event">{feedback}
  <p role="status">上次提交結果尚未確認。重試會沿用原操作編號。</p>
  <BetaButton onClick={()=>void send(d.pending!.command)}>重試原操作</BetaButton></div>;
 if(editing||!p)return <>
  {picker}
  {feedback}<PlanEditor key={d.mode==='formal'?'formal':'survey'} plan={p} draft={d} edit={edit} locked={locked} submit={send} cancel={leave}/>
  {cancel&&discardDialog()}</>;
 const poll=p.round.mode==='poll',dates=datePoll(p.round),choice=local?local.choices:p.mine,answered=p.mine!==null;
 const slotCount=p.round.mode==='poll'?p.round.slots.length:undefined;
 const reviewing=p.newFrom!==undefined;
 const dirty=JSON.stringify(choice)!==JSON.stringify(p.mine);
 function select(i:number){
  const current=Array.isArray(choice)?choice:[];
  const changed=i<0?[]:current.includes(i)?current.filter(j=>j!==i):[...current,i].sort();
  setLocal({choices:i>=0&&!changed.length||i<0&&choice?.length===0?null:changed,slotCount:local?.slotCount??slotCount!,ballot:local?.ballot??p!.ballot});
 }
 const respond=(choices:Plan['mine'])=>send({action:'respond',id:p.id,mode:p.round.mode,slotCount:local?.slotCount??slotCount,ballot:local?.ballot??p.ballot,choices});
 const interestOnly=p.mine==='interested';
 const picked=Array.isArray(choice);
 const manager=p.organizer,canReply=!p.closed&&(!manager||replying);
 return <>{feedback}<div className="beta-detail plan-detail"><div className="beta-info-column"><PlanSummary plan={p}/></div>
  <aside className="side"><section className="sheet plan-panel">
   {manager&&<div className="plan-admin">
    <div className="row"><h2>{p.closed?'調查已結束':count(p)}</h2>
     {!p.closed&&<BetaButton variant="quiet" aria-pressed={replying} onClick={()=>setReplying(!replying)}>{replying?'查看統計':answered?'修改我的回覆':'我也要回覆'}</BetaButton>}</div>
    <BetaButton disabled={locked} onClick={()=>poll?setNext(true):start('formal')}>{poll?dates?'選定日期並補時間':'選定時間並開放報名':'開放正式報名'}<ArrowRight className="icon"/></BetaButton>
    <div className="row">
     {(p.round.mode==='interest'||(!p.closed&&p.round.slots.length<8))&&<BetaButton variant="quiet" disabled={locked} onClick={()=>start('poll')}><CalendarClock className="icon"/>{poll&&!dates?'補充候選時段':'補充候選日期'}</BetaButton>}
    {!p.closed&&<BetaButton variant="quiet" disabled={locked} onClick={()=>setConfirm('close')}>結束調查</BetaButton>}
    </div>
   </div>}
   {!manager&&p.closed&&<h2>調查已結束</h2>}
   {poll&&<><div className="row"><h2>{canReply?dates?'選擇方便的日期':'選擇方便的時間':dates?'各日期統計':'各時段統計'}</h2>{canReply&&<small>{reviewing?'有新增選項':interestOnly?'已表達興趣':answered?'已回覆 · 可修改':'可複選'}</small>}</div>
    <small>{(!manager||p.closed)&&count(p)+' · '}{dates&&'時間待定 · '}{p.round.privateNames?'名單僅發起人可見':'本群成員可查看名單'}</small></>}
   {!poll&&canReply&&<><h2>{answered?'已表達興趣':'想參加這場活動嗎？'}</h2><p>僅統計意向，不預留名額。{p.round.privateNames?'名單僅發起人可見。':'本群成員可查看名單。'}</p></>}
   <Results result={p} summaryShown={poll||manager&&!p.closed} picker={poll&&canReply?{choice,select,locked}:undefined}>
    {canReply&&<div className="plan-submit">{poll?
     <>{picked?<BetaButton disabled={locked||!dirty&&!reviewing} onClick={()=>void respond(choice)}>
      {answered&&!interestOnly?(dirty?'更新選擇':reviewing?'確認原選擇':'已保存'):'保存選擇'}{choice.length?' · '+choice.length+(dates?uiText(' 個日期'):uiText(' 個時段')):''}</BetaButton>:
      interestOnly?<small>選好後可直接補上方便的日期或時段。</small>:
      <BetaButton variant="secondary" disabled={locked} onClick={()=>void respond('interested')}><Heart className="icon"/>我有興趣，稍後再選</BetaButton>}
      <div className="row"><small>{picked&&choice.length?'選擇即表示有興趣，不佔名額。':'回覆不會佔用名額。'}</small>{answered&&<BetaButton variant="quiet" disabled={locked} onClick={()=>setConfirm('withdraw')}>撤回回覆</BetaButton>}</div></>:
     answered?<BetaButton variant="secondary" disabled={locked} onClick={()=>setConfirm('withdraw')}>收回意向</BetaButton>:
     <BetaButton disabled={locked} onClick={()=>void respond([0])}><Heart className="icon"/>我有興趣</BetaButton>}</div>}
   </Results>
  </section></aside></div>
  {confirm&&<BetaDialog title={confirm==='close'?'結束調查？':poll?'撤回時間回覆？':'收回意向？'} closeLabel="取消操作" onClose={()=>setConfirm(undefined)}
   footer={<><BetaButton variant="quiet" onClick={()=>setConfirm(undefined)}>取消</BetaButton>
    <BetaButton disabled={locked} onClick={()=>void (confirm==='close'?send({action:'close',id:p.id,revision:p.revision}):respond(null))}>{confirm==='close'?'確認結束':'確認撤回'}</BetaButton></>}>
   <p>{confirm==='close'?'停止接受新回覆，保留結果，之後仍可安排下一階段。':'將從本輪統計中移除，不再依這份回覆發送通知。'}</p></BetaDialog>}
  {next&&p.round.mode==='poll'&&<BetaDialog title={dates?'選定日期':'選定一個時段'} closeLabel="返回調查" onClose={()=>setNext(false)}>
   <div className="plan-next">
    {p.round.slots.map((o,i)=><BetaButton variant="plain" className="plan-row" key={i} onClick={()=>start('formal',i)}>
     <CalendarClock className="icon"/><span>{optionDay(o)}<small>{!('day' in o)&&clockText(o)+' · '}{p.totals[i]} 人方便</small></span><ChevronRight className="icon"/></BetaButton>)}
    <BetaButton variant="plain" className="plan-row" onClick={()=>start('formal')}><Ticket className="icon"/><span>{dates?'使用其他日期':'使用其他時間'}</span><ChevronRight className="icon"/></BetaButton>
    <p>確認發布後才會切換階段，原連結和結果都會保留。</p>
   </div></BetaDialog>}
 </>;
}
