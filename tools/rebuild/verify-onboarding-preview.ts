import { chromium, expect } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
process.umask(0o077);
const [folder, port = '5098', botCommit, botFolder, ...extra] = process.argv.slice(2);
if (!folder || !botFolder || !botCommit || !/^[a-f0-9]{40}$/.test(botCommit) || extra.length || !/^[0-9]{4,5}$/.test(port) || Number(port) > 65535) throw Error('Usage: tsx tools/rebuild/verify-onboarding-preview.ts <private-working-directory> <port> <running-bot-commit> <private-exported-bot-directory>');
const origin = 'http://127.0.0.1:' + port, root = resolve(folder), database = join(root, 'state.sqlite3');
const log = JSON.parse(readFileSync(join(root, 'preview-run.json'), 'utf8'));
if (!log.onboardingOnly) throw Error('Onboarding preview marker required');
if (!root.startsWith(resolve('artifacts/private') + '/')) throw Error('Private isolated preview required');
const botRoot = resolve(botFolder);
if (!botRoot.startsWith(resolve('artifacts/private') + '/')) throw Error('Private exported bot required');
const botExport = JSON.parse(readFileSync(join(botRoot, 'bot-export.json'), 'utf8'));
if (botExport.commit !== botCommit || !botExport.exportedFromRunningContainer || !/^sha256:[a-f0-9]{64}$/.test(botExport.imageId)) throw Error('Running bot provenance required');
for (const file of botExport.files) {
 const path = resolve(botRoot, file.path);
 if (!path.startsWith(botRoot + '/') || createHash('sha256').update(readFileSync(path)).digest('hex') !== file.sha256) throw Error('Exported bot bundle differs');
}
const bot = await import(pathToFileURL(join(botRoot, 'bot/public.mjs')).href) as typeof import('../../apps/bot/src/public');
const checkpoint = () => {
 const db = new Database(database, { readonly: true, fileMustExist: true });
 try {
  if ((db.prepare('SELECT count(*) n FROM bot_outbox').get() as { n: number }).n !== 0) throw Error('Isolated preview contains delivery work');
  const events = db.prepare('SELECT id FROM events ORDER BY id').all() as { id: string }[];
  const commands = [...new Set(Object.values(bot.BOT_ALIASES))].filter(command => command !== '缩写');
  const replies = commands.flatMap(command => ['', ...events.map(event => event.id)].map(argument => bot.answerPublicBotCommand(db, command, argument, { baseURL: origin, now: new Date(log.capturedAt) })));
  return { digest: createHash('sha256').update(JSON.stringify(replies)).digest('hex'), replies: replies.length };
 } finally { db.close(); }
};
const before = checkpoint();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const result: Record<string, unknown> = { capturedAt: log.capturedAt, counts: log.counts, verifiedAt: new Date().toISOString() };
try {
 const context = await browser.newContext({ baseURL: origin, serviceWorkers: 'block' }), page = await context.newPage();
 const errors: string[] = []; page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => void d.accept());
 await page.goto('/__preview/onboarding/new'); await expect(page.getByRole('complementary', { name: '成分填寫提醒' })).toBeVisible();
 const task = '/activities?onboarding=local#activities';
 await page.goto('/welcome?returnTo=' + encodeURIComponent(task));
 await page.getByRole('button', { name: '首次填寫成分', exact: true }).click();
 await expect(page.getByLabel('聯絡 QQ（選填）', { exact: true })).toHaveValue('');
 await page.setViewportSize({ width: 360, height: 800 });
 await page.screenshot({ path: join(root, 'welcome-basics-mobile.png'), fullPage: true });
 await page.getByRole('button', { name: '保存並選擇領域', exact: true }).click();
 await expect(page.getByRole('heading', { name: '選擇領域', exact: true })).toBeVisible();
 await page.locator('.onboarding-choice > button').first().click();
 await page.getByRole('button', { name: '保存並選擇細分', exact: true }).click();
 await expect(page.getByRole('heading', { name: '選擇細分', exact: true })).toBeVisible();
 await page.locator('.onboarding-choice > button').first().click();
 await expect(page.getByText('正在保存本機原稿…', { exact: true })).toHaveCount(0); await page.reload();
 await page.getByRole('button', { name: '恢復本機原稿', exact: true }).click();
 if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Mobile overflow');
 await page.screenshot({ path: join(root, 'welcome-sub-mobile.png'), fullPage: true });
 await page.setViewportSize({ width: 1280, height: 900 }); await page.screenshot({ path: join(root, 'welcome-sub-desktop.png'), fullPage: true });
 await page.getByRole('button', { name: '保存基礎成分', exact: true }).click();
 await page.getByRole('button', { name: '繼續填番劇（選填）', exact: true }).click();
 await expect(page.getByRole('heading', { name: '番劇記錄', exact: true })).toBeVisible();
 await expect(page.getByRole('checkbox', { name: '向登入會員分享觀看與會唱標記，並參與番劇匹配', exact: true })).not.toBeChecked();
 const rows = page.locator('.onboarding-anime-row'); result.animeCatalogCount = await rows.count();
 await page.getByRole('button', { name: '完成並返回', exact: true }).click(); await expect(page).toHaveURL(origin + task);
 await expect(page.getByRole('complementary', { name: '成分填寫提醒' })).toHaveCount(0); result.newAccount = 'passed';
 await page.goto('/__preview/onboarding/filled'); await expect(page.getByRole('complementary', { name: '成分填寫提醒' })).toHaveCount(0);
 await page.goto('/welcome'); await expect(page.getByRole('heading', { name: '基礎完成', exact: true })).toBeVisible(); result.filledAccount = 'passed';
 await page.goto('/__preview/onboarding/empty'); await expect(page.getByRole('complementary', { name: '成分填寫提醒' })).toBeVisible();
 await page.goto('/welcome'); await expect(page.getByRole('button', { name: '略過設定', exact: true })).toBeEnabled();
 await page.getByRole('button', { name: '略過設定', exact: true }).click(); await expect(page).toHaveURL(origin + '/activities');
 await expect(page.getByRole('complementary', { name: '成分填寫提醒' })).toHaveCount(0); result.emptyAccount = 'passed';
 if (errors.length) throw Error('Browser errors: ' + JSON.stringify(errors));
 const after = checkpoint(); if (before.digest !== after.digest) throw Error('Running TypeScript bot replies changed');
 result.typescriptBotCheckpoint = after; result.botSource = botCommit; result.botImageId = botExport.imageId; result.botViewsUnchanged = true;
 writeFileSync(join(root, 'onboarding-verification.json'), JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
 console.log(JSON.stringify(result)); await context.close();
} finally { await browser.close(); }
