import Database from 'better-sqlite3';
import {closeSync,constants,lstatSync,openSync,realpathSync} from 'node:fs';
import {dirname} from 'node:path';
import {isMainThread} from 'node:worker_threads';

const registry=globalThis as typeof globalThis & {[key:symbol]:unknown};
const owners=(registry[Symbol.for('qgroup.group.activation.owners.v1')]??=new Set<string>()) as Set<string>;
/** Persistent local SQLite ownership; never unlink or steal the owner inode.
 * Participating activation processes retain this lock through recovery/publication.
 */
export function withGroupActivationLock<T>(path:string,work:(assertHeld:()=>void)=>T):T{
 if(!isMainThread||realpathSync(dirname(path))!==dirname(path))throw Error('Group activation requires a canonical main-thread owner');
 if(owners.has(path))throw Error('Group activation already held in this process');
 owners.add(path);let db:Database.Database|undefined;
 try{
  try{const fd=openSync(path,constants.O_RDWR|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);closeSync(fd);}catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;}
  const saved=lstatSync(path,{bigint:true});
  if(!saved.isFile()||saved.nlink!==1n||(saved.mode&0o7777n)!==0o600n||!process.getuid||saved.uid!==BigInt(process.getuid()))throw Error('Unsafe group activation owner');
  for(const suffix of ['-wal','-shm']){try{lstatSync(path+suffix);throw Error('Group activation owner has an unreviewed sidecar');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
  // SQLite can leave its own DELETE journal after SIGKILL, including initial
  // owner creation. Validate the inode; let SQLite handle its native recovery.
  try{const journal=lstatSync(path+'-journal',{bigint:true});if(!journal.isFile()||journal.nlink!==1n||(journal.mode&0o7777n)!==0o600n||journal.uid!==saved.uid)throw Error('Unsafe group activation owner journal');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  db=new Database(path,{fileMustExist:true,timeout:0});
  if(db.pragma('journal_mode',{simple:true})!=='delete')throw Error('Group activation owner must use DELETE journal mode');
  db.exec('BEGIN EXCLUSIVE');
  const assertHeld=()=>{const current=lstatSync(path,{bigint:true});if(!db?.inTransaction||!current.isFile()||current.nlink!==1n||current.dev!==saved.dev||current.ino!==saved.ino||current.mode!==saved.mode||current.uid!==saved.uid)throw Error('Group activation owner replaced or released');};
  assertHeld();const result=work(assertHeld);
  if(result!==null&&(typeof result==='object'||typeof result==='function')&&'then'in result)throw Error('Group activation owner callback must be synchronous');
  assertHeld();return result;
 }finally{try{db?.close();}finally{owners.delete(path);}}
}
