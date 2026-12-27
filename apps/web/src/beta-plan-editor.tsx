import {useState} from 'react';
import {CalendarDays,ChevronDown,MinusCircle,Plus,MapPin,Clock3,Ticket,X} from 'lucide-react';
import {BetaButton,BetaInput,BetaSegments,BetaTextarea} from './beta-ui';
import {BetaCheckbox,BetaSwitch} from './beta-fields';
import {BetaCalendarGrid,BetaDateField} from './beta-date-field';
import {ComposeFields,ComposeSettings,CapacityFields} from './beta-compose-fields';
import {activityCategoryLabel} from './activity-categories';
import {moveDay} from './beta-datetime';
import {wallDate,isEarlyTime,calendarLabel} from './activity-schedule';
import {clockText,dayText,interval,toggleDate,labels,optionLabel,preview,zone,type Plan,type Draft,type Mode,type Slot,type Command} from './beta-planning';
import {errorText,uiText} from './language';

export function ModePicker({value,change}:{value:Mode;change:(m:Mode)=>void}){
 return <div className="plan-modes"><BetaSegments label="參與方式" options={[labels.formal,labels.interest]} index={value==='formal'?0:1} onSelect={i=>change(i?'interest':'formal')}/></div>;
}
function SlotEditor({value,index,change,remove,disabled}:{value:Slot;index:number;change:(s:Slot)=>void;remove:()=>void;disabled:boolean}){
 const [expanded,expand]=useState(false);
 const slot=interval(value),label=uiText('時段 ')+(index+1);
 return <div className="plan-slot">
  <div className="row">
   <BetaButton variant="plain" className="plan-row" aria-expanded={expanded} disabled={disabled} onClick={()=>expand(!expanded)}>
    <span className="tile">{index+1}</span>
    <span><b>{dayText(slot.start)}</b><small>{clockText(slot)}</small></span><ChevronDown className="icon"/>
   </BetaButton>
   <BetaButton variant="icon" aria-label={uiText('移除')+label} disabled={disabled} onClick={remove}><MinusCircle className="icon"/></BetaButton>
  </div>
  {expanded&&<div className="plan-dates">
   <BetaDateField label={label+uiText('日期')} value={value.day} kind="date" zone={zone} disabled={disabled} onChange={day=>change({...value,day})}/>
   <BetaDateField label={label+uiText('開始時間')} fallback="12:00" value={value.start} kind="time" sessionDate={value.day} dayOffset={value.offset} zone={zone} disabled={disabled}
    onChange={(start,offset)=>change({...value,start,offset:isEarlyTime(start)?offset??'0':'0'})}/>
   <BetaDateField label={label+uiText('結束時間')} fallback="17:00" value={value.end} kind="time" zone={zone} disabled={disabled} onChange={end=>change({...value,end})}/>
  </div>}
 </div>;
}

function PollDates({draft:d,patch,locked,plan}:{draft:Draft;plan?:Plan;patch:(values:Partial<Draft>)=>void;locked:boolean}){
 const today=wallDate(Date.now(),zone).slice(0,10);
 const min=d.dateOnly?moveDay(today,1):today;
 const [cursor,move]=useState(()=>d.slots.find(s=>s.day>=min)?.day??min);
 const [notice,warn]=useState('');
 const previous=plan?.round.mode==='poll'?plan.round.slots:[];
 const limit=8-previous.length;
 const days=new Set(d.slots.map(s=>s.day));
 const fixed=previous.map(o=>'day' in o?o.day:wallDate(o.start).slice(0,10));
 function update(slots:Slot[]){warn('');patch({slots})}
 function choose(day:string){
  if(d.slots.filter(s=>s.day===day).length>1){
   warn(uiText('當天有多個時段，請在下方分別移除。'));return;
  }
  update(toggleDate(d.slots,day));
 }
 function switchType(i:number){
  if(i===0&&days.size!==d.slots.length){warn(uiText('同一天有多個時段，請先保留一個再切換。'));return}
  if(i===0&&days.has(today)){warn(uiText('只選日期要從明天開始，請先移除今天的時段。'));return}
  if(i===0&&cursor<=today)move(moveDay(today,1));
  warn('');patch({dateOnly:i===0});
 }
 return <section className="plan-calendar" aria-label="候選日期">
  <div className="schedule-row"><span><CalendarDays className="icon"/>{previous.length?(d.dateOnly?'新增日期':'新增時段'):'候選日期'}</span><small role="status">{d.slots.length>=limit?'已達上限':!d.slots.length&&previous.length?'還可新增 '+limit+' 項':!previous.length&&d.slots.length<2?'可複選 2–8 項':d.dateOnly?'已選 '+days.size+' 天':'已選 '+d.slots.length+' 個時段'}</small></div>
  {previous.length?<div className="survey-existing"><small>已有選項</small>{previous.map(o=><small key={optionLabel(o)}>{optionLabel(o)}</small>)}</div>:
  <BetaSegments label="調查方式" options={[uiText('只選日期'),uiText('指定時段')]} index={d.dateOnly?0:1} onSelect={i=>{if(!locked)switchType(i)}}/>}
  <BetaCalendarGrid today={today} cursor={cursor} setCursor={move} selected={days} fixed={d.dateOnly?new Set(fixed):undefined} choose={choose} min={min} locked={locked} full={d.slots.length>=limit}/>
  {d.dateOnly?<><div className="plan-selected">
   {d.slots.map(({day})=><BetaButton key={day} variant="plain" disabled={locked} aria-label={uiText('移除日期 ')+day} onClick={()=>choose(day)}>
    {Number(day.slice(5,7))}/{Number(day.slice(8))}<X className="icon"/></BetaButton>)}
   </div><small>選定日期後再填寫活動時間。</small></>:<>
   {d.slots.map((s,i)=><SlotEditor key={s.day+'-'+i} disabled={locked} index={i} value={s}
    change={v=>update(d.slots.map((x,j)=>j===i?v:x))} remove={()=>update(d.slots.filter((_,j)=>i!==j))}/>)}
   {d.slots.length>0&&d.slots.length<limit&&<BetaButton variant="quiet" disabled={locked} onClick={()=>{
    const last=d.slots.at(-1)!;update([...d.slots,{...last,day:moveDay(last.day,1)}]);
   }}><Plus className="icon"/>新增時段</BetaButton>}
  </>}
  {!plan&&<BetaButton variant="quiet" className="survey-later" disabled={locked} onClick={()=>patch({mode:'interest'})}>暫不調查日期</BetaButton>}
  {notice&&<div className="plan-alert" role="alert">{notice}</div>}
 </section>;
}

type Props={plan?:Plan;draft:Draft;edit:(patch:Partial<Draft>)=>void;cancel:()=>void;submit:(command:Command)=>void;locked:boolean};
export function PlanEditor({plan,draft:d,edit,cancel,submit,locked}:Props){
 const [review,setReview]=useState<Command>(),[error,setError]=useState('');
 const formal=d.mode==='formal',poll=d.mode==='poll';
 const append=poll&&plan?.round.mode==='poll';
 const adding=!!plan&&poll;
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
  const dates=poll&&d.slots.length>0&&d.dateOnly,list=(formal?[d.time]:poll&&!dates?d.slots:[]).map(interval);
  const outside=plan?.round.mode==='poll'&&formal&&!plan.round.slots.some(o=>'day' in o?o.day===wallDate(list[0]!.start).slice(0,10):o.start===list[0]?.start&&o.end===list[0]?.end);
  return <div className="plan-editor beta-detail compose-grid">
   <section className="sheet plan-fields">
    <div className="compose-heading"><h1>發布前確認</h1></div>
    <small>{activityCategoryLabel(d.category)} · {plan&&formal&&labels[plan.round.mode]+' → '}{adding?'補充候選':labels[d.mode]}</small>
    <h2>{d.title}</h2>
    {dates&&<><div className="flex"><CalendarDays className="icon"/><b>只調查日期，時間待定</b></div>
     {d.slots.map(s=><span key={s.day}>{calendarLabel(s.day)}</span>)}</>}
    {list.map(o=><div key={o.start+o.end} className="flex"><CalendarDays className="icon"/><span>{dayText(o.start)} · {clockText(o)}</span></div>)}
    {!formal&&(!poll||!d.slots.length)&&<div className="flex"><CalendarDays className="icon"/>{d.range||uiText('日期待定')}</div>}
    {outside&&<p>正式時間與原候選時段不同。</p>}
    <div className="flex"><MapPin className="icon"/>{d.location||uiText('地點待定')}</div>
    <div className="flex"><Clock3 className="icon"/>{d.deadline?d.deadline.replace('T',' ')+uiText(' 截止'):formal?uiText('活動開始時截止報名'):uiText('由發起人手動截止')}</div>
    {formal?<><div className="flex"><Ticket className="icon"/>{Number(d.cap)?d.cap+uiText(' 個正式名額 · 滿額後候補'):uiText('不限人數')}{+d.minimum>0&&' · '+d.minimum+uiText(' 人成團')}</div>
     <p>{d.fee||uiText('未設定費用規則')}</p></>:<p>{d.privateNames?'名單僅發起人可見':'本群成員可以查看回覆名單'}</p>}
    {d.description&&<p className="plan-copy">{d.description}</p>}
   </section>
   <section className="sheet compose-signup plan-confirm">
   {plan&&<>
    <h2>沿用原活動連結</h2>
    <p>{formal?'正式名單從 0 人開始，發起人與回覆者都需自行報名。':append?'原有選項與票數會保留。':'已表達興趣的人可直接補選，不會自動計入任何一票。'}</p>
    {append?null:plan.recipients>0?<BetaCheckbox label={uiText('站內通知先前回覆的 ')+plan.recipients+uiText(' 人（已去重）')} value={d.notify} disabled={locked} onChange={notify=>patch({notify})}/>:<small>目前沒有需要通知的回覆者。</small>}
   </>}
   {revisionWarning}

    <BetaButton disabled={locked||stale} onClick={()=>submit('notify' in review?{...review,notify:d.notify}:review)}>
     {adding?'確認新增候選':(plan&&!plan.closed?uiText('結束原調查並發布'):uiText('確認發布'))+labels[d.mode]}</BetaButton>
    <BetaButton variant="quiet" disabled={locked} onClick={()=>setReview(undefined)}>返回修改</BetaButton>
   </section>
  </div>;
 }
 const heading=adding?'補充候選':formal?'開放正式報名':'發起活動';
 const schedule=poll?<PollDates draft={d} patch={patch} locked={locked} plan={plan}/>:null;
 const changeTime=(value:Partial<Slot>)=>patch({time:{...d.time,...value}});
 return <form className="compose plan-editor beta-detail compose-grid" noValidate onSubmit={e=>{
   e.preventDefault();if(!locked&&!stale)check();
 }}>
  {append?<section className="compose-main sheet">
    <div className="compose-heading"><h1>{heading}</h1></div>
    <h2>{d.title}</h2><div className="schedule-block">{schedule}</div>
   </section>:
   <ComposeFields heading={heading} locked={locked} title={d.title} category={d.category} location={d.location}
    optionalLocation={!formal} notes={d.description} notesMax={3000}
    onTitle={title=>patch({title:Array.from(title).slice(0,60).join('')})} onCategory={category=>patch({category})}
    onLocation={location=>patch({location:Array.from(location).slice(0,120).join('')})} onNotes={description=>patch({description})}>
    {formal?<><div className="schedule-row"><span><CalendarDays className="icon"/>活動日期</span>
      <BetaDateField label="活動日期" kind="date" value={d.time.day} zone={zone} disabled={locked} onChange={day=>changeTime({day})}/>
     </div>
     <div className="schedule-row"><span><Clock3 className="icon"/>開始時間</span>
      <BetaDateField label="開始時間" kind="time" value={d.time.start} placeholder="請選擇" fallback="12:00" zone={zone} disabled={locked}
       sessionDate={d.time.day} dayOffset={d.time.offset} onChange={(start,offset)=>changeTime({start,offset:isEarlyTime(start)?offset??'0':'0'})}/>
     </div>
     <div className="schedule-row"><span><Clock3 className="icon"/>結束時間</span>
      <BetaDateField label="結束時間" kind="time" value={d.time.end} placeholder="請選擇" fallback="17:00" zone={zone} disabled={locked} onChange={end=>changeTime({end})}/>
     </div>
     <div className="compose-summary" aria-live="polite">{d.time.start&&d.time.end?
      optionLabel(interval(d.time)):'請補上開始和結束時間。'}</div>
    </>:<>
     {poll?schedule:<div className="schedule-row survey-dates">
      <span><CalendarDays className="icon"/>候選日期</span>
      <BetaButton variant="plain" className="beta-control" disabled={locked} onClick={()=>patch({mode:'poll'})}>
       新增日期<Plus className="icon"/>
      </BetaButton>
     </div>}
     {(!poll||!plan&&!d.slots.length)&&<div className="schedule-row"><span><Clock3 className="icon"/>預計時間</span>
       <BetaInput aria-label="預計時間（選填）" className="beta-control" disabled={locked} value={d.range}
        placeholder="例如下月中旬" maxLength={80} onChange={e=>patch({range:e.target.value})}/>
     </div>}
     {!poll&&<p className="compose-summary">日期和時間可留空，先統計有興趣的人。</p>}
    </>}
   </ComposeFields>}
  <ComposeSettings survey={!formal}>
   {append?<p className="compose-consent">原有選項和票數會保留。</p>:<fieldset disabled={locked}>
    {formal&&<CapacityFields capacity={d.cap} minimum={d.minimum} locked={locked}
      onCapacity={cap=>patch({cap})} onMinimum={minimum=>patch({minimum})}/>}
    <div className="row count-line"><span>{formal?'自訂報名截止':'設定回覆截止'}
      {!d.deadline&&<small>{formal?'活動開始時截止報名':'由發起人手動截止'}</small>}</span>
     <BetaSwitch label="設定截止時間" value={!!d.deadline} disabled={locked} onChange={on=>patch({deadline:on?moveDay(wallDate(Date.now()).slice(0,10),1)+'T23:59':''})}/>
    </div>
    {d.deadline&&<BetaDateField label="截止時間" value={d.deadline} kind="datetime" zone={zone} disabled={locked} onChange={deadline=>patch({deadline})}/>}
    {formal?<label className="setting-field plan-fee">費用規則<BetaTextarea disabled={locked} value={d.fee} rows={2} maxLength={1000} placeholder="例如按實際費用均分" onChange={e=>patch({fee:e.target.value})}/></label>:
     <div className="row count-line"><span>回覆名單保密<small>{d.privateNames?'僅發起人可查看':'本群成員可查看'}</small></span>
      <BetaSwitch label="回覆名單保密" disabled={locked} value={d.privateNames} onChange={privateNames=>patch({privateNames})}/>
     </div>}
   </fieldset>}
   {!append&&<p className="compose-consent">{formal?'發起人和回覆者都需自行報名。':'回覆不會預留正式名額。'}</p>}
   {error&&<div className="plan-alert" role="alert">{error}</div>}{revisionWarning}
   <BetaButton type="submit" disabled={locked||stale}>預覽{adding?'新增候選':labels[d.mode]}</BetaButton>
   <BetaButton variant="quiet" disabled={locked} onClick={cancel}>取消</BetaButton>
  </ComposeSettings>
 </form>;
}
