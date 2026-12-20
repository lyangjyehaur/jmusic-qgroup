import {REBUILD_SCHEMA_VERSION} from '@qgroup/database';
import type {FastifyRequest} from 'fastify';
import {createHash} from 'node:crypto';
import {migrateGroupIsolation,type DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import type {z} from 'zod';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {createOriginalPairedBackupReader} from './paired-backups';
import {readVerifiedGroupErasureJournal,type GroupErasureJournal,type GroupStoredIntent} from './group-erasure-journal';
import {decodeErasureJournal,type StoredIntent} from './erasure-journal';
import {createPrivacy} from './privacy';
import {replayGroupBackupPrivacy} from './group-music-erasure';
import {exportOriginalGroupMusic} from './group-music-export';
import {createLegacyMusicHistory,type LegacyHistoryConfig} from './legacy-music-history';
import {stringifyJson} from '../../../packages/runtime/src/strict-json';
import type {OriginalBackupStorage} from './admin-backups';

const historyFailure=()=>withApiError(new DomainError('BACKUP_UNAVAILABLE','歷史備份或來源無法驗證，已停止下載；請維運人員核對原始檔',503));
const unavailableFailure=()=>withApiError(new DomainError('BACKUP_UNAVAILABLE','目前未啟用持久配對備份',503));
const nativeFailure=()=>withApiError(new DomainError('BACKUP_UNAVAILABLE','備份或刪除紀錄無法驗證，已停止下載；請維運人員核對原始檔',503));
function projectionId(groupId:string,requestId:string,kind:string){
 const hash=createHash('sha256').update('original-offline-history:'+groupId+':'+kind+':'+requestId).digest('hex');
 return hash.slice(0,8)+'-'+hash.slice(8,12)+'-4'+hash.slice(13,16)+'-a'+hash.slice(17,20)+'-'+hash.slice(20,32);
}
/** Data-only replay DTOs after the current scoped journal has been verified.
 * They are never persisted, used for current authorization or sent externally. */
function originalHistoryIntents(entries:GroupStoredIntent[],groupId:string):StoredIntent[]{
 const result:StoredIntent[]=[];
 function music(entry:Extract<GroupStoredIntent,{version:4}>){
  if(entry.groupId!==groupId)return;
  result.push({version:2,kind:'admin_music',command:entry.command,actorRef:entry.actorRef,profiles:entry.profiles,entries:entry.entries,
   requestId:projectionId(groupId,entry.requestId,'music'),createdAt:entry.createdAt,secretHash:entry.secretHash,signature:entry.signature});
 }
 for(const entry of entries){
  if(!('version'in entry)||entry.version<=3){result.push(entry as StoredIntent);continue;}
  if(entry.version===4){music(entry);continue;}
  if(entry.version===6){
   if(entry.groupId!==groupId)throw Error('Original history erasure namespace differs');
   result.push({version:2,kind:'admin_music',command:entry.command,actorRef:entry.actorRef,profiles:entry.profiles,entries:entry.entries,requestId:entry.requestId,createdAt:entry.createdAt,secretHash:entry.secretHash,signature:entry.signature});continue;
  }
  if(entry.version===7){
   if(entry.groupId!==groupId)throw Error('Original personal history namespace differs');
   result.push({version:1,kind:entry.target,userId:entry.userId,profileId:entry.profileId,requestId:entry.requestId,createdAt:entry.createdAt,secretHash:entry.secretHash,signature:entry.signature});continue;
  }
  if(entry.version===5){
   for(const child of entry.music)music(child);
   result.push({version:1,kind:'account',userId:entry.userId,profileId:null,requestId:projectionId(groupId,entry.requestId,'account'),createdAt:entry.createdAt,secretHash:entry.secretHash,signature:entry.signature});
  }
 }
 return decodeErasureJournal(result.map(entry=>JSON.stringify(entry)+'\n').join(''));
}

export function originalBackupStorage(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,journal:GroupErasureJournal,now:()=>Date,legacy?:z.infer<typeof LegacyHistoryConfig>):OriginalBackupStorage{
 const groupId=originalAdministrationGroup(db,binding,request),paired=createOriginalPairedBackupReader(db,binding,request,journal,now),
  history=legacy?createLegacyMusicHistory(db,legacy,{binding,request}):undefined;
 return {
  list(){return {available:!!paired||!!history,backups:[...(paired?.list()??[]),...(history?.list()??[])]};},
  export(backup){
   let entries:GroupStoredIntent[];
   try{entries=readVerifiedGroupErasureJournal(db,journal);}
   catch{throw withApiError(new DomainError('ERASURE_RECOVERY_REQUIRED','刪除紀錄與資料庫無法核對，已停止匯出；請維運人員保全紀錄並完成重播',503));}
   if(!backup)return stringifyJson(exportOriginalGroupMusic(db,binding,request),2)+'\n';
   const original=originalHistoryIntents(entries,groupId);
   if(backup.startsWith('legacy-')){
    try{
     if(!history||!history.list().some(item=>item.id===backup))throw withApiError(new DomainError('BACKUP_NOT_FOUND','備份不存在，請更新清單',404));
     return stringifyJson(history.export(backup,original),2)+'\n';
    }catch(error){if(error instanceof DomainError&&error.code==='BACKUP_NOT_FOUND')throw error;throw historyFailure();}
   }
   if(!paired)throw unavailableFailure();
   let copy:DB|undefined;
   try{
    if(!paired.list().some(item=>item.id===backup))throw withApiError(new DomainError('BACKUP_NOT_FOUND','備份不存在或已超出保留期限，請更新清單',404));
    copy=paired.open(backup,entries);
    if([19,20,REBUILD_SCHEMA_VERSION].includes((copy.prepare('SELECT version FROM rebuild_schema').get() as {version:number}).version)){
     createPrivacy(copy,{read:()=>original,append(){throw Error('Read-only original history journal');}});
     // Only a verified disposable historical image is projected. No runtime,
     // source file, current credential or real outbox is imported or activated.
     migrateGroupIsolation(copy,{sourceId:'offline-original-history:'+backup,groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:original-export'},now());
    }else replayGroupBackupPrivacy(copy,entries);
    return stringifyJson(exportOriginalGroupMusic(db,binding,request,copy),2)+'\n';
   }catch(error){if(error instanceof DomainError&&error.code==='BACKUP_NOT_FOUND')throw error;throw nativeFailure();}
   finally{copy?.close();}
  },
 };
}
