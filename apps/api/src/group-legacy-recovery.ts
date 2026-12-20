import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,requireGroupMember,type DB,type GroupContext} from '@qgroup/database';
import {legacyReceiptDigest} from '../../../packages/database/src/legacy-request-source';
import {LegacyBrowserSourceQuery,GroupLegacyRequestCheck,GroupLegacyBrowserSource,ActivityDraftResult,TimePollResult,
 CreateActivityDraft,SaveActivityDraft,RemoveActivityDraft,PublishActivityDraft,CreateTimePoll,VoteTimePoll,ManageTimePoll,
 SaveProfile,SaveMusicFields,SaveMusicContact,Profile,MusicFields,MusicContact,Onboarding,OnboardingCommand,
 MusicEntryCommand,MusicEntryResult,AnimeCreate,AnimeEdit,SaveMyAnime,AnimeResult,SaveNickname,AccountProfile} from '@qgroup/contracts';
import {GroupPath} from '@qgroup/contracts/http-paths';
import {DomainError} from '@qgroup/domain';
import type {z} from 'zod';
import {hash,type Security} from './security';
import {withApiError} from './error-display';
import {groupAuthorityScope,requireGroupReady,groupMemberRead} from './group-security';
import {authorizeGroupActivityResult,type GroupActivityOperation} from './group-activity-results';
import {authorizeGroupPollResult,type GroupPollOperation} from './group-time-poll-results';
import {authorizeGroupMusicResult} from './group-music-results';
import {requireGroupActivityAccess} from './group-activities-repository';
import {requireGroupPoll} from './group-time-poll-context';
import {requireGroupActivityMusicAccess} from './group-operation-access';
import {originalRequestSignature} from './legacy-local';
import {getGroupProfile,groupMusicEpoch} from './group-music-repository';
import {groupAnimeRow,requireGroupAnimeEditor} from './group-anime-data';
import {legacyActivityRequest} from './group-legacy-activity-request';

const unavailable=()=>withApiError(new DomainError('LEGACY_SOURCE_UNAVAILABLE','無法核對舊操作來源，請保全原紀錄；不能改用新版重送',409));
type Check=z.infer<typeof GroupLegacyRequestCheck>;
type Native={signature:string;kind:'activity';operation:GroupActivityOperation;id?:string}|{signature:string;kind:'poll';operation:GroupPollOperation;id?:string}|{signature:string;kind:'music';operation:'selection'|'fields'|'contact';epoch:number;profileId?:string}|{signature:string;kind:'onboarding';epoch:number}
 |{signature:string;kind:'entries';input:z.infer<typeof MusicEntryCommand>}
 |{signature:string;kind:'anime';operation:'create'|'edit';id?:string}
 |{signature:string;kind:'other-activity';musicAccessRequired?:false;authorize:NonNullable<ReturnType<typeof legacyActivityRequest>>['authorize']}
 |{signature:string;kind:'anime-personal';input:z.infer<typeof SaveMyAnime>}
 |{signature:string;kind:'nickname'};
function nativeRequest(input:Check):Native {
 const {method,path,data}=input;
 if(method==='PUT'&&path==='/api/v2/me/profile')return {kind:'nickname',signature:hash('v2:PUT:/api/v2/me/profile:'+JSON.stringify(SaveNickname.parse(data)))};
 const otherActivity=legacyActivityRequest(input);if(otherActivity)return {kind:'other-activity',...otherActivity};
 if(method==='POST'&&path==='/api/v2/me/music/entries'){
  const parsed=MusicEntryCommand.parse(data);return {kind:'entries',input:parsed,signature:hash('v2:music-entries:'+JSON.stringify(parsed))};
 }
 if(method==='POST'&&path==='/api/v2/me/anime'){
  const parsed=SaveMyAnime.parse(data);return {kind:'anime-personal',input:parsed,signature:'anime-personal:'+hash(JSON.stringify(parsed))};
 }
 const anime=/^\/api\/v2\/anime\/([^/]+)$/.exec(path);
 if(method==='POST'&&(path==='/api/v2/anime'||anime)){
  if(!anime){const parsed=AnimeCreate.parse(data);return {kind:'anime',operation:'create',signature:'anime-create:'+hash(JSON.stringify(parsed))};}
  const id=decodeURIComponent(anime[1]!),parsed=AnimeEdit.parse(data);return {kind:'anime',operation:'edit',id,signature:'anime-edit:'+hash(JSON.stringify({id,input:parsed}))};
 }
 if(method==='POST'&&path==='/api/v2/me/onboarding'){
  const parsed=OnboardingCommand.parse(data);
  return {kind:'onboarding',epoch:parsed.musicEpoch,signature:hash('v2:POST:/api/v2/me/onboarding:'+JSON.stringify(parsed))};
 }
 const authoring=/^\/api\/v2\/activities\/([^/]+)\/(draft|arrangements)(?:\/(publish|remove))?$/.exec(path);
 if(method==='POST'&&path==='/api/v2/activities/drafts'||authoring){
  let operation:GroupActivityOperation,parsed:unknown,id:string|undefined;
  if(!authoring){operation='create';parsed=CreateActivityDraft.parse(data);}
  else{
   id=authoring[1]!;
   if(method==='PUT'&&!authoring[3]){operation=authoring[2]==='draft'?'draft':'arrangement';parsed=SaveActivityDraft.parse(data);}
   else if(method==='POST'&&authoring[2]==='draft'&&authoring[3]==='publish'){operation='publish';parsed=PublishActivityDraft.parse(data);}
   else if(method==='POST'&&authoring[2]==='draft'&&authoring[3]==='remove'){operation='remove';parsed=RemoveActivityDraft.parse(data);}
   else throw unavailable();
  }
  return {kind:'activity',operation,id,signature:operation==='arrangement'?'activity-management:arrangement:'+encodeURIComponent(id!)+':'+hash(JSON.stringify(parsed)):'activity-draft:'+hash('v2:'+method+':'+path+':'+JSON.stringify(parsed))};
 }
 const poll=/^\/api\/v2\/time-polls\/([^/]+)\/(votes|manage)$/.exec(path);
 if(method==='POST'&&(path==='/api/v2/time-polls'||poll)){
  const operation:GroupPollOperation=!poll?'create':poll[2]==='votes'?'vote':'manage';
  const parsed=(!poll?CreateTimePoll:poll[2]==='votes'?VoteTimePoll:ManageTimePoll).parse(data);
  return {kind:'poll',operation,id:poll?.[1],signature:'time-poll:'+hash(method+':'+path+':'+JSON.stringify(parsed))};
 }
 if(method==='PUT'&&['/api/v2/me/music','/api/v2/me/music/fields','/api/v2/me/music/contact'].includes(path)){
  const operation=path.endsWith('/fields')?'fields':path.endsWith('/contact')?'contact':'selection',parsed=(operation==='selection'?SaveProfile:operation==='fields'?SaveMusicFields:SaveMusicContact).parse(data);
  return {kind:'music',operation,epoch:parsed.musicEpoch,profileId:'profileId' in parsed?parsed.profileId??undefined:undefined,signature:hash('v2:PUT:'+path+':'+JSON.stringify(parsed))};
 }
 throw unavailable();
}
function requireSourceStorage(db:DB){
 requireGroupReady(db);
 for(const table of ['group_legacy_browser_sources','group_legacy_request_sources']){
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))throw unavailable();
  for(const action of ['update','delete'])if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name=?").get(table+'_no_'+action))throw unavailable();
 }
 for(const name of ['group_legacy_browser_source_no_replace','group_legacy_request_source_no_replace'])if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name=?").get(name))throw unavailable();
}
function source(db:DB,namespace:Check['namespace']){
 requireSourceStorage(db);
 const row=db.prepare('SELECT b.source_id AS sourceId,b.group_id AS groupId,s.source_digest AS sourceDigest FROM group_legacy_browser_sources b JOIN group_migration_sources s ON s.source_id=b.source_id AND s.group_id=b.group_id WHERE b.namespace=?').get(namespace) as {sourceId:string;groupId:string;sourceDigest:string}|undefined;
 if(!row)throw unavailable();return row;
}
export function readLegacyBrowserSource(db:DB,userId:string,scope:string,namespace:Check['namespace'],groupId?:string){
 const authorized=groupId?requireGroupMember(db,groupId,userId):undefined,value=source(db,namespace);
 if(authorized&&value.groupId!==authorized.groupId)return withGroupTransaction(db,authorized,()=>null);
 const context=authorized??requireGroupMember(db,value.groupId,userId);
 return withGroupTransaction(db,context,()=>GroupLegacyBrowserSource.parse({...value,namespace,scope:groupAuthorityScope(scope,context)}));
}
/** Frozen provenance, exact original signature and current authorization are all
 * required. No receipt is rewritten, adopted or replayed by this reader. */
export function checkGroupLegacyRequest(db:DB,context:GroupContext,input:Check){
 const origin=source(db,input.namespace);
 if(context.authority!=='member'||origin.groupId!==context.groupId||origin.sourceId!==input.sourceId||origin.sourceDigest!==input.sourceDigest)throw unavailable();
 return withGroupTransaction(db,context,()=>{
  const protocol=input.namespace==='rebuild_v2'?nativeRequest(input):undefined;
  const proof=db.prepare('SELECT receipt_digest FROM group_legacy_request_sources WHERE group_id=? AND source_id=? AND user_id=? AND request_key=?').get(context.groupId,input.sourceId,context.actorId,input.requestKey) as {receipt_digest:string}|undefined;
  const row=db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM request_results WHERE user_id=? AND request_key=?').get(context.actorId,input.requestKey) as Parameters<typeof legacyReceiptDigest>[0]|undefined;
  if(!proof){if(row)throw unavailable();return {groupId:context.groupId,committed:false};}
  if(!row||legacyReceiptDigest(row)!==proof.receipt_digest||row.response_status!==200)throw unavailable();
  if(row.signature!==(protocol?.signature??originalRequestSignature(input.method,input.path,input.data)))throw withApiError(new DomainError('LEGACY_REQUEST_CONFLICT','原操作編號與內容不符，請保留原紀錄；不能改用新版操作重送',409));
  const raw:unknown=JSON.parse(row.response_json);
  if(protocol?.kind==='nickname'){
   if(!AccountProfile.strict().safeParse(raw).success)throw unavailable();
   return {groupId:context.groupId,committed:true};
  }
  if(protocol?.kind==='other-activity'){
   if(protocol.musicAccessRequired!==false)requireGroupActivityMusicAccess(db,context);const id=protocol.authorize(db,context,raw);
   return {groupId:context.groupId,committed:true,target:{kind:'activity' as const,id}};
  }
  if(protocol?.kind==='entries'){
   const result=MusicEntryResult.parse(raw),command=protocol.input;
   if(result.command!==command.command||(command.command!=='create'&&result.id!==command.id))throw unavailable();
   const receipt=db.prepare('SELECT profile_id FROM music_profile_receipts WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,input.requestKey) as {profile_id:string}|undefined;
   if(!receipt||command.profileId&&command.profileId!==receipt.profile_id)throw unavailable();
   authorizeGroupMusicResult(db,context,receipt.profile_id,command.musicEpoch);
   return {groupId:context.groupId,committed:true};
  }
  if(protocol?.kind==='anime'){
   const result=AnimeResult.parse(raw);if(protocol.id&&result.id!==protocol.id)throw unavailable();
   if(protocol.operation==='edit')requireGroupAnimeEditor(db,context,result.id);else groupAnimeRow(db,context,result.id);
   return {groupId:context.groupId,committed:true,target:{kind:'anime' as const,id:result.id}};
  }
  if(protocol?.kind==='anime-personal'){
   const result=AnimeResult.parse(raw),value=protocol.input,target=value.command==='sharing'?context.actorId:value.command==='watch'?value.entryId:value.songId;
   if(result.id!==target||result.revision!==value.revision+1)throw unavailable();
   if(value.command==='watch')groupAnimeRow(db,context,target);
   if(value.command==='skill'&&!db.prepare('SELECT 1 FROM anime_songs WHERE group_id=? AND id=?').get(context.groupId,target))throw unavailable();
   return {groupId:context.groupId,committed:true};
  }
  if(protocol?.kind==='onboarding'){
   const result=Onboarding.parse(raw);
   if(result.musicEpoch!==protocol.epoch||groupMusicEpoch(db,context)!==protocol.epoch||(getGroupProfile(db,context)?.id??null)!==(result.profile?.id??null))throw unavailable();
   return {groupId:context.groupId,committed:true};
  }
  if(protocol?.kind==='activity'){
   const result=ActivityDraftResult.parse(raw);if(protocol.id&&result.id!==protocol.id)throw unavailable();
   requireGroupActivityMusicAccess(db,context);authorizeGroupActivityResult(db,context,result,protocol.operation);
   return {groupId:context.groupId,committed:true,target:{kind:'activity' as const,id:result.id}};
  }
  if(protocol?.kind==='poll'){
   const result=TimePollResult.parse(raw);if(protocol.id&&result.id!==protocol.id)throw unavailable();
   requireGroupActivityMusicAccess(db,context);authorizeGroupPollResult(db,context,result,protocol.operation);
   return {groupId:context.groupId,committed:true,target:{kind:'poll' as const,id:result.id}};
  }
  if(protocol?.kind==='music'){
   const result=(protocol.operation==='selection'?Profile.unwrap():protocol.operation==='fields'?MusicFields:MusicContact).parse(raw),id='id' in result?result.id:result.profileId;
   if(protocol.profileId&&protocol.profileId!==id)throw unavailable();authorizeGroupMusicResult(db,context,id,protocol.epoch);
  }else if(raw&&typeof raw==='object'&&'id' in raw&&typeof raw.id==='string'){
   if('starts_at' in raw){requireGroupActivityMusicAccess(db,context);requireGroupActivityAccess(db,context,raw.id);return {groupId:context.groupId,committed:true,target:{kind:'activity' as const,id:raw.id}};}
   if('time_poll' in raw){requireGroupActivityMusicAccess(db,context);requireGroupPoll(db,context,raw.id);return {groupId:context.groupId,committed:true,target:{kind:'poll' as const,id:raw.id}};}
  }
  return {groupId:context.groupId,committed:true};
 });
}
export function registerGroupLegacyRecovery(app:FastifyInstance,db:DB,security:Security){
 app.get('/api/v2/me/legacy-browser/source',{exposeHeadRoute:false},async(request,reply)=>{
  const user=security.scopedMember(request),query=LegacyBrowserSourceQuery.parse(request.query);reply.header('Cache-Control','no-store');
  return readLegacyBrowserSource(db,user.id,user.scope,query.namespace,query.groupId);
 });
 app.post('/api/v2/groups/:groupId/me/legacy-requests/check',{bodyLimit:16*1024*1024,config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(request,reply)=>{
  const {groupId}=GroupPath.parse(request.params),input=GroupLegacyRequestCheck.parse(request.body);reply.header('Cache-Control','no-store');
  return db.transaction(()=>{security.memberWrite(request);const {context}=groupMemberRead(db,security,request,groupId);return checkGroupLegacyRequest(db,context,input);})();
 });
}
