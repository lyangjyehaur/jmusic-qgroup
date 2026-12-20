import type {DB} from '@qgroup/database';
import {originalGroupSource} from './group-original-source';

declare const originalPublicBrand:unique symbol;
export type OriginalPublicSource=Readonly<{[originalPublicBrand]:true}>;
const sources=new WeakMap<object,{db:DB;source:NonNullable<ReturnType<typeof originalGroupSource>>;lineage:string}>();
export function createOriginalPublicSource(db:DB):OriginalPublicSource|undefined{
 const source=originalGroupSource(db);if(!source)return;
 const lineage=(db.prepare('SELECT lineage_id FROM rebuild_storage WHERE id=1').get() as {lineage_id:string}).lineage_id;
 const value=Object.freeze({}) as OriginalPublicSource;sources.set(value,{db,source,lineage});return value;
}
/** The v1 key retains only the immutable original namespace. A readonly
 * snapshot connection must have the same file, lineage and migration source. */
export function originalPublicGroup(db:DB,value:OriginalPublicSource){
 const held=sources.get(value);if(!held||held.db!==db&&held.db.name!==db.name)throw Error('Invalid original public source');
 const current=originalGroupSource(db),lineage=(db.prepare('SELECT lineage_id FROM rebuild_storage WHERE id=1').get() as {lineage_id:string}).lineage_id;
 if(!current||current.sourceId!==held.source.sourceId||current.groupId!==held.source.groupId||current.sourceDigest!==held.source.sourceDigest||lineage!==held.lineage||
  !db.prepare("SELECT 1 FROM groups WHERE id=? AND status='active'").get(current.groupId))throw Error('Original public source changed');
 return current.groupId;
}
