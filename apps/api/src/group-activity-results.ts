import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { ActivityDraftResult, ActivityLifecycleAction, RegistrationAction, AttendanceResult, SettlementResult, type CreateIntentResult } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import type { z } from 'zod';
import { withApiError } from './error-display';
import { hash } from './security';
import { createIntentKey } from './create-intents';
import { readGroupEvent, groupEventScopes, requireGroupActivityAccess } from './group-activities-repository';
import { requireGroupEventScope } from './group-activity-arrangements';
import { requireGroupActivitySchedule } from './group-activity-commands';
import { authorizeGroupRegistration } from './group-activity-registration';
import { authorizeGroupLifecycle } from './group-activity-lifecycle';
import { authorizeGroupConsent } from './group-activity-conditions';
import { authorizeGroupAttendance } from './group-activity-attendance';
import { readGroupAuthorityResult } from './group-activity-authority-results';
import { readGroupFinanceResult } from './group-finance-results';
import {readGroupSettlementResult} from './group-settlement-results';
import {readGroupPlaylistResult} from './group-playlist-results';
import {requireGroupRoomOwner} from './group-room-plan-command';
import {originalGroupSource} from './group-original-source';
import {isOriginalSiteGroup} from './group-legacy-identity';
import {legacyReceiptDigest} from '../../../packages/database/src/legacy-request-source';

export type GroupActivityOperation = 'create' | 'draft' | 'arrangement' | 'publish' | 'remove' | 'legacy_draft' | 'registration' | 'consent' | 'lifecycle' | 'attendance' | 'onsite' | 'rooms';
export type GroupActivityOperationDetail = { personId?: string; action?: string };
type Result = z.infer<typeof ActivityDraftResult>;
const conflict = () => withApiError(new DomainError('CREATE_INTENT_CONFLICT', '原建立識別的結果無法辨識，請保留原稿', 409));
export const groupActivityIntentKey = (groupId: string, intent: string) => 'intent:activity:' + hash(groupId + ':' + createIntentKey('activity', intent));

export function authorizeGroupActivityResult(db: DB, context: GroupContext, result: Result, operation: GroupActivityOperation, detail: GroupActivityOperationDetail = {}) {
  if(operation==='rooms')return requireGroupRoomOwner(db,context,result.id);
  if (operation === 'attendance') {
    if (!detail.personId || detail.action !== 'change') throw conflict();
    return authorizeGroupAttendance(db,context,result.id,detail.personId);
  }
  if (operation === 'onsite') {
    if (detail.personId || detail.action !== 'add') throw conflict();
    return authorizeGroupAttendance(db,context,result.id);
  }
  if (operation === 'lifecycle') return authorizeGroupLifecycle(db, context, result.id, ActivityLifecycleAction.parse(detail.action));
  if (operation === 'consent') {
    if (!detail.personId || !['accepted', 'declined', 'respond'].includes(detail.action ?? '')) throw conflict();
    return authorizeGroupConsent(db, context, result.id, detail.personId);
  }
  if (operation === 'registration') {
    if (detail.action === 'signup' && !detail.personId) return authorizeGroupRegistration(db, context, result.id);
    if (!detail.personId) throw conflict();
    return authorizeGroupRegistration(db, context, result.id, detail.personId, RegistrationAction.parse(detail.action));
  }
  if (operation === 'arrangement') return requireGroupActivitySchedule(db, context, result.id);
  if (operation === 'create' || operation === 'legacy_draft') {
    const event = requireGroupActivityAccess(db, context, result.id, true);
    if (!groupEventScopes(db, context, result.id).size)
      throw withApiError(new DomainError('CREATE_INTENT_PERMISSION', '原活動已建立，但目前無權編輯；不能重建', 403));
    return event;
  }
  return requireGroupEventScope(db, context, result.id, operation === 'draft' ? 'schedule' : 'owner', true);
}

export function recordGroupActivityOperation(db: DB, context: GroupContext, key: string, result: Result, operation: GroupActivityOperation, detail: GroupActivityOperationDetail = {}) {
  return withGroupTransaction(db, context, () => {
    if (!['member','resource'].includes(context.authority)) throw conflict();
    ActivityDraftResult.parse(result); readGroupEvent(db, context, result.id);
    const previous = db.prepare('SELECT event_id,operation,person_id,action FROM group_activity_operations WHERE group_id=? AND user_id=? AND request_key=?')
      .get(context.groupId, context.actorId, key) as { event_id: string; operation: string; person_id: string | null; action: string | null } | undefined;
    if (previous) {
      if (previous.event_id !== result.id || previous.operation !== operation || previous.person_id !== (detail.personId ?? null) || previous.action !== (detail.action ?? null)) throw conflict();
      return;
    }
    db.prepare('INSERT INTO group_activity_operations(group_id,user_id,request_key,event_id,operation,person_id,action) VALUES(?,?,?,?,?,?,?)')
      .run(context.groupId, context.actorId, key, result.id, operation, detail.personId ?? null, detail.action ?? null);
  }, true);
}

export function readGroupActivityResult(db: DB, context: GroupContext, key: string) {
  return withGroupTransaction(db, context, () => {
    if (!['member','resource','receipt'].includes(context.authority)) throw conflict();
    const row = db.prepare(`SELECT r.response_json,o.event_id,o.operation,o.person_id,o.action FROM group_request_results r
      JOIN group_activity_operations o ON o.group_id=r.group_id AND o.user_id=r.user_id AND o.request_key=r.request_key
      WHERE r.group_id=? AND r.user_id=? AND r.request_key=?`).get(context.groupId, context.actorId, key) as
      { response_json: string; event_id: string; operation: GroupActivityOperation; person_id: string | null; action: string | null } | undefined;
    if (!row) {
      const authority=readGroupAuthorityResult(db,context,key);
      if(authority)return {id:authority.id,revision:authority.revision,removed:false};
      if(context.authority==='receipt')return undefined;
      const finance=readGroupFinanceResult(db,context,key);
      if(finance)return {id:finance.id,revision:finance.revision,removed:false};
      const settlement=readGroupSettlementResult(db,context,key);
      if(settlement)return {id:settlement.id,revision:settlement.revision,removed:false};
      const playlist=readGroupPlaylistResult(db,context,key);
      return playlist?{id:playlist.id,revision:playlist.revision,removed:false}:undefined;
    }
    if(context.authority==='receipt')throw conflict();
    const raw = JSON.parse(row.response_json);
    // Attendance keeps its original wire/receipt shape. The shared recovery
    // endpoint projects the common activity outcome without rewriting receipts.
    let result:Result;
    if(row.operation==='attendance'||row.operation==='onsite')result={...AttendanceResult.parse(raw),removed:false};
    else if(row.operation==='rooms'){
      const parsed=SettlementResult.safeParse(raw);
      if(!parsed.success){
        // Original legacy room receipts are opaque markers, not native outcomes.
        // Admit that shape only with the original namespace and matching global
        // receipt/scope; another group's malformed result remains an error.
        const source=originalGroupSource(db);
        const prior=db.prepare(`SELECT r.signature FROM group_request_results r JOIN request_results g
          ON g.user_id=r.user_id AND g.request_key=r.request_key AND g.signature=r.signature
          AND g.response_json=r.response_json AND g.response_status=r.response_status AND g.created_at=r.created_at
          JOIN group_request_result_scopes s ON s.user_id=r.user_id AND s.request_key=r.request_key
          AND s.scope_kind='group' AND s.group_id=r.group_id
          WHERE r.group_id=? AND r.user_id=? AND r.request_key=?`).get(context.groupId,context.actorId,key) as {signature:string}|undefined;
        if(source?.groupId===context.groupId&&prior&&/^[0-9a-f]{64}$/.test(prior.signature)&&
          raw&&typeof raw==='object'&&!Array.isArray(raw)&&raw.id===row.event_id&&
          row.person_id===null&&row.action===null){
          requireGroupRoomOwner(db,context,row.event_id);
          return undefined;
        }
        throw conflict();
      }
      const {id,revision}=parsed.data;result={id,revision,removed:false};
    }
    else if(row.operation==='create'&&originalLegacyActivityIntent(db,context,key))return undefined;
    else result=ActivityDraftResult.parse(raw);
    if (result.id !== row.event_id) throw conflict();
    authorizeGroupActivityResult(db, context, result, row.operation, { personId: row.person_id ?? undefined, action: row.action ?? undefined });
    return result;
  });
}

export function priorGroupActivityIntent(db: DB, context: GroupContext, intent: string | undefined, input: unknown) {
  if (!intent) return undefined;
  return withGroupTransaction(db, context, () => {
    if(originalLegacyActivityIntent(db,context,createIntentKey('activity',intent)))
      throw withApiError(new DomainError('CREATE_INTENT_RESOLVED','這份原稿已建立。請核對原結果並保留後續編輯，不能另建一筆',409));
    const key = groupActivityIntentKey(context.groupId, intent);
    const row = db.prepare('SELECT signature FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?')
      .get(context.groupId, context.actorId, key) as { signature: string } | undefined;
    if (!row) return undefined;
    const result = readGroupActivityResult(db, context, key); if (!result) throw conflict();
    const digest = hash(JSON.stringify(input));
    if (row.signature !== 'group-activity-create-intent:' + digest && row.signature !== 'activity-create-intent:' + digest)
      throw withApiError(new DomainError('CREATE_INTENT_RESOLVED', '這份原稿已建立。請核對原結果並保留後續編輯，不能另建一筆', 409));
    return result;
  });
}
export function recordGroupActivityIntent(db: DB, context: GroupContext, intent: string | undefined, input: unknown, result: Result, stamp: string) {
  if (!intent) return;
  return withGroupTransaction(db, context, () => {
    const key = groupActivityIntentKey(context.groupId, intent);
    db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,200,?)')
      .run(context.groupId, context.actorId, key, 'group-activity-create-intent:' + hash(JSON.stringify(input)), JSON.stringify(result), stamp);
    recordGroupActivityOperation(db, context, key, result, 'create');
  }, true);
}
export function viewGroupActivityIntent(db: DB, context: GroupContext, intent: string): z.infer<typeof CreateIntentResult> {
  const legacy=withGroupTransaction(db,context,()=>originalLegacyActivityIntent(db,context,createIntentKey('activity',intent)));
  if(legacy)return {state:'existing',kind:'activity',id:legacy.id,revision:legacy.revision,route:legacy.lifecycle==='draft'?'draft':'arrangements',canEdit:groupEventScopes(db,context,legacy.id).has('schedule')};
  const result = readGroupActivityResult(db, context, groupActivityIntentKey(context.groupId, intent));
  if (!result) return { state: 'missing' };
  const event = readGroupEvent(db, context, result.id);
  return { state: 'existing', kind: 'activity', id: result.id, revision: event.revision,
    route: event.lifecycle === 'draft' ? 'draft' : 'arrangements', canEdit: groupEventScopes(db, context, result.id).has('schedule') };
}

/** An original opaque creation marker identifies an existing activity without
 * fabricating a native revision receipt or adopting frozen global-only bytes. */
function originalLegacyActivityIntent(db:DB,context:GroupContext,key:string){
 if(!isOriginalSiteGroup(db,context))return;
 type Receipt={user_id:string;request_key:string;signature:string;response_json:string;response_status:number;created_at:string};
 const global=db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM request_results WHERE user_id=? AND request_key=?').get(context.actorId,key) as Receipt|undefined;
 if(!global||! /^[0-9a-f]{64}$/.test(global.signature)||global.response_status!==201)return;
 let value:unknown;try{value=JSON.parse(global.response_json);}catch{throw conflict();}
 if(!value||typeof value!=='object'||!('id' in value)||typeof value.id!=='string'||!('starts_at' in value)||typeof value.starts_at!=='string')throw conflict();
 const saved=db.prepare('SELECT user_id,request_key,signature,response_json,response_status,created_at FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as Receipt|undefined;
 const proof=db.prepare(`SELECT p.receipt_digest FROM group_legacy_request_sources p JOIN group_legacy_browser_sources b
  ON b.group_id=p.group_id AND b.source_id=p.source_id AND b.namespace='rebuild_v2'
  WHERE p.group_id=? AND p.user_id=? AND p.request_key=?`).get(context.groupId,context.actorId,key) as {receipt_digest:string}|undefined;
 const scope=db.prepare('SELECT scope_kind,group_id FROM group_request_result_scopes WHERE user_id=? AND request_key=?').get(context.actorId,key) as {scope_kind:string;group_id:string|null}|undefined;
 const operation=db.prepare('SELECT event_id,operation,person_id,action FROM group_activity_operations WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId,context.actorId,key) as {event_id:string;operation:string;person_id:string|null;action:string|null}|undefined;
 if(saved){
  if(JSON.stringify(saved)!==JSON.stringify(global)||scope?.scope_kind!=='group'||scope.group_id!==context.groupId||operation?.operation!=='create'||operation.event_id!==value.id||operation.person_id!==null||operation.action!==null)throw conflict();
 }else if(!proof||proof.receipt_digest!==legacyReceiptDigest(global)||scope?.scope_kind!=='unresolved'||scope.group_id!==null)throw conflict();
 if(proof&&proof.receipt_digest!==legacyReceiptDigest(global))throw conflict();
 const event=requireGroupActivityAccess(db,context,value.id,true);
 if(!groupEventScopes(db,context,event.id).size)throw withApiError(new DomainError('CREATE_INTENT_PERMISSION','原活動已建立，但目前無權編輯；不能重建',403));
 return event;
}
