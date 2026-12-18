import type {DB} from './index';

/** Only disposable native images may bypass insertion/append-only triggers
 * during reconstruction. Keep each schema record's original byte length,
 * rowid and allocation; restore its exact SQL before the image is verified. */
export function withoutNativeBackupTriggers<T>(db:DB,action:()=>T):T{
 if(db.name!==':memory:')throw Error('Disposable native backup image required');
 const version=db.pragma('schema_version',{simple:true}) as number;
 const triggers=db.prepare("SELECT rowid,name,tbl_name,sql FROM sqlite_master WHERE type='trigger' ORDER BY rowid").safeIntegers(true).all() as {rowid:bigint;name:string;tbl_name:string;sql:string}[];
 const ident=(value:string)=>'"'+value.replaceAll('"','""')+'"';
 const inactive=triggers.map(trigger=>{
  const sql='CREATE TRIGGER '+ident(trigger.name)+' BEFORE INSERT ON '+ident(trigger.tbl_name)+' WHEN 0 BEGIN SELECT 0;END',padding=Buffer.byteLength(trigger.sql)-Buffer.byteLength(sql);
  if(padding<0)throw Error('Native trigger requires explicit reconstruction review');return sql+' '.repeat(padding);
 });
 db.unsafeMode(true);db.pragma('writable_schema=ON');
 try{
  const update=db.prepare('UPDATE sqlite_master SET sql=? WHERE rowid=?');
  for(const [index,trigger]of triggers.entries())update.run(inactive[index],trigger.rowid);
  db.pragma('schema_version='+(version+1));
  try{return action();}
  finally{
   const restore=db.prepare('UPDATE sqlite_master SET sql=? WHERE rowid=?');
   for(const trigger of triggers)restore.run(trigger.sql,trigger.rowid);
   db.pragma('schema_version='+version);
  }
 }finally{db.pragma('writable_schema=OFF');db.unsafeMode(false);}
}
