import { optionalEffect } from './optional-effect';
import {randomBytes} from 'node:crypto';
import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {FinancePayload,FinancePreview,type FinanceCommand,type FinancePrepared,type FinanceTransaction} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import type {z} from 'zod';
import {hash} from './security';
import {withApiError} from './error-display';
import {activityDate,legacyStamp,requireEventRevision,type EventRow} from './activity-arrangements';
import {requireGroupActivityAccess,readGroupEvent,groupEventScopes} from './group-activities-repository';
import {groupActivityActor,appendGroupEventAudit} from './group-activity-arrangements';
import {createGroupActivityBot} from './group-activity-bot';
import {projectJournal} from './finance-projection';
import {financeKinds,financeBlockers,relabelParties,validateRoomJournal} from './finance-context';
import {groupFinanceEntries,groupFinanceReports,groupFinanceBill,groupFinanceRooms,groupFinanceParties,groupFinanceSummary} from './group-finance-context';
import {financeToken} from './finance';
import {isOriginalSiteGroup} from './group-legacy-identity';
function groupUserScopes(db:DB,context:GroupContext,id:string,userId:string){
 const event=readGroupEvent(db,context,id);if(event.owner_id===userId)return new Set(['settlement']);
 const row=db.prepare('SELECT permissions_json FROM event_roles WHERE group_id=? AND event_id=? AND user_id=?').get(context.groupId,id,userId) as {permissions_json:string}|undefined;
 return new Set<string>(row?JSON.parse(row.permissions_json):[]);
}
function fail(message:string,status=400):never{throw new DomainError('FINANCE_OPERATION',message,status);}

function canonical(value:unknown):string{if(typeof value==='bigint')return value.toString();if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';if(value&&typeof value==='object')return '{'+Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,v])=>JSON.stringify(key)+':'+canonical(v)).join(',')+'}';return JSON.stringify(value);}
export function groupFinanceToken(db:DB,context:GroupContext,event:EventRow,operation:z.infer<typeof FinancePrepared>){
 return withGroupTransaction(db,context,()=>isOriginalSiteGroup(db,context)?financeToken(event,operation):hash(canonical([context.groupId,event.id,event.revision,{...operation,...(operation.last_seq!==undefined?{last_seq:BigInt(operation.last_seq)}:{})}])));
}
export function groupFinanceTransaction(db:DB,context:GroupContext,id:string,input:z.infer<typeof FinanceTransaction>,reporting:boolean,now:Date,roomDefinitions?:{id:string;name:string}[]):z.infer<typeof FinancePayload>{
 return withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);groupActivityActor(db,context);

  const {parties,owned}=groupFinanceParties(db,context,id),used:string[]=[];
  if(reporting&&!['collection','expense','deposit'].includes(input.kind))throw withApiError(new DomainError('FINANCE_OPERATION','只能申報轉帳、個人墊付或訂金／押金',403));
  if(reporting&&input.custom_parties.length)throw withApiError(new DomainError('FINANCE_OPERATION','其他款項人員須由結算管理者核對建立',403));
  for(const p of input.custom_parties){if(parties.has(p.id))throw withApiError(new DomainError('FINANCE_OPERATION','其他款項人員標識重複',400));parties.set(p.id,{...p,label:p.name});}relabelParties(parties);
  function party(value:string|undefined){if(!value||!/^(account|person|custom):[a-f0-9]{16}$/.test(value)||!parties.has(value))throw withApiError(new DomainError('FINANCE_OPERATION','請選擇本活動有效的款項人員',400));used.push(value);return value;}
  const occurred_at=activityDate(input.occurred_at);if(Date.parse(occurred_at)>now.getTime())throw withApiError(new DomainError('FINANCE_OPERATION','實際款項時間不能在將來',400));
  const [whole,decimal='']=input.amount.split('.'),amount_cents=Number(whole)*100+Number(decimal.padEnd(2,'0'));if(amount_cents<=0)throw withApiError(new DomainError('FINANCE_OPERATION','款項金額須大於零',400));
  const kind=input.kind,result:z.infer<typeof FinancePayload>={kind,amount_cents,occurred_at,note:input.note,reason:input.reason};
  if(['collection','refund','reimbursement'].includes(kind)){
    result.payer_id=party(input.payer_id);const funding=kind==='collection'?'pool':input.funding??'pool';if(kind!=='collection')result.funding=funding;
    if(funding==='payer'){result.funder_id=party(input.funder_id);if(result.funder_id===result.payer_id)throw withApiError(new DomainError('FINANCE_OPERATION','個人墊退／償還的出資人與款項歸屬不能相同',400));}else result.custodian_id=party(input.custodian_id);
    result.actual_party_id=input.actual_party_id?party(input.actual_party_id):result.payer_id;if(result.actual_party_id!==result.payer_id&&!input.reason)throw withApiError(new DomainError('FINANCE_OPERATION','實際轉款／收款人與款項歸屬不同，請填寫代付依據',400));
  }else if(['expense','deposit','merchant_refund','deposit_return'].includes(kind)){
    if(!input.funding||(reporting&&input.funding!=='payer'))throw withApiError(new DomainError('FINANCE_OPERATION','請選擇個人墊付或活動代收資金',400));result.funding=input.funding;
    if(input.funding==='payer')result.payer_id=party(input.payer_id);else result.custodian_id=party(input.custodian_id);
    if(kind==='expense'||kind==='deposit'){if(!input.merchant)throw withApiError(new DomainError('FINANCE_OPERATION','請填寫店家',400));result.merchant=input.merchant;}
  }else if(kind==='credit_transfer'||kind==='cash_transfer'){
    result.from_id=party(input.from_id);result.to_id=party(input.to_id);if(result.from_id===result.to_id)throw withApiError(new DomainError('FINANCE_OPERATION','轉出與轉入人員不能相同',400));if(!input.reason)throw withApiError(new DomainError('FINANCE_OPERATION','移交資金或更正歸屬須填寫原因',400));
  }
  let reference:ReturnType<typeof groupFinanceEntries>[number]|undefined;
  if(['merchant_refund','deposit_return','deposit_apply'].includes(kind)){
    reference=groupFinanceEntries(db,context,id).find(e=>e.id===input.reference_id);const expected=kind==='merchant_refund'?['expense','deposit_apply']:['deposit'];
    if(!input.reference_id||!/^[a-f0-9]{16}$/.test(input.reference_id)||!reference||!expected.includes(reference.kind))throw withApiError(new DomainError('FINANCE_OPERATION','請選擇本活動對應的店家支出或訂金記錄',400));
    result.reference_id=reference.id;result.merchant=reference.payload.merchant;if(kind==='deposit_apply'&&!input.reason)throw withApiError(new DomainError('FINANCE_OPERATION','訂金抵消費或押金轉損失須填寫依據',400));
  }
  const rooms=roomDefinitions??groupFinanceRooms(db,context,id);if(rooms.length||input.room_id){const room=rooms.find(r=>r.id===input.room_id);if(!room)throw withApiError(new DomainError('FINANCE_OPERATION','請選擇本活動的包間',400));if(reference&&reference.payload.room_id!==room.id)throw withApiError(new DomainError('FINANCE_OPERATION','退款或訂金處理須與原款項屬於同一包間',400));result.room_id=room.id;result.room_name=room.name;}
  if(reporting&&(!result.payer_id||!owned.has(result.payer_id)))throw withApiError(new DomainError('FINANCE_OPERATION','只能申報本人或自己管理的未綁定同行款項',403));
  if(input.custom_parties.some(p=>!used.includes(p.id)))throw withApiError(new DomainError('FINANCE_OPERATION','新款項人員必須用於本次記錄',400));
  result.parties=[...new Set(used)].map(id=>parties.get(id)!);result.method=input.method;return result;
});
}

export function groupPrepareFinance(db:DB,context:GroupContext,id:string,input:z.infer<typeof FinanceCommand>,now:Date):z.infer<typeof FinancePrepared>{
 return withGroupTransaction(db,context,()=>{const event=requireGroupActivityAccess(db,context,id),user=groupActivityActor(db,context);

  if(event.lifecycle==='draft')throw withApiError(new DomainError('FINANCE_OPERATION','發布活動後才能登記款項',409));const manage=groupEventScopes(db,context,id).has('settlement'),action=input.command;
  if(!['report','withdraw'].includes(action)&&!manage)throw withApiError(new DomainError('FINANCE_OPERATION','只有發起者或指定結算人可以確認或更正款項',403));
  const entries=groupFinanceEntries(db,context,id),claims=groupFinanceReports(db,context,id),summary=groupFinanceSummary(db,context,id,entries,claims),result:z.infer<typeof FinancePrepared>={command:action};
  function validate(candidate:(typeof entries)[number]){const all=[...entries,candidate];projectJournal(all);validateRoomJournal(all,groupFinanceRooms(db,context,id),!!groupFinanceBill(db,context,id).invoice?.rooms?.length);}
  const next=(id:string,kind:string,payload:z.infer<typeof FinancePayload>,reversal_of:string|null=null)=>({id,kind,payload,reversal_of,seq:BigInt(summary.last_seq)+1n,actor_name:user.nickname,occurred_at:legacyStamp(now),created_at:legacyStamp(now),source_report_id:null});
  if(input.command==='record'||input.command==='report'){
    // This narrow identity check prevents reusing an original operation in another group.
    if(db.prepare('SELECT group_id,event_id FROM finance_entries WHERE id=? UNION ALL SELECT group_id,event_id FROM finance_reports WHERE id=?').get(input.id,input.id))throw withApiError(new DomainError('FINANCE_OPERATION','這筆記錄已存在，請載入最新版核對',409));
    result.id=input.id;result.transaction=groupFinanceTransaction(db,context,id,input.transaction,action==='report',now);
    if(action==='report'){if(claims.filter(r=>!r.decision&&r.reporter_id===user.id).length>=20||claims.filter(r=>!r.decision).length>=500)throw withApiError(new DomainError('FINANCE_OPERATION','待核對申報過多，請先處理已有申報',409));}else validate(next(result.id,result.transaction.kind!,result.transaction));
  }else if(input.command==='accept'||input.command==='reject'||input.command==='withdraw'){
    const claim=claims.find(r=>r.id===input.report_id);if(!claim||(!manage&&claim.reporter_id!==user.id))throw withApiError(new DomainError('FINANCE_OPERATION','申報不存在或無權處理',404));if(claim.decision)throw withApiError(new DomainError('FINANCE_OPERATION','申報已處理，請載入最新版',409));if(action==='withdraw'&&claim.reporter_id!==user.id)throw withApiError(new DomainError('FINANCE_OPERATION','只能撤回自己的未確認申報',403));if(action==='reject'&&!input.reason)throw withApiError(new DomainError('FINANCE_OPERATION','請填寫退回原因',400));
    result.report_id=input.report_id;result.reason=input.reason;if(action==='accept'){result.id=claim.id;result.transaction=claim.payload;validate(next(claim.id,claim.payload.kind!,claim.payload));}
  }else if(input.command==='reverse'){
    const entry=entries.find(e=>e.id===input.entry_id);if(!entry||!financeKinds.has(entry.kind))throw withApiError(new DomainError('FINANCE_OPERATION','只能沖正本活動已確認的款項',404));if(projectJournal(entries).reversed.has(entry.id))throw withApiError(new DomainError('FINANCE_OPERATION','款項已經沖正',409));result.entry_id=entry.id;result.reason=input.reason;validate(next('preview-reversal','reversal',{},entry.id));
  }else if(input.command==='close'){
    if(summary.state==='closed')throw withApiError(new DomainError('FINANCE_OPERATION','帳務已結清',409));const problems=financeBlockers(summary,claims.filter(r=>!r.decision).length);if(problems.length)fail(problems.join('；'),409);result.bill_version=summary.bill_version;result.last_seq=summary.last_seq;
  }else if(input.command==='reopen'){if(summary.state!=='closed')throw withApiError(new DomainError('FINANCE_OPERATION','目前帳務尚未結清',409));result.reason=input.reason;}
  return result;
});
}

export function groupPreviewFinance(db:DB,context:GroupContext,id:string,input:z.infer<typeof FinanceCommand>,now:Date){
 return withGroupTransaction(db,context,()=>{const event=requireGroupActivityAccess(db,context,id),user=groupActivityActor(db,context);
const command=groupPrepareFinance(db,context,id,input,now),entries=groupFinanceEntries(db,context,id);if(['record','accept','reverse'].includes(command.command))entries.push({id:command.id??'preview',kind:command.command==='reverse'?'reversal':command.transaction!.kind!,seq:BigInt(entries.at(-1)?.seq??0)+1n,payload:command.transaction??{},reversal_of:command.entry_id??null,actor_name:user.nickname,occurred_at:legacyStamp(now),created_at:legacyStamp(now),source_report_id:null});const state=projectJournal(entries);return FinancePreview.parse({command,preview_token:groupFinanceToken(db,context,event,command),projection:{cost_cents:state.cost,held_cents:state.held,deposit_cents:state.deposit,credit:Object.fromEntries(state.credit)}});});
}

export function groupRequireFinanceAuthority(db:DB,context:GroupContext,id:string,operation:z.infer<typeof FinanceCommand>){
 return withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);const user=groupActivityActor(db,context);

 if(!['report','withdraw'].includes(operation.command)&&!groupEventScopes(db,context,id).has('settlement'))throw withApiError(new DomainError('FINANCE_OPERATION','沒有款項管理權限',403));
 if(operation.command==='withdraw'){const claim=groupFinanceReports(db,context,id).find(r=>r.id===operation.report_id);if(!claim||claim.reporter_id!==user.id)throw withApiError(new DomainError('FINANCE_OPERATION','只能撤回自己的申報',403));}
});
}

export function groupExecuteFinance(db:DB,context:GroupContext,id:string,input:{revision:number;operation:z.infer<typeof FinanceCommand>;preview_token:string},at:Date,bot:ReturnType<typeof createGroupActivityBot>,onHookError:()=>void){
 return withGroupTransaction(db,context,()=>{const event=requireGroupActivityAccess(db,context,id),user=groupActivityActor(db,context);


    requireEventRevision(event,input.revision);const command=groupPrepareFinance(db,context,id,input.operation,at);if(input.preview_token!==groupFinanceToken(db,context,event,command))throw withApiError(new DomainError('FINANCE_OPERATION','款項內容已有變動，請重新核對預覽',409));
    const stamp=legacyStamp(at),before=groupFinanceSummary(db,context,id),action=command.command;
    const append=(uid:string,kind:string,payload:z.infer<typeof FinancePayload>|z.infer<typeof FinancePrepared>,source:string|null=null,reversal:string|null=null)=>db.prepare('INSERT INTO finance_entries(group_id,id,event_id,kind,payload_json,occurred_at,actor_id,actor_name,created_at,source_report_id,reversal_of) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(context.groupId,uid,id,kind,canonical({...payload,...('last_seq' in payload&&payload.last_seq!==undefined?{last_seq:BigInt(payload.last_seq)}:{})}),'occurred_at' in payload?payload.occurred_at??stamp:stamp,user.id,user.nickname,stamp,source,reversal);
    if(action==='report')db.prepare('INSERT INTO finance_reports(group_id,id,event_id,reporter_id,reporter_name,payload_json,created_at) VALUES(?,?,?,?,?,?,?)').run(context.groupId,command.id!,id,user.id,user.nickname,JSON.stringify(command.transaction),stamp);
    else if(action==='accept'||action==='reject'||action==='withdraw'){
      db.prepare('INSERT INTO finance_report_actions(group_id,event_id,report_id,decision,actor_id,actor_name,reason,created_at) VALUES(?,?,?,?,?,?,?,?)').run(context.groupId,id,command.report_id!,{accept:'accepted',reject:'rejected',withdraw:'withdrawn'}[action]!,user.id,user.nickname,command.reason!,stamp);
      if(action==='accept')append(command.id!,command.transaction!.kind!,command.transaction!,command.report_id);
    }else if(action==='record')append(command.id!,command.transaction!.kind!,command.transaction!);
    else append(randomBytes(8).toString('hex'),{reverse:'reversal',close:'close',reopen:'reopen'}[action]!,command,null,command.entry_id??null);
    const after=groupFinanceSummary(db,context,id),privateAction=['report','reject','withdraw'].includes(action),operation=privateAction?Object.fromEntries(Object.entries(command).filter(([key])=>!['transaction','reason'].includes(key))):command;
    const auditOperation=command.last_seq===undefined?operation:{...operation,last_seq:BigInt(command.last_seq)};
    appendGroupEventAudit(db,context,id,'finance_'+action,{state:before.state},{operation:auditOperation,state:after.state},privateAction?'':command.reason??command.transaction?.reason??'',stamp,canonical);
    const recipients=new Set([event.owner_id,...(db.prepare('SELECT user_id FROM event_roles WHERE group_id=? AND event_id=?').all(context.groupId,id) as {user_id:string}[]).filter(r=>groupUserScopes(db,context,id,r.user_id).has('settlement')).map(r=>r.user_id)]),{users}=groupFinanceParties(db,context,id);
    for(const p of command.transaction?.parties??[]){if(users.has(p.id))recipients.add(users.get(p.id)!);else if(p.id.startsWith('person:')){const row=db.prepare('SELECT manager_id FROM attendees WHERE group_id=? AND event_id=? AND id=?').get(context.groupId,id,p.id.slice(7)) as {manager_id:string}|undefined;if(row)recipients.add(row.manager_id);}}
    if(command.report_id)recipients.add((db.prepare('SELECT reporter_id FROM finance_reports WHERE group_id=? AND id=?').get(context.groupId,command.report_id) as {reporter_id:string}).reporter_id);
    for(const recipient of recipients)if(recipient!==user.id)db.prepare("INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,'finance_updated',?,?)").run(context.groupId,recipient,id,event.title+' 的款项记录有更新，请查看收付款账本',stamp);
    optionalEffect(db,()=>{if(action==='close')bot.broadcast(id,'finance_closed');else if(action==='reopen'||(before.state==='closed'&&after.state!=='closed'))bot.broadcast(id,'finance_reopened');for(const recipient of recipients)if(recipient!==user.id)bot.personal(id,recipient,'finance_updated');},()=>{onHookError();});
 return {id,revision:readGroupEvent(db,context,id).revision};
},true);
}
