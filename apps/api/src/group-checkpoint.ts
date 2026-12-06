import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {groupErasureJournal} from './group-erasure-journal';
import {createGroupPairedBackups} from './paired-backups';
/** Called after authorization and receipt lookup, inside the original writer transaction. */
export function checkpointGroupAdministration(db:DB,context:GroupContext,now:Date){
 return withGroupTransaction(db,context,()=>{
  if(context.authority!=='member'||context.role!=='admin')throw withApiError(new DomainError('GROUP_ADMIN_REQUIRED','需要本群管理權限',403));
  try{const backups=createGroupPairedBackups(db,groupErasureJournal(db),()=>now);if(backups){backups.capture();backups.prune();}}
  catch{throw withApiError(new DomainError('BACKUP_REQUIRED','操作尚未執行：無法完成配對備份，請維運人員檢查儲存空間、圖片與刪除紀錄',503));}
 },true);
}
