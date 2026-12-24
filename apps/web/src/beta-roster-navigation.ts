import type { InboxTodo } from './inbox-controller';

export function betaRosterDestination(path:string){
  const match=/^(\/g\/g_[a-f0-9]{32})?\/activities\/([^/?#]+)\/(registration|signup|attendance|history)(\?[^#]*)?(#.*)?$/.exec(path);
  if(!match)return path;
  const query=new URLSearchParams(match[4]);
  query.set('view',match[3]==='history'?'history':'roster');
  if(match[3]==='signup'||match[3]==='attendance')query.set('mode',match[3]);
  else query.delete('mode');
  return (match[1]??'')+'/beta/activities/'+match[2]+'?'+query+(match[5]??'');
}

export function betaRosterTodo(todo:InboxTodo){
  return todo.kind==='withdrawal'?'/beta/activities/'+encodeURIComponent(todo.eventId)+'?view=roster':null;
}
