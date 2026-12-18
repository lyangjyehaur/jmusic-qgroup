import Database from 'better-sqlite3';
import {createHash} from 'node:crypto';
import {deflateRawSync} from 'node:zlib';
import {migrateDatabase} from './index';
import {withoutNativeBackupTriggers} from './native-backup-triggers';
const ident=(value:string)=>'"'+value.replaceAll('"','""')+'"';

/** Preserve the native schema and existing page allocation, with no account,
 * credential, business row or deleted payload retained in the template. */
export function originalBackupTemplate(source:Buffer,sourceDigest:string){
 const input=Buffer.from(source);input[18]=1;input[19]=1;
 const copy=new Database(input);
 try{
  migrateDatabase(copy);
  copy.pragma('foreign_keys=OFF');copy.pragma('secure_delete=ON');
  copy.transaction(()=>withoutNativeBackupTriggers(copy,()=>{
   for(const table of copy.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as {name:string}[])
    if(!['rebuild_schema','rebuild_storage'].includes(table.name))copy.exec('DELETE FROM '+ident(table.name));
  })).immediate();
  const bytes=copy.serialize(),pageSize=bytes.readUInt16BE(16)===1?65536:bytes.readUInt16BE(16),visited=new Set<number>();
  // secure_delete clears occupied pages; also clear pre-existing free payload
  // while preserving the allocator's exact trunk and leaf ownership.
  let trunk=bytes.readUInt32BE(32);
  const page=(id:number)=>{if(id<1||id*pageSize>bytes.length||visited.has(id))throw Error('Invalid native backup free-page ownership');visited.add(id);return(id-1)*pageSize;};
  while(trunk){const offset=page(trunk),next=bytes.readUInt32BE(offset),count=bytes.readUInt32BE(offset+4);if(count>(pageSize-8)/4)throw Error('Invalid native backup free-page count');
   for(let i=0;i<count;i++){const leaf=page(bytes.readUInt32BE(offset+8+i*4));bytes.fill(0,leaf,leaf+pageSize);}
   bytes.fill(0,offset+8+count*4,offset+pageSize);trunk=next;
  }
  if(visited.size!==bytes.readUInt32BE(36))throw Error('Native backup free-page count differs');
  const check=new Database(bytes);try{if(check.pragma('integrity_check',{simple:true})!=='ok')throw Error('Native backup template integrity failure');}finally{check.close();}
  return {encoding:'deflate-raw' as const,sourceDigest,sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,data:deflateRawSync(bytes,{level:9}).toString('base64')};
 }finally{copy.close();}
}
