import {assertUnscopedStorage,REBUILD_SCHEMA_VERSION,readMusicRetirements,type DB} from '@qgroup/database';
/** Offline inspectors expose a projection, never a runtime service. */
export function assertOfflineLegacyImage(db:DB){
 if(db.name!==':memory:')throw Error('Offline inspection requires a disposable memory image');
 assertUnscopedStorage(db);
 if((db.prepare('SELECT version FROM rebuild_schema').get() as {version:number}|undefined)?.version!==REBUILD_SCHEMA_VERSION)throw Error('Unsupported offline inspection schema');
 readMusicRetirements(db);
}
