import {realpathSync,lstatSync} from 'node:fs';
import {resolve} from 'node:path';
import {openRuntimeStorage,installActivityPlans,hasActivityPlans} from '../../packages/database/src/index';
const [path,assertion,...extra]=process.argv.slice(2);
if(!path||assertion!=='--quiescent-web'||extra.length){
 process.stderr.write('Usage: activate-activity-plans <existing-group-database> --quiescent-web\n');process.exitCode=1;
}else{
 const canonical=resolve(path);
 if(realpathSync(canonical)!==canonical||!lstatSync(canonical).isFile())throw Error('A canonical existing database is required');
 const storage=openRuntimeStorage(canonical);
 try{
  if(storage.kind!=='group')throw Error('Prepared group storage is required');
  const db=storage.db;
  const result=db.transaction(()=>{
   if(db.pragma('integrity_check',{simple:true})!=='ok'||(db.pragma('foreign_key_check') as unknown[]).length)throw Error('Storage integrity failed');
   const previouslyEnabled=hasActivityPlans(db);installActivityPlans(db);
   if((db.pragma('foreign_key_check') as unknown[]).length)throw Error('Planning integrity failed');
   return {enabled:true,previouslyEnabled,schema:22,botRestartRequired:false};
  }).immediate();
  process.stdout.write(JSON.stringify(result)+'\n');
 }finally{storage.db.close();}
}
