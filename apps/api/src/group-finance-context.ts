import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { FinancePayload } from '@qgroup/contracts';
import { storedFinance, type Entry } from './finance-context';
import { readGroupEvent } from './group-activities-repository';

export function groupFinanceEntries(db:DB,context:GroupContext,id:string):Entry[] {
  return withGroupTransaction(db,context,()=>{
    readGroupEvent(db,context,id);
    return (db.prepare('SELECT id,CAST(seq AS TEXT) AS seq,kind,reversal_of,payload_json,occurred_at,created_at,actor_name,source_report_id FROM finance_entries WHERE group_id=? AND event_id=? ORDER BY finance_entries.seq')
      .all(context.groupId,id) as (Omit<Entry,'payload'|'seq'>&{seq:string;payload_json:string})[]).map(({payload_json,...row})=>({...row,seq:BigInt(row.seq),payload:storedFinance(FinancePayload,payload_json)}));
  });
}
