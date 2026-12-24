import type { InboxTodo } from './inbox-controller';

/** Only reviewed activity finance destinations acquire a Beta equivalent. */
export function betaFinanceDestination(path:string) {
  const match=/^(\/g\/g_[a-f0-9]{32})?\/activities\/([^/?#]+)\/(finance|settlement(?:\/edit)?)(\?[^#]*)?(#.*)?$/.exec(path);
  if(!match)return path;
  const query=new URLSearchParams(match[4]);
  query.set('view',match[3]==='finance'?'finance':'settlement');
  if(match[3]==='settlement/edit')query.set('edit','1');
  return (match[1]??'')+'/beta/activities/'+match[2]+'?'+query+(match[5]??'');
}

export function betaFinanceTodo(todo:InboxTodo) {
  if(!['settlement','reports','payment','refund','reconcile'].includes(todo.kind))return null;
  const query=new URLSearchParams({view:todo.kind==='settlement'?'settlement':'finance'});
  if(todo.kind==='settlement')query.set('edit','1');
  if(todo.kind==='payment')query.set('preset','report');
  return '/beta/activities/'+encodeURIComponent(todo.eventId)+'?'+query;
}

export function betaSettlementVersion(value:string|null) {
  if(value===null)return null;
  return /^[1-9]\d*$/.test(value)&&Number.isSafeInteger(Number(value))?Number(value):false;
}
