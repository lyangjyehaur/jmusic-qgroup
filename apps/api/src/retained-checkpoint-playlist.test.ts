import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, expect, it } from 'vitest';
import { REBUILD_SCHEMA_VERSION, openDatabase } from '@qgroup/database';
import { createRetainedErasureJournal } from './retained-erasure-journal';
import { acquireInheritedAuthorityLock } from './erasure-authority-lock';
const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
it.each([16,15,14])('keeps the immutable v%s checkpoint while validating the playlist runtime lineage',async version=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'playlist-checkpoint-')));roots.push(root);
  for(const name of ['data','authority','checkpoint'])mkdirSync(join(root,name),{mode:0o700});
  const {syntheticImageFixture}=await import(new URL('../../../tools/rebuild/synthetic-image-fixture.mjs',import.meta.url).href);
  const script=syntheticImageFixture.replace("import {openDatabase} from './.rebuild-dist/api/database.mjs';","import {openDatabase} from './packages/database/src/index.ts';")
    .replace('await db.backup(checkpointPath);',`db.exec('DROP TABLE anime_poster_sources;DROP TABLE anime_poster_assets;DROP TRIGGER anime_account_erasure;DROP TABLE anime_preferences;DROP TABLE anime_song_skills;DROP TABLE anime_sharing;DROP TABLE anime_related;DROP TABLE anime_themes;DROP TABLE anime_songs;DROP TABLE anime_entries;${version<16?'DROP TRIGGER activity_playlist_account_erasure;DROP TABLE activity_song_replies;DROP TABLE activity_songs;DROP TABLE activity_playlists;':''}UPDATE rebuild_schema SET version=${version}');await db.backup(checkpointPath);db.exec('UPDATE rebuild_schema SET version=15');`);
  const database=join(root,'data','state.sqlite3'),checkpoint=join(root,'checkpoint','unified.sqlite3'),authority=join(root,'authority');
  const run=spawnSync(process.execPath,['--import','tsx','--input-type=module','-e',script,database,authority,join(root,'checkpoint')],{env:{PATH:process.env.PATH},encoding:'utf8',timeout:10000});
  expect(run.status,run.stderr).toBe(0);const pin=JSON.parse(run.stdout).manifestSha256,bytes=readFileSync(checkpoint),db=openDatabase(database);
  try {
    const config={root:authority,manifestSha256:pin,sourceCheckpoint:checkpoint};
    const dependencies={acquireLock:(path:string)=>acquireInheritedAuthorityLock(path,'python3',['-c',"import fcntl,sys\nfcntl.flock(3,fcntl.LOCK_EX|fcntl.LOCK_NB)\nprint('locked',flush=True)\nsys.stdin.read()"])};
    if(version>=15){const journal=await createRetainedErasureJournal(db,config,dependencies);try{expect(journal.read()).toEqual([]);journal.assertReadable!();}finally{await journal.close();}}
    else await expect(createRetainedErasureJournal(db,config,dependencies)).rejects.toThrow('Retained checkpoint lineage requires review');
    expect(readFileSync(checkpoint)).toEqual(bytes);expect(db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({version:REBUILD_SCHEMA_VERSION});
  } finally {db.close();}
});
