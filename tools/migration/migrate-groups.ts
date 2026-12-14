import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { chmodSync, closeSync, constants, existsSync, fsyncSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname,isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { GroupMigrationInput, migrateGroupIsolation } from '@qgroup/database';
import {decodeErasureJournal,erasureJournalPath,readVerifiedErasureJournal} from '../../apps/api/src/erasure-journal';
import {readVerifiedGroupErasureJournal} from '../../apps/api/src/group-erasure-journal';
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
function privateRead(path:string){if(realpathSync(path)!==path||lstatSync(path).isSymbolicLink())throw Error('Canonical regular source evidence required');const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{if(!fstatSync(fd).isFile())throw Error('Regular source evidence required');return readFileSync(fd);}finally{closeSync(fd);}}
function sync(path:string){const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}}
function write(path:string,bytes:Buffer|string){const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}}

/** Copies a sanitized standalone snapshot; never modifies source storage or starts a service. */
export async function createGroupMigrationCandidate(sourcePath: string, destination: string, mappingPath: string) {
  if (!isAbsolute(sourcePath) || !isAbsolute(destination) || !isAbsolute(mappingPath)) throw Error('Absolute source, destination and mapping paths required');
  const source = realpathSync(sourcePath), target = resolve(destination);
  if (source !== sourcePath || existsSync(target)||realpathSync(dirname(target))!==dirname(target)) throw Error('Canonical source and a new destination directory required');
  const mappingBytes=privateRead(mappingPath),input = GroupMigrationInput.parse(JSON.parse(mappingBytes.toString('utf8')));
  const bytes = privateRead(source),ledgerPath=erasureJournalPath(source),hadLedger=existsSync(ledgerPath),ledgerBytes=hadLedger?privateRead(ledgerPath):Buffer.alloc(0),entries=decodeErasureJournal(new TextDecoder('utf-8',{fatal:true}).decode(ledgerBytes));
  // A snapshot without WAL sidecars must have completed a checkpoint before copying.
  if (bytes.subarray(0, 16).toString() !== 'SQLite format 3\u0000' || bytes[18] !== 1 || bytes[19] !== 1 || existsSync(source + '-wal'))
    throw Error('Source must be a standalone checkpointed SQLite snapshot');
  const before=digest(bytes),assertSources=()=>{if(digest(privateRead(source))!==before||!privateRead(mappingPath).equals(mappingBytes)||existsSync(ledgerPath)!==hadLedger||(hadLedger&&!privateRead(ledgerPath).equals(ledgerBytes)))throw Error('Source snapshot or erasure evidence changed while copying');};
  const db = new Database(source, { readonly: true, fileMustExist: true });
  try {
    readVerifiedErasureJournal(db,{read:()=>entries,append(){throw Error('Read-only source ledger');}});
    for (const table of ['browser_accounts', 'browser_sessions', 'visitor_sessions', 'admin_sessions', 'auth_requests',
      'login_attempts', 'qq_attempts', 'device_links', 'music_claim_intents']) {
      if ((db.prepare('SELECT count(*) AS n FROM ' + table).get() as { n: number }).n)
        throw Error('Source still contains active authorization data; sanitize the isolated snapshot first');
    }
    if (db.prepare("SELECT 1 FROM bot_outbox WHERE status IN ('pending','sending','failed')").get())
      throw Error('Source still contains real pending/retry work; sanitize the isolated snapshot first');
    mkdirSync(target, { mode: 0o700 });
    write(join(target,'.incomplete'),'Group migration incomplete; do not activate.\n');sync(target);sync(dirname(target));
    const candidatePath = join(target, 'candidate.sqlite3');
    await db.backup(candidatePath); chmodSync(candidatePath, 0o600);
    assertSources();
    const candidate = new Database(candidatePath, { fileMustExist: true });
    try {
      candidate.pragma('foreign_keys=ON');
      const report = migrateGroupIsolation(candidate, input);
      readVerifiedGroupErasureJournal(candidate,{read:()=>entries});
      write(erasureJournalPath(candidatePath),ledgerBytes);assertSources();
      write(join(target, 'migration-report.json'), JSON.stringify({...report,erasureJournal:{sha256:digest(ledgerBytes),intents:entries.length,preserved:true}}, null, 2) + '\n');
      candidate.pragma('wal_checkpoint(TRUNCATE)');candidate.pragma('journal_mode=DELETE');candidate.close();
      sync(candidatePath);sync(target);assertSources();unlinkSync(join(target,'.incomplete'));sync(target);sync(dirname(target));
      return { schema: report.schema, migratedTables: report.migratedTables, releaseEligible: report.releaseEligible };
    } finally { if(candidate.open)candidate.close(); }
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
