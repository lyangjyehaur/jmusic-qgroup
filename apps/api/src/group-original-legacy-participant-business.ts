import { optionalEffect } from './optional-effect';
import {randomBytes} from 'node:crypto';
import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {activityState,DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {hash} from './security';
import {activityDate,legacyStamp,requireEventRevision,type EventRow} from './activity-arrangements';
import {rosterDelta} from './activity-publish';
import {claimBlocker,type activityClaimCommands} from './activity-claims';
import {observationBlocker,attendanceOnsiteBlocker,type activityAttendanceCommands} from './activity-attendance';
import type {ActivityBotDefaults} from './activity-bot';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {createOriginalActivityPatchBusiness} from './group-original-activity-patch-business';
import {originalRegistrationPeople} from './group-original-activity-registration';
import {createOriginalRegistrationBot} from './group-original-activity-bot';
import {readOriginalActivityCommandReceipt} from './group-original-activity-command-receipts';

type User={id:string;nickname:string};
type Claims=ReturnType<typeof activityClaimCommands>;
type Attendance=ReturnType<typeof activityAttendanceCommands>;
type Claim=ReturnType<Claims['prepareRequest']>['claim'];
/** Original account authority and mutation ordering, privately bound to one
 * namespace. Required writes share the caller's receipt transaction. */
export function createOriginalLegacyParticipantBusiness(db:DB,binding:OriginalAdministrationBinding,sourceRequest:FastifyRequest,now:()=>Date,defaults:ActivityBotDefaults,hookError:(id:string)=>void){
 const groupId=originalAdministrationGroup(db,binding,sourceRequest),authority=createOriginalActivityPatchBusiness(db,binding,sourceRequest);
 const bound=()=>{if(originalAdministrationGroup(db,binding,sourceRequest)!==groupId)throw Error('Original participant namespace changed');};
 const required=()=>{bound();if(!db.inTransaction)throw Error('Original participant requires its receipt transaction');};
 function plain<T extends object>(row:T){const {group_id,...value}=row as T&{group_id?:string};void group_id;return value as T;}
 const people=(id:string)=>{bound();return originalRegistrationPeople(db,binding,sourceRequest,id).map(plain);};
 const snapshot=(id:string)=>authority.peopleSnapshot(id);
 function event(id:string){const value=authority.current(id);if(!value||value.status==='deleted')throw withApiError(new DomainError('NOT_FOUND','找不到活動或尚未公開',404));return value;}
 function person(e:EventRow,id:string){const value=people(e.id).find(p=>p.id===id&&p.status!=='withdrawn');if(!value)throw withApiError(new DomainError('ATTENDEE_NOT_FOUND','這條報名不存在或已退出',404));return value;}
 function claimManagement(e:EventRow,p:ReturnType<typeof person>,userId:string){authority.access(e.id,userId);if(!(p.manager_id===userId||authority.scopes(e,userId).has('roster')))throw withApiError(new DomainError('CLAIM_PERMISSION','只有原管理人或名單協辦可以核對認領',403));}
 function claimById(e:EventRow,id:string){bound();const value=db.prepare('SELECT * FROM attendee_claims WHERE group_id=? AND event_id=? AND id=?').get(groupId,e.id,id) as Claim|undefined;if(!value)throw withApiError(new DomainError('CLAIM_NOT_FOUND','認領申請不存在',404));return plain(value);}
 function active(claim:Claim,time:Date){return ['invited','requested'].includes(claim.status)&&Date.parse(claim.expires_at)>time.getTime();}
 function eligible(e:EventRow,p:ReturnType<typeof person>){const message=claimBlocker(e,p);if(message)throw new DomainError('CLAIM_INELIGIBLE',message,409);}
 function claimToken(e:EventRow,token:string,time:Date){bound();const value=db.prepare('SELECT * FROM attendee_claims WHERE group_id=? AND event_id=? AND token=?').get(groupId,e.id,token) as Claim|undefined;
  if(!value||!active(value,time))throw withApiError(new DomainError('CLAIM_NOT_FOUND','認領連結不存在、已使用、撤銷或過期',404));
  const p=person(e,value.attendee_id);eligible(e,p);if(!(value.issuer_id&&(p.manager_id===value.issuer_id||authority.scopes(e,value.issuer_id).has('roster'))))throw withApiError(new DomainError('CLAIM_ISSUER_CHANGED','原邀請人已失去管理權限，請重新邀請',409));return {claim:plain(value),person:p};}
 const duplicate=(id:string,userId:string|null)=>{bound();return !!userId&&!!db.prepare("SELECT 1 FROM attendees WHERE group_id=? AND event_id=? AND user_id=? AND status!='withdrawn'").get(groupId,id,userId);};
 function attendancePermission(id:string,user:User,onsite=false){authority.access(id,user.id);const e=event(id),scopes=authority.scopes(e,user.id);if(!scopes.has('attendance')||(onsite&&!scopes.has('roster')))throw withApiError(new DomainError('ATTENDANCE_PERMISSION',onsite?'現場補錄需要名單及出席管理權限':'沒有出席管理權限',403));return e;}
 const onsiteBlocker=(e:EventRow,time:Date)=>{bound();return attendanceOnsiteBlocker(e,time,!!db.prepare('SELECT 1 FROM settlements WHERE group_id=? AND event_id=?').get(groupId,e.id));};
 function optional(id:string,run:()=>unknown){optionalEffect(db,run,()=>{hookError(id);});}
 const bot=()=>createOriginalRegistrationBot(db,binding,sourceRequest,now,defaults);
 function append(e:EventRow,user:User,action:string,before:unknown,after:unknown,reason:string,stamp:string){if(authority.audit(e,user,action,before,after,reason,stamp))optional(e.id,()=>bot().rosterUpdated(e.id,action,[],[]));}
 function notify(e:EventRow,userId:string,kind:'claim_requested'|'claim_decided',message:string,stamp:string){required();db.prepare('INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,?,?,?)').run(groupId,userId,e.id,kind,message,stamp);optional(e.id,()=>bot().personal(e.id,userId,kind));}
 function record(e:EventRow,user:User,action:string,before:ReturnType<typeof snapshot>,reason:string,stamp:string){const delta=rosterDelta(before,snapshot(e.id));if(authority.audit(e,user,action,{participants:delta.prior},{participants:delta.current},reason,stamp))optional(e.id,()=>bot().rosterUpdated(e.id,action,delta.prior as {id:string;status:string}[],delta.current as {id:string;status:string}[]));}
 function prepareIssue(e:EventRow,user:User,input:Parameters<Claims['prepareIssue']>[2]){claimManagement(e,person(e,input.attendeeId),user.id);requireEventRevision(e,input.revision);const p=person(e,input.attendeeId);eligible(e,p);return {event:e,input,person:p};}
 function issue(prepared:ReturnType<typeof prepareIssue>,user:User,time:Date){required();const {event:e,input,person:p}=prepared,stamp=legacyStamp(time);
  const superseded=(db.prepare("SELECT id FROM attendee_claims WHERE group_id=? AND attendee_id=? AND status IN ('invited','requested')").all(groupId,p.id) as {id:string}[]).map(row=>row.id);
  db.prepare("UPDATE attendee_claims SET status='revoked' WHERE group_id=? AND attendee_id=? AND status IN ('invited','requested')").run(groupId,p.id);
  const claimId=randomBytes(8).toString('hex'),token=randomBytes(24).toString('base64url'),expiresAt=legacyStamp(new Date(time.getTime()+7*86400000));
  db.prepare("INSERT INTO attendee_claims(group_id,id,event_id,attendee_id,token,issuer_id,requester_id,status,expires_at,created_at,decided_at) VALUES(?,?,?,?,?,?,NULL,'invited',?,?,NULL)").run(groupId,claimId,e.id,p.id,token,user.id,expiresAt,stamp);
  append(e,user,'claim_invited',{}, {claim_id:claimId,attendee_id:p.id,name:p.nickname,superseded},input.reason,stamp);return claimId;}
 function prepareRequest(e:EventRow,user:User,token:string,input:Parameters<Claims['prepareRequest']>[3]){
  if(input.confirmIdentity!==true||input.keepPayment!==true)throw withApiError(new DomainError('CLAIM_CONFIRM','請確認本人身份以及保留原付款責任',400));
  requireEventRevision(e,input.revision);const {claim,person:p}=claimToken(e,token,now());
  if(claim.status!=='invited')throw withApiError(new DomainError('CLAIM_PENDING','已有認領申請，請等待管理人核對',409));
  if(!user.nickname)throw withApiError(new DomainError('NICKNAME_REQUIRED','請先設定自己的稱呼',409));
  if(user.id===p.manager_id)throw withApiError(new DomainError('CLAIM_OWN_MANAGER','請由被代報者自己的帳號申請認領',409));
  if(duplicate(e.id,user.id))throw withApiError(new DomainError('ALREADY_REGISTERED','你已有本人報名；請先與管理人核對重複項，不能自動合併名額或款項',409));return {event:e,claim,person:p};}
 function submitRequest(prepared:ReturnType<typeof prepareRequest>,user:User,time:Date){required();const {event:e,claim,person:p}=prepared,stamp=legacyStamp(time);
  db.prepare("UPDATE attendee_claims SET status='requested',requester_id=? WHERE group_id=? AND id=?").run(user.id,groupId,claim.id);
  append(e,user,'claim_requested',{}, {claim_id:claim.id,name:p.nickname,requester_name:user.nickname},'',stamp);
  for(const recipient of new Set([p.manager_id,e.owner_id]))notify(e,recipient,'claim_requested',p.nickname+' 的报名认领申请待核对',stamp);return claim.id;}
 function prepareDecision(e:EventRow,user:User,claimId:string,input:Parameters<Claims['prepareDecision']>[3]){
  const target=claimById(e,claimId);claimManagement(e,person(e,target.attendee_id),user.id);
  if(input.decision==='approve'&&input.confirmPerson!==true)throw withApiError(new DomainError('CLAIM_CONFIRM','請確認核對了申請人就是這位參加者',400));
  requireEventRevision(e,input.revision);const claim=claimById(e,claimId),p=person(e,claim.attendee_id);
  if(!active(claim,now()))throw withApiError(new DomainError('CLAIM_INACTIVE','認領邀請已失效',409));
  if(input.decision==='approve'){
   if(claim.status!=='requested'||!claim.requester_id)throw withApiError(new DomainError('CLAIM_NOT_REQUESTED','對方尚未申請認領',409));eligible(e,p);
   if(duplicate(e.id,claim.requester_id))throw withApiError(new DomainError('ALREADY_REGISTERED','申請人新增了本人報名，請先處理重複項後重新核對',409));}
  return {event:e,input,claim,person:p,claimId};}
 function decide(prepared:ReturnType<typeof prepareDecision>,user:User,time:Date){required();const {event:e,input,claim,person:p,claimId}=prepared,stamp=legacyStamp(time);
  if(input.decision==='approve'){
   const payerId=p.payer_kind==='manager'?'account:'+hash(e.id+':'+p.manager_id).slice(0,16):'person:'+p.id;
   db.prepare('INSERT INTO attendee_payment_origins(group_id,attendee_id,payer_id,payer_name,claimant_owns,payer_user_id) VALUES(?,?,?,?,?,?)').run(groupId,p.id,payerId,p.payer_kind==='manager'?p.manager_name:p.nickname,p.payer_kind==='self'?1:0,p.payer_kind==='manager'?p.manager_id:null);
   const before=snapshot(e.id);db.prepare('UPDATE attendees SET user_id=?,manager_id=?,updated_at=? WHERE group_id=? AND id=?').run(claim.requester_id,claim.requester_id,stamp,groupId,p.id);db.prepare('INSERT OR IGNORE INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,?,?)').run(groupId,e.id,claim.requester_id,stamp);
   const delta=rosterDelta(before,snapshot(e.id));append(e,user,'claim_approved',{participants:delta.prior},{participants:delta.current,claim_id:claimId,attendee_id:p.id,payer_id:payerId},input.reason,stamp);
  }else append(e,user,'claim_'+input.decision,{claim_id:claimId,status:claim.status},{status:input.decision},input.reason,stamp);
  db.prepare('UPDATE attendee_claims SET status=?,decided_at=? WHERE group_id=? AND id=?').run(input.decision==='approve'?'approved':input.decision==='reject'?'rejected':'revoked',stamp,groupId,claimId);
  if(claim.requester_id)notify(e,claim.requester_id,'claim_decided','报名认领已'+(input.decision==='approve'?'通过，原名额及款项保留':'结束，请联系管理人'),stamp);return claimId;}
 function prepareChange(e:EventRow,user:User,personId:string,input:Parameters<Attendance['prepareChange']>[3]){
  attendancePermission(e.id,user);requireEventRevision(e,input.revision);const blocker=observationBlocker(e,now());if(blocker)throw new DomainError('ATTENDANCE_LOCKED',blocker,409);
  const p=people(e.id).find(p=>p.id===personId);if(!p||(p.status!=='confirmed'&&p.attendance==='unknown'))throw withApiError(new DomainError('ATTENDANCE_PERSON','請先確認正式名額，臨時加入請使用現場補錄',409));
  if(['ended','cancelled'].includes(activityState(e,now()).phase)&&!input.reason)throw withApiError(new DomainError('ATTENDANCE_REASON','活動已結束或取消，更正出席時請填寫原因',400));
  const arrived=input.arrivedAt?activityDate(input.arrivedAt):null,left=input.leftAt?activityDate(input.leftAt):null;
  if((arrived&&Date.parse(arrived)>now().getTime())||(left&&Date.parse(left)>now().getTime())||(arrived&&left&&left<arrived))throw withApiError(new DomainError('ATTENDANCE_TIME','實際到離場時間不能在將來，離場不能早於到場',400));
  if(['unknown','absent'].includes(input.attendance)&&(arrived||left))throw withApiError(new DomainError('ATTENDANCE_TIME','未核對或缺席狀態不能填寫到離場時間',400));return {event:e,input,personId,person:p,arrived,left};}
 function change(prepared:ReturnType<typeof prepareChange>,user:User,time:Date){required();const {event:e,input,personId,person:p,arrived,left}=prepared,stamp=legacyStamp(time),before=snapshot(e.id);
  if(input.attendance!==p.attendance||input.note!==p.attendance_note||arrived!==p.arrived_at||left!==p.left_at)db.prepare('UPDATE attendees SET attendance=?,attendance_note=?,arrived_at=?,left_at=?,updated_at=? WHERE group_id=? AND id=?').run(input.attendance,input.note,arrived,left,stamp,groupId,personId);
  record(e,user,'attendance_updated',before,input.reason,stamp);}
 function prepareOnsite(e:EventRow,user:User,input:Parameters<Attendance['prepareOnsite']>[2]){
  attendancePermission(e.id,user,true);if(input.acceptConditions!==true)throw withApiError(new DomainError('ONSITE_TERMS','請確認已與現場參加者核對目前安排和費用規則',400));
  requireEventRevision(e,input.revision);const blocker=onsiteBlocker(e,now());if(blocker)throw new DomainError('ONSITE_LOCKED',blocker,409);
  if(input.conditionsVersion!==e.conditions_version)throw withApiError(new DomainError('CONDITIONS_CHANGED','請載入最新安排並確認現場人員已接受目前費用規則',409));
  const existing=people(e.id),added=input.people.map(p=>{if(p.isSelf&&existing.some(row=>row.user_id===user.id&&row.status!=='withdrawn'))throw withApiError(new DomainError('ALREADY_REGISTERED','你已報名或待確認，請管理現有報名',409));if((!p.isSelf&&!p.name)||(p.isSelf&&p.payerKind!=='self'))throw withApiError(new DomainError('INVALID_REGISTRATION','請填寫現場參加者稱呼及正確的付款歸屬',400));return {...p,name:p.isSelf?user.nickname:p.name};});
  if(e.capacity&&existing.filter(row=>row.status==='confirmed').length+added.length>e.capacity&&!input.allowOverCapacity)throw withApiError(new DomainError('ONSITE_CAPACITY','補錄會超過人數上限，請明確確認超額名額',409));
  if(existing.some(row=>row.status==='waiting')&&!input.overrideWaitlist)throw withApiError(new DomainError('ONSITE_WAITLIST','仍有候補，請先協調並明確確認本次現場補錄不按原候補排隊',409));return {event:e,input,people:added};}
 function onsite(prepared:ReturnType<typeof prepareOnsite>,user:User,time:Date){required();const {event:e,input,people:added}=prepared,stamp=legacyStamp(time),before=snapshot(e.id),party=randomBytes(8).toString('hex');
  db.prepare("INSERT INTO roster_parties(group_id,id,event_id,manager_id,queue_mode,created_at) VALUES(?,?,?,?,'individual',?)").run(groupId,party,e.id,user.id,stamp);
  for(const p of added){const personId=randomBytes(8).toString('hex');db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,user_id,party_id,name,note,payer_kind,status,attendance,created_at,updated_at,accepted_conditions_version,confirmation_state) VALUES(?,?,?,?,?,?,?,?,?,'confirmed','present',?,?,?,'accepted')").run(groupId,personId,e.id,user.id,p.isSelf?user.id:null,party,p.name,p.note,p.payerKind,stamp,stamp,e.conditions_version);db.prepare("INSERT INTO attendee_consents(group_id,attendee_id,event_id,version,decision,actor_id,actor_name,reason,created_at) VALUES(?,?,?,?,'accepted',?,?,'报名时接受当前安排',?)").run(groupId,personId,e.id,e.conditions_version,user.id,user.nickname,stamp);}
  record(e,user,'onsite_added',before,input.reason,stamp);}
 return {event,access:authority.access,people,person,claimManagement,claimById,claimToken,attendancePermission,
  claimForRequester:(id:string,token:string)=>{bound();return db.prepare('SELECT requester_id FROM attendee_claims WHERE group_id=? AND event_id=? AND token=?').get(groupId,id,token) as {requester_id:string|null}|undefined;},
  requestState:(id:string,token:string,userId:string)=>{bound();return db.prepare('SELECT status,expires_at FROM attendee_claims WHERE group_id=? AND event_id=? AND token=? AND requester_id=?').get(groupId,id,token,userId) as {status:string;expires_at:string}|undefined;},
  origins:(id:string)=>{bound();return (db.prepare('SELECT * FROM attendee_payment_origins WHERE group_id=? AND attendee_id IN (SELECT id FROM attendees WHERE group_id=? AND event_id=?) ORDER BY attendee_id').all(groupId,groupId,id) as {attendee_id:string;payer_name:string}[]).map(plain);},
  allClaims:(id:string)=>{bound();return (db.prepare('SELECT * FROM attendee_claims WHERE group_id=? AND event_id=? ORDER BY id').all(groupId,id) as Claim[]).map(plain);},
  claims:{prepareIssue,issue,prepareRequest,request:submitRequest,prepareDecision,decide},attendance:{prepareChange,change,prepareOnsite,onsite}};
}

/** Frozen markers remain read-only; new global/scoped copies commit together. */
export function recordOriginalLegacyParticipantReceipt(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest,userId:string,key:string,signature:string,result:{id:string;starts_at:string},stamp:string){
 const groupId=originalAdministrationGroup(db,binding,request),json=JSON.stringify(result),unavailable=()=>withApiError(new DomainError('REQUEST_CONFLICT','原操作結果無法辨識，請保留操作編號',409));
 if(!db.inTransaction)throw Error('Original participant requires its business transaction');
 if(db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(userId,key,signature,json,200,stamp).changes!==1)throw unavailable();
 if(db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,?,?)').run(groupId,userId,key,signature,json,200,stamp).changes!==1)throw unavailable();
 if(db.prepare("INSERT INTO group_request_result_scopes VALUES(?,?,'group',?)").run(userId,key,groupId).changes!==1)throw unavailable();
 const saved=readOriginalActivityCommandReceipt(db,binding,request,userId,key,signature);
 if(!saved||saved.response_json!==json||saved.response_status!==200||saved.created_at!==stamp)throw unavailable();
}
