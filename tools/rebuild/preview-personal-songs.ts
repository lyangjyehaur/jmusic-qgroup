/** Local-only repertoire preview using a verified, credential-free production snapshot. */
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { openDatabase } from '@qgroup/database';
import { createApp, hash } from '../../apps/api/src/app';
import { erasureJournal, readVerifiedErasureJournal } from '../../apps/api/src/erasure-journal';

const [folder, portValue = '5098', ...extra] = process.argv.slice(2), port = Number(portValue);
if (!folder || extra.length || !Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Usage: tsx tools/rebuild/preview-personal-songs.ts <private-snapshot-directory> [port]');
const repository = resolve(import.meta.dirname, '../..'), root = realpathSync(folder), privateRoot = realpathSync(join(repository, 'artifacts/private'));
if (!root.startsWith(privateRoot + '/')) throw Error('Preview snapshots must remain private');
const manifest = JSON.parse(readFileSync(join(root, 'preview-snapshot.json'), 'utf8')) as { version: number; capturedAt: string; credentialsReplaced: boolean; deliveryDisabled: boolean; counts: Record<string, number>; files: { path: string; size: number; sha256: string }[] };
if (manifest.version !== 1 || !manifest.credentialsReplaced || !manifest.deliveryDisabled) throw Error('Unverified snapshot isolation');
for (const file of manifest.files) {
  if (isAbsolute(file.path) || file.path.split('/').some(part => part === '..' || part === '.')) throw Error('Invalid preview path');
  const path = realpathSync(join(root, file.path)), bytes = readFileSync(path);
  if (!path.startsWith(root + '/') || bytes.length !== file.size || createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw Error('Captured snapshot differs');
}
process.umask(0o077);
const workingRoot = mkdtempSync(join(privateRoot, 'personal-songs-preview-run-'));
process.once('exit', () => rmSync(workingRoot, { recursive: true, force: true }));
for (const file of manifest.files) {
  const target = join(workingRoot, file.path); mkdirSync(dirname(target), { recursive: true, mode: 0o700 }); copyFileSync(join(root, file.path), target); chmodSync(target, 0o600);
}
const db = openDatabase(join(workingRoot, 'state.sqlite3')), journal = erasureJournal(db);
readVerifiedErasureJournal(db, journal);
if ((db.prepare('SELECT count(*) n FROM bot_outbox').get() as { n: number }).n) throw Error('Preview contains delivery work');
const users = db.prepare(`SELECT u.id FROM users u LEFT JOIN attendees a ON a.user_id=u.id AND a.status='confirmed'
  WHERE NOT EXISTS(SELECT 1 FROM privacy_requests p WHERE p.user_id=u.id) GROUP BY u.id ORDER BY count(a.id) DESC,u.id LIMIT 2`).all() as { id: string }[];
if (users.length !== 2) throw Error('Snapshot has fewer than two active accounts');
const origin = 'http://127.0.0.1:' + port, app = createApp({ db, origin, staticRoot: join(repository, '.rebuild-dist/web'), erasureJournal: journal,
  pairedBackupScheduling: false, musicTrendSampling: false, botEnabledDefault: false, activityBot: { enabled: false, scheduleEnabled: false }, adminCredentialHash: () => '', publicAPIKeys: () => '' });
app.addHook('onRequest', async (request, reply) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && (request.method !== 'POST' || request.url !== '/api/v2/me/songs')) return reply.code(403).send({ code: 'PREVIEW_RESTRICTED', message: '本機預覽只開放個人歌單操作。' });
});
for (const [index, user] of users.entries()) app.get('/__preview/me/songs/' + index, async (_request, reply) => {
  const token = randomBytes(32).toString('base64url'); db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash(token), user.id, new Date().toISOString());
  return reply.setCookie('kanban_session', token, { path: '/', httpOnly: true, sameSite: 'lax' }).header('Cache-Control', 'no-store').redirect('/me/songs', 303);
});
await app.listen({ host: '127.0.0.1', port });
console.log(JSON.stringify({ preview: origin + '/__preview/me/songs/0', secondAccount: origin + '/__preview/me/songs/1', capturedAt: manifest.capturedAt, counts: manifest.counts, personalSongsOnly: true, seededSongs: 0 }));
let stopping = false;
async function stop() { if (stopping) return; stopping = true; await app.close(); db.close(); rmSync(workingRoot, { recursive: true, force: true }); }
process.once('SIGTERM', () => void stop()); process.once('SIGINT', () => void stop());
