import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {ConditionArrangement,FinancePayload,SettlementRosterPerson,SettlementRoom,type SaveRoomPlan} from '@qgroup/contracts';
import {z} from 'zod';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalActivityAccessEvent,originalActivityAccessScopes} from './group-original-activity-access';
import {legacyStamp,requireEventRevision,type EventRow} from './activity-arrangements';
import {accountKey,storedFinance,type Entry} from './finance-context';
import {projectJournal} from './finance-projection';
import {canonicalSettlement} from './settlement-calculation';
import {normalizeRooms,settlementFail as fail,type SettlementUser} from './settlement-context';

/** Original room commands use global account names and authority, with every business source fenced to the immutable namespace. */
export function createOriginalRoomPlan(db:DB,binding:OriginalAdministrationBinding,request:FastifyRequest){
 const group=()=>originalAdministrationGroup(db,binding,request);
 function current(id:string){
  const event=originalActivityAccessEvent(db,binding,request,id);
  if(!event)throw withApiError(new DomainError('NOT_FOUND','找不到活動或尚未公開',404));return event;
 }
 function scopes(event:EventRow,userId:string){return originalActivityAccessScopes(db,binding,request,current(event.id),userId);}
 function owner(event:EventRow,userId:string){if(!scopes(event,userId).has('owner'))fail('只有發起者或管理員可以分配包間及指定付款人',403);}
 function settlement(event:EventRow,userId:string){if(!scopes(event,userId).has('settlement'))fail('只有發起者或指定結算人可以管理結算',403);}
 function version(id:string){current(id);return (db.prepare('SELECT COALESCE(MAX(version),0) AS version FROM settlement_history WHERE group_id=? AND event_id=?').get(group(),id) as {version:number}).version;}
 function plan(id:string){
  current(id);const row=db.prepare('SELECT version,snapshot_json FROM event_room_plans WHERE group_id=? AND event_id=? ORDER BY version DESC LIMIT 1').get(group(),id) as {version:number;snapshot_json:string}|undefined;
  return {version:row?.version??0,rooms:row?z.array(SettlementRoom).parse(JSON.parse(row.snapshot_json)):[]};
 }
 function blocker(event:EventRow){return event.archived_at||['draft','cancelled'].includes(event.lifecycle)||version(event.id)?'目前不能修改預分包間；已發布帳單請在結算中更正實際包間':'';}
 function entries(id:string):Entry[]{
  current(id);return (db.prepare('SELECT id,CAST(seq AS TEXT) AS seq,kind,reversal_of,payload_json,occurred_at,created_at,actor_name,source_report_id FROM finance_entries WHERE group_id=? AND event_id=? ORDER BY finance_entries.seq').all(group(),id) as (Omit<Entry,'payload'|'seq'>&{seq:string;payload_json:string})[])
   .map(({payload_json,...row})=>({...row,seq:BigInt(row.seq),payload:storedFinance(FinancePayload,payload_json)}));
 }
function roster(event: EventRow, user: SettlementUser) {
  const payers = new Map<string, string>(),
    versions = new Map(
      (
        db.prepare('SELECT version,snapshot_json FROM event_conditions WHERE group_id=? AND event_id=?').all(group(),event.id) as {
          version: number;
          snapshot_json: string;
        }[]
      ).map((r) => [r.version, ConditionArrangement.parse(JSON.parse(r.snapshot_json))]),
    );
  payers.set(
    accountKey(event.id, event.owner_id),
    (db.prepare('SELECT nickname FROM users WHERE id=?').get(event.owner_id) as { nickname: string }).nickname,
  );
  for (const r of db
    .prepare('SELECT r.user_id,u.nickname FROM event_roles r JOIN users u ON u.id=r.user_id WHERE r.group_id=? AND r.event_id=?')
    .all(group(),event.id) as { user_id: string; nickname: string }[])
    payers.set(accountKey(event.id, r.user_id), r.nickname);
  const rows = db
    .prepare(
      `SELECT a.id,a.status,a.attendance,a.manager_id,a.user_id,a.payer_kind,a.accepted_conditions_version,a.confirmation_state,a.withdrawal_requested,COALESCE(u.nickname,a.name) AS name,m.nickname AS manager_name,o.payer_id AS origin_id,o.payer_name AS origin_name FROM attendees a JOIN users m ON m.id=a.manager_id LEFT JOIN users u ON u.id=a.user_id LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id LEFT JOIN attendee_payment_origins o ON o.group_id=a.group_id AND o.attendee_id=a.id WHERE a.group_id=? AND a.event_id=? AND a.status!='invited' ORDER BY p.seq,a.seq`,
    )
    .all(group(),event.id) as {
    id: string;
    status: string;
    attendance: string;
    manager_id: string;
    user_id: string | null;
    payer_kind: string;
    accepted_conditions_version: number | null;
    confirmation_state: string;
    withdrawal_requested: number;
    name: string;
    manager_name: string;
    origin_id: string | null;
    origin_name: string | null;
  }[];
  const people: z.infer<typeof SettlementRosterPerson>[] = rows.map((r) => {
    const manager = accountKey(event.id, r.manager_id),
      own = r.user_id ? accountKey(event.id, r.user_id) : 'person:' + r.id;
    payers.set(manager, r.manager_name);
    payers.set(own, r.name);
    if (r.origin_id && !payers.has(r.origin_id)) payers.set(r.origin_id, r.origin_name!);
    return {
      id: r.id,
      name: r.name,
      label: r.name,
      status: r.status,
      attendance: r.attendance,
      manager_name: r.manager_name,
      payer_id: r.origin_id ?? (r.payer_kind === 'manager' ? manager : own),
      accepted_conditions_version: r.accepted_conditions_version,
      confirmation_state: r.confirmation_state,
      accepted_arrangement: versions.get(r.accepted_conditions_version!) ?? null,
      withdrawal_requested: !!r.withdrawal_requested,
    };
  });
  for (const e of entries(event.id))
    for (const p of e.payload.parties ?? []) if (!payers.has(p.id)) payers.set(p.id, p.name);
  people.forEach((p, i) => {
    p.label = p.name + (people.filter((q) => q.name === p.name).length > 1 ? '（报名 ' + (i + 1) + '）' : '');
  });
  return {
    people,
    payers: [...payers].map(([id, name], i) => ({
      id,
      name,
      label: name + ([...payers.values()].filter((n) => n === name).length > 1 ? '（付款人 ' + (i + 1) + '）' : ''),
    })),
    collector: { id: accountKey(event.id, user.id), name: user.nickname },
  };
}
 function prepare(event:EventRow,user:SettlementUser,input:z.infer<typeof SaveRoomPlan>,musicSourceVersion?:()=>string){
  owner(event,user.id);requireEventRevision(event,input.revision);const blocked=blocker(event);if(blocked)fail(blocked,409);
  if(input.music_source_version&&musicSourceVersion?.()!==input.music_source_version)fail('分房試算來源已變更；請重新試算，或明確轉為手動安排後核對保存',409);
  const ctx=roster(event,user),before=plan(event.id),rooms=normalizeRooms(input.rooms,new Map(ctx.people.filter(p=>p.status!=='withdrawn').map(p=>[p.id,p])),new Map(ctx.payers.map(p=>[p.id,p.name])))
   .map(r=>({...r,payer_label:ctx.payers.find(p=>p.id===r.payer_id)!.label}));
  const changed=canonicalSettlement(before.rooms)!==canonicalSettlement(rooms),next=before.version+(changed?1:0);
  if(changed){const journal=entries(event.id),state=projectJournal(journal);if(journal.some(e=>!state.reversed.has(e.id)&&e.payload.room_id&&!rooms.some(r=>r.id===e.payload.room_id)))fail('已有款項的包間須保留；先在帳本核對並沖正錯誤款項',409);}
  return {ctx,before,rooms,changed,next};
 }
 function execute(event:EventRow,user:SettlementUser,input:z.infer<typeof SaveRoomPlan>,now:Date,musicSourceVersion?:()=>string){
  if(!db.inTransaction)throw Error('Original room commands require an enclosing transaction');
  const value=prepare(event,user,input,musicSourceVersion),stamp=legacyStamp(now),id=event.id;
  if(value.changed){
   if(db.prepare('INSERT INTO event_room_plans(group_id,event_id,version,snapshot_json,created_at) VALUES(?,?,?,?,?)').run(group(),id,value.next,JSON.stringify(value.rooms),stamp).changes!==1)throw Error('Original room plan was not persisted');
   const beforeJSON=JSON.stringify({rooms:value.before.rooms}),afterJSON=JSON.stringify({rooms:value.rooms});
   if(beforeJSON!==afterJSON){
    if(db.prepare('UPDATE events SET revision=revision+1 WHERE group_id=? AND id=?').run(group(),id).changes!==1)throw Error('Original room revision was not persisted');
    const revision=current(id).revision;
    if(db.prepare('INSERT INTO event_audit(group_id,event_id,version,actor_id,actor_name,action,before_json,after_json,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(group(),id,revision,user.id,user.nickname,'rooms_updated',beforeJSON,afterJSON,input.reason,stamp).changes!==1)throw Error('Original room audit was not persisted');
   }
  }
  return {id,revision:current(id).revision,version:value.next,changed:value.changed};
 }
 return {current,scopes,owner,settlement,version,plan,blocker,roster,prepare,execute};
}
