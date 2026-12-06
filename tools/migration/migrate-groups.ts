import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { GroupMigrationInput, migrateGroupIsolation } from '@qgroup/database';

/** Copies a sanitized standalone snapshot; never modifies source storage or starts a service. */
export async function createGroupMigrationCandidate(sourcePath: string, destination: string, mappingPath: string) {
  if (!isAbsolute(sourcePath) || !isAbsolute(destination) || !isAbsolute(mappingPath)) throw Error('Absolute source, destination and mapping paths required');
  const source = realpathSync(sourcePath), target = resolve(destination);
  if (source !== sourcePath || existsSync(target)) throw Error('Canonical source and a new destination directory required');
  const input = GroupMigrationInput.parse(JSON.parse(readFileSync(mappingPath, 'utf8')));
  const bytes = readFileSync(source);
  // A snapshot without WAL sidecars must have completed a checkpoint before copying.
  if (bytes.subarray(0, 16).toString() !== 'SQLite format 3\u0000' || bytes[18] !== 1 || bytes[19] !== 1 || existsSync(source + '-wal'))
    throw Error('Source must be a standalone checkpointed SQLite snapshot');
  const checksum = () => createHash('sha256').update(readFileSync(source)).digest('hex');
  const before = checksum();
  const db = new Database(source, { readonly: true, fileMustExist: true });
  try {
    for (const table of ['browser_accounts', 'browser_sessions', 'visitor_sessions', 'admin_sessions', 'auth_requests',
      'login_attempts', 'qq_attempts', 'device_links', 'music_claim_intents']) {
      if ((db.prepare('SELECT count(*) AS n FROM ' + table).get() as { n: number }).n)
        throw Error('Source still contains active authorization data; sanitize the isolated snapshot first');
    }
    if (db.prepare("SELECT 1 FROM bot_outbox WHERE status IN ('pending','sending','failed')").get())
      throw Error('Source still contains real pending/retry work; sanitize the isolated snapshot first');
    mkdirSync(target, { mode: 0o700 });
    const candidatePath = join(target, 'candidate.sqlite3');
    await db.backup(candidatePath); chmodSync(candidatePath, 0o600);
    if (checksum() !== before) throw Error('Source snapshot changed while copying');
    const candidate = new Database(candidatePath, { fileMustExist: true });
    try {
      const report = migrateGroupIsolation(candidate, input);
      writeFileSync(join(target, 'migration-report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      return { schema: report.schema, migratedTables: report.migratedTables, releaseEligible: report.releaseEligible };
    } finally { candidate.close(); }
  } finally { db.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length !== 6 || args[0] !== '--source' || args[2] !== '--destination' || args[4] !== '--mapping') {
    process.stderr.write('Usage: tsx tools/migration/migrate-groups.ts --source /absolute/sanitized.sqlite3 --destination /absolute/new-private-directory --mapping /absolute/mapping.json\n');
    process.exitCode = 1;
  } else {
    try { process.stdout.write(JSON.stringify(await createGroupMigrationCandidate(args[1]!, args[3]!, args[5]!)) + '\n'); }
    catch (error) { process.stderr.write(error instanceof Error ? error.message + '\n' : 'Group migration failed\n'); process.exitCode = 1; }
  }
}
