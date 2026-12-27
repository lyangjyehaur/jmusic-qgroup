import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import { BetaButton, BetaInput, BetaSegments } from './beta-ui';
import { BetaDialog } from './beta-dialog';
import { clockValue, minuteText, monthDays, moveDay, periodOf, periods, two, validDay } from './beta-datetime';
import { isEarlyTime, wallDate } from './activity-schedule';
import { uiText } from './language';

type Props={
  kind:'date'|'time'|'datetime'; label:string; id?:string; value:string; disabled:boolean;
  zone:string; fallback?:string; placeholder?:string; clearable?:boolean; sessionDate?:string; dayOffset?:string; onChange:(next:string,offset?:string)=>void;
};

function todayIn(zone:string) {
  try{return wallDate(Date.now(),zone).slice(0,10);}
  catch{return wallDate(Date.now()).slice(0,10);}
}

export function BetaCalendarGrid({today,cursor,setCursor,selected,choose,min,locked=false,full=false,fixed}:{
  today:string;cursor:string;setCursor:(day:string)=>void;selected:ReadonlySet<string>;choose:(day:string)=>void;
  min?:string;locked?:boolean;full?:boolean;fixed?:ReadonlySet<string>;
}) {
  const {gap,days}=monthDays(cursor);
  const grid=useRef<HTMLDivElement>(null);
  function navigate(e:KeyboardEvent<HTMLButtonElement>,day:string){
    const offsets:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
    const offset=offsets[e.key],page=e.key==='PageUp'?-1:e.key==='PageDown'?1:0;
    if(offset===undefined&&!page)return;
    e.preventDefault();
    const next=moveDay(day,offset??0,page);
    if(min&&next<min)return;
    setCursor(next);
    requestAnimationFrame(()=>grid.current?.querySelector<HTMLButtonElement>('[data-day="'+next+'"]')?.focus());
  }
  return <div className="beta-calendar">
    <div className="row">
      <BetaButton variant="icon" aria-label="上個月" disabled={locked||!!min&&cursor.slice(0,7)<=min.slice(0,7)} onClick={()=>{const prev=moveDay(cursor,0,-1);setCursor(min&&prev<min?min:prev)}}><ChevronLeft className="icon"/></BetaButton>
      <strong aria-live="polite">{cursor.slice(0,4)} 年 {Number(cursor.slice(5,7))} 月</strong>
      <BetaButton variant="icon" aria-label="下個月" disabled={locked||cursor.startsWith('9999-12')} onClick={()=>setCursor(moveDay(cursor,0,1))}><ChevronRight className="icon"/></BetaButton>
    </div>
    <div className="beta-days" ref={grid}>
      {Array.from('日一二三四五六',name=><small key={name} aria-hidden="true">{name}</small>)}
      {days.map((day,i)=><BetaButton key={day} variant="plain" data-day={day} data-fixed={fixed?.has(day)||undefined} aria-label={fixed?.has(day)?day+uiText(' 已在調查中'):day}
        style={i===0?{gridColumnStart:gap+1}:undefined} tabIndex={cursor===day?0:-1}
        aria-current={today===day?'date':undefined} aria-pressed={selected.has(day)}
        disabled={locked||fixed?.has(day)||(!selected.has(day)&&(full||!!min&&day<min))} focusableWhenDisabled={fixed?.has(day)||full&&(!min||day>=min)}
        onKeyDown={e=>navigate(e,day)} onClick={()=>{setCursor(day);choose(day);}}>{i+1}</BetaButton>)}
    </div>
  </div>;
}

function Calendar({today,value,choose,edit}:{today:string;value:string;choose:(day:string)=>void;edit:(day:string)=>void}) {
  const [cursor,setCursor]=useState(validDay(value)?value:today);
  return <>
    <BetaCalendarGrid today={today} cursor={cursor} setCursor={setCursor} selected={new Set([value])} choose={choose}/>
    <div className="row beta-calendar-shortcuts">
      <BetaInput type="text" aria-label="輸入日期" placeholder="YYYY-MM-DD" maxLength={10}
        value={value} aria-invalid={!validDay(value)} onFocus={e=>e.currentTarget.select()}
        onValueChange={next=>{edit(next);if(validDay(next))setCursor(next);}}/>
      <BetaButton variant="quiet" onClick={()=>{setCursor(today);choose(today);}}>今天</BetaButton>
      <BetaButton variant="quiet" onClick={()=>{const next=moveDay(today,1);setCursor(next);choose(next);}}>明天</BetaButton>
    </div>
    {!validDay(value)&&<p role="alert">請輸入有效日期，例如 2027-01-31。</p>}
  </>;
}

function Clock({parts,setParts}:{parts:string[];setParts:(parts:string[])=>void}){
  const labels=[uiText('小時'),uiText('分鐘')];
  const index=parts[0]?periodOf(Number(parts[0])):-1;
  const period=periods[index];
  function change(index:number,next:string){
    setParts(parts.map((v,i)=>i===index?next:v));
  }
  function step(i:number,amount:number){
    const size=i===0?24:60;
    change(i,two((Number(parts[i])+size+amount)%size));
  }
  return <div className="beta-clock">
    <BetaSegments label="時段" options={[uiText('凌晨'),uiText('上午'),uiText('下午'),uiText('晚上')]}
      index={index} onSelect={i=>change(0,two(periods[i]!.preset))}/>
    <div className="beta-hour-options">
      {period&&Array.from({length:period.end-period.start},(_,i)=>{
        const hour=two(period.start+i);
        return <BetaButton variant="plain" key={hour} aria-label={hour+uiText(' 時')} aria-pressed={Number(hour)===Number(parts[0])}
          onClick={()=>change(0,hour)}>{hour}</BetaButton>;
      })}
    </div>
    <div className="beta-clock-fields">
      {labels.map((label,i)=><div key={label}>
        <BetaButton variant="quiet" aria-label={uiText('增加')+label} onClick={()=>step(i,1)}><ChevronUp className="icon"/></BetaButton>
        <BetaInput aria-label={label} inputMode="numeric" maxLength={2} value={parts[i]}
          aria-invalid={!parts[i]||Number(parts[i])>(i?59:23)} onFocus={e=>e.currentTarget.select()}
          onKeyDown={e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();step(i,e.key==='ArrowUp'?1:-1);}}}
          onValueChange={next=>{if(/^\d{0,2}$/.test(next))change(i,next);}}/>
        <BetaButton variant="quiet" aria-label={uiText('減少')+label} onClick={()=>step(i,-1)}><ChevronDown className="icon"/></BetaButton>
        <small>{label}</small>
      </div>)}
    </div>
    <div className="beta-minutes">{['00','15','30','45'].map(n=>
      <BetaButton variant="quiet" key={n} aria-pressed={!!parts[1]&&Number(parts[1])===Number(n)} onClick={()=>change(1,n)}>{n} 分</BetaButton>)}</div>
    {!clockValue(parts)&&<p role="alert">小時為 00–23，分鐘為 00–59。</p>}
  </div>;
}

function Picker({kind,label,value,zone,fallback,clearable,sessionDate,dayOffset,onChange,close}:Props & {close:()=>void}){
  const today=todayIn(zone);
  const initial=value||fallback||'18:00';
  const [date,setDate]=useState(()=>validDay(initial.slice(0,10))?initial.slice(0,10):today);
  const [parts,setParts]=useState(()=>{
    const [h='18',m='00']=(kind==='time'?initial:initial.split('T')[1]||'18:00').split(':');
    return [h,m];
  });
  const time=clockValue(parts);
  const next=kind==='time'?time:!validDay(date)?null:kind==='date'?date:time&&date+'T'+time;
  const early=kind==='time'&&sessionDate!==undefined&&!!time&&isEarlyTime(time);
  function apply(selection:string,offset?:string){
    // Reconfirming the current deadline must not detach it from the event end.
    const changed=selection!==minuteText(value);
    if(changed||(offset!==undefined&&offset!==dayOffset))onChange(changed?selection:value,offset);
    close();
  }
  return <BetaDialog title={label} closeLabel="取消選擇" onClose={close}
    footer={early?<div className="beta-picker-actions beta-nights">
      {['0','1'].map(offset=>{
        const day=validDay(sessionDate)?moveDay(sessionDate,Number(offset)):'';
        return <BetaButton key={offset} variant="plain" aria-pressed={isEarlyTime(value)&&offset===dayOffset}
          onClick={()=>apply(time,offset)}>
          <b>{offset==='0'?'當天凌晨':'次日凌晨'}</b>
          <span>{day} {time}</span>
        </BetaButton>;
      })}
    </div>:<div className="beta-picker-actions">
      {clearable&&value&&<BetaButton variant="quiet" onClick={()=>apply('')}>清除</BetaButton>}
      <BetaButton disabled={!next} onClick={()=>{if(next)apply(next);}}>完成</BetaButton>
    </div>}>
    {kind!=='time'&&<Calendar today={today} value={date} edit={setDate} choose={kind==='date'?apply:setDate}/>}
    {kind!=='date'&&<Clock parts={parts} setParts={setParts}/>}
  </BetaDialog>;
}

export function BetaDateField(props:Props){
  const [open,setOpen]=useState(false);
  const description=useId();
  const {id,value,label,disabled,clearable}=props;
  const overnight=props.sessionDate!==undefined&&isEarlyTime(value);
  const prefix=overnight?(props.dayOffset==='1'?uiText('次日 '):props.dayOffset==='0'?uiText('當天 '):uiText('待確認 ')):'';
  const text=prefix+minuteText(value).replace('T',' ');
  return <>
    <BetaButton variant="plain" id={id} className="beta-control beta-date" aria-label={label}
      aria-describedby={description} aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={()=>setOpen(true)}>
      <span id={description}>{text||props.placeholder||(clearable?uiText('跟隨報名截止'):props.kind==='time'?label:uiText('請選擇'))}</span><ChevronDown className="icon"/>
    </BetaButton>
    {open&&!disabled&&<Picker {...props} close={()=>setOpen(false)}/>}
  </>;
}
