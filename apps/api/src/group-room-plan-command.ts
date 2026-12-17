import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { SettlementResult, type SaveRoomPlan } from '@qgroup/contracts';
import type { z } from 'zod';
import { requireEventRevision, legacyStamp } from './activity-arrangements';
import { groupActivityActor, appendGroupEventAudit } from './group-activity-arrangements';
import { readGroupEvent,requireGroupActivityAccess,groupEventScopes } from './group-activities-repository';
import { canonicalSettlement } from './settlement-calculation';
import { normalizeRooms, settlementFail as fail } from './settlement-context';
import { groupRoomPlan, groupSettlementVersion, groupSettlementRoster, groupJournalRoomIds } from './group-settlement-context';
import { groupMusicRoomSource } from './group-music-room-source';

export function groupRoomPlanBlocker(db:DB,context:GroupContext,id:string) {
  return withGroupTransaction(db,context,()=>{
    const event=readGroupEvent(db,context,id);
    return event.archived_at||['draft','cancelled'].includes(event.lifecycle)||groupSettlementVersion(db,context,id)?'目前不能修改預分包間；已發布帳單請在結算中更正實際包間':'';
  });
}
export function requireGroupRoomOwner(db:DB,context:GroupContext,id:string) {
  return withGroupTransaction(db,context,()=>{
    groupActivityActor(db,context);
    const event=requireGroupActivityAccess(db,context,id);
    if(!groupEventScopes(db,context,id).has('owner'))fail('只有發起者或管理員可以分配包間及指定付款人',403);
    return event;
  });
}
export function saveGroupRoomPlan(db:DB,context:GroupContext,id:string,input:z.infer<typeof SaveRoomPlan>,time:Date) {
  return withGroupTransaction(db,context,()=>{
    const event=requireGroupRoomOwner(db,context,id);requireEventRevision(event,input.revision);
    const blocker=groupRoomPlanBlocker(db,context,id);if(blocker)fail(blocker,409);
    if(input.music_source_version&&groupMusicRoomSource(db,context,id).source.sourceVersion!==input.music_source_version)fail('分房試算來源已變更；請重新試算，或明確轉為手動安排後核對保存',409);
    const ctx=groupSettlementRoster(db,context,id),before=groupRoomPlan(db,context,id),rooms=normalizeRooms(input.rooms,new Map(ctx.people.filter(p=>p.status!=='withdrawn').map(p=>[p.id,p])),new Map(ctx.payers.map(p=>[p.id,p.name])))
      .map(r=>({...r,payer_label:ctx.payers.find(p=>p.id===r.payer_id)!.label}));
    const changed=canonicalSettlement(before.rooms)!==canonicalSettlement(rooms),next=before.version+(changed?1:0);
    if(changed&&[...groupJournalRoomIds(db,context,id)].some(room=>!rooms.some(r=>r.id===room)))fail('已有款項的包間須保留；先在帳本核對並沖正錯誤款項',409);
    if(changed){
      db.prepare('INSERT INTO event_room_plans(group_id,event_id,version,snapshot_json,created_at) VALUES(?,?,?,?,?)').run(context.groupId,id,next,JSON.stringify(rooms),legacyStamp(time));
      appendGroupEventAudit(db,context,id,'rooms_updated',{rooms:before.rooms},{rooms},input.reason,legacyStamp(time));
    }
    return SettlementResult.parse({id,revision:readGroupEvent(db,context,id).revision,version:next,changed});
  },true);
}
