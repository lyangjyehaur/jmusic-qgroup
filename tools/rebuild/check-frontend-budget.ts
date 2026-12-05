import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertFrontendBudget, type FrontendBudget } from '../../apps/web/frontend-budget';
const [folder = '.rebuild-dist/web', ...extra] = process.argv.slice(2);
if (extra.length) throw Error('Usage: tsx tools/rebuild/check-frontend-budget.ts [built-web-directory]');
const root = resolve(folder), reports = readdirSync(resolve(root, 'assets')).filter(name => /^frontend-budget-[a-f0-9]{16}\.json$/.test(name));
if (reports.length !== 1) throw Error('Expected one hashed frontend budget report');
const raw = readFileSync(resolve(root, 'assets', reports[0]!));
if (!reports[0]!.includes(createHash('sha256').update(raw).digest('hex').slice(0, 16))) throw Error('Frontend budget report digest differs');
const report = JSON.parse(raw.toString('utf8')) as FrontendBudget;
if (report.version !== 1 || !report.files.length) throw Error('Missing verified frontend budget report');
for (const file of report.files) {
  const path = resolve(root, file.name);
  if (!path.startsWith(root + '/') || createHash('sha256').update(readFileSync(path)).digest('hex') !== file.sha256) throw Error('Built frontend differs from budget: ' + file.name);
}
assertFrontendBudget(report);
console.log(JSON.stringify({ passed: true, entry: report.entry, css: report.css, initial: report.initial, activities: report.activities, limits: report.limits }));
