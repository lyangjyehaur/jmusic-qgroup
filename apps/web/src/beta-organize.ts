import type { ActivityLifecycle, FinanceView } from '@qgroup/contracts';
import type { z } from 'zod';
import type { InboxTodo } from './inbox-todo';
import { displayLocale } from './language';

const day = new Intl.DateTimeFormat(displayLocale(),{timeZone:'Asia/Taipei',year:'numeric',month:'short',day:'numeric'});
const clock = new Intl.DateTimeFormat(displayLocale(),{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

export function noticeTimeline<T extends {id?:string|number;kind?:string;eventId:string;createdAt:string;readAt?:string|null}>(rows:T[]){
  let previousDay='',previousEvent='';
  let start=0;
  const sizes=new Map<number,number>();
  return rows.map((item,index)=>{
    const date=new Date(item.createdAt),valid=Number.isFinite(date.getTime());
    const dateLabel=valid?day.format(date):'時間未知';
    const heading=dateLabel!==previousDay?dateLabel:'';
    const continued=!heading&&previousEvent===item.eventId;
    previousDay=dateLabel;
    previousEvent=item.eventId;
    const head=rows[start]!;
    if(!continued||!valid||!['conditions_changed','settlement_updated','finance_updated','admin_event_updated'].includes(item.kind??'')||
      head.kind!==item.kind||!!head.readAt!==!!item.readAt||Math.abs(Date.parse(head.createdAt)-date.getTime())>600000)start=index;
    sizes.set(start,index-start+1);
    return {item,heading,continued,group:String(rows[start]!.id),time:valid?clock.format(date):''};
  }).map((row,index)=>({...row,size:sizes.get(index)??1}));
}

export type TidyAction='finish'|'archive';
export function guardActivity(item:InboxTodo,action:TidyAction,rows:InboxTodo[],state:z.infer<typeof ActivityLifecycle>){
  const related=rows.filter(row=>row.eventId===item.eventId);
  const kind=action==='finish'?'finish':'settlement';
  if(item.kind!==kind||!related.some(row=>row.kind===kind)||state.id!==item.eventId||state.title!==item.title||
     state.archivedAt||state.removed||(['ended','cancelled'].includes(state.lifecycle)!==(action==='archive')))return '活動狀態已改變';
  if(related.some(row=>row.kind!==kind))return '還有其他待處理事項';
  const choice=state.actions.find(option=>option.action===action);
  if(!choice)return '沒有操作權限';
  return choice.blockedReason;
}

export function emptyLedger(view:z.infer<typeof FinanceView>){
  const s=view.summary;
  return s.can_manage&&s.state==='unpublished'&&!s.has_records&&!s.detailed&&!s.bill_version&&!s.pending_count&&
    s.last_seq==='0'&&!s.cost_cents&&!s.held_cents&&!s.deposit_cents&&!view.entries.length&&!view.reports.length;
}
