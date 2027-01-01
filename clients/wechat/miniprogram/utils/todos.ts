import { ActivityVM, Todo } from './models'
export const todoNames:Record<string,string>={conditions:'确认变更后的安排',claims:'核对报名认领',withdrawal:'处理退出申请',formation:'决定是否成团',finish:'确认活动结束／延长',settlement:'核对并发布结算',reports:'款项申报待核对',payment:'我的款项待补',refund:'我的退款／垫付待收回',reconcile:'核对收退款与结清',planDates:'补选或确认日期',planTimes:'补选或确认时段'}
export function todoLabel(todo:Todo){return (todo.count?todo.count+' 笔 · ':'')+(todoNames[todo.kind]||todo.kind)+(todo.amountCents===undefined?'':' · ¥'+(todo.amountCents/100).toFixed(2))}
function priority(kind:string){return ['conditions','planDates','planTimes'].includes(kind)?0:['payment','refund','claims'].includes(kind)?1:2}
export function homeTodos(rows:Todo[],agenda:ActivityVM[]){
 const groups=new Map<string,Todo[]>()
 rows.filter(t=>t.kind!=='finish'&&t.kind!=='settlement').forEach(t=>{const items=groups.get(t.eventId)||[];items.push(t);groups.set(t.eventId,items)})
 const order=new Map(agenda.map((e,i)=>[e.id,i]))
 return Array.from(groups.values(),(items,index)=>{items.sort((a,b)=>priority(a.kind)-priority(b.kind));return {eventId:items[0].eventId,title:items[0].title,label:todoLabel(items[0]),count:items.length,priority:priority(items[0].kind),upcoming:order.get(items[0].eventId)??Infinity,index}}).sort((a,b)=>Number(a.priority===2)-Number(b.priority===2)||a.upcoming-b.upcoming||a.priority-b.priority||b.index-a.index).slice(0,2)
}
