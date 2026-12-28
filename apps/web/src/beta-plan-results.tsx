import {useState} from 'react';
import {Heart,CalendarClock,ChevronRight,Check,LockKeyhole,CalendarDays,MapPin} from 'lucide-react';
import {Avatar} from './beta-avatar';
import {BetaButton} from './beta-ui';
import {BetaDialog} from './beta-dialog';
import {activityCategoryLabel} from './activity-categories';
import {betaActivities} from './beta-navigation';
import {Link,useLocation} from './router';
import {uiText} from './language';
import {clockText,count,cutoff,labels,datePoll,optionDay,optionLabel,type Plan,type Result} from './beta-planning';

export function RoundMark({round:r}:Pick<Plan,'round'>){
 return <span className={'plan-mark '+r.mode}>{r.mode==='poll'?<CalendarClock className="icon"/>:<Heart className="icon"/>}{labels[r.mode]}</span>;
}
function Faces({people}:Pick<Result,'people'>){
 return people.length?<span className="faces">{people.slice(0,4).map((u,i)=><Avatar key={i} size={23} name={u.name} url={u.avatar}/>)}</span>:null;
}
const summary=(r:Plan['round'])=>r.mode==='interest'?r.range||uiText('日期待定'):r.slots.length+(datePoll(r)?uiText(' 個候選日期'):uiText(' 個候選時段'));
export function PlanCards({plans,more,loading,load}:{plans:Plan[];more:boolean;loading:boolean;load:()=>void}){
 const location=useLocation();
 if(!plans.length)return null;
 return <section className="slot"><div className="day"><b>{plans.every(p=>p.closed)?'調查結束':'籌備中'}</b><small>{plans.length}{more?'+':''} 場</small></div>
  <div className="stack">{plans.map(({round:r,...p},i)=>
   <Link key={p.id} to={betaActivities+'/'+p.id} state={{betaFrom:betaActivities+location.search}} viewTransition={!matchMedia('(prefers-reduced-motion: reduce)').matches}
     className={'card plan-card'+(i<5?' snap':'')} style={{animationDelay:Math.min(i,4)*26+'ms'}}>
    <div className="row card-head"><div className="time">{activityCategoryLabel(r.category)} · <RoundMark round={r}/></div>
     {p.closed?<span className="badge">已結束</span>:p.mine?<span className="badge yes"><Check className="icon"/>{r.mode==='interest'||p.mine==='interested'?'有興趣':'已回覆'}</span>:null}</div>
    <h2>{r.title}</h2>
    <div className="meta host"><Avatar size={18} url={p.owner.avatar} name={p.owner.name}/><span>{p.owner.name} 發起</span></div>
    <div className="meta"><CalendarDays className="icon"/><span>{summary(r)}{r.mode==='poll'?' · '+cutoff(r.deadline):r.location?' · '+r.location:''}</span></div>
    <div className="row bottom"><span className="flex"><Faces people={p.people}/><span className="count">{count({...p,round:r})}</span></span>
     <span className="action">{p.organizer?'管理活動':p.closed?'查看詳情':p.newFrom!==undefined?'確認新增選項':p.mine==='interested'?datePoll(r)?'補選日期':'補選時間':p.mine?'查看詳情':r.mode==='poll'?datePoll(r)?'選擇日期':'選擇時間':'我有興趣'}<ChevronRight className="icon"/></span></div>
   </Link>)}
   {more&&<BetaButton variant="quiet" disabled={loading} onClick={load}>更多調查</BetaButton>}
  </div>
 </section>;
}
export function PlanSummary({plan:p}:{plan:Plan}){
 const r=p.round;
 return <section className="sheet info">
  <div className="flex plan-kicker">{activityCategoryLabel(r.category)} · <RoundMark round={r}/></div>
  <h1>{r.title}</h1>
  <div className="detailrow"><span className="tile"><CalendarDays className="icon"/></span><div><b>{summary(r)}</b><small>{cutoff(r.deadline)}</small></div></div>
  <div className="detailrow"><span className="tile"><MapPin className="icon"/></span><b>{r.location||uiText('地點待定')}</b></div>
  <div className="detailrow"><Avatar size={36} name={p.owner.name} url={p.owner.avatar}/><div><b>{p.owner.name}</b><small>發起者</small></div></div>
  {r.description&&<><div className="divider"/><p className="plan-copy">{r.description}</p></>}
  {p.history.length>0&&<PlanHistory plan={p}/>}
 </section>;
}
type Picker={choice:Plan['mine'];select:(i:number)=>void;locked:boolean};
export function Results({result:r,picker,children,summaryShown=false}:{result:Result;picker?:Picker;children?:React.ReactNode;summaryShown?:boolean}){
 const [names,setNames]=useState<number>();
 const dates=datePoll(r.round),max=Math.max(0,...r.totals),slots=r.round.mode==='poll'?r.round.slots:[];
 const selected=picker?picker.choice:r.mine;
 const canSee=r.people.length>0;
 function number(index:number,n:number){
  const text=n+(index===-4?uiText(' 人待確認新增選項'):index===-3?uiText(' 人待選時間'):index<0?uiText(' 人都不方便'):uiText(' 人'));
  return canSee&&n&&(index!==-3||r.people.some(p=>p.choices==='interested'))?<BetaButton variant="quiet" className="plan-number" aria-label={(index<0?'':(dates?uiText('日期 '):uiText('時段 '))+(index+1)+' · ')+text} onClick={()=>setNames(index)}>{text}<ChevronRight className="icon"/></BetaButton>:<small>{text}</small>;
 }
 const shown=names===undefined||names===-2?null:slots[names];
 const people=r.people.filter(p=>names===-2||(names===-4?p.pendingReview:p.choices==='interested'?names===-3:names===-1?!p.pendingReview&&!p.choices.length:names!==undefined&&p.choices.includes(names)));
 return <>
  {slots.map((o,i)=>{
   const marked=Array.isArray(selected)&&selected.includes(i),n=r.totals[i]!;
   const content=<><span><b>{optionDay(o)}{r.newFrom!==undefined&&i>=r.newFrom&&' · 新增'}</b>{!('day' in o)&&<small>{clockText(o)}</small>}</span>
    {(picker||marked)&&<span className="plan-check">{marked&&<Check className="icon"/>}</span>}</>;
   return <div key={i} className="plan-option" data-picked={marked||undefined}>
    {picker?<BetaButton variant="plain" className="plan-row" disabled={picker.locked} aria-pressed={marked} onClick={()=>picker.select(i)}>{content}</BetaButton>:<div className="plan-row">{content}</div>}
    <div className="plan-bar"><span><i style={{width:(n*100/Math.max(r.count,1))+'%'}}/></span>
     {max>0&&max===n&&<b>最多人</b>}{number(i,n)}</div>
   </div>;
  })}
  {picker&&<BetaButton variant="plain" className="plan-option plan-row" disabled={picker.locked} aria-pressed={selected?.length===0} data-picked={selected?.length===0||undefined} onClick={()=>picker.select(-1)}>
   都不方便<span className="plan-check">{selected?.length===0&&<Check className="icon"/>}</span>
  </BetaButton>}
  {(r.undecided>0||r.unavailable>0||!!r.pendingReview)&&<div className="flex survey-counts">{r.undecided>0&&number(-3,r.undecided)}{r.unavailable>0&&number(-1,r.unavailable)}{!!r.pendingReview&&number(-4,r.pendingReview)}</div>}
  {children}
  {canSee?<BetaButton variant="plain" className="plan-row plan-roster" onClick={()=>setNames(-2)}><span className="flex"><Faces people={r.people}/>{summaryShown?'回覆名單':count(r)}</span><ChevronRight className="icon"/></BetaButton>:
   summaryShown?null:<div className="flex plan-roster">{r.round.privateNames&&<LockKeyhole className="icon"/>}{count(r)}</div>}
  {names!==undefined&&<BetaDialog title={shown?optionLabel(shown):names===-4?'待確認新增選項':names===-1?'都不方便':names===-3?'待選時間':'回覆名單'} closeLabel="關閉名單" onClose={()=>setNames(undefined)}>
   {people.map((person,i)=><div key={i} className="flex plan-person"><Avatar size={32} name={person.name} url={person.avatar}/>{person.name}{names===-2&&slots.length>0&&<small>{person.pendingReview?'待確認新增選項':person.choices==='interested'?'待選時間':person.choices.length?person.choices.length+uiText(' 項方便'):'都不方便'}</small>}</div>)}
  </BetaDialog>}
 </>;
}
export function PlanHistory({plan:p}:{plan:Plan}){
 const [show,toggle]=useState(false);
 const history=p.published?[...p.history,p]:p.history;
 return <><BetaButton variant="quiet" className="plan-history" onClick={()=>toggle(true)}>歷次結果 · {history.length}<ChevronRight className="icon"/></BetaButton>
  {show&&<BetaDialog title="歷次結果" closeLabel="關閉歷次結果" onClose={()=>toggle(false)}>
   {history.map(r=><section className="plan-archive" key={r.round.mode}><b>{r.round.mode==='interest'?'選日期前的意向':datePoll(r.round)?'候選日期':'候選時段'}</b><Results result={r}/></section>)}
  </BetaDialog>}
 </>;
}
