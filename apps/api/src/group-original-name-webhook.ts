import type {DB} from '@qgroup/database';
import {originalGroupSource} from './group-original-source';
import {GroupNameWebhook,type GroupNameWebhookConfig} from './group-name-webhook';

/** Keep the original v1 state, fingerprint and signed protocol. The private
 * migration provenance fixes the source; no caller can choose a group. */
export function createOriginalGroupNameWebhook(db:DB,config:GroupNameWebhookConfig,report:(event:string)=>void,fetcher:typeof fetch=fetch){
 const source=originalGroupSource(db);
 if(!source)throw Error('Original group name notification source required');
 const assert=()=>{
  const current=originalGroupSource(db);
  if(!current||current.sourceId!==source.sourceId||current.groupId!==source.groupId||current.sourceDigest!==source.sourceDigest||
   !db.prepare("SELECT 1 FROM groups WHERE id=? AND status='active'").get(source.groupId))throw Error('Original group name notification source changed');
 };
 return new GroupNameWebhook(db,config,report,fetcher,{assert,events(){
  assert();return db.prepare("SELECT id,location,starts_at,duration_hours,lifecycle,status,archived_at FROM events WHERE group_id=? AND visibility='public' AND lifecycle!='draft' AND status!='deleted' AND bot_enabled=1 ORDER BY id").all(source.groupId);
 }});
}
