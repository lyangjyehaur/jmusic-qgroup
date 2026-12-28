import { sharedActivities } from './group-connections';
import {discoverySnapshot,type DiscoveryAccess} from './group-discovery-access';
import type {GroupAdmission} from './group-admission';
import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,readGroupAccountProfile,type DB,type GroupContext} from '@qgroup/database';
import {DiscoveryQuery,MusicSortQuery,MusicMatches,MusicComparison,MusicShareContext,LookupMusicProfile,MemberMusicProfile} from '@qgroup/contracts';
import {GroupPath,GroupMusicProfilePath} from '@qgroup/contracts/http-paths';
import {musicComparison,musicMatches,DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {matchingIdentity} from './music-match-data';
import {withMusicAvatar} from './music-identity';
import {getGroupProfile,groupMusicEpoch} from './group-music-repository';
import {groupMusicMatchData,requireGroupMusicProfile,resolveGroupMusicProfileId,groupMusicAvatars} from './group-music-match-data';
import {groupMemberRead,groupMemberWrite} from './group-security';
import {groupActivityReadOptions,groupQueryReadOptions,requireGroupOperationAccess} from './group-operation-access';
import type {Security} from './security';

export function groupMusicProfileCard(db:DB,context:GroupContext,target:string,clientId?:string,options?:DiscoveryAccess,time?:Date){
 return withGroupTransaction(db,context,()=>{
  const own=requireGroupMusicProfile(db,context);
  const access=discoverySnapshot(db,context,options);
  const otherId=resolveGroupMusicProfileId(db,context,target,access),{entries,members}=groupMusicMatchData(db,context,access),me=members.find(m=>m.id===own.id)!,other=members.find(m=>m.id===otherId)!;
  if(!me||!other)throw withApiError(new DomainError('NOT_FOUND','找不到成分或沒有存取權限',404));
  const owner=own.id===other.id,allowed=owner||musicMatches(me,members,entries).matches[0]?.member.id===other.id;
  const identity=withMusicAvatar(matchingIdentity(other,allowed,owner),groupMusicAvatars(db,context,clientId)),byId=new Map(entries.map(e=>[e.id,e]));
  const activities=time&&!owner?sharedActivities(db,context,time,options?.admission,otherId).get(otherId)??[]:undefined;
  return MemberMusicProfile.parse({...identity,...(activities?{sharedActivities:activities}:{}),selections:other.selections.map(s=>({...s,name:byId.get(s.entryId)!.name,kind:byId.get(s.entryId)!.kind}))});
 });
}
export function groupMusicComparison(db:DB,context:GroupContext,target:string,clientId?:string,options?:DiscoveryAccess){
 return withGroupTransaction(db,context,()=>{
  const profile=requireGroupMusicProfile(db,context);
  const access=discoverySnapshot(db,context,options);
  const otherId=resolveGroupMusicProfileId(db,context,target,access);if(profile.id===otherId)throw withApiError(new DomainError('COMPARE_SELF','這是你自己的成分，請選擇另一份成分',400));
  const {entries,members}=groupMusicMatchData(db,context,access),me=members.find(m=>m.id===profile.id)!,other=members.find(m=>m.id===otherId)!,allowed=!!me&&!!other&&musicMatches(me,members,entries).matches[0]?.member.id===other.id,avatars=groupMusicAvatars(db,context,clientId);
  if(!me||!other)throw withApiError(new DomainError('NOT_FOUND','找不到成分或沒有存取權限',404));
  return MusicComparison.parse({...musicComparison(me.selections,other.selections,entries),me:withMusicAvatar(matchingIdentity(me,true,true),avatars),other:withMusicAvatar(matchingIdentity(other,allowed),avatars)});
 });
}
export function groupMusicMatches(db:DB,context:GroupContext,sort:'rare'|'familiar',clientId?:string,access?:DiscoveryAccess,time?:Date){
 return withGroupTransaction(db,context,()=>{
  const profile=requireGroupMusicProfile(db,context),{entries,members}=groupMusicMatchData(db,context,access),me=members.find(m=>m.id===profile.id)!,result=me?musicMatches(me,members,entries,sort):null,avatars=groupMusicAvatars(db,context,clientId);
  if(!me||!result)throw withApiError(new DomainError('NOT_FOUND','找不到成分或沒有存取權限',404));
  const upcoming=time?sharedActivities(db,context,time,access?.admission):undefined;
  const expose=(row:typeof result.matches[number],index:number,sparse:boolean)=>({...(upcoming?.has(row.member.id)?{upcoming:true}:{}),member:withMusicAvatar(matchingIdentity(row.member,!sparse&&index===0),avatars),stats:row.stats,shared:row.shared,onlyTheirs:row.onlyTheirs});
  return MusicMatches.parse({me:withMusicAvatar(matchingIdentity(me,true,true),avatars),mine:musicComparison(me.selections,[],entries).mine,sort,matches:result.matches.map((row,index)=>expose(row,index,false)),sparseMatches:result.sparseMatches.map((row,index)=>expose(row,index,true))});
 });
}
export function groupMusicShare(db:DB,context:GroupContext,sort:'rare'|'familiar',access?:DiscoveryAccess){
 return withGroupTransaction(db,context,()=>{
  const profile=getGroupProfile(db,context),musicEpoch=groupMusicEpoch(db,context);if(!profile)return MusicShareContext.parse({profileId:null,musicEpoch,name:readGroupAccountProfile(db,context).nickname,contactQQ:'',contactSource:'',sort,topMatch:null});
  const {entries,members}=groupMusicMatchData(db,context,access),me=members.find(m=>m.id===profile.id)!,top=me?musicMatches(me,members,entries,sort).matches[0]:undefined;
  if(!me)throw withApiError(new DomainError('NOT_FOUND','找不到成分或沒有存取權限',404));
  return MusicShareContext.parse({profileId:profile.id,musicEpoch,name:me.name,contactQQ:me.contactQQ,contactSource:me.contactSource,sort,topMatch:top?{id:top.member.id,name:top.member.name,contactQQ:top.member.contactQQ,contactSource:top.member.contactSource,matchPercent:top.stats.matchPercent,sharedCount:top.stats.sharedCount}:null});
 });
}
export function registerGroupMusicMatches(app:FastifyInstance,db:DB,security:Security,clientId?:string,admission?:GroupAdmission,now=()=>new Date()){
 app.get('/api/v2/groups/:groupId/me/music/share',async request=>{const {groupId}=GroupPath.parse(request.params),{sort}=MusicSortQuery.parse(request.query);return groupMusicShare(db,groupMemberRead(db,security,request,groupId).context,sort,{admission});});
 app.get('/api/v2/groups/:groupId/music/matches',groupQueryReadOptions(db,security,'member',request=>GroupPath.parse(request.params)),async request=>{const {groupId}=GroupPath.parse(request.params),{context}=groupMemberRead(db,security,request,groupId);requireGroupOperationAccess(db,context,request);requireGroupMusicProfile(db,context);const {sort,excludeRemoved,connections}=MusicSortQuery.parse(request.query);return groupMusicMatches(db,context,sort,clientId,{admission,excludeRemoved:excludeRemoved==='1'},connections==='1'?now():undefined);});
 app.get('/api/v2/groups/:groupId/music/profiles/:id',groupActivityReadOptions,async request=>{const {groupId,id}=GroupMusicProfilePath.parse(request.params),{context}=groupMemberRead(db,security,request,groupId);requireGroupOperationAccess(db,context,request);const {excludeRemoved,connections}=DiscoveryQuery.parse(request.query);return groupMusicProfileCard(db,context,id,clientId,{admission,excludeRemoved:excludeRemoved==='1'},connections==='1'?now():undefined);});
 app.get('/api/v2/groups/:groupId/music/profiles/:id/comparison',groupActivityReadOptions,async request=>{const {groupId,id}=GroupMusicProfilePath.parse(request.params),{context}=groupMemberRead(db,security,request,groupId);requireGroupOperationAccess(db,context,request);const {excludeRemoved}=DiscoveryQuery.parse(request.query);return groupMusicComparison(db,context,id,clientId,{admission,excludeRemoved:excludeRemoved==='1'});});
 const options={config:{groupMusicAccess:'required' as const,rateLimit:{max:30,timeWindow:'1 minute'}}};
 app.post('/api/v2/groups/:groupId/music/compare',options,async request=>{const {groupId}=GroupPath.parse(request.params),{context}=groupMemberWrite(db,security,request,groupId);requireGroupOperationAccess(db,context,request);return groupMusicComparison(db,context,LookupMusicProfile.parse(request.body).query,clientId,{admission});});
 app.post('/api/v2/groups/:groupId/music/profiles/lookup',options,async request=>{const {groupId}=GroupPath.parse(request.params),{context}=groupMemberWrite(db,security,request,groupId);requireGroupOperationAccess(db,context,request);return groupMusicProfileCard(db,context,LookupMusicProfile.parse(request.body).query,clientId,{admission});});
}
