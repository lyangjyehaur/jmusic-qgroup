import { chromium, expect } from '@playwright/test';
import { readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
process.umask(0o077);
const [folder, port = '5097', botFolder, ...extra] = process.argv.slice(2);
if (!folder || !botFolder || extra.length || !/^\d{4,5}$/.test(port) || Number(port) > 65535) throw Error('Usage: tsx tools/rebuild/verify-music-access-preview.ts <private-working-directory> <port> <private-running-bot-export>');
const root = realpathSync(folder), botRoot = realpathSync(botFolder), privateRoot = realpathSync(resolve('artifacts/private'));
if (![root, botRoot].every(path => path.startsWith(privateRoot + '/'))) throw Error('Private isolated paths required');
const log = JSON.parse(readFileSync(join(root, 'preview-run.json'), 'utf8'));
if (!log.onboardingOnly || !log.requireMusic) throw Error('Required-mode isolated preview marker required');
const provenance = JSON.parse(readFileSync(join(botRoot, 'bot-export.json'), 'utf8'));
if (!provenance.exportedFromRunningContainer || !/^[a-f0-9]{40}$/.test(provenance.commit) || !/^sha256:[a-f0-9]{64}$/.test(provenance.imageId)) throw Error('Running bot provenance required');
const digest = (raw: string | Buffer) => createHash('sha256').update(raw).digest('hex');
for (const file of provenance.files) {
  const path = realpathSync(join(botRoot, file.path));
  if (!path.startsWith(botRoot + '/') || digest(readFileSync(path)) !== file.sha256) throw Error('Exported bot differs');
}
const bot = await import(pathToFileURL(join(botRoot, '.rebuild-dist/bot/public.mjs')).href) as typeof import('../../apps/bot/src/public');
const origin = 'http://127.0.0.1:' + port, database = join(root, 'state.sqlite3');
function checkpoint() {
  const db = new Database(database, { readonly: true, fileMustExist: true });
  try {
    if ((db.prepare('SELECT count(*) n FROM bot_outbox').get() as { n: number }).n) throw Error('Preview contains delivery work');
    if (db.pragma('integrity_check', { simple: true }) !== 'ok' || (db.pragma('foreign_key_check') as unknown[]).length) throw Error('Copy integrity failed');
    const events = db.prepare('SELECT id FROM events ORDER BY id').all() as { id: string }[];
    const commands = [...new Set(Object.values(bot.BOT_ALIASES))].filter(command => command !== '缩写');
    const replies = commands.flatMap(command => ['', ...events.map(event => event.id)].map(argument => bot.answerPublicBotCommand(db, command, argument, { baseURL: origin, now: new Date(log.capturedAt) })));
    const tables = Object.fromEntries(['events', 'attendees', 'settlements', 'finance_entries', 'bot_groups', 'bot_settings', 'bot_settings_history'].map(table => [table, digest(JSON.stringify(db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all()))]));
    return { replies: replies.length, botDigest: digest(JSON.stringify(replies)), tables };
  } finally { db.close(); }
}
const before = checkpoint(), browser = await chromium.launch({ channel: 'chrome', headless: true });
const result: Record<string, unknown> = { capturedAt: log.capturedAt, counts: log.counts, botCommit: provenance.commit, botImageId: provenance.imageId };
try {
  const context = await browser.newContext({ baseURL: origin, serviceWorkers: 'block' }), page = await context.newPage();
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message)); page.on('dialog', dialog => void dialog.accept());
  await page.goto('/activities'); await expect(page.getByRole('heading', { name: '先填寫成分', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '登入並填寫成分', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 360, height: 800 }); await page.screenshot({ path: join(root, 'music-access-guest-mobile.png'), fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Guest mobile overflow');
  await page.goto('/__preview/onboarding/new');
  const db = new Database(database, { readonly: true });
  const event = db.prepare("SELECT id FROM events WHERE visibility='public' AND lifecycle!='draft' AND status!='deleted' ORDER BY starts_at DESC LIMIT 1").get() as { id: string }; db.close();
  const task = '/activities/' + event.id + '/signup?source=local#registration';
  await page.goto(task); await page.getByRole('link', { name: '開始填寫成分', exact: true }).click();
  await expect(page.getByRole('button', { name: '略過設定', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '首次填寫成分', exact: true }).click();
  await expect(page.getByLabel('聯絡 QQ（選填）', { exact: true })).toHaveValue('');
  await page.getByRole('button', { name: '保存並選擇領域', exact: true }).click();
  await page.getByRole('button', { name: '略過領域，選擇細分', exact: true }).click();
  await page.getByRole('button', { name: '選擇詞條後完成', exact: true }).click();
  await expect(page.getByText('請至少選擇一個領域或細分詞條，再保存成分。', { exact: true })).toBeVisible();
  await page.locator('.onboarding-choice > button').first().click();
  await expect(page.getByText('正在保存本機原稿…', { exact: true })).toHaveCount(0); await page.reload();
  await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click();
  for (const width of [360, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Wizard overflow at ' + width);
  }
  await page.setViewportSize({ width: 360, height: 800 }); await page.screenshot({ path: join(root, 'music-access-selection-mobile.png'), fullPage: true });
  await page.getByRole('button', { name: '保存基礎成分', exact: true }).click();
  await page.getByRole('button', { name: '完成並返回', exact: true }).click(); await expect(page).toHaveURL(origin + task);
  await expect(page.getByRole('heading', { name: '先填寫成分', exact: true })).toHaveCount(0); result.newMember = 'passed';
  await page.goto('/__preview/onboarding/filled'); await expect(page.getByRole('heading', { name: '先填寫成分', exact: true })).toHaveCount(0); result.savedMember = 'passed';
  await page.goto('/__preview/onboarding/empty'); await expect(page.getByRole('heading', { name: '先填寫成分', exact: true })).toBeVisible(); result.emptyMember = 'blocked';
  await page.goto('/__preview/onboarding/registered'); await expect(page.getByRole('heading', { name: '先填寫成分', exact: true })).toHaveCount(0); result.registeredSavedMember = 'passed';
  await page.goto('/__preview/onboarding/new'); await page.goto('/admin/music-access');
  await page.getByRole('checkbox').check(); await page.getByRole('button', { name: '關閉成分門檻', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('成分必填：已關閉');
  await context.clearCookies(); await page.goto('/activities'); await expect(page.getByRole('heading', { name: '先填寫成分', exact: true })).toHaveCount(0); result.switchOff = 'passed';
  const after = checkpoint(); if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('Bot views or activity data changed');
  if (errors.length) throw Error('Browser errors: ' + JSON.stringify(errors));
  Object.assign(result, { passed: true, verifiedAt: new Date().toISOString(), mobileWidths: [360,390,768,1280], actualQQTest: false, ...after });
  writeFileSync(join(root, 'music-access-verification.json'), JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
  console.log(JSON.stringify(result)); await context.close();
} finally { await browser.close(); }
