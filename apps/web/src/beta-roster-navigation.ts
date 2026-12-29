import type { InboxTodo } from './inbox-controller';

// A roster URL identifies an action on the detail page, even after a reload.
export function betaRosterIntent(search:URLSearchParams){
  if(search.get('view')!=='roster')return null;
  const mode=search.get('mode');
  if(mode==='conditions'||mode==='attendance'||mode==='signup')return mode;
  if(search.has('person')||['withdraw','recover'].includes(search.get('preset')??''))return 'manage';
  return 'participants';
}

export function betaRosterDestination(path:string){
  const invitation=/^(\/g\/g_[a-f0-9]{32})?(\/activities\/[^/?#]+\/(?:claims|invitations)(?:\/[a-zA-Z0-9_-]{32})?(?:\?[^#]*)?)$/.exec(path);
  if(invitation)return (invitation[1]??'')+'/beta'+invitation[2];
  const match=/^(\/g\/g_[a-f0-9]{32})?\/activities\/([^/?#]+)\/(registration|signup|attendance|history|conditions)(\?[^#]*)?(#.*)?$/.exec(path);
  if(!match)return path;
  const query=new URLSearchParams(match[4]);
  query.set('view',match[3]==='history'?'history':'roster');
  if(match[3]==='signup'||match[3]==='attendance'||match[3]==='conditions')query.set('mode',match[3]);
  else query.delete('mode');
  return (match[1]??'')+'/beta/activities/'+match[2]+'?'+query+(match[5]??'');
}

export function betaRosterTodo(todo:InboxTodo){
  const base='/beta/activities/'+encodeURIComponent(todo.eventId);
  if(todo.kind==='claims')return base+'/claims';
  if(todo.kind==='formation'||todo.kind==='finish')return base+'?preset='+todo.kind;
  if(todo.kind==='conditions')return '/beta/activities/'+encodeURIComponent(todo.eventId)+'?view=roster&mode=conditions';
  return todo.kind==='withdrawal'?'/beta/activities/'+encodeURIComponent(todo.eventId)+'?view=roster':null;
}

/** Arrangement notices open a review; they never choose or send a decision. */
export function betaConditionsNotification(eventId:string,kind:string){
  return '/beta/activities/'+encodeURIComponent(eventId)+(['conditions_changed','conditions_declined'].includes(kind)?'?view=roster&mode=conditions':'');
}

/** Paging the same mounted review cannot discard or send its draft. */
export function betaConditionsPaging(current:{pathname:string;search:string;hash:string},next:{pathname:string;search:string;hash:string}){
  if(current.pathname!==next.pathname||current.hash!==next.hash)return false;
  const before=new URLSearchParams(current.search),after=new URLSearchParams(next.search);
  if(before.get('view')!=='roster'||before.get('mode')!=='conditions')return false;
  before.delete('page');after.delete('page');return before.toString()===after.toString();
}
