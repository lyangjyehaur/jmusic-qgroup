import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { botContentProblem, rankMusic } from '../../packages/domain/src/index';
import { musicProfileActiveSQL } from '../../packages/database/src/index';
import { musicCatalog } from '../../apps/api/src/music-catalog';
import { readBotMusicRanking } from '../../apps/bot/src/music-ranking';
import { readPublicBotReply } from '../../apps/bot/src/replies';
import { parseBotCommand } from '../../apps/bot/src/commands';
import { BOT_SCRIPT_COMMAND_CASES } from '../../apps/bot/testsupport/command-cases';

const folder = resolve(process.argv[2] ?? ''), privateRoot = resolve('artifacts/private');
assert(folder.startsWith(privateRoot + '/'), 'Use a private captured snapshot');
const manifest = JSON.parse(readFileSync(join(folder, 'preview-snapshot.json'), 'utf8')) as {
  capturedAt: string; apiCommit: string; credentialsReplaced: boolean; deliveryDisabled: boolean;
  counts: Record<string, number>; files: { path: string; size: number; sha256: string }[];
};
assert(manifest.credentialsReplaced && manifest.deliveryDisabled, 'Use a sanitized, delivery-disabled copy');
const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
function verifyFiles() {
  for (const file of manifest.files) {
    const path = resolve(folder, file.path);
    assert(path.startsWith(folder + '/'), 'Unexpected snapshot path');
    assert.equal(readFileSync(path).length, file.size); assert.equal(digest(path), file.sha256);
  }
}
verifyFiles();
const path = join(folder, 'state.sqlite3'), db = new Database(path, { readonly: true, fileMustExist: true });
const fetcher = globalThis.fetch;
globalThis.fetch = async () => { throw Error('Preview verification must not access external services'); };
try {
  db.pragma('query_only = ON');
  for (const table of ['events', 'attendees', 'users']) {
    const count = db.prepare('SELECT count(*) AS n FROM ' + table).get() as { n: number };
    assert.equal(count.n, manifest.counts[table]);
  }
  assert.deepEqual(db.prepare('SELECT count(*) AS n FROM bot_outbox').get(), { n: 0 });
  assert.deepEqual(db.prepare('SELECT count(*) AS n FROM events WHERE bot_enabled!=0').get(), { n: 0 });
  const started = performance.now();
  const { ranked, catalog } = db.transaction(() => ({ ranked: readBotMusicRanking(db), catalog: musicCatalog(db) }))();
  const rankingMilliseconds = Math.round((performance.now() - started) * 100) / 100;
  const expected = rankMusic(catalog.entries);
  for (const kind of ['main', 'sub'] as const) {
    assert.deepEqual(ranked[kind], expected.filter(entry => entry.kind === kind).slice(0, 10).map(({ id, name, kind, count }) => ({ id, name, kind, count })));
  }
  for (const argument of ['', '领域', '細分']) {
    const reply = readPublicBotReply(path, '排行', argument, { baseURL: 'https://kanban.danndann.cn' });
    assert(reply.text.includes('全站成分排行')); assert.equal(botContentProblem(reply.markdown, ['kanban.danndann.cn']), null);
    assert(Array.from(reply.text).length <= 4000);
  }
  const replyOptions = { now: new Date(manifest.capturedAt), baseURL: 'https://kanban.danndann.cn' };
  let publicCommandPairs = 0;
  for (const [command, simplified, traditional] of BOT_SCRIPT_COMMAND_CASES) {
    if (command === '缩写') continue;
    const expected = readPublicBotReply(path, command, '', replyOptions);
    assert(expected.text.length > 0);
    for (const spelling of new Set([simplified, traditional])) {
      const [parsed, argument] = parseBotCommand('<@BOT> ／' + spelling);
      assert.equal(parsed, command);
      assert.deepEqual(readPublicBotReply(path, command, argument, replyOptions), expected);
    }
    publicCommandPairs++;
  }
  for (const [simplified, traditional] of [['领域', '領域'], ['细分', '細分']]) {
    assert.deepEqual(readPublicBotReply(path, '排行', simplified, replyOptions),
      readPublicBotReply(path, '排行', traditional, replyOptions));
  }
  const profiles = db.prepare(`SELECT count(*) AS n FROM music_profiles p WHERE ${musicProfileActiveSQL('p')}`).get() as { n: number };
  verifyFiles();
  console.log(JSON.stringify({
    capturedAt: manifest.capturedAt, verifiedAt: new Date().toISOString(), apiCommit: manifest.apiCommit,
    counts: manifest.counts, activeMusicProfiles: profiles.n, musicEntries: catalog.entries.length,
    rankingGroups: { main: ranked.main.length, sub: ranked.sub.length }, rankingMilliseconds,
    matchesWebsite: true, publicCommandPairs, scriptsEquivalent: true, snapshotUnchanged: true, externalDelivery: false,
  }, null, 2));
} finally { globalThis.fetch = fetcher; db.close(); }
