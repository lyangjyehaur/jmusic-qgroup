import type {GroupAdmission} from './group-admission';
import {randomUUID} from 'node:crypto';
import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {DiscoveryQuery,MusicEntryCommand,MusicEntryResult} from '@qgroup/contracts';
import {GroupPath,GroupActivityPath} from '@qgroup/contracts/http-paths';
import {DomainError,musicEntryKey,musicText} from '@qgroup/domain';
import {z} from 'zod';
import {withApiError} from './error-display';
import {groupMusicCatalog,myGroupMusicEntries,groupMusicEntryMembers,groupMusicCatalogRows,groupMusicEntryOwnership} from './group-music-catalog-data';
import {removeGroupMusicEntryDocuments,lockedGroupMusicEntries} from './group-music-entry-documents';
import {getGroupProfile,createGroupBlankProfile} from './group-music-repository';
import {entryCategories,musicCatalogRevision} from './music-catalog-model';
import {groupMemberRead,groupMutation} from './group-security';
import {authorizeGroupMusicResult,recordGroupMusicOperation} from './group-music-results';
import {groupActivityReadOptions,requireGroupOperationAccess} from './group-operation-access';
import {musicCatalogGroupContext} from './group-music-context';
import type {Security} from './security';

export function saveGroupMusicEntry(db:DB,context:GroupContext,input:z.infer<typeof MusicEntryCommand>,time:Date){
 return withGroupTransaction(db,context,()=>{const {profile,legacy,epoch}=groupMusicEntryOwnership(db,context);if(input.profileId!==(profile?.id??null)||input.musicEpoch!==epoch)throw withApiError(new DomainError('PROFILE_ERASED','成分已刪除、重建或移交，請重新核對目前成分',409));
  const all=groupMusicCatalogRows(db,context),before=input.command==='create'?undefined:all.find(e=>e.id===input.id);
  if(input.command!=='create'){
   if(!before)throw withApiError(new DomainError('ENTRY_NOT_FOUND','詞條不存在或已刪除',404));
   if(!profile||(before.created_by!==profile.id&&(!legacy||before.created_by!==legacy.legacy_key)))throw withApiError(new DomainError('ENTRY_FORBIDDEN','只能管理自己建立的詞條',403));
   if(lockedGroupMusicEntries(db,context).has(before.id))throw withApiError(new DomainError('ENTRY_CREATOR_LOCKED','已被其他人選用，建立者不能修改或刪除；請聯絡管理員維護',409));
   if(input.revision!==musicCatalogRevision(before))throw withApiError(new DomainError('ENTRY_CHANGED','詞條已有更新；輸入保留，請核對目前版本後再保存',409));
  }
  const id=before?.id??'e_'+randomUUID().replaceAll('-',''),stamp=time.toISOString();let changed=true,profileId=profile?.id;
  if(input.command==='delete'){
   if(before!.count)throw withApiError(new DomainError('ENTRY_SELECTED','已有人選用此詞條，不能刪除；選擇與熟悉度會保留',409));
   removeGroupMusicEntryDocuments(db,context,id);db.prepare('DELETE FROM music_entry_details WHERE group_id=? AND entry_id=?').run(context.groupId,id);db.prepare('DELETE FROM music_entries WHERE group_id=? AND id=?').run(context.groupId,id);
   for(const row of db.prepare('SELECT profile_id,created_entries_json FROM music_legacy_profiles WHERE group_id=?').all(context.groupId) as {profile_id:string;created_entries_json:string}[]){const list=z.array(z.string()).parse(JSON.parse(row.created_entries_json));if(list.includes(id))db.prepare('UPDATE music_legacy_profiles SET created_entries_json=? WHERE group_id=? AND profile_id=?').run(JSON.stringify(list.filter(value=>value!==id)),context.groupId,row.profile_id);}
  }else{
   const name=musicText(input.name);if(!musicEntryKey(name)||Array.from(name).length>24||/[\x00-\x1f\x7f]/.test(name))throw withApiError(new DomainError('ENTRY_NAME','詞條名稱須為 1–24 字，不可包含控制字元'));
   const duplicate=all.find(e=>e.id!==before?.id&&[e.name,...z.array(z.string()).parse(JSON.parse(e.aliases_json))].some(alias=>musicEntryKey(alias)===musicEntryKey(name)));if(duplicate)throw new DomainError('ENTRY_EXISTS','已有「'+duplicate.name+'」詞條，請選用既有詞條',409);
   let category=before&&input.category===before.category?before.category:entryCategories.includes(input.category.trim())?input.category.trim():'其他';
   if(input.command==='create'){
    const mine=myGroupMusicEntries(db,context);if(mine.createdCounts[input.kind]>=mine.limits[input.kind])throw withApiError(new DomainError('ENTRY_LIMIT',input.kind==='main'?'領域最多自建 2 個詞條':'細分最多自建 8 個詞條',409));
    if(input.kind==='main')category='领域';profileId??=createGroupBlankProfile(db,context,stamp);db.prepare('INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,?,?,?)').run(context.groupId,id,name,input.kind);db.prepare('INSERT INTO music_entry_details(group_id,entry_id,category,aliases_json,created_by,created_at_json,updated_at_json) VALUES(?,?,?,\'[]\',?,?,\'null\')').run(context.groupId,id,category,profileId,JSON.stringify(Math.trunc(time.getTime()/1000)));
    if(legacy){const list=z.array(z.string()).parse(JSON.parse(legacy.created_entries_json));db.prepare('UPDATE music_legacy_profiles SET created_entries_json=? WHERE group_id=? AND profile_id=?').run(JSON.stringify([...list,id]),context.groupId,profileId);}
   }else{
    changed=name!==before!.name||input.kind!==before!.kind||category!==before!.category;if(changed){db.prepare('UPDATE music_entries SET name=?,kind=? WHERE group_id=? AND id=?').run(name,input.kind,context.groupId,id);db.prepare('UPDATE music_entry_details SET category=?,updated_at_json=? WHERE group_id=? AND entry_id=?').run(category,JSON.stringify(Math.trunc(time.getTime()/1000)),context.groupId,id);}
   }
  }
  return {result:MusicEntryResult.parse({id,command:input.command,changed}),profileId:profileId!};
 },true);
}
export function registerGroupMusicCatalog(app:FastifyInstance,db:DB,security:Security,now:()=>Date,clientId?:string,admission?:GroupAdmission){
 app.get('/api/v2/groups/:groupId/music/catalog',async request=>{const {groupId}=GroupPath.parse(request.params);const {excludeRemoved}=DiscoveryQuery.parse(request.query);return groupMusicCatalog(db,musicCatalogGroupContext(db,security,request,groupId),now(),{admission,excludeRemoved:excludeRemoved==='1'});});
 app.get('/api/v2/groups/:groupId/music/entries/:id/members',groupActivityReadOptions,async request=>{const {groupId,id}=GroupActivityPath.parse(request.params),{context}=groupMemberRead(db,security,request,groupId);requireGroupOperationAccess(db,context,request);const {excludeRemoved}=DiscoveryQuery.parse(request.query);return groupMusicEntryMembers(db,context,id,clientId,{admission,excludeRemoved:excludeRemoved==='1'});});
 app.get('/api/v2/groups/:groupId/me/music/entries',async request=>{const {groupId}=GroupPath.parse(request.params);return myGroupMusicEntries(db,groupMemberRead(db,security,request,groupId).context);});
 app.post('/api/v2/groups/:groupId/me/music/entries',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(request,reply)=>{const {groupId}=GroupPath.parse(request.params),input=MusicEntryCommand.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']),time=now();return db.transaction(()=>{
  const result=groupMutation(db,security,request,reply,groupId,'POST me/music/entries',input,context=>saveGroupMusicEntry(db,context,input,time).result,time,()=>{},(context,result)=>{MusicEntryResult.parse(result);const receipt=db.prepare('SELECT profile_id FROM music_profile_receipts WHERE group_id=? AND user_id=? AND request_key=?').get(groupId,context.actorId,key) as {profile_id:string}|undefined;authorizeGroupMusicResult(db,context,receipt?.profile_id??'',input.musicEpoch);});
  const {context}=groupMemberRead(db,security,request,groupId),profileId=getGroupProfile(db,context)!.id;
  db.prepare('INSERT INTO music_profile_receipts(group_id,user_id,request_key,profile_id) VALUES(?,?,?,?) ON CONFLICT(group_id,user_id,request_key) DO NOTHING').run(groupId,context.actorId,key,profileId);
  recordGroupMusicOperation(db,context,key,profileId,'entries',input.musicEpoch);return result;
 }).immediate();});
}
