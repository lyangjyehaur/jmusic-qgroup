import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { FinancePayload,FinanceParty,FinanceRoom,FinanceSummary,FinanceView } from '@qgroup/contracts';
import { storedFinance,LedgerInvoice,accountKey,relabelParties,roomReconciliation,financeBlockers,type Entry,type Report } from './finance-context';
import {requireGroupActivityAccess,groupEventScopes} from './group-activities-repository';
import {projectJournal} from './finance-projection';
import {z} from 'zod';
const sum=(values:number[])=>{const value=values.reduce((a,b)=>a+b,0);if(!Number.isSafeInteger(value))throw Error('Unsafe invoice total');return value;};

export function groupFinanceEntries(db:DB,context:GroupContext,id:string):Entry[] {
  return withGroupTransaction(db,context,()=>{
    requireGroupActivityAccess(db,context,id);
    return (db.prepare('SELECT id,CAST(seq AS TEXT) AS seq,kind,reversal_of,payload_json,occurred_at,created_at,actor_name,source_report_id FROM finance_entries WHERE group_id=? AND event_id=? ORDER BY finance_entries.seq')
      .all(context.groupId,id) as (Omit<Entry,'payload'|'seq'>&{seq:string;payload_json:string})[]).map(({payload_json,...row})=>({...row,seq:BigInt(row.seq),payload:storedFinance(FinancePayload,payload_json)}));
  });
}

export function groupFinanceReports(db:DB,context:GroupContext,id:string):Report[]{return withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);return (db.prepare('SELECT r.id,CAST(r.seq AS TEXT) AS seq,r.reporter_id,r.reporter_name,r.created_at,r.payload_json,a.decision,a.reason AS decision_reason,a.actor_name AS decision_by,a.created_at AS decided_at FROM finance_reports r LEFT JOIN finance_report_actions a ON a.group_id=r.group_id AND a.event_id=r.event_id AND a.report_id=r.id WHERE r.group_id=? AND r.event_id=? ORDER BY r.seq').all(context.groupId,id) as (Omit<Report,'payload'|'seq'>&{seq:string;payload_json:string})[]).map(({payload_json,...row})=>({...row,seq:BigInt(row.seq),payload:storedFinance(FinancePayload,payload_json)}));});
}

export function groupFinanceBill(db:DB,context:GroupContext,id:string){return withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);const version=(db.prepare('SELECT COALESCE(MAX(version),0) AS version FROM settlement_history WHERE group_id=? AND event_id=?').get(context.groupId,id) as {version:number}).version;const row=db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=? AND event_id=? AND version=?').get(context.groupId,id,version) as {snapshot_json:string}|undefined;return {version,invoice:row?storedFinance(LedgerInvoice,row.snapshot_json):null};});
}

export function groupFinanceRooms(db:DB,context:GroupContext,id:string){return withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);const {invoice}=groupFinanceBill(db,context,id);if(invoice)return invoice.rooms??[];const row=db.prepare('SELECT snapshot_json FROM event_room_plans WHERE group_id=? AND event_id=? ORDER BY version DESC LIMIT 1').get(context.groupId,id) as {snapshot_json:string}|undefined;return row?storedFinance(z.array(FinanceRoom),row.snapshot_json):[];});
}

export function groupFinanceParties(db:DB,context:GroupContext,id:string,entries=groupFinanceEntries(db,context,id),reports=groupFinanceReports(db,context,id)){
  return withGroupTransaction(db,context,()=>{
  const event=requireGroupActivityAccess(db,context,id),viewer=['member','resource'].includes(context.authority)?context.actorId:null;
  const parties=new Map<string,z.infer<typeof FinanceParty>>(),owned=new Set<string>(),users=new Map<string,string>();
  function add(id:string,name:string,overwrite=true){if(overwrite||!parties.has(id))parties.set(id,{id,name,label:name});}
  const nickname=(id:string)=>(db.prepare('SELECT COALESCE(p.nickname,u.nickname) AS nickname FROM users u LEFT JOIN group_member_profiles p ON p.group_id=? AND p.user_id=u.id WHERE u.id=?').get(context.groupId,id) as {nickname:string}|undefined)?.nickname;
  add(accountKey(event.id,event.owner_id),nickname(event.owner_id)!);
  const roles=db.prepare('SELECT r.user_id,COALESCE(p.nickname,u.nickname) AS nickname FROM event_roles r JOIN users u ON u.id=r.user_id LEFT JOIN group_member_profiles p ON p.group_id=r.group_id AND p.user_id=r.user_id WHERE r.group_id=? AND r.event_id=?').all(context.groupId,event.id) as {user_id:string;nickname:string}[];
  for(const role of roles)add(accountKey(event.id,role.user_id),role.nickname);
  const people=db.prepare('SELECT a.*,COALESCE(u.nickname,a.name) AS nickname,COALESCE(m.nickname,account.nickname) AS manager_name,o.payer_id AS origin_id,o.payer_name AS origin_name,o.payer_user_id,o.claimant_owns FROM attendees a LEFT JOIN group_member_profiles u ON u.group_id=a.group_id AND u.user_id=a.user_id JOIN users account ON account.id=a.manager_id LEFT JOIN group_member_profiles m ON m.group_id=a.group_id AND m.user_id=a.manager_id LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id LEFT JOIN attendee_payment_origins o ON o.group_id=a.group_id AND o.attendee_id=a.id WHERE a.group_id=? AND a.event_id=? ORDER BY p.seq,a.seq').all(context.groupId,event.id) as {id:string;status:string;manager_id:string;user_id:string|null;nickname:string;manager_name:string;origin_id:string|null;origin_name:string|null;payer_user_id:string|null;claimant_owns:number|null}[];
  for(const p of people){if(p.status==='invited')continue;add(accountKey(event.id,p.manager_id),p.manager_name);add(p.user_id?accountKey(event.id,p.user_id):'person:'+p.id,p.nickname);if(p.origin_id)add(p.origin_id,p.origin_name!,false);}
  for(const entry of entries)for(const p of entry.payload.parties??[])add(p.id,p.name,false);
  const related=new Set([event.owner_id,...roles.map(r=>r.user_id),...people.flatMap(p=>[p.manager_id,...(p.user_id?[p.user_id]:[]),...(p.payer_user_id?[p.payer_user_id]:[])])]);
  for(const id of related){const person=people.find(p=>p.user_id===id);const name=person?.nickname??nickname(id);if(name===undefined)continue;const key=accountKey(event.id,id);add(key,name);users.set(key,id);if(id===viewer)owned.add(key);}
  for(const p of people){if(!p.user_id&&p.manager_id===viewer)owned.add('person:'+p.id);if(p.origin_id&&p.claimant_owns&&p.user_id){users.set(p.origin_id,p.user_id);if(p.user_id===viewer)owned.add(p.origin_id);}if(viewer&&p.origin_id===accountKey(event.id,viewer)){owned.add(p.origin_id);users.set(p.origin_id,viewer);}}
  for(const row of db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=? AND event_id=? ORDER BY version').all(context.groupId,event.id) as {snapshot_json:string}[]){const invoice=storedFinance(LedgerInvoice,row.snapshot_json);if(invoice.collector)add(invoice.collector.id,invoice.collector.name,false);for(const p of [...(invoice.input?.custom_payers??[]),...invoice.payers])add(p.id,p.name,false);}
  for(const entry of [...entries,...reports])for(const p of entry.payload.parties??[])add(p.id,p.name,false);
  relabelParties(parties);return {parties,owned,users};
});
}

export function groupFinanceSummary(db:DB,context:GroupContext,id:string,entries=groupFinanceEntries(db,context,id),reports=groupFinanceReports(db,context,id)):z.infer<typeof FinanceSummary>{
  return withGroupTransaction(db,context,()=>{
  const event=requireGroupActivityAccess(db,context,id),viewer=['member','resource'].includes(context.authority)?context.actorId:null;
  const state=projectJournal(entries),{version,invoice}=groupFinanceBill(db,context,id),{parties,owned}=groupFinanceParties(db,context,id,entries,reports),dues=new Map(invoice?.payers.map(p=>[p.id,p.amount_cents])??[]);
  const balances=[...new Set([...dues.keys(),...state.credit.keys()])].map(id=>{const party=parties.get(id);if(!party)throw Error('Missing invoice party');return {...party,due_cents:invoice?dues.get(id)??0:null,contributed_cents:state.credit.get(id)??0,balance_cents:invoice?(dues.get(id)??0)-(state.credit.get(id)??0):null};});
  const pending=reports.filter(r=>!r.decision),closed=entries.at(-1)?.kind==='close'&&entries.at(-1)!.payload.bill_version===version&&!pending.length,canManage=!!viewer&&groupEventScopes(db,context,id).has('settlement');
  const mineIds=new Set(viewer?[accountKey(event.id,viewer),...(db.prepare('SELECT o.payer_id FROM attendee_payment_origins o JOIN attendees a ON a.group_id=o.group_id AND a.id=o.attendee_id WHERE a.group_id=? AND a.event_id=? AND a.user_id=? AND o.claimant_owns=1').all(context.groupId,event.id,viewer) as {payer_id:string}[]).map(r=>r.payer_id)]:[]),mine=balances.filter(b=>mineIds.has(b.id));
  const room_balances=invoice?.rooms?.length?roomReconciliation(invoice,entries):[],scoped=room_balances.length?room_balances.flatMap(r=>r.balances):balances,personal=scoped.filter(b=>mineIds.has(b.id));
  return {state:closed?'closed':invoice?'collecting':'unpublished',bill_version:version,detailed:!!invoice,has_records:!!(entries.length||reports.length),total_due_cents:invoice?.total_cents??null,cost_cents:state.cost,held_cents:state.held,deposit_cents:state.deposit,outstanding_cents:invoice?sum(scoped.map(b=>Math.max(0,b.balance_cents??0))):null,refund_due_cents:invoice?sum(scoped.map(b=>Math.max(0,-(b.balance_cents??0)))):null,my_balance_cents:invoice&&mine.length?sum(personal.map(b=>b.balance_cents??0)):null,my_outstanding_cents:invoice&&mine.length?sum(personal.map(b=>Math.max(0,b.balance_cents??0))):null,my_refund_due_cents:invoice&&mine.length?sum(personal.map(b=>Math.max(0,-(b.balance_cents??0)))):null,pending_count:canManage?pending.length:pending.filter(r=>r.reporter_id===viewer).length,can_manage:canManage,can_report:!!owned.size&&event.lifecycle!=='draft',balances,custodians:[...state.cash].map(([id,held_cents])=>({...parties.get(id)!,held_cents})),room_balances,last_seq:String(entries.at(-1)?.seq??0)};
});
}

export function groupFinanceView(db:DB,context:GroupContext,id:string,before?:bigint,beforeReport?:bigint):z.infer<typeof FinanceView>{
  return withGroupTransaction(db,context,()=>{
  const event=requireGroupActivityAccess(db,context,id),viewer=['member','resource'].includes(context.authority)?context.actorId:null;
  const entries=groupFinanceEntries(db,context,id),claims=groupFinanceReports(db,context,id),summary=groupFinanceSummary(db,context,id,entries,claims),{parties,owned}=groupFinanceParties(db,context,id,entries,claims),state=projectJournal(entries);
  const selected=entries.filter(e=>before===undefined||e.seq<before).reverse(),reports=claims.filter(r=>summary.can_manage||r.reporter_id===viewer).map(r=>{const entry=entries.find(e=>e.source_report_id===r.id);return {id:r.id,seq:String(r.seq),payload:r.payload,reporter_name:r.reporter_name,created_at:r.created_at,status:r.decision??'pending' as const,reason:r.decision_reason,decision_by:r.decision_by,decided_at:r.decided_at,can_withdraw:!r.decision&&r.reporter_id===viewer,entry_id:entry?.id??null,entry_reversed:!!entry&&state.reversed.has(entry.id)};});
  const decided=reports.filter(r=>r.status!=='pending'&&(beforeReport===undefined||BigInt(r.seq)<beforeReport)).reverse(),{invoice}=groupFinanceBill(db,context,id);
  return {id:event.id,title:event.title,revision:event.revision,rooms:groupFinanceRooms(db,context,id),summary,close_blockers:financeBlockers(summary,claims.filter(r=>!r.decision).length),parties:[...parties.values()],reportable_ids:[...owned].sort(),default_custodian_id:invoice?.collector?.id??accountKey(event.id,event.owner_id),entries:selected.slice(0,100).map(e=>({id:e.id,seq:String(e.seq),kind:e.kind,payload:e.payload,occurred_at:e.occurred_at,created_at:e.created_at,actor_name:e.actor_name,source_report_id:e.source_report_id,reversal_of:e.reversal_of,reversed:state.reversed.has(e.id)})),next_before:selected.length>100?String(selected[99]!.seq):null,reports:[...(beforeReport===undefined?reports.filter(r=>r.status==='pending'):[]),...decided.slice(0,100)],next_report_before:decided.length>100?String(decided[99]!.seq):null,references:[...state.deposits,...state.expenses].filter(([,v])=>v.remaining>0).map(([id,v])=>{const entry=entries.find(e=>e.id===id)!;return {id,kind:entry.kind,remaining_cents:v.remaining,payload:entry.payload};})};
});
}
