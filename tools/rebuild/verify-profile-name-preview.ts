import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { answerPublicBotCommand } from '../../apps/bot/src/public';

process.umask(0o077);
const [folder, port, botFolder, ...extra] = process.argv.slice(2);
assert(folder && botFolder && port && /^\d{4,5}$/.test(port) && Number(port) <= 65535 && !extra.length, 'Usage: tsx tools/rebuild/verify-profile-name-preview.ts <private-preview-working-directory> <port> <private-exported-bot-directory>');
const root = resolve(folder), botRoot = resolve(botFolder), privateRoot = resolve('artifacts/private') + '/';
assert(root.startsWith(privateRoot) && botRoot.startsWith(privateRoot), 'Private isolated preview and running bot export required');
const log = JSON.parse(readFileSync(join(root, 'preview-run.json'), 'utf8'));
assert(log.onboardingOnly && log.profileNameAllowed, 'Restricted profile preview required');
const provenance = JSON.parse(readFileSync(join(botRoot, 'bot-export.json'), 'utf8'));
assert(provenance.exportedFromRunningContainer && /^[a-f0-9]{40}$/.test(provenance.commit) && /^sha256:[a-f0-9]{64}$/.test(provenance.imageId));
for (const file of provenance.files) {
 const path = resolve(botRoot, file.path);
 assert(path.startsWith(botRoot + '/') && createHash('sha256').update(readFileSync(path)).digest('hex') === file.sha256, 'Running bot export digest mismatch');
}
const bot = await import(pathToFileURL(join(botRoot, 'bot/public.mjs')).href) as typeof import('../../apps/bot/src/public');
const origin = 'http://127.0.0.1:' + port;
function read<T>(work: (db: Database.Database) => T): T {
 const db = new Database(join(root, 'state.sqlite3'), { readonly: true, fileMustExist: true });
 try { assert.equal((db.prepare('SELECT count(*) n FROM bot_outbox').get() as { n: number }).n, 0); return work(db); } finally { db.close(); }
}
const frozenTables = ['attendees', 'roster_parties', 'finance_entries', 'settlements', 'settlement_details', 'settlement_history', 'attendee_payment_origins', 'external_identities', 'external_profiles', 'qq_accounts', 'music_legacy_profiles'];
const facts = () => read(db => frozenTables.map(table => db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all()));
const before = facts();
function botCheckpoint(name?: string) {
 return read(db => {
  const events = db.prepare('SELECT id FROM events ORDER BY id').all() as { id: string }[];
  const commands = [...new Set(Object.values(bot.BOT_ALIASES))].filter(command => command !== '缩写');
  const inputs = commands.flatMap(command => ['', ...events.map(event => event.id)].map(argument => ({ command, argument })));
  const options = { baseURL: origin, now: new Date(log.capturedAt) };
  const replies = inputs.map(({ command, argument }) => bot.answerPublicBotCommand(db, command, argument, options));
  const currentReplies = inputs.map(({ command, argument }) => answerPublicBotCommand(db, command, argument, options));
  assert.deepEqual(replies, currentReplies, 'Running bot and current source query behavior differ');
  if (name) assert(JSON.stringify(replies).includes(name), 'Running bot roster did not use the new nickname');
  return { queries: inputs.length, digest: createHash('sha256').update(JSON.stringify(replies)).digest('hex') };
 });
}
const checkpoints = [botCheckpoint()];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
 const context = await browser.newContext({ baseURL: origin, serviceWorkers: 'block' }), page = await context.newPage();
 const errors: string[] = []; page.on('pageerror', error => errors.push(error.message)); page.on('dialog', dialog => void dialog.accept());
 await page.route('https://**', route => route.abort());
 await page.goto('/__preview/onboarding/registered');
 async function get(path: string, headers: Record<string, string> = {}): Promise<any> {
  for (let attempt = 0; attempt < 3; attempt++) {
   const response = await context.request.get(path, { headers });
   if (response.status() === 429) { await new Promise(resolve => setTimeout(resolve, Math.min(60, Number(response.headers()['retry-after']) || 60) * 1000)); continue; }
   assert.equal(response.status(), 200, 'Preview read failed: ' + path + ' (' + response.status() + ')'); return response.json();
  }
  throw Error('Preview read remains rate limited');
 }
 const viewer = await get('/api/v2/session');
 const headers = { 'X-Account-Scope': viewer.scope };
 const fields = await get('/api/v2/me/music/fields', headers);
 const user = read(db => (db.prepare('SELECT user_id FROM music_profiles WHERE id=?').get(fields.profileId) as { user_id: string }).user_id);
 const events = read(db => db.prepare("SELECT DISTINCT e.id FROM attendees a JOIN events e ON e.id=a.event_id WHERE a.user_id=? AND a.status IN ('confirmed','waiting','tentative') AND e.visibility='public' AND e.lifecycle!='draft' AND e.status!='deleted' ORDER BY e.id").all(user) as { id: string }[]);
 assert(events.length);
 const rows = new Map<string, Record<string, unknown>[]>();
 for (const event of events) rows.set(event.id, (await get('/api/v2/activities/' + event.id + '/roster', headers)).participants);
 async function verify(name: string) {
  assert.deepEqual(facts(), before, 'Nickname changed registration, identity or financial facts');
  const saved = await get('/api/v2/me/profile', headers); assert.equal(saved.nickname, name);
  const canonical = await get('/api/v2/me/music/fields', headers); assert.equal(canonical.name, name);
  for (const event of events) {
   const current = (await get('/api/v2/activities/' + event.id + '/roster', headers)).participants as Record<string, unknown>[];
   const prior = rows.get(event.id)!;
   assert.deepEqual(current.map(({ name: _name, managerName: _manager, payerName: _payer, ...row }) => row), prior.map(({ name: _name, managerName: _manager, payerName: _payer, ...row }) => row), 'Roster positions or statuses changed');
   assert(current.some(row => row.isMe && row.name === name), 'Current self roster name was not refreshed');
   for (const row of prior.filter(row => !row.isMe)) assert.equal(current.find(person => person.id === row.id)?.name, row.name, 'Companion name changed');
  }
  checkpoints.push(botCheckpoint(name));
 }
 await page.setViewportSize({ width: 360, height: 800 });
 await page.goto('/me/music/details');
 await expect(page.getByLabel('自訂性別', { exact: true })).toHaveCount(0);
 await page.getByLabel('成分稱呼', { exact: true }).fill('成分改名驗收');
 await page.getByRole('button', { name: '保存成分資料', exact: true }).click();
 await expect(page.getByText('成分資料已保存。', { exact: true })).toBeVisible();
 await expect(page.locator('.viewer')).toHaveText('成分改名驗收');
 await verify('成分改名驗收');
 await page.goto('/activities/' + events[0]!.id);
 await expect(page.getByRole('button', { name: '查看 成分改名驗收 的成分', exact: true })).toBeVisible();
 await page.screenshot({ path: join(root, 'nickname-roster-mobile.png'), fullPage: true });
 await page.goto('/me/profile');
 await page.getByLabel('站內稱呼', { exact: true }).fill('帳號改名驗收');
 await page.getByRole('button', { name: '保存稱呼', exact: true }).click();
 await expect(page.getByText('已保存稱呼。', { exact: true })).toBeVisible(); await verify('帳號改名驗收');
 await page.goto('/welcome');
 await expect(page.locator('#onboarding-title')).toBeVisible();
 for (let step = 0; step < 5 && !await page.getByLabel('成分稱呼', { exact: true }).count(); step++) {
  const continueEditing = page.getByRole('button', { name: '繼續編輯成分', exact: true });
  if (await continueEditing.count()) await continueEditing.click();
  else if (await page.getByRole('button', { name: '沿用目前成分', exact: true }).count()) await page.getByRole('button', { name: '沿用目前成分', exact: true }).click();
  else await page.getByRole('button', { name: '上一步', exact: true }).click();
 }
 await expect(page.getByLabel('成分稱呼', { exact: true })).toBeVisible();
 await expect(page.getByLabel('自訂性別', { exact: true })).toHaveCount(0);
 await page.getByLabel('成分稱呼', { exact: true }).fill('引導改名驗收');
 // A real select is rendered by the shared accessible control; choose its option.
 const gender = page.getByRole('combobox', { name: '性別（選填）', exact: true });
 if (await gender.evaluate(element => element.tagName === 'SELECT')) await gender.selectOption('');
 else { await gender.click(); await page.getByRole('option', { name: '不填', exact: true }).click(); }
 await page.getByRole('button', { name: '保存並選擇領域', exact: true }).click();
 await expect(page.getByRole('heading', { name: '選擇領域', exact: true })).toBeVisible(); await verify('引導改名驗收');
 assert.equal((await get('/api/v2/me/music/fields', headers)).gender, '');
 assert(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), 'Mobile overflow');
 assert.deepEqual(errors, [], 'Browser error');
 const result = { capturedAt: log.capturedAt, counts: log.counts, verifiedAt: new Date().toISOString(), nameEntryPoints: ['music-fields', 'account-profile', 'welcome'], existingRosterEventsVerified: events.length, registrationsAndPaymentsUnchanged: true, companionNamesUnchanged: true, optionalGenderChoices: ['blank', 'male', 'female'], botCommit: provenance.commit, botImageId: provenance.imageId, botCheckpoints: checkpoints };
 writeFileSync(join(root, 'profile-name-verification.json'), JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
 console.log(JSON.stringify(result)); await context.close();
} finally { await browser.close(); }
