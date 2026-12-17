import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {BOT_FINANCE_COMMANDS,type PublicBotCommand} from './commands';
import {botEstimatedOver,botTasksFromFacts,selectBotEvent,type botPublicCounts} from './public-queries';
import type {EventRow} from '../../api/src/activity-arrangements';
import {requireGroupActivityAccess} from '../../api/src/group-activities-repository';
import {groupFinanceSummary} from '../../api/src/group-finance-context';

const publicSQL="visibility='public' AND lifecycle!='draft' AND status!='deleted'";
function read<T>(db:DB,context:GroupContext,id:string|undefined,work:()=>T) {
 return withGroupTransaction(db,context,()=>{
  if(context.authority!=='bot')throw Error('Public bot queries require a sealed QQ group binding');
  if(id)requireGroupActivityAccess(db,context,id);
  return work();
 });
}
/** Reply visibility does not depend on activity broadcast opt-in. The runtime
 * separately admits commands using this group's replies policy. */
export function groupBotCandidates(db:DB,context:GroupContext,command:string,now:Date):EventRow[] {
 return read(db,context,undefined,()=>{
  const active=!BOT_FINANCE_COMMANDS.has(command)&&!['往期','待办','管理','再约'].includes(command);
  const phase=command==='往期'?" AND lifecycle IN ('ended','cancelled')":active?" AND lifecycle IN ('scheduled','ongoing')":'';
  const archive=command==='往期'?'':' AND archived_at IS NULL';
  const order=BOT_FINANCE_COMMANDS.has(command)?"CASE WHEN lifecycle IN ('ended','cancelled') THEN 0 ELSE 1 END,starts_at DESC":"ABS(strftime('%s',starts_at)-strftime('%s',?)),id";
  const rows=db.prepare('SELECT * FROM events WHERE group_id=? AND '+publicSQL+phase+archive+' ORDER BY '+order)
    .iterate(context.groupId,...(BOT_FINANCE_COMMANDS.has(command)?[]:[now.toISOString()]));
  const result:EventRow[]=[];
  for(const row of rows){const event=row as EventRow;if(active&&botEstimatedOver(event,now))continue;result.push(event);if(result.length===9)break;}
  return result;
 });
}
export function currentGroupBotEvent(db:DB,context:GroupContext,argument:string,command:PublicBotCommand,now:Date) {
 return read(db,context,undefined,()=>selectBotEvent(groupBotCandidates(db,context,command,now),argument,command,prefix=>
  db.prepare('SELECT * FROM events WHERE group_id=? AND id LIKE ? AND '+publicSQL+' LIMIT 2').all(context.groupId,prefix+'%') as EventRow[]));
}
export function groupBotPublicCounts(db:DB,context:GroupContext,id:string):ReturnType<typeof botPublicCounts> {
 return read(db,context,id,()=>db.prepare(`SELECT COALESCE(SUM(status='confirmed'),0) AS confirmed,COALESCE(SUM(status='waiting'),0) AS waiting,
  COALESCE(SUM(status='tentative'),0) AS tentative,
  COALESCE(SUM(confirmation_state='pending' AND status IN ('confirmed','waiting','tentative')),0) AS pending,
  COALESCE(SUM(confirmation_state='declined' AND status IN ('confirmed','waiting','tentative')),0) AS declined,
  COALESCE(SUM(withdrawal_requested!=0 AND status IN ('confirmed','waiting','tentative')),0) AS withdrawals
  FROM attendees WHERE group_id=? AND event_id=?`).get(context.groupId,id) as ReturnType<typeof botPublicCounts>);
}
export function groupBotFinanceClosed(db:DB,context:GroupContext,id:string) {
 return read(db,context,id,()=>groupFinanceSummary(db,context,id).state==='closed');
}
export function groupBotSettlement(db:DB,context:GroupContext,id:string) {
 return read(db,context,id,()=>{
  const {version}=db.prepare('SELECT COALESCE(MAX(version),0) AS version FROM settlement_history WHERE group_id=? AND event_id=?').get(context.groupId,id) as {version:number};
  const bill=db.prepare('SELECT total_cents,headcount FROM settlements WHERE group_id=? AND event_id=?').get(context.groupId,id) as {total_cents:number;headcount:number}|undefined;
  return {version,bill,closed:!!bill&&groupBotFinanceClosed(db,context,id)};
 });
}
export function groupBotPublicTasks(db:DB,context:GroupContext,event:EventRow,now:Date) {
 return read(db,context,event.id,()=>{
  // Read the event again in this transaction; callers cannot supply another
  // group's title or stale lifecycle while retaining this group's counts.
  const current=requireGroupActivityAccess(db,context,event.id),settlement=groupBotSettlement(db,context,event.id);
  return botTasksFromFacts(current,groupBotPublicCounts(db,context,event.id),!!settlement.bill,settlement.closed,now);
 });
}
export function groupBotTogetherWaiting(db:DB,context:GroupContext,id:string) {
 return read(db,context,id,()=>!!db.prepare(`SELECT 1 FROM attendees a JOIN roster_parties p ON p.group_id=a.group_id AND p.id=a.party_id
  WHERE a.group_id=? AND a.event_id=? AND a.status='waiting' AND p.queue_mode='together' LIMIT 1`).get(context.groupId,id));
}
export function groupBotAttendanceCounts(db:DB,context:GroupContext,id:string) {
 return read(db,context,id,()=>new Map((db.prepare("SELECT attendance,count(*) AS n FROM attendees WHERE group_id=? AND event_id=? AND (status='confirmed' OR attendance!='unknown') GROUP BY attendance")
  .all(context.groupId,id) as {attendance:string;n:number}[]).map(row=>[row.attendance,row.n])));
}
