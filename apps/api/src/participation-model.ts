import {activityState} from '@qgroup/domain';
import type {ParticipationQuery,ParticipationRecord} from '@qgroup/contracts';
import type {z} from 'zod';
import {safeAvatar} from './qq-provider';
export type ParticipationFilters=z.infer<typeof ParticipationQuery>;
export type ParticipationEvent={id:string;title:string;category:string;starts_at:string;deadline:string;duration_hours:number|null;timezone:string|null;lifecycle:string;archived_at:string|null;status:string;registration_open:number;visibility:'public'|'invitation'};
export type ParticipationPerson={event_id:string;user_id:string|null;name:string|null;avatar_url:string|null};
type Record=z.infer<typeof ParticipationRecord>;
const localDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'});
export function participationPeriodDate(value:string){const time=Date.parse(value);return Number.isFinite(time)?localDate.format(new Date(time)):null;}
export function projectParticipationCollection(rows:ParticipationEvent[],now:Date){
 const events=rows.filter(e=>{const state=activityState(e,now);return participationPeriodDate(e.starts_at)!==null&&Date.parse(e.starts_at)<=now.getTime()&&(state.phase==='ended'||state.estimatedOver);})
  .map(e=>({id:e.id,title:e.title,category:e.category,startsAt:e.starts_at,timezone:e.timezone,estimatedOver:activityState(e,now).estimatedOver,archived:!!e.archived_at,visibility:e.visibility}))
  .sort((a,b)=>Date.parse(b.startsAt)-Date.parse(a.startsAt)||a.id.localeCompare(b.id));
 const periods=new Set<string>();for(const e of events){const date=participationPeriodDate(e.startsAt)!;periods.add(date.slice(0,4));periods.add(date.slice(0,7));}
 return {events,periods:[...periods].sort().reverse(),categories:[...new Set(events.map(e=>e.category))].sort()};
}
export function filterParticipation(events:Record[],query:ParticipationFilters){return events.filter(e=>(query.category==='all'||e.category===query.category)&&(query.period==='all'||participationPeriodDate(e.startsAt)!.startsWith(query.period)));}
export function participationRecords(name:string,events:Record[],query:ParticipationFilters){const start=(query.page-1)*20,last=events[0];return {name,count:events.length,lastParticipatedAt:last?.startsAt??null,timezone:last?.timezone??null,records:events.slice(start,start+20),page:query.page,hasMore:events.length>start+20};}
export function projectParticipationMembers(people:ParticipationPerson[],events:Record[],memberKey:(id:string)=>string){
 const eligible=new Set(events.map(e=>e.id)),byId=new Map<string,{id:string;name:string;avatarUrl:string;events:Set<string>}>();let unclaimedCount=0;
 for(const person of people){if(!eligible.has(person.event_id))continue;if(!person.user_id){unclaimedCount++;continue;}const key=memberKey(person.user_id),member=byId.get(key)??{id:key,name:person.name??'',avatarUrl:safeAvatar(person.avatar_url??''),events:new Set<string>()};member.events.add(person.event_id);byId.set(key,member);}
 return {byId,unclaimedCount};
}
export function participationOverview(data:ReturnType<typeof projectParticipationCollection>,query:ParticipationFilters,people:ParticipationPerson[],memberKey:(id:string)=>string){
 const events=filterParticipation(data.events,query),{byId,unclaimedCount}=projectParticipationMembers(people,events,memberKey);
 const list=[...byId.values()].map(member=>{const last=events.find(e=>member.events.has(e.id))!;return {id:member.id,name:member.name,avatarUrl:member.avatarUrl,count:member.events.size,lastParticipatedAt:last.startsAt,timezone:last.timezone};})
  .sort((a,b)=>b.count-a.count||Date.parse(b.lastParticipatedAt)-Date.parse(a.lastParticipatedAt)||a.id.localeCompare(b.id));const start=(query.page-1)*20;
 return {periods:data.periods,categories:data.categories,activityCount:events.length,participationCount:list.reduce((n,member)=>n+member.count,unclaimedCount),memberCount:list.length,unclaimedCount,members:list.slice(start,start+20),page:query.page,hasMore:list.length>start+20};
}
