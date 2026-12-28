import type { InboxTodo } from './inbox-todo';

function priority(kind:InboxTodo['kind']){
  switch(kind){
    case 'conditions':case 'planDates':case 'planTimes':return 0;
    case 'payment':case 'refund':case 'claims':return 1;
    default:return 2;
  }
}

export function homeTodos(rows:InboxTodo[],agenda:readonly {id:string}[]){
  const groups=new Map<string,InboxTodo[]>();
  for(const todo of rows){
    const items=groups.get(todo.eventId)??[];
    items.push(todo);
    groups.set(todo.eventId,items);
  }
  const order=new Map(agenda.map((event,i)=>[event.id,i]));
  // The inbox supplies historical activities oldest first. Prefer recent ones
  // on ties, without changing the authoritative list or count in the inbox.
  return Array.from(groups.values(),(items,index)=>{
    const first=items.reduce((a,b)=>priority(b.kind)<priority(a.kind)?b:a);
    return {first,count:items.length,upcoming:order.get(first.eventId)??Infinity,index};
  }).sort((a,b)=>Number(priority(a.first.kind)===2)-Number(priority(b.first.kind)===2)
    ||a.upcoming-b.upcoming||priority(a.first.kind)-priority(b.first.kind)||b.index-a.index).slice(0,2);
}
