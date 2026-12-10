import {groupActivityNameSQL,readGroupActivityName} from './group-activity-names';
import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { StoredSettlementSnapshot, ConditionArrangement, SettlementRosterPerson, SettlementRoom, SettlementBill } from '@qgroup/contracts';
import { z } from 'zod';
import { storedFinance, accountKey } from './finance-context';
import { readGroupEvent,requireGroupActivityAccess,groupEventScopes } from './group-activities-repository';
import { groupActivityActor } from './group-activity-arrangements';
import {money,settlementFail} from './settlement-context';
import { groupFinanceEntries } from './group-finance-context';
import { projectJournal } from './finance-projection';

export function groupSettlementVersion(db: DB, context: GroupContext, id: string) {
  return withGroupTransaction(db, context, () => {
    requireGroupActivityAccess(db, context, id);
    return (db.prepare('SELECT COALESCE(MAX(version),0) AS version FROM settlement_history WHERE group_id=? AND event_id=?')
      .get(context.groupId, id) as { version: number }).version;
  });
}

export function groupSettlementDetail(db: DB, context: GroupContext, id: string, version?: number) {
  return withGroupTransaction(db, context, () => {
    requireGroupActivityAccess(db, context, id);
    const row = db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=? AND event_id=? AND version=?')
      .get(context.groupId, id, version ?? groupSettlementVersion(db, context, id)) as { snapshot_json: string } | undefined;
    return row ? storedFinance(StoredSettlementSnapshot, row.snapshot_json) : null;
  });
}

export function groupRoomPlan(db:DB,context:GroupContext,id:string) {
  return withGroupTransaction(db,context,()=>{
    readGroupEvent(db,context,id);
    const row=db.prepare('SELECT version,snapshot_json FROM event_room_plans WHERE group_id=? AND event_id=? ORDER BY version DESC LIMIT 1').get(context.groupId,id) as {version:number;snapshot_json:string}|undefined;
    return {version:row?.version??0,rooms:row?z.array(SettlementRoom).parse(JSON.parse(row.snapshot_json)):[]};
  });
}
export function groupJournalRoomIds(db:DB,context:GroupContext,id:string) {
  return withGroupTransaction(db,context,()=>{
    const entries=groupFinanceEntries(db,context,id),state=projectJournal(entries);
    return new Set(entries.filter(e=>!state.reversed.has(e.id)&&e.payload.room_id).map(e=>e.payload.room_id!));
  });
}
export function groupSettlementRoster(db:DB,context:GroupContext,id:string) {
  return withGroupTransaction(db,context,()=>{
    const event=readGroupEvent(db,context,id),user=groupActivityActor(db,context),payers=new Map<string,string>();
    const versions=new Map((db.prepare('SELECT version,snapshot_json FROM event_conditions WHERE group_id=? AND event_id=?').all(context.groupId,id) as {version:number;snapshot_json:string}[])
      .map(r=>[r.version,ConditionArrangement.parse(JSON.parse(r.snapshot_json))]));
    const owner={nickname:readGroupActivityName(db,context,id,event.owner_id)};
    payers.set(accountKey(id,event.owner_id),owner.nickname);
    for(const row of db.prepare(`SELECT r.user_id,${groupActivityNameSQL('r.group_id','r.user_id','r.event_id')} AS nickname FROM event_roles r JOIN users u ON u.id=r.user_id
      LEFT JOIN group_member_profiles m ON m.group_id=r.group_id AND m.user_id=r.user_id WHERE r.group_id=? AND r.event_id=?`).all(context.groupId,id) as {user_id:string;nickname:string}[])
      payers.set(accountKey(id,row.user_id),row.nickname);
    const rows=db.prepare(`SELECT a.id,a.status,a.attendance,a.manager_id,a.user_id,a.payer_kind,a.accepted_conditions_version,a.confirmation_state,a.withdrawal_requested,
      COALESCE(u.nickname,a.name) AS name,${groupActivityNameSQL('a.group_id','a.manager_id','a.event_id')} AS manager_name,o.payer_id AS origin_id,o.payer_name AS origin_name
      FROM attendees a JOIN users account ON account.id=a.manager_id LEFT JOIN group_member_profiles m ON m.group_id=a.group_id AND m.user_id=a.manager_id
      LEFT JOIN group_member_profiles u ON u.group_id=a.group_id AND u.user_id=a.user_id LEFT JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id
      LEFT JOIN attendee_payment_origins o ON o.group_id=a.group_id AND o.attendee_id=a.id WHERE a.group_id=? AND a.event_id=? AND a.status!='invited' ORDER BY p.seq,a.seq`)
      .all(context.groupId,id) as {id:string;status:string;attendance:string;manager_id:string;user_id:string|null;payer_kind:string;accepted_conditions_version:number|null;confirmation_state:string;withdrawal_requested:number;name:string;manager_name:string;origin_id:string|null;origin_name:string|null}[];
    const people:z.infer<typeof SettlementRosterPerson>[]=rows.map(r=>{
      const manager=accountKey(id,r.manager_id),own=r.user_id?accountKey(id,r.user_id):'person:'+r.id;payers.set(manager,r.manager_name);payers.set(own,r.name);
      if(r.origin_id&&!payers.has(r.origin_id))payers.set(r.origin_id,r.origin_name!);
      return {id:r.id,name:r.name,label:r.name,status:r.status,attendance:r.attendance,manager_name:r.manager_name,payer_id:r.origin_id??(r.payer_kind==='manager'?manager:own),
        accepted_conditions_version:r.accepted_conditions_version,confirmation_state:r.confirmation_state,accepted_arrangement:versions.get(r.accepted_conditions_version!)??null,withdrawal_requested:!!r.withdrawal_requested};
    });
    for(const e of groupFinanceEntries(db,context,id))for(const p of e.payload.parties??[])if(!payers.has(p.id))payers.set(p.id,p.name);
    people.forEach((p,i)=>{p.label=p.name+(people.filter(q=>q.name===p.name).length>1?'（报名 '+(i+1)+'）':'');});
    return {people,payers:[...payers].map(([id,name],i)=>({id,name,label:name+([...payers.values()].filter(n=>n===name).length>1?'（付款人 '+(i+1)+'）':'')})),collector:{id:accountKey(id,user.id),name:user.nickname}};
  });
}

export function requireGroupSettlement(db:DB,context:GroupContext,id:string){
 return withGroupTransaction(db,context,()=>{
  groupActivityActor(db,context);
  const event=requireGroupActivityAccess(db,context,id);
  if(!groupEventScopes(db,context,id).has('settlement'))settlementFail('只有發起者或指定結算人可以管理結算',403);
  return event;
 });
}
export function groupCurrentRooms(db:DB,context:GroupContext,id:string){
 return withGroupTransaction(db,context,()=>{const detail=groupSettlementDetail(db,context,id);return detail?detail.rooms??[]:groupRoomPlan(db,context,id).rooms;});
}
export function groupSettlementBill(db:DB,context:GroupContext,id:string,version?:number){
 return withGroupTransaction(db,context,()=>{requireGroupActivityAccess(db,context,id);
 const row=db.prepare('SELECT version,total_cents,headcount,note,updated_at,actor_id,actor_name,kind,changed_fields FROM settlement_history WHERE group_id=? AND event_id=? AND version=?').get(context.groupId,id,version??groupSettlementVersion(db,context,id)) as {version:number;total_cents:number;headcount:number;note:string;updated_at:string;actor_id:string|null;actor_name:string;kind:string;changed_fields:string}|undefined;
 if(!row)return null;const detail=groupSettlementDetail(db,context,id,row.version),per=Math.floor((row.total_cents+Math.floor(row.headcount/2))/row.headcount);
 return SettlementBill.parse({...row,total_amount:money(row.total_cents),headcount:detail?detail.people.length:row.headcount,per_person_amount:detail?null:money(per),rounding_difference_cents:detail?0:per*row.headcount-row.total_cents,changed_fields:JSON.parse(row.changed_fields),mode:detail?'detailed':'legacy',publisher_key:row.actor_id?accountKey(id,row.actor_id):null,detail});});
}
