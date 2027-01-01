export type Slot = {day:string} | {start:string;end:string}
export type Choice = 'interested' | number[] | null
export interface RoundBase {title:string;category:string;location:string;description:string;deadline:string;privateNames:boolean}
export type Round = RoundBase & ({mode:'interest';range:string} | {mode:'poll';slots:Slot[]})
export interface PlanResult {round:Round;closed:boolean;count:number;totals:number[];unavailable:number;undecided:number;pendingReview?:number;pendingUnavailable?:number;newFrom?:number;mine:Choice;people:{name:string;avatar:string;choices:Exclude<Choice,null>;pendingReview?:boolean}[]}
export interface Plan extends PlanResult {id:string;revision:number;owner:{name:string;avatar:string};organizer:boolean;ballot:number;published:boolean;recipients:number;history:PlanResult[]}
export interface PlanningPage {enabled:boolean;plans:Plan[];hasMore:boolean;page:number}
export interface Editor {mode:'interest'|'poll';title:string;category:string;location:string;description:string;range:string;deadlineDate:string;deadlineTime:string;privateNames:boolean;dateOnly:boolean;slots:Slot[];day:string;start:string;end:string;nextDay:boolean}
export function wall(value:string):string {
 if(!value)return ''
 if(/(?:Z|[+-]\d\d:\d\d)$/.test(value)){
  const time=Date.parse(value);if(Number.isFinite(time))return new Date(time+8*3600000).toISOString().slice(0,16)
 }
 return value.slice(0,16)
}
export function slotLabel(slot:Slot):string {return 'day' in slot?slot.day:wall(slot.start).replace('T',' ')+' – '+(wall(slot.end).slice(0,10)===wall(slot.start).slice(0,10)?wall(slot.end).slice(11):wall(slot.end).replace('T',' '))}
export function planVM(p:Plan){return {...p,label:p.round.mode==='interest'?'意向调查':'日期／时段投票',summary:p.round.mode==='interest'?p.round.range||'日期待定':p.round.slots.length+' 个候选'+('day' in p.round.slots[0]?'日期':'时段'),countText:(p.count-p.unavailable-(p.pendingUnavailable||0))+' 人有兴趣',cutoff:p.round.deadline?wall(p.round.deadline).replace('T',' ')+' 截止':'由发起人手动截止'}}
export function editor(plan?:Plan):Editor {const r=plan?.round;return {mode:r?.mode||'interest',title:r?.title||'',category:r?.category||'约K',location:r?.location||'',description:r?.description||'',range:r?.mode==='interest'?r.range:'',deadlineDate:wall(r?.deadline||'').slice(0,10),deadlineTime:wall(r?.deadline||'').slice(11),privateNames:r?.privateNames??true,dateOnly:r?.mode==='poll'?'day' in r.slots[0]:true,slots:[],day:'',start:'12:00',end:'17:00',nextDay:false}}
const dayPattern=/^\d{4}-\d{2}-\d{2}$/
export function instant(day:string,time:string):string {
 if(!dayPattern.test(day)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||new Date(day+'T00:00:00Z').toISOString().slice(0,10)!==day)throw new Error('请选择完整有效的日期和时间')
 return day+'T'+time+':00+08:00'
}
export function addSlot(d:Editor):Slot {
 if(!dayPattern.test(d.day)||new Date(d.day+'T00:00:00Z').toISOString().slice(0,10)!==d.day)throw new Error('请选择有效日期')
 if(d.dateOnly)return {day:d.day}
 const start=instant(d.day,d.start),endDay=d.nextDay?new Date(Date.parse(d.day+'T00:00:00Z')+86400000).toISOString().slice(0,10):d.day,end=instant(endDay,d.end)
 if(Date.parse(end)<=Date.parse(start))throw new Error('结束须晚于开始；跨夜时请开启次日结束')
 return {start,end}
}
export function command(d:Editor,plan?:Plan,now=Date.now()):object {
 if(!d.title.trim())throw new Error('请填写调查主题')
 if(d.title.trim().length>60||d.location.trim().length>120||d.description.length>3000||d.range.length>80)throw new Error('主题最多 60 字，地点 120 字，说明 3000 字，日期范围 80 字')
 if(!!d.deadlineDate!==!!d.deadlineTime)throw new Error('请选择完整的回复截止日期和时间')
 const deadline=d.deadlineDate?instant(d.deadlineDate,d.deadlineTime):''
 if(deadline&&Date.parse(deadline)<=now)throw new Error('回复截止时间须晚于现在')
 const base={title:d.title.trim(),category:d.category,location:d.location.trim(),description:d.description.trim(),deadline,privateNames:d.privateNames}
 if(d.mode==='interest'){
  if(plan)throw new Error('已有调查请推进到日期／时段投票')
  return {action:'create',round:{...base,mode:'interest',range:d.range.trim()}}
 }
 const existing=plan?.round.mode==='poll'?plan.round.slots:[],slots=d.slots
 if(slots.length<(existing.length?1:2)||slots.length+existing.length>8)throw new Error(existing.length?'请新增候选，合计最多 8 项':'请提供 2–8 个候选日期或时段')
 if(existing.length&&('day' in existing[0])!==d.dateOnly)throw new Error('请沿用原调查的日期或时段格式')
 const all=[...existing,...slots],keys=all.map(s=>'day' in s?s.day:Date.parse(s.start)+':'+Date.parse(s.end))
 if(new Set(keys).size!==keys.length)throw new Error('请移除重复的候选')
 const today=wall(new Date(now).toISOString()).slice(0,10)
 for(const s of slots){
  if('day' in s){if(s.day<=today)throw new Error('候选日期须为明天以后');if(deadline&&s.day<=d.deadlineDate)throw new Error('回复截止日须早于第一候选日期')}
  else {if(Date.parse(s.start)<=now||Date.parse(s.end)<=Date.parse(s.start))throw new Error('请选择有效的未来时段');if(deadline&&Date.parse(deadline)>=Date.parse(s.start))throw new Error('回复截止须早于第一候选时段')}
 }
 if(existing.length)return {action:'append',id:plan!.id,revision:plan!.revision,notify:false,slots}
 const round={...base,mode:'poll',slots}
 return plan?{action:'advance',id:plan.id,revision:plan.revision,notify:false,round}:{action:'create',round}
}
