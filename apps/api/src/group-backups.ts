import type {FastifyInstance} from 'fastify';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {EmptyHttpQuery,MusicBackupQuery,MusicBackups} from '@qgroup/contracts';
import {GroupPath} from '@qgroup/contracts/http-paths';
import {DomainError} from '@qgroup/domain';
import {stringifyJson} from '../../../packages/runtime/src/strict-json';
import {groupMemberRead,requireContextAdmin} from './group-security';
import type {Security} from './security';
import {withApiError} from './error-display';
import {groupErasureJournal,readVerifiedGroupErasureJournal,type GroupErasureJournal,type GroupStoredIntent} from './group-erasure-journal';
import {createGroupPairedBackups,type GroupPairedBackups} from './paired-backups';
import {createGroupMusicPrivacy} from './group-music-erasure';
import {exportGroupMusic} from './group-music-export';
const blocked=()=>withApiError(new DomainError('BACKUP_UNAVAILABLE','備份或刪除紀錄無法驗證，已停止下載；請維運人員核對原始檔',503));
function historyProjection(db:DB,context:GroupContext,backups:GroupPairedBackups,id:string,entries:GroupStoredIntent[]){
 const copy=backups.open(id,entries);try{
  if(!copy.prepare('SELECT 1 FROM groups WHERE id=?').get(context.groupId))return undefined;
  createGroupMusicPrivacy(copy,{read:()=>entries,append(){throw Error('Read-only export journal');}});
  readVerifiedGroupErasureJournal(copy,{read:()=>entries});
  return stringifyJson(exportGroupMusic(db,context,copy),2)+'\n';
 }finally{copy.close();}
}
export function registerGroupBackups(app:FastifyInstance,db:DB,security:Security,now:()=>Date,provided?:{journal:GroupErasureJournal;backups:GroupPairedBackups|undefined}){
 const storage=()=>provided??{journal:groupErasureJournal(db),backups:createGroupPairedBackups(db,groupErasureJournal(db),now)};
 app.get('/api/v2/groups/:groupId/admin/backups',async(request,reply)=>{
  const {groupId}=GroupPath.parse(request.params);EmptyHttpQuery.parse(request.query);reply.header('Cache-Control','no-store');
  const {context}=groupMemberRead(db,security,request,groupId);
  return withGroupTransaction(db,context,()=>{requireContextAdmin(context);try{const {journal,backups}=storage(),entries=readVerifiedGroupErasureJournal(db,journal);
   const records=(backups?.list()??[]).flatMap(record=>{const raw=historyProjection(db,context,backups!,record.id,entries);return raw===undefined?[]:[{...record,size:Buffer.byteLength(raw)}];});
   return MusicBackups.parse({available:!!backups,backups:records});
  }catch{throw blocked();}},true);
 });
 app.get('/api/v2/groups/:groupId/admin/music-export',{exposeHeadRoute:false,config:{rateLimit:{max:12,timeWindow:'1 minute'}}},async(request,reply)=>{
  const {groupId}=GroupPath.parse(request.params),{backup}=MusicBackupQuery.parse(request.query),{context}=groupMemberRead(db,security,request,groupId);reply.header('Cache-Control','no-store');
  const raw=withGroupTransaction(db,context,()=>{requireContextAdmin(context);try{
   const {journal,backups}=storage(),entries=readVerifiedGroupErasureJournal(db,journal);if(!backup)return stringifyJson(exportGroupMusic(db,context),2)+'\n';
   if(!backups)throw blocked();if(!backups.list().some(row=>row.id===backup))throw withApiError(new DomainError('BACKUP_NOT_FOUND','備份不存在或已超出保留期限，請更新清單',404));
   const projection=historyProjection(db,context,backups,backup,entries);if(projection===undefined)throw withApiError(new DomainError('BACKUP_NOT_FOUND','備份不存在或已超出保留期限，請更新清單',404));return projection;
  }catch(error){if(error instanceof DomainError&&error.code==='BACKUP_NOT_FOUND')throw error;throw blocked();}},true);
  const stamp=backup??now().toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','-');return reply.header('Content-Disposition','attachment; filename="music-data-'+stamp+'.json"').type('application/json; charset=utf-8').send(raw);
 });
}
