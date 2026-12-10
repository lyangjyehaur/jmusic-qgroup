import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import type {SettlementInput} from '@qgroup/contracts';
import type {z} from 'zod';
import {groupEventScopes,requireGroupActivityAccess} from './group-activities-repository';
import {groupActivityActor} from './group-activity-arrangements';
import {hash} from './security';
import {calculateSettlementWithSources,canonicalSettlement,settlementToken,type Invoice} from './settlement-calculation';
import {isOriginalSiteGroup} from './group-legacy-identity';
import {requireGroupSettlement,groupSettlementVersion,groupSettlementRoster,groupSettlementDetail,groupRoomPlan,groupCurrentRooms,groupJournalRoomIds} from './group-settlement-context';
import {resolveGroupPaymentCodes,resolveGroupSettlementReceipt} from './group-payment-assets';
import {groupFinanceEntries,groupFinanceParties} from './group-finance-context';
import {groupFinanceTransaction} from './group-finance-command';
export function groupSettlementToken(db:DB,context:GroupContext,id:string,snapshot:Invoice,version:number){
 return withGroupTransaction(db,context,()=>{const event=requireGroupActivityAccess(db,context,id);return isOriginalSiteGroup(db,context)?settlementToken(event,snapshot,version):hash(canonicalSettlement({group_id:context.groupId,event_id:id,revision:event.revision,version,snapshot:{...snapshot,journal_seq:BigInt(snapshot.journal_seq)}}));});
}
export function calculateGroupSettlement(db:DB,context:GroupContext,id:string,input:z.infer<typeof SettlementInput>,now:Date){
 return withGroupTransaction(db,context,()=>{
 const event=requireGroupActivityAccess(db,context,id),user=groupActivityActor(db,context);
 return calculateSettlementWithSources(event,user,input,now,{
 canManageRooms:()=>groupEventScopes(db,context,id).has('owner'),
 authorize:()=>{requireGroupSettlement(db,context,id);},version:()=>groupSettlementVersion(db,context,id),
 roster:()=>groupSettlementRoster(db,context,id),detail:version=>groupSettlementDetail(db,context,id,version),
 roomPlan:()=>groupRoomPlan(db,context,id),currentRooms:()=>groupCurrentRooms(db,context,id),
 hasBill:()=>!!db.prepare('SELECT 1 FROM settlements WHERE group_id=? AND event_id=?').get(context.groupId,id),
 journalRoomIds:()=>groupJournalRoomIds(db,context,id),
 receipt:(version,choice)=>resolveGroupSettlementReceipt(db,context,id,version,choice),
 codes:(version,choices)=>resolveGroupPaymentCodes(db,context,id,version,choices),
 entries:()=>groupFinanceEntries(db,context,id),parties:()=>groupFinanceParties(db,context,id).parties,
 transaction:(value,at,rooms)=>groupFinanceTransaction(db,context,id,value,false,at,rooms),
 });});
}
