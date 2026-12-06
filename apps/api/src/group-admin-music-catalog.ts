import {randomUUID} from 'node:crypto';
import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {EmptyHttpQuery,AdminMusicCatalog,AdminMusicEntryCommand,AdminMusicEntryResult} from '@qgroup/contracts';
import {GroupPath,GroupRequestIdPath} from '@qgroup/contracts/http-paths';
import {DomainError,musicEntryKey,musicText,mergeMusicAliases,mergeMusicSelections,replaceMusicId,musicNameAliases,emptyMusicNames} from '@qgroup/domain';
import {z} from 'zod';
import {withApiError} from './error-display';
import {hash,type Security} from './security';
import {groupMemberRead,groupMutation,requireContextAdmin} from './group-security';
import {groupMusicCatalog,groupMusicCreatedIds} from './group-music-catalog-data';
import {groupMusicProfileActiveSQL} from './group-music-profile-data';
import {entryCategories} from './music-catalog-model';
import {normalizeMusicEntryNames} from './music-entry-names';
import {saveGroupMusicEntryNames,lockGroupMusicEntry,lockedGroupMusicEntries,removeGroupMusicEntryDocuments,retainGroupMusicEntryLocks} from './group-music-entry-documents';

const profiles=(db:DB,context:GroupContext)=>db.prepare(`SELECT p.id,p.revision FROM music_profiles p WHERE p.group_id=? AND ${groupMusicProfileActiveSQL()} ORDER BY p.id`).all(context.groupId) as {id:string;revision:number}[];
const conflict=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));
export function adminGroupMusicCatalog(db:DB,context:GroupContext,time:Date){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);const members=profiles(db,context),created=members.map(p=>({id:p.id,ids:groupMusicCreatedIds(db,context,p.id)})),counts=new Map<string,number>();for(const p of created)for(const id of p.ids)counts.set(id,(counts.get(id)??0)+1);
  const entries=groupMusicCatalog(db,context,time).entries.map(entry=>({...entry,creationCount:counts.get(entry.id)??0})),revision=hash(JSON.stringify([context.groupId,
   db.prepare('SELECT e.*,d.category,d.aliases_json,d.created_by,d.created_at_json,d.updated_at_json FROM music_entries e LEFT JOIN music_entry_details d ON d.group_id=e.group_id AND d.entry_id=e.id WHERE e.group_id=? ORDER BY e.id').all(context.groupId),
   db.prepare('SELECT * FROM music_selections WHERE group_id=? ORDER BY profile_id,position').all(context.groupId),members,created,
   db.prepare("SELECT payload_json FROM music_documents WHERE group_id=? AND kind='entry_names' ORDER BY position").all(context.groupId),
  ]));return AdminMusicCatalog.parse({entries,revision,categories:[...new Set(['领域',...entryCategories,...entries.map(e=>e.category)])]});
 });
}
function checkName(input:string,entries:z.infer<typeof AdminMusicCatalog>['entries'],id?:string){
 const name=musicText(input),key=musicEntryKey(name);if(!key||Array.from(name).length>24||/[\x00-\x1f\x7f]/.test(name))throw withApiError(new DomainError('ENTRY_NAME','詞條名稱須為 1–24 字，不可包含控制字元'));
 const duplicate=entries.find(e=>e.id!==id&&[e.name,...e.aliases].some(alias=>musicEntryKey(alias)===key));if(duplicate)throw new DomainError('ENTRY_EXISTS','已有「'+duplicate.name+'」詞條，請編輯既有詞條或合併',409);return name;
}
function replaceReferences(db:DB,context:GroupContext,source:string,target:string|undefined,stamp:string){
 let changed=0;retainGroupMusicEntryLocks(db,context);
 // Native author-derived creation lists must be captured before removing the term.
 for(const p of profiles(db,context)){
  const old=db.prepare('SELECT entry_id AS entryId,level FROM music_selections WHERE group_id=? AND profile_id=? ORDER BY position').all(context.groupId,p.id) as {entryId:string;level:number}[],created=groupMusicCreatedIds(db,context,p.id),selected=old.some(item=>item.entryId===source),owns=created.includes(source);if(!selected&&!owns)continue;
  if(selected){const next=mergeMusicSelections(old,source,target);db.prepare('DELETE FROM music_selections WHERE group_id=? AND profile_id=?').run(context.groupId,p.id);next.forEach((item,index)=>db.prepare('INSERT INTO music_selections(group_id,profile_id,entry_id,level,position) VALUES(?,?,?,?,?)').run(context.groupId,p.id,item.entryId,item.level,index));}
  if(owns){const next=replaceMusicId(created,source,target);db.prepare('DELETE FROM music_entry_creations WHERE group_id=? AND profile_id=?').run(context.groupId,p.id);next.forEach((entryId,index)=>db.prepare('INSERT INTO music_entry_creations(group_id,profile_id,entry_id,position) VALUES(?,?,?,?)').run(context.groupId,p.id,entryId,index));
   const legacy=db.prepare('SELECT created_entries_json FROM music_legacy_profiles WHERE group_id=? AND profile_id=?').get(context.groupId,p.id) as {created_entries_json:string}|undefined;if(legacy){const original=z.array(z.string()).parse(JSON.parse(legacy.created_entries_json));db.prepare('UPDATE music_legacy_profiles SET created_entries_json=? WHERE group_id=? AND profile_id=?').run(JSON.stringify(replaceMusicId(original,source,target)),context.groupId,p.id);}
  }db.prepare('UPDATE music_profiles SET revision=revision+1,updated_at=? WHERE group_id=? AND id=?').run(stamp,context.groupId,p.id);changed++;
 }retainGroupMusicEntryLocks(db,context);return changed;
}
export function saveAdminGroupMusicEntry(db:DB,context:GroupContext,input:z.infer<typeof AdminMusicEntryCommand>,time:Date){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);const current=adminGroupMusicCatalog(db,context,time);if(input.revision!==current.revision)throw withApiError(new DomainError('CATALOG_CHANGED','詞庫或會員選擇已有更新，請重新核對影響範圍後確認',409));
  const before=input.command==='create'?undefined:current.entries.find(e=>e.id===input.id);if(input.command!=='create'&&!before)throw withApiError(new DomainError('ENTRY_NOT_FOUND','詞條不存在或已刪除',404));
  const stamp=time.toISOString(),seconds=JSON.stringify(Math.trunc(time.getTime()/1000)),id=before?.id??'e_'+randomUUID().replaceAll('-','');let targetId='',affectedProfiles=0;
  if(input.command==='create'||input.command==='update'){
   const name=checkName(input.name,current.entries,before?.id),names=normalizeMusicEntryNames(input.names,before,name,current.entries,before?.id),aliases=musicNameAliases(name,names),category=before&&input.category===before.category?before.category:current.categories.includes(input.category.trim())?input.category.trim():'其他';
   if(input.command==='create'){db.prepare('INSERT INTO music_entries(group_id,id,name,kind) VALUES(?,?,?,?)').run(context.groupId,id,name,input.kind);db.prepare("INSERT INTO music_entry_details(group_id,entry_id,category,aliases_json,created_by,created_at_json,updated_at_json) VALUES(?,?,?,?,'admin',?,'null')").run(context.groupId,id,category,JSON.stringify(aliases),seconds);}
   else{db.prepare('UPDATE music_entries SET name=?,kind=? WHERE group_id=? AND id=?').run(name,input.kind,context.groupId,id);db.prepare("INSERT INTO music_entry_details(group_id,entry_id,category,aliases_json,created_by,created_at_json,updated_at_json) VALUES(?,?,?,?,'',?,?) ON CONFLICT(group_id,entry_id) DO UPDATE SET category=excluded.category,aliases_json=excluded.aliases_json,updated_at_json=excluded.updated_at_json").run(context.groupId,id,category,JSON.stringify(aliases),JSON.stringify(before!.createdAt??0),seconds);}
   if(input.names||before?.names)saveGroupMusicEntryNames(db,context,id,names);
  }else{
   const target=input.command==='merge'?current.entries.find(e=>e.id===input.toId):undefined;
   if(input.command==='merge'){
    if(input.id===input.toId)throw withApiError(new DomainError('MERGE_SELF','不能合併到同一詞條'));if(!target)throw withApiError(new DomainError('ENTRY_NOT_FOUND','目標詞條不存在或已刪除',404));targetId=target.id;
    const mergedAliases=mergeMusicAliases(target,before!);if(target.names||before!.names){const targetNames=target.names??emptyMusicNames();saveGroupMusicEntryNames(db,context,target.id,{...targetNames,aliases:mergedAliases.filter(alias=>![targetNames.zhHant,targetNames.zhHans,targetNames.english,targetNames.reading,targetNames.romaji].some(label=>musicEntryKey(label)===musicEntryKey(alias)))});}
    db.prepare("INSERT INTO music_entry_details(group_id,entry_id,category,aliases_json,created_by,created_at_json,updated_at_json) VALUES(?,?,?,?,'',?,'null') ON CONFLICT(group_id,entry_id) DO UPDATE SET aliases_json=excluded.aliases_json").run(context.groupId,target.id,target.category,JSON.stringify(mergedAliases),JSON.stringify(target.createdAt??0));
   }
   if(target&&lockedGroupMusicEntries(db,context).has(id))lockGroupMusicEntry(db,context,target.id);affectedProfiles=replaceReferences(db,context,id,target?.id,stamp);removeGroupMusicEntryDocuments(db,context,id);
   // The immutable global root ID proves source ownership before it is deleted.
   db.prepare("UPDATE migration_map SET status=?,target_id=? WHERE source='music' AND entity_type='entry' AND target_id=? AND EXISTS(SELECT 1 FROM music_entries e WHERE e.group_id=? AND e.id=migration_map.target_id)").run(target?'merged':'deleted',targetId||id,id,context.groupId);
   db.prepare('DELETE FROM music_entry_details WHERE group_id=? AND entry_id=?').run(context.groupId,id);db.prepare('DELETE FROM music_entries WHERE group_id=? AND id=?').run(context.groupId,id);
  }
  const result=AdminMusicEntryResult.parse({id,command:input.command,targetId,affectedProfiles}),actionId=Number(db.prepare('INSERT INTO music_catalog_actions(group_id,actor_id,actor_ref,command,entry_id,target_id,affected_profiles,created_at) VALUES(?,?,?,?,?,?,?,?)').run(context.groupId,context.actorId,'account:'+context.actorId,input.command,id,targetId,affectedProfiles,stamp).lastInsertRowid);return {result,actionId};
 },true);
}
export function readGroupAdminMusicEntryResult(db:DB,context:GroupContext,key:string){
 return withGroupTransaction(db,context,()=>{requireContextAdmin(context);const row=db.prepare(`SELECT a.actor_id,a.actor_ref,a.command,a.entry_id,a.target_id,a.affected_profiles,r.response_json FROM group_catalog_operations o
  JOIN music_catalog_actions a ON a.group_id=o.group_id AND a.id=o.action_id JOIN group_request_results r ON r.group_id=o.group_id AND r.user_id=o.user_id AND r.request_key=o.request_key
  WHERE o.group_id=? AND o.user_id=? AND o.request_key=?`).get(context.groupId,context.actorId,key) as {actor_id:string;actor_ref:string;command:string;entry_id:string;target_id:string;affected_profiles:number;response_json:string}|undefined;
  if(!row)return undefined;const result=AdminMusicEntryResult.parse(JSON.parse(row.response_json));if(row.actor_id!==context.actorId||row.actor_ref!=='account:'+context.actorId||result.command!==row.command||result.id!==row.entry_id||result.targetId!==row.target_id||result.affectedProfiles!==row.affected_profiles)throw conflict();return result;
 });
}
export function registerGroupAdminMusicCatalog(app:FastifyInstance,db:DB,security:Security,now:()=>Date){
 app.get('/api/v2/groups/:groupId/admin/music-entries',{exposeHeadRoute:false},async(request,reply)=>{const {groupId}=GroupPath.parse(request.params);EmptyHttpQuery.parse(request.query);reply.header('Cache-Control','no-store');return adminGroupMusicCatalog(db,groupMemberRead(db,security,request,groupId).context,now());});
 app.post('/api/v2/groups/:groupId/admin/music-entries',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(request,reply)=>{const {groupId}=GroupPath.parse(request.params),input=AdminMusicEntryCommand.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']),time=now();reply.header('Cache-Control','no-store');return db.transaction(()=>{let actionId:number|undefined;
  const result=groupMutation(db,security,request,reply,groupId,'POST admin/music-entries',input,context=>{const saved=saveAdminGroupMusicEntry(db,context,input,time);actionId=saved.actionId;return saved.result;},time,requireContextAdmin,(context,result)=>{const prior=readGroupAdminMusicEntryResult(db,context,key);if(!prior||JSON.stringify(prior)!==JSON.stringify(result))throw conflict();});
  const {context}=groupMemberRead(db,security,request,groupId);withGroupTransaction(db,context,()=>{requireContextAdmin(context);if(actionId!==undefined)db.prepare('INSERT INTO group_catalog_operations VALUES(?,?,?,?)').run(groupId,context.actorId,key,actionId);},true);return result;
 }).immediate();});
 app.get('/api/v2/groups/:groupId/admin/music-entry-operation-results/:requestId',{exposeHeadRoute:false},async(request,reply)=>{const {groupId,requestId}=GroupRequestIdPath.parse(request.params);EmptyHttpQuery.parse(request.query);reply.header('Cache-Control','no-store');const result=readGroupAdminMusicEntryResult(db,groupMemberRead(db,security,request,groupId).context,requestId);return result?{state:'completed' as const,result}:{state:'not_found' as const};});
}
