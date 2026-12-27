import {z} from 'zod';
import {ActivityCategory,PlanningCommand,type ActivityPlan,type Viewer} from '@qgroup/contracts';
import {useInfiniteQuery,useQuery} from '@tanstack/react-query';
import {scopedHttp} from './http';
import {wallDate,wallToISO,eventStartValue,calendarLabel} from './activity-schedule';
import {moveDay} from './beta-datetime';
import {uiText} from './language';

export type Plan=z.infer<typeof ActivityPlan>;
export type Result=Plan['history'][number];
export type Mode=Plan['round']['mode']|'formal';
export type Command=z.infer<typeof PlanningCommand>;
export const zone='Asia/Shanghai';
export const labels={interest:uiText('意向統計'),poll:uiText('時間調查'),formal:uiText('正式報名')};
export const modes=['formal','interest','poll'] as const;

export const planKey=(viewer:Viewer)=>['private',viewer.scope,'activity-plans'];
export function usePlans(viewer:Viewer|undefined,filter:'active'|'past'|'hosted'='active',q='',mode?:'interest'|'poll',enabled=true){
 return useInfiniteQuery({queryKey:['private',viewer?.scope,'activity-plans',filter,q,mode],enabled:enabled&&!!viewer?.authenticated,
  initialPageParam:1,staleTime:15000,refetchInterval:60000,retry:false,
  queryFn:({pageParam:page,signal})=>scopedHttp(viewer!).requestContract('GET /api/v2/activity-plans',{query:{page,filter,q,mode},signal}),
  getNextPageParam:last=>last.hasMore?last.page+1:undefined});
}
export function usePlan(viewer:Viewer,id:string){
 return useQuery({queryKey:[...planKey(viewer),'detail',id],enabled:viewer.authenticated,retry:false,refetchInterval:30000,
  queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activity-plans',{query:{id,page:1,filter:'active',q:''},signal})});
}

export const count=(r:Result)=>r.count+(r.round.mode==='interest'?uiText(' 人有興趣'):uiText(' 人已回覆'));
export const dayText=(start:string)=>calendarLabel(wallDate(start).slice(0,10));
export const clockText=({start,end}:{start:string;end:string})=>{
 const a=wallDate(start),b=wallDate(end);
 return a.slice(11,16)+' – '+(b.slice(0,10)!==a.slice(0,10)?uiText('次日 '):'')+b.slice(11,16);
};
export const cutoff=(deadline:string)=>deadline?wallDate(deadline).slice(5,16).replace('-','/').replace('T',' ')+uiText(' 截止'):uiText('由發起人手動截止');
const time=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const slotSchema=z.object({day:z.iso.date(),start:time,end:time,offset:z.string().regex(/^[01]$/)});
export type Slot=z.infer<typeof slotSchema>;
export const editorSchema=z.object({
 mode:z.enum(modes),title:z.string(),category:ActivityCategory,location:z.string(),description:z.string(),
 range:z.string(),deadline:z.string(),privateNames:z.boolean(),slots:z.array(slotSchema).max(8),time:slotSchema,
 cap:z.string(),minimum:z.string(),fee:z.string(),notify:z.boolean(),revision:z.number(),dirty:z.boolean(),
 pending:z.object({key:z.string().uuid(),command:PlanningCommand}).optional(),
});
export type Draft=z.infer<typeof editorSchema>;
export const newSlot=(day=moveDay(wallDate(Date.now()).slice(0,10),7)):Slot=>({day,start:'12:00',end:'17:00',offset:'0'});
export function initial(mode:Mode,plan?:Plan,index?:number):Draft{
 const r=plan?.round;
 const chosen=r?.mode==='poll'&&index!==undefined?r.slots[index]:null;
 const first=newSlot(),time=chosen?{day:wallDate(chosen.start).slice(0,10),start:wallDate(chosen.start).slice(11,16),end:wallDate(chosen.end).slice(11,16),offset:'0'}:first;
 return {mode,title:r?.title??'',category:r?.category??'约K',location:r?.location??'',description:r?.description??'',
  range:'',deadline:'',privateNames:r?.privateNames??true,slots:[first,newSlot(moveDay(first.day,1))],time,
  cap:'12',minimum:'0',fee:'',notify:true,revision:plan?.revision??0,dirty:false};
}
export function interval(s:Slot){
 const start=wallToISO(eventStartValue(s.day,s.start,s.offset),zone);
 const day=moveDay(s.day,Number(s.offset)+Number(s.end<s.start));
 return {start,end:wallToISO(day+'T'+s.end,zone)};
}
export function preview(d:Draft,plan?:Plan):Command|string{
 if(!d.title.trim())return uiText('請填寫活動名稱。');
 if(d.mode==='formal'&&!d.location.trim())return uiText('請補上正式活動的地點。');
 if(d.mode==='poll'&&d.slots.length<2)return uiText('請至少提供兩個候選時段。');
 const items=d.mode==='formal'?[d.time]:d.mode==='poll'?d.slots:[];
 const slots=items.map(interval);
 const deadline=d.deadline?wallToISO(d.deadline,zone):'';
 if(deadline&&Date.parse(deadline)<=Date.now())return uiText('截止時間需要晚於現在。');
 if(slots.some(s=>Date.parse(s.start)<=Date.now()||s.start===s.end))return uiText('請選擇未來的時段，開始和結束時間不能相同。');
 if(slots.some(s=>deadline&&s.start<deadline||d.mode==='poll'&&deadline===s.start))return uiText('截止時間需早於第一個時段。');
 if(new Set(slots.map(s=>s.start+s.end)).size!==slots.length)return uiText('請移除重複的時段。');
 const base={title:d.title.trim(),category:d.category,description:d.description.trim(),location:d.location.trim(),deadline};
 const transition={id:plan?.id??'',revision:d.revision,notify:d.notify};
 if(d.mode==='formal'){
  const {start,end}=slots[0]!,durationHours=(Date.parse(end)-Date.parse(start))/3600000;
  if(!Number.isInteger(durationHours))return uiText('正式活動的時長需為整小時，請調整結束時間。');
  if(!d.cap||!d.minimum||(+d.cap&&+d.minimum>+d.cap))return uiText('請核對名額與最低成團人數。');
  return {action:'publish',...transition,values:{...base,startsAt:start,deadline:deadline||start,durationHours,
   capacity:+d.cap,minimumParticipants:+d.minimum,feePolicy:d.fee.trim(),timezone:zone,visibility:'public',
   withdrawalDeadline:null,joinOwner:false,botEnabled:false}};
 }
 const settings={...base,privateNames:d.privateNames};
 if(d.mode==='interest')return {action:'create',round:{...settings,mode:'interest',range:d.range.trim()}};
 const round={...settings,mode:'poll' as const,slots};
 return plan?{action:'advance',...transition,round}:{action:'create',round};
}
