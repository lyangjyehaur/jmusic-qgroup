import { withGroupTransaction, type DB, type GroupContext } from '@qgroup/database';
import { StoredSettlementSnapshot } from '@qgroup/contracts';
import { storedFinance } from './finance-context';
import { readGroupEvent } from './group-activities-repository';

export function groupSettlementVersion(db: DB, context: GroupContext, id: string) {
  return withGroupTransaction(db, context, () => {
    readGroupEvent(db, context, id);
    return (db.prepare('SELECT COALESCE(MAX(version),0) AS version FROM settlement_history WHERE group_id=? AND event_id=?')
      .get(context.groupId, id) as { version: number }).version;
  });
}

export function groupSettlementDetail(db: DB, context: GroupContext, id: string, version?: number) {
  return withGroupTransaction(db, context, () => {
    readGroupEvent(db, context, id);
    const row = db.prepare('SELECT snapshot_json FROM settlement_details WHERE group_id=? AND event_id=? AND version=?')
      .get(context.groupId, id, version ?? groupSettlementVersion(db, context, id)) as { snapshot_json: string } | undefined;
    return row ? storedFinance(StoredSettlementSnapshot, row.snapshot_json) : null;
  });
}
