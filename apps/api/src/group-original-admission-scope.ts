import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {originalGroupSource} from './group-original-source';
import {hash} from './security';

/** The fixed original observer is never authority for a different group.
 * Explicit routes still enforce their own membership/resource proof. */
export function originalAdmissionScope(db:DB,cookieName='kanban_session'){
 const source=originalGroupSource(db);
 return (request:FastifyRequest,attemptId?:string,userId?:string)=>{
  if(!source)return false;
  const current=originalGroupSource(db);
  if(!current||current.sourceId!==source.sourceId||current.groupId!==source.groupId||current.sourceDigest!==source.sourceDigest)throw Error('Original admission source changed');
  const path=request.url.split('?')[0]!,match=/^\/api\/(?:v2|public\/v[12])\/groups\/([^/]+)(?:\/|$)/.exec(path);
  if(match){let id;try{id=decodeURIComponent(match[1]!);}catch{return true;}return id===source.groupId;}
  if(path==='/api/v2/me/groups'||path==='/api/v2/me/platform'||path.startsWith('/api/v2/platform/')||/^\/api\/v2\/(?:boards|reservations)(?:\/|$)/.test(path))return false;
  // Schema-22 account privacy retains the native own-privacy exception.
  // Writes check the current device; receipts verify their exact body-secret
  // proof after closure. The global blacklist fence still runs first.
  if(/^\/api\/v2\/account\/privacy(?:\/|$)/.test(path))return false;
  const token=request.cookies[cookieName],tokenHash=token?hash(token):'';
  // A valid WeChat account can use shared personal records before joining a
  // board. Original/group business routes retain their qualification fences.
  if(token?.startsWith('wx1.')&&/^\/api\/v2\/(?:me\/(?:accounts|devices|account-history|songs|payment-codes)(?:\/|$)|device-links\/(?:view|accept)(?:\/|$)|anime\/poster$)/.test(path)&&
   db.prepare('SELECT 1 FROM browser_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id)').get(tokenHash))return false;
  if(attemptId){
   const proof=db.prepare(`SELECT group_id FROM group_login_admissions WHERE attempt_id=? AND token_hash=?
    UNION ALL SELECT group_id FROM music_claim_intents WHERE attempt_id=? AND current_token_hash=?`).all(attemptId,tokenHash,attemptId,tokenHash) as {group_id:string}[];
   if(proof.length&&proof.every(row=>row.group_id!==source.groupId))return false;
  }
  if(path==='/api/v2/session'||/^\/api\/v2\/(?:me\/(?:accounts|devices|account-history|songs|payment-codes|privacy)|account\/privacy|device-links\/(?:view|accept))(?:\/|$)/.test(path)){
   const id=userId??(db.prepare('SELECT user_id FROM browser_sessions WHERE token_hash=?').get(tokenHash) as {user_id:string}|undefined)?.user_id;
   // Shared account data belongs to the account, while the original session
   // must retain its qualification for the original page boundary.
   if(id&&db.prepare("SELECT 1 FROM group_memberships m JOIN groups g ON g.id=m.group_id WHERE m.user_id=? AND m.group_id<>? AND m.status='active' AND g.status='active'").get(id,source.groupId)&&
    (path!=='/api/v2/session'||!db.prepare("SELECT 1 FROM group_memberships WHERE user_id=? AND group_id=? AND status='active'").get(id,source.groupId)))return false;
  }
  return true;
 };
}
