import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import type { Plugin } from 'vite';

export type BudgetFile = { name: string; bytes: string | Uint8Array; imports?: readonly string[]; css?: readonly string[]; modules?: readonly string[]; entry?: boolean };
export const frontendBudgetLimits = {
  indexRaw: 430_000, indexGzip: 125_000, cssRaw: 220_000, cssGzip: 35_000,
  initialGzip: 450_000, activitiesGzip: 450_000, activitiesExtraChunks: 2,
} as const;
const measure = (bytes: string | Uint8Array) => ({ raw: Buffer.byteLength(bytes), gzip: gzipSync(bytes, { level: 9 }).length });
const total = (rows: { raw: number; gzip: number }[]) => rows.reduce((sum, row) => ({ raw: sum.raw + row.raw, gzip: sum.gzip + row.gzip }), { raw: 0, gzip: 0 });

/** Account for HTML, classic bootstrap, inline CSS, static JS and route CSS. */
export function calculateFrontendBudget(files: readonly BudgetFile[]) {
  const catalog = new Map(files.map(file => [file.name, file]));
  const html = catalog.get('index.html');
  if (!html) throw Error('Frontend budget: missing index.html');
  const source = Buffer.from(html.bytes).toString('utf8'), starts: string[] = [];
  for (const tag of source.matchAll(/<(script|link)\b[^>]*>/gi)) {
    const attributes = Object.fromEntries([...tag[0].matchAll(/([\w-]+)=["']([^"']*)["']/g)].map(match => [match[1]!.toLowerCase(), match[2]!]));
    if (tag[1]!.toLowerCase() === 'link' && !['stylesheet', 'modulepreload', 'preload'].includes(attributes.rel ?? '')) continue;
    const path = attributes.src ?? attributes.href;
    if (!path) continue;
    const url = new URL(path, 'https://frontend.invalid/');
    if (url.origin === 'https://frontend.invalid' && /\.(?:js|css)$/.test(url.pathname)) starts.push(url.pathname.slice(1));
  }
  const closure = (roots: readonly string[]) => {
    const seen = new Set<string>();
    const visit = (name: string) => {
      if (seen.has(name)) return;
      const file = catalog.get(name);
      if (!file) throw Error('Frontend budget: missing static dependency ' + name);
      seen.add(name);
      for (const next of [...file.imports ?? [], ...file.css ?? []]) visit(next);
    };
    for (const root of roots) visit(root);
    return seen;
  };
  const initial = closure(starts);
  const index = files.find(file => file.entry && initial.has(file.name));
  if (!index) throw Error('Frontend budget: missing entry chunk');
  const activitiesRoot = files.find(file => file.modules?.some(id => id.replaceAll('\\', '/').endsWith('/src/kimi-activities.tsx')));
  if (!activitiesRoot) throw Error('Frontend budget: missing activities module');
  const activities = new Set([...initial, ...closure([activitiesRoot.name])]);
  const forbidden = ['activity-workspace.tsx', 'activity-settlement.tsx', 'legacy-local.tsx'];
  for (const name of initial) for (const id of catalog.get(name)!.modules ?? []) {
    if (forbidden.some(file => id.replaceAll('\\', '/').endsWith('/src/' + file))) throw Error('Frontend budget: unrelated initial module ' + id.split('/').at(-1));
  }
  const inlineCSS = [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(match => match[1]!).join('\n');
  const inline = inlineCSS ? measure(inlineCSS) : { raw: 0, gzip: 0 };
  const rows = [...new Set(['index.html', ...activities])].map(name => {
    const file = catalog.get(name)!;
    return { name, ...measure(file.bytes), sha256: createHash('sha256').update(file.bytes).digest('hex') };
  });
  const selected = (names: ReadonlySet<string>) => rows.filter(row => names.has(row.name));
  const css = total([inline, ...selected(initial).filter(row => row.name.endsWith('.css'))]);
  return {
    version: 1, limits: frontendBudgetLimits, entry: { name: index.name, ...measure(index.bytes) }, css,
    inlineCSSBytes: inline.raw, initial: total([rows[0]!, ...selected(initial)]),
    activities: { ...total([rows[0]!, ...selected(activities)]), extraChunks: [...activities].filter(name => !initial.has(name) && name.endsWith('.js')).length },
    files: rows,
  };
}
export type FrontendBudget = ReturnType<typeof calculateFrontendBudget>;
export function assertFrontendBudget(budget: FrontendBudget) {
  const measurements = { indexRaw: budget.entry.raw, indexGzip: budget.entry.gzip, cssRaw: budget.css.raw, cssGzip: budget.css.gzip, initialGzip: budget.initial.gzip, activitiesGzip: budget.activities.gzip, activitiesExtraChunks: budget.activities.extraChunks };
  const failures = Object.entries(measurements).filter(([name, size]) => size > frontendBudgetLimits[name as keyof typeof frontendBudgetLimits]);
  if (failures.length) throw Error('Frontend budget exceeded: ' + failures.map(([name, size]) => `${name}=${size} > ${frontendBudgetLimits[name as keyof typeof frontendBudgetLimits]}`).join(', '));
}
export function frontendBudget(): Plugin {
  return { name: 'frontend-load-budget', apply: 'build', generateBundle: { order: 'post', handler(_options, bundle) {
    const files: BudgetFile[] = Object.values(bundle).map(file => file.type === 'asset' ? { name: file.fileName, bytes: file.source } : {
      name: file.fileName, bytes: file.code, imports: file.imports, entry: file.isEntry,
      modules: Object.keys(file.modules), css: [...(file as typeof file & { viteMetadata?: { importedCss?: Set<string> } }).viteMetadata?.importedCss ?? []],
    });
    const report = calculateFrontendBudget(files);
    assertFrontendBudget(report);
    const source = JSON.stringify(report, null, 2) + '\n';
    this.emitFile({ type: 'asset', fileName: 'assets/frontend-budget-' + createHash('sha256').update(source).digest('hex').slice(0, 16) + '.json', source });
  } } };
}
