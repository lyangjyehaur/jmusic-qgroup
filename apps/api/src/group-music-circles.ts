import {createHash} from 'node:crypto';
import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {MusicCirclesQuery,MusicCircles} from '@qgroup/contracts';
import {GroupPath} from '@qgroup/contracts/http-paths';
import {DomainError,type MatchEntry} from '@qgroup/domain';
import {withApiError} from './error-display';
import {groupMemberRead,groupAuthorityScope} from './group-security';
import {groupQueryReadOptions,requireGroupOperationAccess} from './group-operation-access';
import {groupMusicProfileVisibleSQL,groupMusicNameSQL,groupMusicNameJoins} from './group-music-profile-data';
import {groupMusicSourceOrderSQL,requireGroupMusicProfile,groupMusicAvatars} from './group-music-match-data';
import {getGroupProfile,groupMusicEpoch} from './group-music-repository';
import {withMusicAvatar} from './music-identity';
import {createCircleJobs} from './music-circle-jobs';
import type {CircleTask} from './music-circle-task';
import type {GroupMusicComputeBudget} from './music-compute-budget';
import type {Security} from './security';

function requireCircleProfile(db:DB,context:GroupContext){
 const profile=getGroupProfile(db,context);
 if(!profile)throw withApiError(new DomainError('MUSIC_PROFILE_REQUIRED','請先保存成分，再查看同好圈子',403));
 return profile;
}

/** This projection never reads contact, note, gender or external identity fields. */
export function groupCircleSource(db:DB,context:GroupContext,minLink:number){
 return withGroupTransaction(db,context,()=>{const profile=requireGroupMusicProfile(db,context),entries=db.prepare(`SELECT e.id,e.name,e.kind,0 AS count FROM music_entries e WHERE e.group_id=? ORDER BY ${groupMusicSourceOrderSQL('entry','e')}`).all(context.groupId) as MatchEntry[],picks=new Map<string,{entryId:string;level:number}[]>();
  for(const row of db.prepare(`SELECT s.profile_id,s.entry_id,s.level FROM music_selections s JOIN music_profiles p ON p.group_id=s.group_id AND p.id=s.profile_id WHERE s.group_id=? AND ${groupMusicProfileVisibleSQL()} ORDER BY ${groupMusicSourceOrderSQL('profile','p')},s.position`).all(context.groupId) as {profile_id:string;entry_id:string;level:number}[]){const list=picks.get(row.profile_id)??[];list.push({entryId:row.entry_id,level:row.level});picks.set(row.profile_id,list);}
  const members=(db.prepare(`SELECT p.id,${groupMusicNameSQL} AS name FROM music_profiles p ${groupMusicNameJoins} WHERE p.group_id=? AND ${groupMusicProfileVisibleSQL()} ORDER BY ${groupMusicSourceOrderSQL('profile','p')}`).all(context.groupId) as {id:string;name:string}[]).map(member=>({...member,selections:picks.get(member.id)??[]}));
  const task:CircleTask={members,entries,minLink},musicEpoch=groupMusicEpoch(db,context),version=createHash('sha256').update(JSON.stringify([context.groupId,profile.id,musicEpoch,task])).digest('hex');return {task,profileId:profile.id,musicEpoch,version};
 });
}
export function registerGroupMusicCircles(app:FastifyInstance,db:DB,security:Security,budgets:GroupMusicComputeBudget,clientId?:string){
 const jobs=createCircleJobs();app.addHook('onClose',async()=>jobs.close());
 app.get('/api/v2/groups/:groupId/music/circles',groupQueryReadOptions(db,security,'member',request=>GroupPath.parse(request.params)),async(request,reply)=>{
  const {groupId}=GroupPath.parse(request.params),{context}=groupMemberRead(db,security,request,groupId);
  requireGroupOperationAccess(db,context,request);requireCircleProfile(db,context);
  const {minLink}=MusicCirclesQuery.parse(request.query),budget=budgets.forGroup(groupId);
  const snapshot=(admit=false)=>{const {user,context}=groupMemberRead(db,security,request,groupId);return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);requireGroupMusicProfile(db,context);if(admit)jobs.available(budget);return {context,userId:user.id,scope:groupAuthorityScope(user.scope,context),...groupCircleSource(db,context,minLink)};});};
  const before=snapshot(true),controller=new AbortController(),abort=()=>controller.abort(),disconnected=()=>{if(!reply.raw.writableEnded)abort();};request.raw.once('aborted',abort);reply.raw.once('close',disconnected);
  try{const result=await jobs.run(before.task,controller.signal,budget),current=snapshot();return withGroupTransaction(db,before.context,()=>{
   if(current.userId!==before.userId||current.scope!==before.scope||current.profileId!==before.profileId||current.version!==before.version)throw withApiError(new DomainError('CIRCLE_SOURCE_CHANGED','成分或詞庫已變更，請重新分析同好圈子',409));
   const avatars=groupMusicAvatars(db,current.context,clientId);reply.header('Cache-Control','no-store').header('Vary','Cookie');return MusicCircles.parse({...result,clusters:result.clusters.map(cluster=>({...cluster,members:cluster.members.map(member=>withMusicAvatar(member,avatars))})),singleMembers:result.singleMembers.map(member=>withMusicAvatar(member,avatars))});
  });}finally{request.raw.removeListener('aborted',abort);reply.raw.removeListener('close',disconnected);}
 });
}
