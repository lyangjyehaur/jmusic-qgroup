import {withGroupTransaction,type DB,type GroupContext} from '@qgroup/database';
import {SettlementResult} from '@qgroup/contracts';
import {legacyStamp} from './activity-arrangements';
import {appendGroupEventAudit,groupActivityActor} from './group-activity-arrangements';
import {readGroupEvent} from './group-activities-repository';
import {canonicalSettlement,storedSettlement} from './settlement-calculation';
import type {calculateGroupSettlement} from './group-settlement-calculation';
import {requireGroupSettlement,groupSettlementDetail} from './group-settlement-context';
import {money} from './settlement-context';
import {attachGroupPaymentCodes} from './group-payment-assets';
import {putPaymentImage} from './payment-media';
import {hash} from './security';
import type {createGroupActivityBot} from './group-activity-bot';
// Caller verifies revision, calculation and preview within the same immediate transaction.
export function publishGroupSettlement(db: DB, context: GroupContext, id: string,
  baseVersion: number, {snapshot, images, codes}: ReturnType<typeof calculateGroupSettlement>,
  now: () => Date, bot: ReturnType<typeof createGroupActivityBot>, onBotFailure: (id: string) => void) {
 return withGroupTransaction(db,context,()=>{
  const event=requireGroupSettlement(db,context,id),user=groupActivityActor(db,context);
  const previous = groupSettlementDetail(db, context, id),
    comparable = ({ reason, changes, ...rest }: NonNullable<typeof previous>) => {
      void reason;
      void changes;
      return rest;
    },
    changed =
      !previous || canonicalSettlement(comparable(previous)) !== canonicalSettlement(comparable(snapshot)),
    next = baseVersion + (changed ? 1 : 0),
    stamp = legacyStamp(now());
  if (changed) {
    const fields = (
        [
          'people',
          'items',
          'payers',
          'note',
          'qr_digest',
          'payment_codes',
          'collector',
          'merchant_payment',
          'merchant_payments',
          'rooms',
          'group_notice',
        ] as const
      ).filter((k) => !previous || canonicalSettlement(previous[k]) !== canonicalSettlement(snapshot[k])),
      row = db.prepare('SELECT total_cents FROM settlements WHERE group_id=? AND event_id=?').get(context.groupId,id) as
        | { total_cents: number }
        | undefined;
    db.prepare(
      'INSERT INTO settlement_history(group_id,event_id,version,total_cents,headcount,note,qr_image,updated_at,actor_id,actor_name,kind,changed_fields) VALUES(?,?,?,?,?,?,NULL,?,?,?,?,?)',
    ).run(
      context.groupId,
      id,
      next,
      snapshot.total_cents,
      Math.max(1, snapshot.people.length),
      snapshot.note,
      stamp,
      user.id,
      user.nickname,
      previous ? 'detailed_edited' : row ? 'converted' : 'detailed_published',
      JSON.stringify(fields),
    );
    db.prepare('INSERT INTO settlement_details(group_id,event_id,version,snapshot_json) VALUES(?,?,?,?)').run(context.groupId,id,next,storedSettlement(snapshot));
    attachGroupPaymentCodes(db,context,id,next,codes,now());
    for (const [itemId, raw] of images)
      db.prepare('INSERT INTO settlement_receipt_images(group_id,event_id,version,item_id,digest) VALUES(?,?,?,?,?)').run(
        context.groupId,
        id,
        next,
        itemId,
        putPaymentImage(db, raw, now()),
      );
    db.prepare(
      'INSERT INTO settlements(group_id,event_id,total_cents,headcount,qr_image,note,updated_at) VALUES(?,?,?,?,NULL,?,?) ON CONFLICT(group_id,event_id) DO UPDATE SET total_cents=excluded.total_cents,headcount=excluded.headcount,qr_image=NULL,note=excluded.note,updated_at=excluded.updated_at',
    ).run(context.groupId,id, snapshot.total_cents, Math.max(1, snapshot.people.length), snapshot.note, stamp);
    const txs = [
      ...(snapshot.merchant_payments ?? []).map((tx, i) => ({ tx, suffix: 'room:' + i })),
      ...(snapshot.merchant_payment ? [{ tx: snapshot.merchant_payment, suffix: 'expense' }] : []),
    ];
    for (const { tx, suffix } of txs) {
      const id = hash(event.id + ':settlement:' + next + ':' + suffix).slice(0, 16);
      db.prepare(
        'INSERT INTO finance_entries(group_id,id,event_id,kind,payload_json,occurred_at,actor_id,actor_name,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
      ).run(context.groupId,id,event.id, 'expense', JSON.stringify(tx), tx.occurred_at!, user.id, user.nickname, stamp);
      appendGroupEventAudit(
        db,
        context,
        event.id,
        'finance_record',
        {},
        { operation: { id, transaction: tx } },
        snapshot.reason,
        stamp,
      );
    }
    appendGroupEventAudit(
      db,
      context,
      id,
      'settlement_saved',
      row ? { version: baseVersion, total_amount: money(row.total_cents) } : {},
      { version: next, total_amount: money(snapshot.total_cents), mode: 'detailed', changed_fields: fields },
      snapshot.reason,
      stamp,
    );
    for (const recipient of db
      .prepare("SELECT DISTINCT manager_id FROM attendees WHERE group_id=? AND event_id=? AND status!='invited'")
      .all(context.groupId,id) as { manager_id: string }[])
      db.prepare(
        "INSERT INTO notifications(group_id,user_id,event_id,kind,message,created_at) VALUES(?,?,?,'settlement_updated',?,?)",
      ).run(
        context.groupId,
        recipient.manager_id,
        event.id,
        event.title + ' 已发布逐人结算第 ' + next + ' 版，请查看应付与付款归属',
        stamp,
      );
    try {
      db.transaction(() => bot.broadcast(id, 'settlement_updated'))();
    } catch {
      onBotFailure(event.id);
    }
  }
  const result = SettlementResult.parse({
    id: event.id,
    revision: readGroupEvent(db,context,id).revision,
    version: next,
    changed,
  });
  return result;
 },true);
}
