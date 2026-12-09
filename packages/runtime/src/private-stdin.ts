import {constants,closeSync,mkdtempSync,openSync,rmSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

/** The child reads exact bytes and EOF from an unlinked private regular file.
 * No payload travels in argv, environment variables or a synchronously filled pipe. */
export function withPrivateStdin<T>(input:string|Buffer,work:(fd:number)=>T):T{
 const folder=mkdtempSync(join(tmpdir(),'qgroup-private-stdin-')),path=join(folder,'input');
 let writer:number|undefined,reader:number|undefined;
 try{
  writer=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
  writeFileSync(writer,input);closeSync(writer);writer=undefined;
  reader=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);unlinkSync(path);
  return work(reader);
 }finally{
  if(writer!==undefined)closeSync(writer);
  if(reader!==undefined)closeSync(reader);
  rmSync(folder,{recursive:true,force:true});
 }
}
