import {afterEach,expect,it} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {openDatabase,assertDatabaseUsable,type DB} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {adminCatalogFixture} from '../testsupport/admin-catalog-fixture';
import {createMusicClaims,inspectOfflineMusicClaim} from './music-claim';
import {createPrivacy} from './privacy';
import {inspectOfflineMusicErasureScope,musicErasureScope} from './admin-music-erasure';
import {exportOfflineMusic,exportMusic} from './music-export';
import {replayForwardPrivacy} from '../../../tools/migration/forward-privacy-replay';
import {hash} from './security';
import type {ErasureIntent,ErasureJournal} from './erasure-journal';
const closes:(()=>void)[]=[];afterEach(()=>closes.splice(0).reverse().forEach(close=>close()));
const now=()=>new Date('2026-12-07T00:00:00.000Z'),device={kind:'member' as const,id:'alice',nickname:'fixture',scope:'a'.repeat(64),tokenHash:'synthetic'};
function setup(path=':memory:'){const db=openDatabase(path);closes.push(()=>db.close());fixture(db);adminCatalogFixture(db);return db;}
function fence(db:DB){db.prepare('UPDATE rebuild_storage SET recovery_required=1 WHERE id=1').run();}
it('inspects only a memory projection while runtime claims, administration, export and privacy remain fenced',()=>{
 const db=setup();fence(db);const before=db.serialize();
 expect(inspectOfflineMusicClaim(db,now,device)).toEqual({status:'none'});
 expect(inspectOfflineMusicErasureScope(db).preview.profiles).toBe(3);expect(Object.keys(exportOfflineMusic(db).members)).toHaveLength(3);
 for(const open of [()=>assertDatabaseUsable(db),()=>createMusicClaims(db,now),()=>createPrivacy(db),()=>musicErasureScope(db),()=>exportMusic(db)])expect(open).toThrow('offline review');
 expect(()=>db.prepare('UPDATE rebuild_storage SET recovery_required=0 WHERE id=1').run()).toThrow('immutable');expect(db.serialize()).toEqual(before);
});
it('replays only existing exact ledger entries atomically without changing activation, schema or bot rows',()=>{
 const db=setup(),scope=musicErasureScope(db),intent:ErasureIntent={version:2,kind:'admin_music',command:'reset_music',actorRef:'account:alice',profiles:scope.profiles,entries:scope.entries,requestId:randomUUID(),secretHash:hash('synthetic'),signature:hash('exact'),createdAt:now().toISOString()};
 fence(db);const before=db.serialize(),bot=db.prepare('SELECT * FROM bot_outbox').all();let rows:ErasureIntent[]=[intent,{...intent,signature:hash('conflict')}];
 const ledger:ErasureJournal={read:()=>structuredClone(rows),append(){throw Error('No new intents');}};
 expect(()=>replayForwardPrivacy(db,ledger)).toThrow('Conflicting');expect(db.serialize()).toEqual(before);
 rows=[intent];replayForwardPrivacy(db,ledger);expect(db.prepare('SELECT recovery_required FROM rebuild_storage').get()).toEqual({recovery_required:1});expect(db.prepare('SELECT * FROM bot_outbox').all()).toEqual(bot);
 expect(db.prepare('SELECT count(*) n FROM music_entries').get()).toEqual({n:0});const completed=db.serialize();replayForwardPrivacy(db,ledger);expect(db.serialize()).toEqual(completed);expect(()=>createPrivacy(db)).toThrow('offline review');
});
it('rejects file-backed and group storage without any offline reads or writes',()=>{
 const root=mkdtempSync(join(tmpdir(),'qgroup-offline-boundary-'));closes.push(()=>rmSync(root,{recursive:true,force:true}));const file=setup(join(root,'candidate.sqlite3'));fence(file);
 expect(()=>inspectOfflineMusicClaim(file,now,device)).toThrow('memory');expect(()=>exportOfflineMusic(file)).toThrow('memory');
 const db=setup();db.exec('CREATE TABLE groups(id TEXT)');const before=db.serialize();expect(()=>inspectOfflineMusicClaim(db,now,device)).toThrow('scoped');expect(()=>replayForwardPrivacy(db,{read:()=>[],append(){}})).toThrow();expect(db.serialize()).toEqual(before);
});
