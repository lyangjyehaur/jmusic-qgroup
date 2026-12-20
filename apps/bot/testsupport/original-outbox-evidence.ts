import {createHash} from 'node:crypto';
import {existsSync,linkSync,mkdirSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {gzipSync,gunzipSync} from 'node:zlib';
import type {DB} from '@qgroup/database';

/** Keep every final test state without repeating full writable SQLite files. */
export function preserveOriginalOutboxTestState(db:DB,name:string){
 const bytes=db.serialize(),sha=(value:Buffer)=>createHash('sha256').update(value).digest('hex');
 const digest=sha(bytes),root=join(tmpdir(),'original-outbox-states');
 mkdirSync(root,{recursive:true,mode:0o700});
 const payload=join(root,digest+'.sqlite3.gz');
 if(!existsSync(payload)){
  const pending=join(root,name+'.pending');
  writeFileSync(pending,gzipSync(bytes,{level:9}),{mode:0o600,flag:'wx'});
  try{linkSync(pending,payload);}catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;}
  finally{unlinkSync(pending);}
 }
 const packed=readFileSync(payload);
 if(!gunzipSync(packed).equals(bytes))throw Error('Original outbox test state differs from retained payload');
 writeFileSync(join(root,name+'.json'),JSON.stringify({originalName:name+'.sqlite3',bytes:bytes.length,
  sha256:digest,payload,gzipSha256:sha(packed),mode:0o600,exactDecodedBytesVerified:true})+'\n',{mode:0o600,flag:'wx'});
}
