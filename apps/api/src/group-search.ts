import type {FastifyInstance} from 'fastify';
import {requireGroupMember,requirePublicActivityGroup,requirePublicMusicCatalogGroup,readGroupPolicy,withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {SearchQuery,SearchResults} from '@qgroup/contracts';
import {GroupPath} from '@qgroup/contracts/http-paths';
import {createMusicSearch,createMusicSearchRank,DomainError,musicEntryKey} from '@qgroup/domain';
import {getGroupActivity,requireGroupActivityAccess} from './group-activities-repository';
import {getGroupProfile} from './group-music-repository';
import {groupMusicCatalogRows} from './group-music-catalog-data';
import {groupMusicNameJoins,groupMusicNameSQL,groupMusicProfileVisibleSQL} from './group-music-profile-data';
import {serializeMusicCatalogEntry,musicTextOrder} from './music-catalog-model';
import {requireGroupReady} from './group-security';
import {withApiError} from './error-display';
import type {Security} from './security';
import type {z} from 'zod';
const missing=()=>withApiError(new DomainError('GROUP_NOT_FOUND','找不到群空間或沒有存取權限',404));
function page<T>(items:T[],number:number){const start=(number-1)*10;return {items:items.slice(start,start+10),total:items.length,hasMore:items.length>start+10};}
function optional(resolve:()=>GroupContext){try{return resolve();}catch(error){if(error instanceof DomainError&&error.code==='GROUP_NOT_FOUND')return null;throw error;}}

/** Independent public policies do not confer membership. Resource invitations
 * cannot enumerate group-wide search or discover member identities. */
export function groupSearch(db:DB,groupId:string,userId:string|null,query:z.infer<typeof SearchQuery>,time:Date){
 requireGroupReady(db);
 return db.transaction(()=>{
  const member=userId?optional(()=>requireGroupMember(db,groupId,userId)):null;
  const activity=member??optional(()=>requirePublicActivityGroup(db,groupId)),catalog=member??optional(()=>requirePublicMusicCatalogGroup(db,groupId));
  if(!activity&&!catalog)throw missing();
  const key=musicEntryKey(query.q),number=(kind:string)=>query.group===kind?query.page:1;
  const policy=readGroupPolicy(db,(member??activity??catalog)!);
  const own=member?getGroupProfile(db,member):null;
  const permitted=!policy.policy.musicAccessRequired||!!own?.selections.length;
  const activityMatches=activity&&permitted?withGroupTransaction(db,activity,()=>{
   const rows=db.prepare("SELECT id,title,location,category FROM events WHERE group_id=? AND status!='deleted' ORDER BY starts_at DESC,id").all(groupId) as {id:string;title:string;location:string;category:string}[];
   return rows.filter(row=>{
    try{requireGroupActivityAccess(db,activity,row.id);}catch(error){if(error instanceof DomainError&&error.code==='NOT_FOUND')return false;throw error;}
    return [row.title,row.location,row.category].some(value=>musicEntryKey(value).includes(key));
   });
  }):[];
  const activityPage=page(activityMatches,number('activities'));
  // Search needs only catalog spelling and ranking. Do not load creator labels
  // or member names while constructing public term results.
  const entries=catalog?groupMusicCatalogRows(db,catalog).map(row=>serializeMusicCatalogEntry(row,new Map())).sort((a,b)=>b.count-a.count||musicTextOrder(a.name,b.name)):[],rank=createMusicSearchRank(entries);
  const music=entries.filter(entry=>Number.isFinite(rank(entry.id,query.q))).sort((a,b)=>rank(a.id,query.q)-rank(b.id,query.q)).map(({id,name,kind,category,names,translations})=>({id,name,kind,category,...names?{names,translations}:{}}));
  const access=!member?userId?'group_required':'login_required':!permitted||!own?'music_required':'ready';
  const profiles=access==='ready'?withGroupTransaction(db,member!,()=>db.prepare(`SELECT p.id,${groupMusicNameSQL} AS name FROM music_profiles p ${groupMusicNameJoins}
   WHERE p.group_id=? AND ${groupMusicProfileVisibleSQL()} ORDER BY name,p.id`).all(groupId) as {id:string;name:string}[]):[];
  const matchPeople=createMusicSearch(profiles),people=profiles.filter(profile=>matchPeople(profile.id,query.q));
  return SearchResults.parse({...query,activities:{...activityPage,items:activityPage.items.map(({id})=>{
   const {title,category,location,startsAt,timezone,phase,archived}=getGroupActivity(db,activity!,id,time);return {id,title,category,location,startsAt,timezone,phase,archived};
  })},music:page(music,number('music')),people:{...page(people,number('people')),access}});
 }).deferred();
}
export function registerGroupSearch(app:FastifyInstance,db:DB,security:Security,now:()=>Date){
 app.get('/api/v2/groups/:groupId/search',{exposeHeadRoute:false},async(request,reply)=>{
  const {groupId}=GroupPath.parse(request.params),query=SearchQuery.parse(request.query),device=security.scoped(request);reply.header('Cache-Control','no-store');
  return groupSearch(db,groupId,device.kind==='member'?device.id:null,query,now());
 });
}
