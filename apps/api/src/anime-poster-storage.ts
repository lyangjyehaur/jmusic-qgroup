import { createHash, randomBytes } from 'node:crypto';
import { constants, openSync, closeSync, fstatSync, readFileSync, writeFileSync, fsyncSync, mkdirSync, lstatSync, existsSync, renameSync, unlinkSync, readdirSync, statfsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { DB } from '@qgroup/database';
export const posterDigest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
export const posterExtension = (mime: string) => ({ 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp' })[mime];
export function posterRoot(db: DB) { if (db.name === ':memory:') throw Error('Persistent poster storage requires a file database'); return join(dirname(db.name), 'anime-posters'); }
function directory(path:string) { mkdirSync(path,{recursive:true,mode:0o750});if(lstatSync(path).isSymbolicLink()||!lstatSync(path).isDirectory())throw Error('Unsafe poster directory'); }
function sync(path:string){const fd=openSync(path,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
export function readStoredPoster(root:string,digest:string,mime:string,size:number){
 const ext=posterExtension(mime);if(!ext||!/^[a-f0-9]{64}$/.test(digest)||size<1||size>4_000_000)throw Error('Invalid poster reference');
 for(const path of [root,join(root,digest.slice(0,2))])if(lstatSync(path).isSymbolicLink()||!lstatSync(path).isDirectory())throw Error('Unsafe poster directory');
 const fd=openSync(join(root,digest.slice(0,2),digest+'.'+ext),constants.O_RDONLY|constants.O_NOFOLLOW);
 try{const stat=fstatSync(fd);if(!stat.isFile()||stat.size!==size)throw Error('Poster size changed');const bytes=readFileSync(fd);if(posterDigest(bytes)!==digest)throw Error('Poster digest changed');return bytes;}finally{closeSync(fd);}
}
/** Only catalog sources persist. Writer lock also protects backup references and capacity reservations. */
export function putStoredPoster(db:DB,source:string,bytes:Buffer,mime:string,limit=500*1024*1024){
 return db.transaction(()=>{
  if(!db.prepare('SELECT 1 FROM anime_entries WHERE poster_url=?').get(source))return null;
  const root=posterRoot(db),digest=posterDigest(bytes),ext=posterExtension(mime);if(!ext||bytes.length>4_000_000)throw Error('Invalid poster bytes');
  directory(root);const folder=join(root,digest.slice(0,2));directory(folder);const target=join(folder,digest+'.'+ext);
  let occupied=0;for(const prefix of readdirSync(root,{withFileTypes:true})){if(prefix.name==='.preview')continue;if(!/^[a-f0-9]{2}$/.test(prefix.name)||!prefix.isDirectory()||prefix.isSymbolicLink())throw Error('Unsafe poster contents');for(const file of readdirSync(join(root,prefix.name),{withFileTypes:true})){if(!file.isFile()||file.isSymbolicLink())throw Error('Unsafe poster contents');occupied+=lstatSync(join(root,prefix.name,file.name)).size;}}
  const fs=statfsSync(root);if(fs.bavail*fs.bsize<256*1024*1024)throw Error('Poster storage disk reserve');
  if(!existsSync(target)){
   if(occupied+bytes.length>limit)throw Error('Poster storage capacity reached');
   const temp=join(folder,'.poster-'+randomBytes(12).toString('hex'));
   try{const fd=openSync(temp,'wx',0o640);try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,target);sync(folder);sync(root);}finally{if(existsSync(temp))unlinkSync(temp);}
  }else readStoredPoster(root,digest,mime,bytes.length);
  db.prepare('INSERT OR IGNORE INTO anime_poster_assets VALUES(?,?,?)').run(digest,bytes.length,mime);
  db.prepare('INSERT INTO anime_poster_sources VALUES(?,?) ON CONFLICT(source_url) DO UPDATE SET digest=excluded.digest').run(source,digest);
  return {digest,mime,size:bytes.length,filename:digest.slice(0,2)+'/'+digest+'.'+ext};
 }).immediate();
}
export function storedPoster(db:DB,source:string){
 const row=db.prepare('SELECT a.digest,a.size,a.mime FROM anime_poster_sources s JOIN anime_poster_assets a ON a.digest=s.digest WHERE s.source_url=?').get(source) as {digest:string;size:number;mime:string}|undefined;
 if(!row)return null;const bytes=readStoredPoster(posterRoot(db),row.digest,row.mime,row.size);return {...row,bytes,filename:row.digest.slice(0,2)+'/'+row.digest+'.'+posterExtension(row.mime)};
}
