import type { ActivityHistoryEntry } from '@qgroup/contracts';
import { displayLocale, uiText } from './language';

type Snapshot=ActivityHistoryEntry['after'];
function personName(value:unknown){
  if(!value||typeof value!=='object'||Array.isArray(value))return '';
  const person=value as Snapshot;
  const name=person.nickname??person.name;
  return typeof name==='string'?name:'';
}

// Only use the already-visible audit delta. Never look up present-day members
// or infer who paid from a private report or the full event roster.
export function historySubject(entry:ActivityHistoryEntry){
  if(entry.action.startsWith('finance_'))return '';
  for(const snapshot of [entry.after,entry.before]){
    if(typeof snapshot.target_name==='string'&&snapshot.target_name)return snapshot.target_name;
    const person=personName(snapshot.attendee)||(snapshot.person_id?personName(snapshot):'');
    if(person)return person;
    const changed=snapshot.participants;
    if(Array.isArray(changed)&&changed.length){
      if(changed.length>1)return changed.length+uiText(' 人');
      const name=personName(changed[0]);
      if(name)return name;
    }
  }
  return '';
}

type Day={label:string;rows:{entry:ActivityHistoryEntry;clock:string;timestamp:string}[]};
export function historyDays(entries:ActivityHistoryEntry[]){
  const days:Day[]=[];
  const timeZone='Asia/Taipei';
  const day=new Intl.DateTimeFormat(displayLocale(),{timeZone,year:'numeric',month:'long',day:'numeric',weekday:'short'});
  const clock=new Intl.DateTimeFormat(displayLocale(),{timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const stamp=new Intl.DateTimeFormat(displayLocale(),{timeZone,dateStyle:'medium',timeStyle:'medium',hourCycle:'h23'});
  // Cursor order is authoritative even for imports with non-monotonic dates.
  for(const entry of entries){
    const date=new Date(entry.createdAt),valid=Number.isFinite(date.getTime());
    const label=valid?day.format(date):uiText('日期不明');
    let group=days.at(-1);
    if(!group||group.label!==label){group={label,rows:[]};days.push(group);}
    group.rows.push({entry,clock:valid?clock.format(date):entry.createdAt,timestamp:valid?stamp.format(date)+uiText('（台北）'):entry.createdAt});
  }
  return days;
}
