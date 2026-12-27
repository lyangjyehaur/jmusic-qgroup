import type { z } from 'zod';
import type { InboxTodos } from '@qgroup/contracts';
import { uiText } from './language';

const labels:Record<z.infer<typeof InboxTodos>['todos'][number]['kind'],string>={planDates:uiText('補選或確認日期'),planTimes:uiText('補選或確認時段'),conditions:uiText("確認變更後的安排"),claims:uiText("核對報名認領"),withdrawal:uiText("處理退出申請"),formation:uiText("決定是否成團"),finish:uiText("確認活動結束／延長"),settlement:uiText("核對並發布結算"),reports:uiText("款項申報待核對"),payment:uiText("我的款項待補"),refund:uiText("我的退款／墊付待收回"),reconcile:uiText("核對收退款與結清")};
const destinations:Record<keyof typeof labels,string>={planDates:'',planTimes:'',conditions:'conditions',claims:'claims',withdrawal:'?view=members#participants',formation:'lifecycle?preset=formation',finish:'lifecycle',settlement:'?view=settlement',reports:'finance',payment:'finance',refund:'finance',reconcile:'finance'};

export type InboxTodo = z.infer<typeof InboxTodos>['todos'][number];

export function describeTodo(todo:InboxTodo) {
  const suffix=destinations[todo.kind];
  const money=todo.amountCents===undefined?'':' · ¥'+(todo.amountCents/100).toFixed(2);
  return {
    to:!suffix?'/beta/activities/'+encodeURIComponent(todo.eventId):'/activities/'+encodeURIComponent(todo.eventId)+(suffix.startsWith('?')?'':'/')+suffix,
    label:(todo.count?todo.count+' 筆':'')+labels[todo.kind]+money,
  };
}
