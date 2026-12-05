import { describe, it, expect } from 'vitest';
import { calculateFrontendBudget, assertFrontendBudget, type BudgetFile } from './frontend-budget';
import { gzipSync } from 'node:zlib';

const fixture = (): BudgetFile[] => [
  { name: 'index.html', bytes: '<link rel="stylesheet" href="/assets/base.css"><script src="/assets/boot.js"></script><script type="module" src="/assets/main.js"></script><style>.initial{color:red}</style>' },
  { name: 'assets/boot.js', bytes: 'window.theme="light";' },
  { name: 'assets/main.js', bytes: 'main()', entry: true, imports: ['assets/shared.js'], modules: ['/repo/apps/web/src/main.tsx'] },
  { name: 'assets/shared.js', bytes: 'shared()', imports: ['assets/main.js'] },
  { name: 'assets/base.css', bytes: '.base{padding:1px}' },
  { name: 'assets/activities.js', bytes: 'activities()', imports: ['assets/shared.js'], css: ['assets/activities.css'], modules: ['/repo/apps/web/src/kimi-activities.tsx'] },
  { name: 'assets/activities.css', bytes: '.activity{margin:1px}' },
  { name: 'assets/detail.js', bytes: 'detail()', modules: ['/repo/apps/web/src/activity-workspace.tsx'] },
];
describe('production frontend load budgets', () => {
  it('counts inline CSS, classic bootstrap, static cycles and only the activities route closure', () => {
    const report = calculateFrontendBudget(fixture());
    expect(report.inlineCSSBytes).toBe(Buffer.byteLength('.initial{color:red}'));
    expect(report.css.gzip).toBe(gzipSync('.initial{color:red}', { level: 9 }).length + gzipSync('.base{padding:1px}', { level: 9 }).length);
    expect(report.initial.raw).toBe(fixture().slice(0, 5).reduce((sum, file) => sum + Buffer.byteLength(file.bytes), 0));
    expect(report.activities.extraChunks).toBe(1);
    expect(report.files.map(file => file.name)).not.toContain('assets/detail.js');
    expect(new Set(report.files.map(file => file.name)).size).toBe(report.files.length);
    expect(() => assertFrontendBudget(report)).not.toThrow();
  });
  it('fails on a missing dependency or unrelated editor leaking into the initial graph', () => {
    const missing = fixture().filter(file => file.name !== 'assets/shared.js');
    expect(() => calculateFrontendBudget(missing)).toThrow('missing static dependency');
    const leaked = fixture(); leaked[2]!.imports = ['assets/shared.js', 'assets/detail.js'];
    expect(() => calculateFrontendBudget(leaked)).toThrow('unrelated initial module activity-workspace.tsx');
  });
  it('enforces each measured limit, including route chunk count', () => {
    const report = calculateFrontendBudget(fixture());
    for (const [field, key] of [['entry', 'raw'], ['entry', 'gzip'], ['css', 'raw'], ['css', 'gzip'], ['initial', 'gzip'], ['activities', 'gzip'], ['activities', 'extraChunks']] as const) {
      const changed = structuredClone(report);
      (changed[field] as Record<string, unknown>)[key] = 1_000_000;
      expect(() => assertFrontendBudget(changed)).toThrow('Frontend budget exceeded:');
    }
  });
});
