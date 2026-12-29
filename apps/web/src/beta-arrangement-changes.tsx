import type { ActivityConditions, ConditionArrangement } from '@qgroup/contracts';
import type { z } from 'zod';
import { activityCategoryLabel } from './activity-categories';
import { displayLocale } from './language';
import './beta-arrangement-changes.css';

type Arrangement=z.infer<typeof ConditionArrangement>;

function when(value:string,zone:string|null) {
  if(!zone||!/(?:Z|[+-]\d{2}:\d{2})$/.test(value))return value.replace('T',' ');
  try {
    return new Intl.DateTimeFormat(displayLocale(),{
      dateStyle:'medium',timeStyle:'short',timeZone:zone,
    }).format(new Date(value));
  }catch{return value;}
}

function facts(a:Arrangement) {
  return {
    time:when(a.starts_at,a.timezone)+(a.duration_hours===null?'':' · '+a.duration_hours+' 小時'),
    location:a.location,fee:a.fee_policy,description:a.description,
    exit:when(a.withdrawal_deadline,a.timezone),category:activityCategoryLabel(a.category),
    zone:a.timezone,
  };
}

const fields=['time','location','fee','description','exit','category','zone'] as const;
const labels={time:'時間',location:'地點',fee:'費用規則',description:'活動說明',exit:'退出期限',category:'活動類型',zone:'時區'};

function UpdatedText({before,after}:{before:string;after:string}){
  // Keep long descriptions readable. Only accent the changed passage.
  const old=Array.from(before),next=Array.from(after);
  let start=0,end=0;
  while(start<Math.min(old.length,next.length)&&old[start]===next[start])start++;
  while(end<Math.min(old.length,next.length)-start&&old[old.length-end-1]===next[next.length-end-1])end++;
  return <>
    <span>{next.slice(0,start).join('')}<mark>{next.slice(start,next.length-end).join('')}</mark>
      {next.slice(next.length-end).join('')||(!after?'已移除':'')}</span>
    {before&&<details><summary>查看原文</summary><p>{before}</p></details>}
  </>;
}

export function ArrangementChanges({data,acceptedVersion}:{data:z.infer<typeof ActivityConditions>;acceptedVersion:number|null}){
  // A person may have missed more than one update. Compare only with the
  // arrangement they actually accepted, never with an arbitrary previous one.
  const previous=data.history.find(entry=>entry.version===acceptedVersion);
  const before=previous&&facts(previous.arrangement),now=facts(data.current.arrangement);
  const changed=fields.filter(field=>before&&before[field]!==now[field]);
  const others=fields.filter(field=>!changed.includes(field)&&now[field]);
  const show=(field:typeof fields[number])=><div key={field}>
    <dt>{labels[field]}</dt>
    <dd>{before&&before[field]!==now[field]&&Math.max(before[field]?.length??0,now[field]?.length??0)>42?
      <UpdatedText before={before[field]??''} after={now[field]??''}/>:<>
        {before&&before[field]!==now[field]&&<del>{before[field]||'未設定'}</del>}
        <span>{now[field]||'未設定'}</span>
      </>}
    </dd>
  </div>;
  return <>
    {data.current.summary&&<p className="review-summary">{data.current.summary}</p>}
    <dl className="review-changes">{(changed.length?changed:others).map(show)}</dl>
    {changed.length>0&&others.length>0&&<details className="task-details">
      <summary>其他安排</summary><dl className="review-changes">{others.map(show)}</dl>
    </details>}
  </>;
}
