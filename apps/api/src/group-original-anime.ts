import {z} from 'zod';
import type {FastifyRequest} from 'fastify';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {AnimeCreate,AnimeEdit,AnimeResult,SaveMyAnime,AnimeSearch,AnimeSearchQuery,AnimeThemeSearch,AnimeThemePreview,AnimeThemeQuery} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {hash,type Security} from './security';
import {withApiError} from './error-display';
import {isOriginalGroupRequest} from './group-original-request';
import {originalGroupSource} from './group-original-source';
import {checkGroupLegacyRequest} from './group-legacy-recovery';
import {groupMemberRead,groupMemberWrite} from './group-security';
import {groupAnimeRow,canEditGroupAnime} from './group-anime-data';
import {createGroupAnime,editGroupAnime,saveMyGroupAnime,recordGroupAnimeResult,readGroupAnimeResult,type AnimeOperation} from './group-anime-write';
import {assertRevision,checkThemeSource,themeSelectionKey,type ThemeData} from './anime-model';
import type {AnimeProvider} from './anime-provider';

const conflict=()=>withApiError(new DomainError('ANIME_REQUEST_CHANGED','這次操作與原請求不同，請重新讀取後再操作。',409));
const unavailable=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));
type Receipt={user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string};
type Input=z.infer<typeof AnimeCreate>|z.infer<typeof AnimeEdit>|z.infer<typeof SaveMyAnime>;
const signature=(operation:AnimeOperation,input:Input,id?:string)=>'anime-'+operation+':'+hash(JSON.stringify(operation==='edit'?{id,input}:input));

function originalWrite(db:DB,security:Security,request:FastifyRequest,groupId:string){
 if(!isOriginalGroupRequest(db,request,groupId))throw Error('Original anime requires a bound original request');
 return groupMemberWrite(db,security,request,groupId);
}
function originalRead(db:DB,security:Security,request:FastifyRequest,groupId:string){
 if(!isOriginalGroupRequest(db,request,groupId))throw Error('Original anime requires a bound original request');
 return groupMemberRead(db,security,request,groupId);
}
export function originalAnimeEditor(db:DB,context:GroupContext,id:string){
 const value=groupAnimeRow(db,context,id);
 if(!canEditGroupAnime(context,value))throw withApiError(new DomainError('ANIME_EDIT_FORBIDDEN','只有管理員或建立者可以修正這個番劇詞條與關聯歌曲。',403));
 return value;
}
function authorize(db:DB,context:GroupContext,operation:AnimeOperation,id?:string){
 if(operation==='edit')originalAnimeEditor(db,context,id!);
}
/** Exact legacy input and frozen provenance allow adoption on the original
 * request only. No opaque receipt is assigned to a resource during migration. */
function previous(db:DB,context:GroupContext,request:FastifyRequest,operation:AnimeOperation,input:Input,id?:string){
 return withGroupTransaction(db,context,()=>{
  authorize(db,context,operation,id);
  const key=z.string().uuid().parse(request.headers['idempotency-key']),expected=signature(operation,input,id);
  const old=db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM request_results WHERE user_id=? AND request_key=?').get(context.actorId,key) as Receipt|undefined;
  const saved=db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as Receipt|undefined;
  if(old&&old.signature!==expected||saved&&saved.signature!==expected)throw conflict();
  if(!old){if(saved)throw unavailable();return undefined;}
  if(old.response_status!==200||saved&&JSON.stringify(saved)!==JSON.stringify(old))throw unavailable();
  const proof=db.prepare('SELECT 1 FROM group_legacy_request_sources WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key);
  if(proof){
   const source=originalGroupSource(db);if(!source||source.groupId!==context.groupId)throw unavailable();
   const path=operation==='personal'?'/api/v2/me/anime':operation==='edit'?'/api/v2/anime/'+encodeURIComponent(id!):'/api/v2/anime';
   checkGroupLegacyRequest(db,context,{namespace:'rebuild_v2',sourceId:source.sourceId,sourceDigest:source.sourceDigest,requestKey:key,method:'POST',path,data:input});
  }else if(!saved||!readGroupAnimeResult(db,context,key))throw unavailable();
  const result=AnimeResult.parse(JSON.parse(old.response_json));
  if(!saved){
   db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(context.groupId,old.user_id,key,old.signature,old.response_json,old.response_status,old.created_at);
   db.prepare("UPDATE group_request_result_scopes SET scope_kind='group',group_id=? WHERE user_id=? AND request_key=? AND scope_kind='unresolved'").run(context.groupId,context.actorId,key);
  }
  if(!db.prepare('SELECT 1 FROM group_anime_operations WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key))
   recordGroupAnimeResult(db,context,key,operation,input.command,result);
  const verified=readGroupAnimeResult(db,context,key);if(!verified||JSON.stringify(verified)!==JSON.stringify(result))throw unavailable();
  return result;
 },true);
}
function complete(db:DB,context:GroupContext,request:FastifyRequest,operation:AnimeOperation,input:Input,work:()=>z.infer<typeof AnimeResult>,id?:string){
 return withGroupTransaction(db,context,()=>{
  const replay=previous(db,context,request,operation,input,id);if(replay)return replay;
  const result=work(),key=z.string().uuid().parse(request.headers['idempotency-key']);
  // The original create/personal receipt omits sourceComplete; the original
  // HTTP result still parses its default. Keep that exact storage protocol.
  const raw=operation==='edit'?result:{id:result.id,revision:result.revision,duplicate:result.duplicate};
  const json=JSON.stringify(raw),stamp=new Date().toISOString(),requestSignature=signature(operation,input,id);
  db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(context.actorId,key,requestSignature,json,200,stamp);
  db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(context.groupId,context.actorId,key,requestSignature,json,200,stamp);
  db.prepare("INSERT INTO group_request_result_scopes VALUES(?,?,'group',?)").run(context.actorId,key,context.groupId);
  recordGroupAnimeResult(db,context,key,operation,input.command,result);
  return AnimeResult.parse(raw);
 },true);
}
const accountChanged=()=>withApiError(new DomainError('ACCOUNT_CHANGED','目前帳號已變更，請重新讀取。',409));

export async function createOriginalAnime(db:DB,security:Security,request:FastifyRequest,groupId:string,input:z.infer<typeof AnimeCreate>,now:()=>Date,provider:AnimeProvider){
 const initial=originalWrite(db,security,request,groupId),replay=previous(db,initial.context,request,'create',input);if(replay)return replay;
 let imported:Awaited<ReturnType<AnimeProvider['subject']>>|undefined;
 if(input.command==='import'){
  try{imported=await provider.subject(input.sourceId);if(imported.entry.sourceId!==input.sourceId)throw Error('Mismatched subject');}
  catch{throw withApiError(new DomainError('ANIME_SOURCE_UNAVAILABLE','無法取得番劇資料，尚未新增；請重試或改用手動新增。',503));}
 }
 return db.transaction(()=>{
  const current=originalWrite(db,security,request,groupId);if(current.user.id!==initial.user.id)throw accountChanged();
  return complete(db,current.context,request,'create',input,()=>createGroupAnime(db,current.context,input,now(),imported));
 }).immediate();
}
export async function editOriginalAnime(db:DB,security:Security,request:FastifyRequest,groupId:string,id:string,input:z.infer<typeof AnimeEdit>,provider:AnimeProvider){
 const initial=originalWrite(db,security,request,groupId);originalAnimeEditor(db,initial.context,id);
 const replay=previous(db,initial.context,request,'edit',input,id);if(replay)return replay;
 let source:Awaited<ReturnType<AnimeProvider['subject']>>|undefined,themes:ThemeData|undefined;
 if(input.command==='source'){
  const value=groupAnimeRow(db,initial.context,id);assertRevision(value.revision,input.revision);
  if(value.source_id!==null&&value.source_id!==input.sourceId)checkThemeSource(value,'bgm_'+input.sourceId);
  try{source=await provider.subject(input.sourceId);if(source.entry.sourceId!==input.sourceId)throw Error('Mismatched subject');}
  catch{throw withApiError(new DomainError('ANIME_SOURCE_UNAVAILABLE','無法取得番劇資料，尚未新增；請重試或改用手動新增。',503));}
 }
 if(input.command==='themes'){
  const value=groupAnimeRow(db,initial.context,id);assertRevision(value.revision,input.revision);checkThemeSource(value,input.sourceId);
  if(!input.selectedKeys.length)throw withApiError(new DomainError('ANIME_SELECTION_REQUIRED','請先檢索並勾選要加入的歌曲。',400));
  try{themes=await provider.themes(input.sourceId);if(themes.candidate.sourceId!==input.sourceId)throw Error('Mismatched theme source');}
  catch{throw withApiError(new DomainError('ANIME_SOURCE_UNAVAILABLE','無法取得歌曲資料，尚未匯入；請重試或手動補充。',503));}
 }
 return db.transaction(()=>{
  const current=originalWrite(db,security,request,groupId);if(current.user.id!==initial.user.id)throw accountChanged();
  originalAnimeEditor(db,current.context,id);
  return complete(db,current.context,request,'edit',input,()=>editGroupAnime(db,current.context,id,input,source,themes),id);
 }).immediate();
}
export function saveOriginalAnime(db:DB,security:Security,request:FastifyRequest,groupId:string,input:z.infer<typeof SaveMyAnime>){
 return db.transaction(()=>{
  const {context}=originalWrite(db,security,request,groupId);
  return complete(db,context,request,'personal',input,()=>saveMyGroupAnime(db,context,input));
 }).immediate();
}

export async function searchOriginalAnime(db:DB,security:Security,request:FastifyRequest,groupId:string,input:z.infer<typeof AnimeSearchQuery>,provider:AnimeProvider){
 originalRead(db,security,request,groupId);
 try{const entries=await provider.search(input.term);originalRead(db,security,request,groupId);return AnimeSearch.parse({available:true,entries,message:''});}
 catch{originalRead(db,security,request,groupId);return AnimeSearch.parse({available:false,entries:[],message:'番劇搜尋暫時無法使用，可以手動新增，稍後再搜尋。'});}
}
export async function searchOriginalAnimeThemes(db:DB,security:Security,request:FastifyRequest,groupId:string,id:string,input:z.infer<typeof AnimeSearchQuery>,provider:AnimeProvider){
 const editor=()=>originalAnimeEditor(db,originalRead(db,security,request,groupId).context,id);editor();
 try{const candidates=await provider.themeSearch(input.term);editor();return AnimeThemeSearch.parse({available:true,candidates,message:''});}
 catch{editor();return AnimeThemeSearch.parse({available:false,candidates:[],message:'主題曲搜尋暫時無法使用，可以手動補充歌曲。'});}
}
export async function previewOriginalAnimeThemes(db:DB,security:Security,request:FastifyRequest,groupId:string,id:string,input:z.infer<typeof AnimeThemeQuery>,provider:AnimeProvider){
 const editor=()=>originalAnimeEditor(db,originalRead(db,security,request,groupId).context,id);
 checkThemeSource(editor(),input.sourceId);
 try{
  const result=await provider.themes(input.sourceId);checkThemeSource(editor(),input.sourceId);if(result.candidate.sourceId!==input.sourceId)throw Error('Mismatched theme source');
  return AnimeThemePreview.parse({available:true,...result,songs:[...new Map(result.songs.map((song,index)=>{const selectionKey=themeSelectionKey(result,index);return [selectionKey,{...song,selectionKey}] as const;})).values()],message:''});
 }catch{checkThemeSource(editor(),input.sourceId);return AnimeThemePreview.parse({available:false,candidate:null,songs:[],message:'無法取得這部作品的歌曲資料，可以重試或手動補充。'});}
}
