import type { DB } from '@qgroup/database';

/** A failed optional savepoint must not hide a lost business transaction and
 * let later audit or receipt writes run in autocommit mode. */
export function optionalEffect(db: DB, work: () => unknown, failed: (error: unknown) => void) {
  const hadTransaction = db.inTransaction;
  try {
    db.transaction(work)();
  } catch (error) {
    if (hadTransaction && !db.inTransaction) throw error;
    failed(error);
  }
}
