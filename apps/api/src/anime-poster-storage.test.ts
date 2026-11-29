import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {describe,it,expect,afterEach} from 'vitest';import {openDatabase} from '@qgroup/database';import {putStoredPoster,storedPoster,posterRoot} from './anime-poster-storage';import {createPairedBackups,openPairedBackup} from './paired-backups';
const roots:string[]=[];afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
function setup(){const root=mkdtempSync(join(tmpdir(),'anime-poster-'));roots.push(root);const db=openDatabase(join(root,'state.sqlite3'));db.exec("INSERT INTO anime_entries VALUES('a',1,'key','番劇','','[]','','',NULL,'','https://lain.bgm.tv/pic/cover/one.jpg',NULL,0,'now')");return{root,db};}
const source='https://lain.bgm.tv/pic/cover/one.jpg';
describe('persisted public catalog covers',()=>{
 it('persists only catalog sources, deduplicates bytes across URLs, survives restart and enforces capacity',()=>{const {root,db}=setup();try{
  expect(putStoredPoster(db,'https://lain.bgm.tv/pic/cover/search.jpg',Buffer.from('image'),'image/jpeg')).toBeNull();
  const saved=putStoredPoster(db,source,Buffer.from('image'),'image/jpeg',6)!;expect(storedPoster(db,source)!.bytes.toString()).toBe('image');
  db.exec("INSERT INTO anime_entries VALUES('b',2,'key2','另一部','','[]','','',NULL,'','https://lain.bgm.tv/pic/cover/two.jpg',NULL,0,'now')");
  expect(putStoredPoster(db,'https://lain.bgm.tv/pic/cover/two.jpg',Buffer.from('image'),'image/jpeg',6)!.digest).toBe(saved.digest);expect(db.prepare('SELECT count(*) n FROM anime_poster_assets').get()).toEqual({n:1});
  expect(()=>putStoredPoster(db,source,Buffer.from('different'),'image/jpeg',6)).toThrow('capacity');
 }finally{db.close();}const reopened=openDatabase(join(root,'state.sqlite3'));try{expect(storedPoster(reopened,source)!.bytes.toString()).toBe('image');}finally{reopened.close();}});
 it('includes every referenced original in a checksummed paired backup and refuses missing/corrupted files',()=>{const {root,db}=setup();try{
  const asset=putStoredPoster(db,source,Buffer.from('public-original'),'image/png')!;const backups=createPairedBackups(db,{read:()=>[],append(){}},()=>new Date('2026-11-29T12:00:00Z'))!;const saved=backups.capture();
  const opened=openPairedBackup(join(root,'paired-backups',saved.id));try{expect(opened.readPoster(asset.digest).toString()).toBe('public-original');expect(opened.manifest.files.some(f=>f.path==='anime-posters/'+asset.filename)).toBe(true);}finally{opened.db.close();}
  writeFileSync(join(posterRoot(db),asset.filename),'changed');expect(()=>backups.capture()).toThrow();expect(()=>storedPoster(db,source)).toThrow();
 }finally{db.close();}});
});

it('server backup archives include local poster bytes with their original digest',async()=>{
 const {execFileSync}=await import('node:child_process');const {root,db}=setup();try{const asset=putStoredPoster(db,source,Buffer.from('server-backup-cover'),'image/jpeg')!;const output=execFileSync('python3',['-c',"import pathlib,sys,tarfile\nfrom deploy.backup import backup\ndb,archive,count=backup(pathlib.Path(sys.argv[1]),pathlib.Path(sys.argv[2]))\nwith tarfile.open(archive) as t:print(t.extractfile(sys.argv[3]).read().decode())",db.name,join(root,'server-backup'),'anime-posters/'+asset.filename],{encoding:'utf8'});expect(output.trim()).toBe('server-backup-cover');}finally{db.close();}
});
