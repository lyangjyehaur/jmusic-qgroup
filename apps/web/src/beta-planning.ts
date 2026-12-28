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
export const labels={interest:uiText('意向調查'),poll:uiText('意向調查'),formal:uiText('正式報名')};
export const modes=['formal','interest','poll'] as const;

export const planKey=(viewer:Viewer)=>['private',viewer.scope,'activity-plans'];
export function usePlans(viewer:Viewer|undefined,filter:'active'|'past'|'hosted'|'answered'='active',q='',mode?:'interest'|'poll',enabled=true){
 return useInfiniteQuery({queryKey:['private',viewer?.scope,'activity-plans',filter,q,mode],enabled:enabled&&!!viewer?.authenticated,
  initialPageParam:1,staleTime:15000,refetchInterval:60000,retry:false,
  queryFn:({pageParam:page,signal})=>scopedHttp(viewer!).requestContract('GET /api/v2/activity-plans',{query:{page,filter,q,mode},signal}),
  getNextPageParam:last=>last.hasMore?last.page+1:undefined});
}
export function usePlan(viewer:Viewer,id:string){
 return useQuery({queryKey:[...planKey(viewer),'detail',id],enabled:viewer.authenticated,retry:false,refetchInterval:30000,
  queryFn:({signal})=>scopedHttp(viewer).requestContract('GET /api/v2/activity-plans',{query:{id,page:1,filter:'active',q:''},signal})});
}

type Option=Extract<Plan['round'],{mode:'poll'}>['slots'][number];
export const datePoll=(r:Plan['round'])=>r.mode==='poll'&&!!r.slots[0]&&'day' in r.slots[0];
export const optionDay=(o:Option)=>'day' in o?calendarLabel(o.day):dayText(o.start);
export const optionLabel=(o:Option)=>optionDay(o)+('day' in o?'':' · '+clockText(o));
export const count=(r:Result)=>(r.count-r.unavailable-(r.pendingUnavailable??0))+uiText(' 人有興趣');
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
 range:z.string(),deadline:z.string(),privateNames:z.boolean(),dateOnly:z.boolean().optional(),slots:z.array(slotSchema).max(8),time:slotSchema.extend({start:time.or(z.literal('')),end:time.or(z.literal(''))}),
 cap:z.string(),minimum:z.string(),fee:z.string(),notify:z.boolean(),revision:z.number(),dirty:z.boolean(),
 pending:z.object({key:z.string().uuid(),command:PlanningCommand}).optional(),
});
export type Draft=z.infer<typeof editorSchema>;
export const newSlot=(day=moveDay(wallDate(Date.now()).slice(0,10),7)):Slot=>({day,start:'12:00',end:'17:00',offset:'0'});
export function initial(mode:Mode,plan?:Plan,index?:number):Draft{
 const r=plan?.round;
 const chosen=r?.mode==='poll'&&index!==undefined?r.slots[index]:null;
 const first=newSlot(),time=chosen?'day' in chosen?{...newSlot(chosen.day),start:'',end:''}:{day:wallDate(chosen.start).slice(0,10),start:wallDate(chosen.start).slice(11,16),end:wallDate(chosen.end).slice(11,16),offset:'0'}:first;
 return {mode,title:r?.title??'',category:r?.category??'约K',location:r?.location??'',description:r?.description??'',
  range:r?.mode==='interest'?r.range:'',deadline:mode==='poll'&&r?.deadline&&!plan?.closed?wallDate(r.deadline,zone).slice(0,16):'',privateNames:r?.privateNames??true,dateOnly:r?.mode==='poll'?datePoll(r):true,slots:[],time,
  cap:'12',minimum:'0',fee:'',notify:true,revision:plan?.revision??0,dirty:false};
}
export function toggleDate(slots:Slot[],day:string){
 if(slots.some(s=>s.day===day))return slots.filter(s=>s.day!==day);
 if(slots.length>=8)return slots;
 return [...slots,{...(slots.at(-1)??newSlot(day)),day}].sort((a,b)=>a.day.localeCompare(b.day));
}
export function interval(s:Slot){
 const start=wallToISO(eventStartValue(s.day,s.start,s.offset),zone);
 const day=moveDay(s.day,Number(s.offset)+Number(s.end<=s.start));
 return {start,end:wallToISO(day+'T'+s.end,zone)};
}
export function formalHours(s:Slot){
 if(!s.start||!s.end)return '';
 const {start,end}=interval(s);
 const hours=(Date.parse(end)-Date.parse(start))/3600000;
 return Number.isInteger(hours)?String(hours):'';
}
export function endClock(start:string,hours:string){
 if(!start||!hours)return '';
 return String((Number(start.slice(0,2))+Number(hours))%24).padStart(2,'0')+start.slice(2);
}
export function preview(d:Draft,plan?:Plan):Command|string{
 if(!d.title.trim())return d.mode==='formal'?uiText('請填寫活動名稱。'):uiText('請填寫調查主題。');
 if(d.description.length>3000)return uiText('請將說明縮短至 3000 字以內。');
 if(d.mode==='formal'&&!d.location.trim())return uiText('請補上正式活動的地點。');
 if(d.mode==='formal'&&(!d.time.start||!d.time.end))return uiText('請選擇開始時間和持續時間。');
 const append=d.mode==='poll'&&plan?.round.mode==='poll'?plan.round:null;
 if(append){
  if(!d.slots.length)return uiText('請新增至少一項。');
  if(d.slots.length+append.slots.length>8)return uiText('候選日期或時段合計最多 8 項。');
  if(d.dateOnly!==datePoll(append))return uiText('請沿用原調查的日期或時段格式。');
 }
 if(!plan&&d.mode==='poll'&&!d.slots.length)return preview({...d,mode:'interest'});
 if(!append&&d.mode==='poll'&&d.slots.length<2)return d.dateOnly?uiText('請至少選擇兩個日期。'):uiText('請至少提供兩個候選時段。');
 const items=d.mode==='formal'?[d.time]:d.mode==='poll'?d.slots:[];
 const deadline=d.deadline?wallToISO(d.deadline,zone):'';
 if(deadline&&Date.parse(deadline)<=Date.now())return uiText('截止時間需要晚於現在。');
 const base={title:d.title.trim(),category:d.category,description:d.description.trim(),location:d.location.trim(),deadline};
 const transition={id:plan?.id??'',revision:d.revision,notify:d.notify};
 const settings={...base,privateNames:d.privateNames};
 if(d.mode==='poll'&&d.dateOnly){
  const days=items.map(s=>s.day).sort();
  if(new Set(days).size!==days.length)return uiText('同一天有多個時段，請先移除重複日期。');
  if(days[0]!<=wallDate(Date.now(),zone).slice(0,10))return uiText('請選擇明天以後的日期。');
  if(d.deadline&&days[0]!<=d.deadline.slice(0,10))return uiText('回覆截止日須早於第一個候選日期。');
  const slots=days.map(day=>({day}));
  if(append){
   if(append.slots.some(o=>'day' in o&&days.includes(o.day)))return uiText('請勿重複選擇已有日期。');
   return {action:'append',...transition,slots};
  }
  const round={...settings,mode:'poll' as const,slots};
  return plan?{action:'advance',...transition,round}:{action:'create',round};
 }
 const slots=items.map(interval);
 if(slots.some(s=>Date.parse(s.start)<=Date.now()||d.mode==='poll'&&s.start===s.end))return uiText('請選擇未來的時段，開始和結束時間不能相同。');
 if(slots.some(s=>deadline&&s.start<deadline||d.mode==='poll'&&deadline===s.start))return uiText('截止時間需早於第一個時段。');
 if(new Set(slots.map(s=>s.start+s.end)).size!==slots.length)return uiText('請移除重複的時段。');
 if(d.mode==='formal'){
  const {start,end}=slots[0]!,durationHours=(Date.parse(end)-Date.parse(start))/3600000;
  if(!Number.isInteger(durationHours))return uiText('正式活動的時長需為整小時，請重新選擇持續時間。');
  if(!d.cap||!d.minimum||(+d.cap&&+d.minimum>+d.cap))return uiText('請核對名額與最低成團人數。');
  return {action:'publish',...transition,values:{...base,startsAt:start,deadline:deadline||start,durationHours,
   capacity:+d.cap,minimumParticipants:+d.minimum,feePolicy:d.fee.trim(),timezone:zone,visibility:'public',
   withdrawalDeadline:null,joinOwner:false,botEnabled:false}};
 }
 if(d.mode==='interest')return {action:'create',round:{...settings,mode:'interest',range:d.range.trim()}};
 if(append){
  if(append.slots.some(o=>'start' in o&&slots.some(s=>o.start===s.start&&o.end===s.end)))return uiText('請勿重複選擇已有時段。');
  return {action:'append',...transition,slots};
 }
 const round={...settings,mode:'poll' as const,slots};
 return plan?{action:'advance',...transition,round}:{action:'create',round};
}
