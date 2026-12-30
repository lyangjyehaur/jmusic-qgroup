import type {ReactNode} from 'react';
import {CalendarDays,FilePenLine,MapPin,Music2,NotebookText,Timer,UsersRound} from 'lucide-react';
import {BetaInput,BetaSegments,BetaTextarea} from './beta-ui';
import {BetaCount,BetaSelect} from './beta-fields';
import {activityCategories,activityCategoryLabel} from './activity-categories';
import {uiText} from './language';

export function ModePicker({survey=false,change}:{survey?:boolean;change:()=>void}){
  const index=survey?1:0;
  return <div className="plan-modes"><BetaSegments label="參與方式" options={[uiText('正式報名'),uiText('意向調查')]}
    index={index} onSelect={i=>{if(i!==index)change()}}/></div>;
}

type Details={title:string;category:string;location:string};
type Fields=Details & {
  heading:string; locked:boolean; notes:string; notesMax:number; optionalLocation?:boolean;
  onTitle:(value:string)=>void; onCategory:(value:typeof activityCategories[number][0])=>void;
  onLocation:(value:string)=>void; onNotes:(value:string)=>void; children:ReactNode;
};

// Keep both authoring flows on the same layout. Schedule controls, validation
// and persistence belong to the respective form controllers.
export function ComposeFields(p:Fields){
  return <fieldset className="compose-main sheet" disabled={p.locked} aria-label="活動安排">
    <div className="row compose-heading">
      <h1>{p.heading}</h1>
      <BetaSelect label="活動類型" value={p.category} options={activityCategories} icon={<Music2 className="icon"/>}
        disabled={p.locked} onChange={value=>{
          const option=activityCategories.find(([key])=>key===value);
          if(option)p.onCategory(option[0]);
        }}/>
    </div>
    <BetaInput className="compose-title" aria-label={p.optionalLocation?uiText('調查主題'):uiText('活動名稱')} required placeholder={p.optionalLocation?uiText('想辦什麼活動？'):uiText('活動名稱')} maxLength={120}
      value={p.title} onChange={e=>p.onTitle(e.target.value)}/>
    <div className="schedule-block">{p.children}</div>
    <label className="compose-line"><MapPin className="icon"/>
      <BetaInput id="activity-location" aria-label={p.optionalLocation?uiText('預計地點'):uiText('地點')} placeholder={p.optionalLocation?uiText('預計地點或區域（選填）'):uiText('新增地點（必填）')}
        required={!p.optionalLocation} maxLength={240} value={p.location} onChange={e=>p.onLocation(e.target.value)}/>
    </label>
    <label className="compose-line"><NotebookText className="icon"/>
      <BetaTextarea aria-label={p.optionalLocation?uiText('調查說明'):uiText('注意事項')} placeholder={p.optionalLocation?uiText('活動內容、預估費用（選填）'):uiText('注意事項、費用或集合方式')} rows={2} maxLength={p.notesMax}
        value={p.notes} onChange={e=>p.onNotes(e.target.value)}/>
    </label>
  </fieldset>;
}

const hours=Array.from({length:24},(_,i)=>[String(i+1),String(i+1)+uiText(' 小時')] as const);
import { durationOptions } from './beta-extension';
export function DurationField({value,locked,onChange}:{value:string;locked:boolean;onChange:(hours:string)=>void}){
  return <div className="schedule-row"><span><Timer className="icon"/>持續時間</span>
    <BetaSelect label="持續時間" value={value||uiText('請選擇')} disabled={locked} onChange={onChange} options={durationOptions(value,hours)}/>
  </div>;
}

export function ComposeSettings({survey=false,children}:{survey?:boolean;children:ReactNode}){
  return <section className="sheet compose-signup">
    <h2 className="flex"><UsersRound className="icon"/>{survey?'調查設定':'報名設定'}</h2>
    {children}
  </section>;
}

export function CapacityFields({capacity,minimum,locked,onCapacity,onMinimum}:{
  capacity:string;minimum:string;locked:boolean;onCapacity:(v:string)=>void;onMinimum:(v:string)=>void;
}){
  return <>
    <div className="row count-line"><span>人數上限<small>{capacity==='0'?'0 表示不限人數':'滿額後須確認加入候補'}</small></span>
      <BetaCount label="人數上限" max={500} value={capacity} disabled={locked} onChange={onCapacity}/>
    </div>
    <div className="row count-line"><span>最低成團人數<small>{minimum==='0'?'0 表示不設門檻':'開始時未達人數會自動取消'}</small></span>
      <BetaCount label="最低成團人數" max={500} value={minimum} disabled={locked} onChange={onMinimum}/>
    </div>
  </>;
}

export function ResumeActivity({title,category,location,when,children}:Details & {when:string;children:ReactNode}){
  return <section className="sheet resume-event" aria-label="本機草稿">
    <div className="flex draft-origin"><FilePenLine className="icon"/>這台裝置有未完成的活動</div>
    <h1>{title.trim()||uiText('未命名活動')}</h1>
    <div className="flex"><Music2 className="icon"/>{activityCategoryLabel(category)}</div>
    <div className="flex"><CalendarDays className="icon"/><p>{when}</p></div>
    {location&&<div className="flex"><MapPin className="icon"/>{location}</div>}
    {children}
  </section>;
}
