import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,requireGroupMember,requirePublicMusicCatalogGroup,requireGroupTask,assertGroupSchema,type DB,type GroupContext} from '@qgroup/database';
import {EmptyHttpQuery,MusicTrend,MusicTrendMembers,MusicTrendPoint} from '@qgroup/contracts';
import {GroupPath} from '@qgroup/contracts/http-paths';
import {DomainError,musicTrendPoints,type TrendPoint} from '@qgroup/domain';
import {withApiError} from './error-display';
import {groupMusicCatalogRows,groupMusicCatalog} from './group-music-catalog-data';
import {groupMusicSourceOrderSQL,groupMusicAvatars,requireGroupMusicProfile} from './group-music-match-data';
import {groupMusicProfileVisibleSQL,groupMusicNameSQL,groupMusicNameJoins} from './group-music-profile-data';
import {musicTrendIntegerTime as integerTime,musicTrendInterval as interval,musicTrendKeep as keep,musicTrendNativeKind as nativeKind} from './music-trend-model';
import {withMusicAvatar} from './music-identity';
import {groupMemberRead,requireGroupReady} from './group-security';
import {groupQueryReadOptions,requireGroupOperationAccess} from './group-operation-access';
import {activityViewer} from './activity-roster';
import type {Security} from './security';
const denied=()=>withApiError(new DomainError('NOT_FOUND','找不到趨勢或沒有存取權限',404));
function readAudience(context:GroupContext){if(!['member','catalog_public'].includes(context.authority))throw denied();}
export function groupMusicTrendCounts(db:DB,context:GroupContext){
 return withGroupTransaction(db,context,()=>{if(context.authority==='scheduler'?context.taskKind!=='music_trend':!['member','catalog_public'].includes(context.authority))throw denied();const counts=new Map<string,number>();for(const row of db.prepare(`SELECT s.entry_id FROM music_selections s JOIN music_profiles p ON p.group_id=s.group_id AND p.id=s.profile_id WHERE s.group_id=? AND ${groupMusicProfileVisibleSQL()} ORDER BY ${groupMusicSourceOrderSQL('profile','p')},s.position`).all(context.groupId) as {entry_id:string}[])counts.set(row.entry_id,(counts.get(row.entry_id)??0)+1);return Object.fromEntries(counts);});
}
export function groupMusicTrendHistory(db:DB,context:GroupContext){
 return withGroupTransaction(db,context,()=>{if(context.authority==='scheduler'?context.taskKind!=='music_trend':!['member','catalog_public'].includes(context.authority))throw denied();return (db.prepare("SELECT payload_json FROM music_documents WHERE group_id=? AND kind IN ('trend',?) ORDER BY CASE kind WHEN 'trend' THEN 0 ELSE 1 END,position").all(context.groupId,nativeKind) as {payload_json:string}[]).flatMap(row=>{const raw=JSON.parse(row.payload_json) as {t?:unknown;counts?:unknown},t=integerTime(raw.t);if(t===null)return [];const point=MusicTrendPoint.safeParse({t,counts:raw.counts??{}});if(!point.success)throw withApiError(new DomainError('TREND_HISTORY_INVALID','趨勢快照格式不符，請管理員核對匯入資料；原始資料仍保留',409));return [point.data];}).slice(-keep) as TrendPoint[];});
}
export function groupMusicTrendProfiles(db:DB,context:GroupContext){
 return withGroupTransaction(db,context,()=>{readAudience(context);return (db.prepare(`SELECT p.id,${groupMusicNameSQL} AS name,l.fields_json,c.created_at FROM music_profiles p ${groupMusicNameJoins} LEFT JOIN music_profile_creation c ON c.group_id=p.group_id AND c.profile_id=p.id WHERE p.group_id=? AND ${groupMusicProfileVisibleSQL()} ORDER BY ${groupMusicSourceOrderSQL('profile','p')}`).all(context.groupId) as {id:string;name:string;fields_json:string|null;created_at:string|null}[]).map(row=>({id:row.id,name:row.name,createdAt:row.fields_json!==null?integerTime((JSON.parse(row.fields_json) as {createdAt?:unknown}).createdAt):row.created_at&&Number.isFinite(Date.parse(row.created_at))?Math.trunc(Date.parse(row.created_at)/1000):null}));});
}
export function readGroupMusicTrend(db:DB,context:GroupContext,time:Date){
 return withGroupTransaction(db,context,()=>{readAudience(context);const counts=groupMusicTrendCounts(db,context),members=groupMusicTrendProfiles(db,context),rows=groupMusicCatalogRows(db,context),asOf=time.getTime()/1000,entries=rows.map(row=>({id:row.id,name:row.name,kind:row.kind,category:row.category,count:counts[row.id]??0,createdAt:integerTime(JSON.parse(row.created_at_json))})),recent=(days:number)=>({entries:entries.filter(e=>e.createdAt!==null&&e.createdAt>asOf-days*86400).length,members:members.filter(p=>p.createdAt!==null&&p.createdAt>asOf-days*86400).length}),stats=groupMusicCatalog(db,context,time).stats;
  return MusicTrend.parse({points:musicTrendPoints(groupMusicTrendHistory(db,context),counts,asOf),intervalSeconds:interval,asOf,entries:entries.map(({id,name,kind})=>({id,name,kind})),recentEntries:[...entries].sort((a,b)=>(b.createdAt??0)-(a.createdAt??0)).slice(0,8),recent24h:{entries:stats.recentEntries24h,members:stats.recentMembers24h},new7d:recent(7),totals:{entries:entries.length,members:members.length}});
 });
}
/** Scheduler-only aggregate write; members/public readers cannot invoke sampling. */
export function sampleGroupMusicTrend(db:DB,context:GroupContext,time:Date){
 return withGroupTransaction(db,context,()=>{if(context.authority!=='scheduler'||context.taskKind!=='music_trend')throw denied();const t=Math.trunc(time.getTime()/1000),last=groupMusicTrendHistory(db,context).at(-1);if(!Number.isSafeInteger(t))throw Error('Invalid trend sample time');if(last&&t-last.t<interval-30)return false;
  db.prepare('INSERT INTO music_documents(group_id,kind,position,payload_json) VALUES(?,?,?,?)').run(context.groupId,nativeKind,t,JSON.stringify({t,counts:groupMusicTrendCounts(db,context)}));db.prepare('DELETE FROM music_documents WHERE group_id=? AND kind=? AND position NOT IN (SELECT position FROM music_documents WHERE group_id=? AND kind=? ORDER BY position DESC LIMIT ?)').run(context.groupId,nativeKind,context.groupId,nativeKind,keep);return true;
 },true);
}
export function sampleActiveGroupMusicTrends(db:DB,time:Date,onError:(groupId:string,error:unknown)=>void){
 assertGroupSchema(db);const groups=db.prepare("SELECT id FROM groups WHERE status='active' ORDER BY id").all() as {id:string}[];for(const {id} of groups)try{sampleGroupMusicTrend(db,requireGroupTask(db,id,'music_trend'),time);}catch(error){onError(id,error);}
}
export function startGroupMusicTrendSampler(db:DB,now:()=>Date,onError:(groupId:string|undefined,error:unknown)=>void,beforeSample:()=>void=()=>{}){
 assertGroupSchema(db);let stopped=false,timer:ReturnType<typeof setTimeout>;
 const tick=()=>{try{beforeSample();sampleActiveGroupMusicTrends(db,now(),onError);}catch(error){onError(undefined,error);}};
 const schedule=()=>{const time=now().getTime(),delay=Math.max(5000,(Math.floor(time/(interval*1000))+1)*interval*1000-time);timer=setTimeout(()=>{if(stopped)return;tick();schedule();},delay);timer.unref();};
 tick();schedule();return ()=>{stopped=true;clearTimeout(timer);};
}
export function registerGroupMusicTrend(app:FastifyInstance,db:DB,security:Security,now:()=>Date,clientId?:string){
 app.get('/api/v2/groups/:groupId/music/trend',async request=>{const {groupId}=GroupPath.parse(request.params);EmptyHttpQuery.parse(request.query);requireGroupReady(db);const userId=activityViewer(security,request);let context:GroupContext|undefined;if(userId)try{context=requireGroupMember(db,groupId,userId);}catch(error){if(!(error instanceof DomainError)||error.code!=='GROUP_NOT_FOUND')throw error;}return readGroupMusicTrend(db,context??requirePublicMusicCatalogGroup(db,groupId),now());});
 app.get('/api/v2/groups/:groupId/music/trend/members',groupQueryReadOptions(db,security,'member',request=>GroupPath.parse(request.params)),async request=>{const {groupId}=GroupPath.parse(request.params);EmptyHttpQuery.parse(request.query);const {context}=groupMemberRead(db,security,request,groupId);return withGroupTransaction(db,context,()=>{requireGroupOperationAccess(db,context,request);requireGroupMusicProfile(db,context);const avatars=groupMusicAvatars(db,context,clientId);return MusicTrendMembers.parse({members:groupMusicTrendProfiles(db,context).sort((a,b)=>(b.createdAt??0)-(a.createdAt??0)).slice(0,8).map(p=>withMusicAvatar(p,avatars))});});});
}
