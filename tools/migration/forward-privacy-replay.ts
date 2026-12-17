import {readMusicRetirements,type DB} from '@qgroup/database';
import {replayOfflinePrivacy,replayMusicErasure} from '../../apps/api/src/privacy';
import type {ErasureJournal} from '../../apps/api/src/erasure-journal';
import {assertRollbackSource} from './rollback-source';

/** Reuse legacy erasure semantics only inside a verified, disposable memory
 * image. Neither the activation fence nor its immutable triggers are changed,
 * and no service object can escape this adapter. */
function inMemoryReplay(db:DB,work:()=>void){
 if(db.name!==':memory:')throw Error('Offline privacy replay requires a disposable memory image');
 db.transaction(()=>{
  assertRollbackSource(db);readMusicRetirements(db);
  const storage=db.prepare('SELECT recovery_required FROM rebuild_storage WHERE id=1').get() as {recovery_required:number}|undefined;
  if(!storage||![0,1].includes(storage.recovery_required))throw Error('Invalid offline recovery state');
  work();
  if((db.prepare('SELECT recovery_required FROM rebuild_storage WHERE id=1').get() as {recovery_required:number}).recovery_required!==storage.recovery_required)throw Error('Offline privacy replay changed activation state');
  assertRollbackSource(db);readMusicRetirements(db);
 }).immediate();
}
export function replayForwardPrivacy(db:DB,journal:ErasureJournal){
 inMemoryReplay(db,()=>replayOfflinePrivacy(db,journal));
}
export function replayForwardMusicErasure(db:DB,...args:Parameters<typeof replayMusicErasure> extends [DB,...infer Rest]?Rest:never){
 inMemoryReplay(db,()=>replayMusicErasure(db,...args));
}
