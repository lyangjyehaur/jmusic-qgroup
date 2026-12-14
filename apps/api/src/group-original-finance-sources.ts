import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {FinancePayload,FinanceRoom} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {z} from 'zod';
import type {FinanceCommandSources,FinanceUser} from './finance-sources';
import {financeBill,financeRooms,LedgerInvoice,storedFinance,type Entry,type Report,type FinancePerson} from './finance-context';
import type {EventRow} from './activity-arrangements';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalActivityAccessEvent,originalActivityAccessScopes} from './group-original-activity-access';

/** Account authority is retained by the original handler. Every business row is
 * selected through its private original-group proof, independent of membership. */
export function createOriginalFinanceSources(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest):FinanceCommandSources {
 const groupId=originalAdministrationGroup(db,binding,request);
 const unavailable=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));
 const bound=()=>{
  if(originalAdministrationGroup(db,binding,request)!==groupId)throw Error('Original finance namespace changed');
  if(!db.prepare("SELECT 1 FROM groups WHERE id=? AND status='active'").get(groupId))throw withApiError(new DomainError('GROUP_NOT_FOUND','找不到群空間或沒有存取權限',404));
 };
 const required=()=>{bound();if(!db.inTransaction)throw Error('Original finance business requires its receipt transaction');};
 const current=(id:string)=>{bound();const row=originalActivityAccessEvent(db,binding,request,id) as (EventRow&{group_id:string})|undefined;
  if(!row)throw withApiError(new DomainError('NOT_FOUND','找不到活動或尚未公開',404));const {group_id,...event}=row;void group_id;return event;};
 const entries=(id:string):Entry[]=>{bound();return (db.prepare('SELECT id,CAST(seq AS TEXT) AS seq,kind,reversal_of,payload_json,occurred_at,created_at,actor_name,source_report_id FROM finance_entries WHERE group_id=? AND event_id=? ORDER BY finance_entries.seq').all(groupId,id) as (Omit<Entry,'payload'|'seq'>&{seq:string;payload_json:string})[]).map(({payload_json,...row})=>({...row,seq:BigInt(row.seq),payload:storedFinance(FinancePayload,payload_json)}));};
 const reports=(id:string):Report[]=>{bound();return (db.prepare('SELECT r.id,CAST(r.seq AS TEXT) AS seq,r.reporter_id,r.reporter_name,r.created_at,r.payload_json,a.decision,a.reason AS decision_reason,a.actor_name AS decision_by,a.created_at AS decided_at FROM finance_reports r LEFT JOIN finance_report_actions a ON a.group_id=r.group_id AND a.report_id=r.id WHERE r.group_id=? AND r.event_id=? ORDER BY r.seq').all(groupId,id) as (Omit<Report,'payload'|'seq'>&{seq:string;payload_json:string})[]).map(({payload_json,...row})=>({...row,seq:BigInt(row.seq),payload:storedFinance(FinancePayload,payload_json)}));};
 const bill=(id:string):ReturnType<typeof financeBill>=>{bound();const version=(db.prepare('SELECT COALESCE(MAX(version),0) AS version FROM settlement_history WHERE group_id=? AND event_id=?').get(groupId,id) as {version:number}).version;
  const row=db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=? AND event_id=? AND version=?').get(groupId,id,version) as {snapshot_json:string}|undefined;return {version,invoice:row?storedFinance(LedgerInvoice,row.snapshot_json):null};};
 const rooms=(id:string):ReturnType<typeof financeRooms>=>{const {invoice}=bill(id);if(invoice)return invoice.rooms??[];const row=db.prepare('SELECT snapshot_json FROM event_room_plans WHERE group_id=? AND event_id=? ORDER BY version DESC LIMIT 1').get(groupId,id) as {snapshot_json:string}|undefined;return row?storedFinance(z.array(FinanceRoom),row.snapshot_json):[];};
 const scopes=(event:EventRow,userId:string)=>{bound();return originalActivityAccessScopes(db,binding,request,event,userId);};
 const roles=(id:string)=>{bound();return db.prepare('SELECT r.user_id,u.nickname FROM event_roles r JOIN users u ON u.id=r.user_id WHERE r.group_id=? AND r.event_id=?').all(groupId,id) as {user_id:string;nickname:string}[];};
 const people=(id:string)=>{bound();return db.prepare('SELECT a.*,COALESCE(u.nickname,a.name) AS nickname,m.nickname AS manager_name,o.payer_id AS origin_id,o.payer_name AS origin_name,o.payer_user_id,o.claimant_owns FROM attendees a LEFT JOIN users u ON u.id=a.user_id JOIN users m ON m.id=a.manager_id LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id LEFT JOIN attendee_payment_origins o ON o.group_id=a.group_id AND o.attendee_id=a.id WHERE a.group_id=? AND a.event_id=? ORDER BY p.seq,a.seq').all(groupId,id) as FinancePerson[];};
 const details=(id:string)=>{bound();return db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=? AND event_id=? ORDER BY version').all(groupId,id) as {snapshot_json:string}[];};
 const ownedOrigins=(id:string,userId:string)=>{bound();return db.prepare('SELECT o.payer_id FROM attendee_payment_origins o JOIN attendees a ON a.group_id=o.group_id AND a.id=o.attendee_id WHERE a.group_id=? AND a.event_id=? AND a.user_id=? AND o.claimant_owns=1').all(groupId,id,userId) as {payer_id:string}[];};
 const insertEntry=(id:string,user:FinanceUser,uid:string,kind:string,json:string,occurred:string,stamp:string,source:string|null,reversal:string|null)=>{required();db.prepare('INSERT INTO finance_entries(group_id,id,event_id,kind,payload_json,occurred_at,actor_id,actor_name,created_at,source_report_id,reversal_of) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(groupId,uid,id,kind,json,occurred,user.id,user.nickname,stamp,source,reversal);};
 const insertReport=(id:string,user:FinanceUser,uid:string,json:string,stamp:string)=>{required();db.prepare('INSERT INTO finance_reports(group_id,id,event_id,reporter_id,reporter_name,payload_json,created_at) VALUES(?,?,?,?,?,?,?)').run(groupId,uid,id,user.id,user.nickname,json,stamp);};
 const insertDecision=(id:string,user:FinanceUser,reportId:string,decision:string,reason:string,stamp:string)=>{required();db.prepare('INSERT INTO finance_report_actions(group_id,event_id,report_id,decision,actor_id,actor_name,reason,created_at) VALUES(?,?,?,?,?,?,?,?)').run(groupId,id,reportId,decision,user.id,user.nickname,reason,stamp);};
 const audit=(event:EventRow,user:FinanceUser,action:string,before:unknown,after:unknown,reason:string,stamp:string,serialize:(value:unknown)=>string|undefined)=>{required();const a=serialize(before),b=serialize(after);if(a===b)return;
  if(db.prepare('UPDATE events SET revision=revision+1 WHERE group_id=? AND id=?').run(groupId,event.id).changes!==1)throw unavailable();
  const revision=current(event.id).revision;db.prepare('INSERT INTO event_audit(group_id,event_id,version,actor_id,actor_name,action,before_json,after_json,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(groupId,event.id,revision,user.id,user.nickname,action,a,b,reason,stamp);
 };
 const recipientRoles=(id:string)=>{bound();return db.prepare('SELECT user_id FROM event_roles WHERE group_id=? AND event_id=?').all(groupId,id) as {user_id:string}[];};
 const manager=(id:string,personId:string)=>{bound();return (db.prepare('SELECT manager_id FROM attendees WHERE group_id=? AND event_id=? AND id=?').get(groupId,id,personId) as {manager_id:string}|undefined)?.manager_id;};
 const reporter=(id:string,reportId:string)=>{bound();return (db.prepare('SELECT reporter_id FROM finance_reports WHERE group_id=? AND event_id=? AND id=?').get(groupId,id,reportId) as {reporter_id:string}).reporter_id;};
 const notify=(id:string,userId:string,message:string,stamp:string)=>{required();db.prepare("INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,'finance_updated',?,?)").run(groupId,userId,id,message,stamp);};
 bound();return {current,entries,reports,bill,rooms,scopes,roles,people,details,ownedOrigins,insertEntry,insertReport,insertDecision,audit,recipientRoles,manager,reporter,notify,
  // Financial command IDs remain globally unique; this query returns existence only.
  identityExists(id:string){bound();return !!db.prepare('SELECT 1 FROM finance_entries WHERE id=? UNION ALL SELECT 1 FROM finance_reports WHERE id=?').get(id,id);}};
}
