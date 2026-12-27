import {useState} from 'react';
import {CalendarDays,ChevronDown,MinusCircle,Plus,MapPin,Clock3,Ticket} from 'lucide-react';
import {BetaButton,BetaInput,BetaSegments,BetaTextarea} from './beta-ui';
import {BetaCheckbox,BetaCount,BetaSelect,BetaSwitch} from './beta-fields';
import {BetaDateField} from './beta-date-field';
import {activityCategories,activityCategoryLabel} from './activity-categories';
import {moveDay} from './beta-datetime';
import {wallDate,isEarlyTime} from './activity-schedule';
import {clockText,dayText,interval,labels,modes,newSlot,preview,zone,type Plan,type Draft,type Mode,type Slot,type Command} from './beta-planning';
import {errorText,uiText} from './language';

export function ModePicker({value,change}:{value:Mode;change:(m:Mode)=>void}){
 return <div className="plan-modes"><BetaSegments label="參與方式" options={modes.map(m=>labels[m])} index={modes.indexOf(value)} onSelect={i=>change(modes[i]!)}/></div>;
}
function SlotEditor({value,index,change,remove,disabled}:{value:Slot;index:number;change:(s:Slot)=>void;remove?:()=>void;disabled:boolean}){
 const [expanded,expand]=useState(!remove);
 const slot=interval(value),label=remove?uiText('時段 ')+(index+1):uiText('活動時間');
 return <div className="plan-slot">
  <div className="row">
   <BetaButton variant="plain" className="plan-row" aria-expanded={expanded} disabled={disabled} onClick={()=>expand(!expanded)}>
    <span className="tile">{remove?index+1:<CalendarDays className="icon"/>}</span>
    <span><b>{dayText(slot.start)}</b><small>{clockText(slot)}</small></span><ChevronDown className="icon"/>
   </BetaButton>
   {remove&&<BetaButton variant="icon" aria-label={uiText('移除')+label} disabled={disabled} onClick={remove}><MinusCircle className="icon"/></BetaButton>}
  </div>
  {expanded&&<div className="plan-dates">
   <BetaDateField label={label+uiText('日期')} value={value.day} kind="date" zone={zone} disabled={disabled} onChange={day=>change({...value,day})}/>
   <BetaDateField label={label+uiText('開始時間')} value={value.start} kind="time" sessionDate={value.day} dayOffset={value.offset} zone={zone} disabled={disabled}
    onChange={(start,offset)=>change({...value,start,offset:isEarlyTime(start)?offset??'0':'0'})}/>
   <BetaDateField label={label+uiText('結束時間')} value={value.end} kind="time" zone={zone} disabled={disabled} onChange={end=>change({...value,end})}/>
  </div>}
 </div>;
}

type Props={plan?:Plan;draft:Draft;edit:(patch:Partial<Draft>)=>void;cancel:()=>void;submit:(command:Command)=>void;locked:boolean};
export function PlanEditor({plan,draft:d,edit,cancel,submit,locked}:Props){
 const [review,setReview]=useState<Command>(),[error,setError]=useState('');
 const formal=d.mode==='formal',poll=d.mode==='poll';
 const patch=(values:Partial<Draft>)=>{setError('');edit(values)};
 const stale=!!plan&&d.revision!==plan.revision;
 const revisionWarning=stale&&<div className="plan-alert" role="alert">調查已有更新。請確認最新回覆人數（{plan.count} 人）。
  <BetaButton variant="quiet" disabled={locked} onClick={()=>{setReview(undefined);patch({revision:plan.revision})}}>以最新結果重新預覽</BetaButton></div>;
 function check(){
  try{
   const value=preview(d,plan);
   if(typeof value==='string')setError(value);
   else {setReview(value);window.scrollTo(0,0)}
  }catch(e){setError(e instanceof Error?errorText(e):uiText('請核對活動時間。'))}
 }
 if(review){
  const list=(formal?[d.time]:poll?d.slots:[]).map(interval);
  const outside=plan?.round.mode==='poll'&&formal&&!plan.round.slots.some(o=>o.start===list[0]?.start&&o.end===list[0]?.end);
  return <div className="plan-editor">
   <h1>發布前確認</h1>
   <section className="sheet plan-fields">
    <small>{activityCategoryLabel(d.category)} · {plan&&labels[plan.round.mode]+' → '}{labels[d.mode]}</small>
    <h2>{d.title}</h2>
    {list.map(o=><div key={o.start+o.end} className="flex"><CalendarDays className="icon"/><span>{dayText(o.start)} · {clockText(o)}</span></div>)}
    {d.mode==='interest'&&<div className="flex"><CalendarDays className="icon"/>{d.range||uiText('日期待定')}</div>}
    {outside&&<p>正式時間與原候選時段不同。</p>}
    <div className="flex"><MapPin className="icon"/>{d.location||uiText('地點待定')}</div>
    <div className="flex"><Clock3 className="icon"/>{d.deadline?d.deadline.replace('T',' ')+uiText(' 截止'):formal?uiText('活動開始時截止報名'):uiText('由發起人手動截止')}</div>
    {formal?<><div className="flex"><Ticket className="icon"/>{Number(d.cap)?d.cap+uiText(' 個正式名額 · 滿額後候補'):uiText('不限人數')}{+d.minimum>0&&' · '+d.minimum+uiText(' 人成團')}</div>
     <p>{d.fee||uiText('未設定費用規則')}</p></>:<p>{d.privateNames?'名單僅發起人可見':'本群成員可以查看回覆名單'}</p>}
    {d.description&&<p className="plan-copy">{d.description}</p>}
   </section>
   {plan&&<section className="sheet plan-fields">
    <h2>沿用原活動連結</h2>
    <p>原調查會保留在歷次結果。{formal?'正式名單從 0 人開始，發起人與回覆者都需自行報名。':'先前意向不會自動計入時段票數。'}</p>
    {plan.recipients>0?<BetaCheckbox label={uiText('站內通知先前回覆的 ')+plan.recipients+uiText(' 人（已去重）')} value={d.notify} disabled={locked} onChange={notify=>patch({notify})}/>:<small>目前沒有需要通知的回覆者。</small>}
   </section>}
   {revisionWarning}
   <div className="plan-actions"><BetaButton variant="quiet" disabled={locked} onClick={()=>setReview(undefined)}>返回修改</BetaButton>
    <BetaButton disabled={locked||stale} onClick={()=>submit('notify' in review?{...review,notify:d.notify}:review)}>
     {plan&&!plan.closed?'結束原調查並發布':'確認發布'}{labels[d.mode]}</BetaButton></div>
  </div>;
 }
 return <div className="plan-editor">
  <div className="row"><h1>{plan?'準備下一階段':'發起活動'}</h1>{plan&&<small>{labels[d.mode]}</small>}</div>
  <section className="sheet plan-fields">
   <label>活動名稱<BetaInput value={d.title} disabled={locked} maxLength={60} placeholder="輸入活動名稱" onChange={e=>patch({title:e.target.value})}/></label>
   <div>活動類型<BetaSelect label="活動類型" options={activityCategories} value={d.category} disabled={locked} onChange={category=>patch({category})}/></div>
   {formal?<div>活動時間<SlotEditor disabled={locked} index={0} value={d.time} change={time=>patch({time})}/></div>:poll?<div>
    候選時段 · 可複選
    {d.slots.map((s,i)=><SlotEditor key={i} disabled={locked} index={i} value={s} change={v=>patch({slots:d.slots.map((x,j)=>j===i?v:x)})} remove={()=>patch({slots:d.slots.filter((_,j)=>i!==j)})}/>)}
    {d.slots.length<8&&<BetaButton variant="quiet" disabled={locked} onClick={()=>{
     const last=d.slots.at(-1);patch({slots:[...d.slots,last?{...last,day:moveDay(last.day,1)}:newSlot()]});
    }}><Plus className="icon"/>新增時段</BetaButton>}
   </div>:<label>預計時間（選填）<BetaInput disabled={locked} value={d.range} placeholder="例如下月中旬" maxLength={80} onChange={e=>patch({range:e.target.value})}/></label>}
   <label>{formal?'地點':'地點（選填）'}<BetaInput disabled={locked} value={d.location} maxLength={120} placeholder="地點待定" onChange={e=>patch({location:e.target.value})}/></label>
   {formal&&<>
    <div className="row">正式名額<BetaCount label="正式名額" max={500} value={d.cap} disabled={locked} onChange={cap=>patch({cap})}/></div>
    <div className="row">最低成團人數<BetaCount label="最低成團人數" max={500} value={d.minimum} disabled={locked} onChange={minimum=>patch({minimum})}/></div>
    <label>費用規則<BetaTextarea disabled={locked} value={d.fee} rows={2} maxLength={1000} placeholder="例如按實際費用均分" onChange={e=>patch({fee:e.target.value})}/></label>
   </>}
   <div><div className="row">{formal?'自訂報名截止':'設定回覆截止'}<BetaSwitch label="設定截止時間" value={!!d.deadline} disabled={locked} onChange={on=>patch({deadline:on?moveDay(wallDate(Date.now()).slice(0,10),1)+'T23:59':''})}/></div>
    {d.deadline?<BetaDateField label="截止時間" value={d.deadline} kind="datetime" zone={zone} disabled={locked} onChange={deadline=>patch({deadline})}/>:<small>{formal?'活動開始時截止報名':'由發起人手動截止'}</small>}</div>
   {!formal&&<BetaCheckbox label="僅發起人可查看回覆者名單" disabled={locked} value={d.privateNames} onChange={privateNames=>patch({privateNames})}/>}
   <label>活動說明（選填）<BetaTextarea value={d.description} rows={3} disabled={locked} maxLength={3000} onChange={e=>patch({description:e.target.value})}/></label>
  </section>
  {error&&<div className="plan-alert" role="alert">{error}</div>}{revisionWarning}
  <div className="plan-actions"><BetaButton variant="quiet" disabled={locked} onClick={cancel}>取消</BetaButton><BetaButton disabled={locked||stale} onClick={check}>預覽{labels[d.mode]}</BetaButton></div>
 </div>;
}
