import postcss, { type ChildNode, type Rule } from 'postcss';
import { build, transform } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { breakpointCSS } from './breakpoint-css';
import { frontendCSSTarget } from './css-compatibility';

const source = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const shapes = (count: number, className: string) => Array.from({ length: count }, () => `<span class="shape ${className}"></span>`).join('');
const languages = (hant: string, hans: string) => `<span class="language-hant">${hant}</span><span class="language-hans">${hans}</span>`;
export const initialShellHTML = `<div id="initial-shell"><div class="app-shell kimi-shell initial-legacy"><div class="sidebar" aria-hidden="true" inert>${shapes(6, '')}</div><div class="main-column"><div class="topbar" aria-hidden="true" inert>${shapes(2, '')}</div><div class="main"><div class="kimi page page-loading"><p class="page-loading-status" role="status">${languages('正在載入頁面…', '正在加载页面…')}</p><noscript><p>${languages('請啟用 JavaScript 後重新載入頁面。', '请启用 JavaScript 后重新加载页面。')}</p></noscript><div class="page-loading-shapes" aria-hidden="true" inert><span class="shape heading-shape"></span><span class="shape summary-shape"></span><span class="shape toolbar-shape"></span><div class="page-loading-items">${shapes(3, 'row-shape')}</div></div></div></div></div><div class="mobile-dock" aria-hidden="true" inert>${shapes(5, '')}</div></div><div class="initial-beta"><div class="topbar" aria-hidden="true" inert>${shapes(2, '')}</div><div class="main"><section class="kimi page beta-loading" aria-label="頁面載入中"><p class="page-loading-status" role="status">${languages('正在載入頁面…', '正在加载页面…')}</p><noscript><p>${languages('請啟用 JavaScript 後重新載入頁面。', '请启用 JavaScript 后重新加载页面。')}</p></noscript><div role="group" aria-label="頁面內容" aria-busy="true"><div class="page-loading-shapes" aria-hidden="true" inert><span class="shape heading-shape"></span><span class="shape toolbar-shape"></span><div class="page-loading-items">${shapes(3, 'row-shape')}</div></div></div></section></div></div></div>`;
function selectNode(node: ChildNode, rule: (node: Rule) => Rule | null): ChildNode | null {
  if (node.type === 'rule') return rule(node);
  if (node.type !== 'atrule' || !node.nodes) return null;
  const children = node.nodes.map(child => selectNode(child, rule)).filter((child): child is ChildNode => !!child);
  if (!children.length) return null;
  const selected = node.clone({ nodes: [] });
  selected.append(children);
  return selected;
}
export async function compileInitialShell() {
  const sources = ['src/style.css', 'src/kimi.css', 'src/kimi/prototype.css', 'src/kimi/adapter.css', 'src/kimi/theme.css', 'src/kimi/geometry.css', 'src/kimi/shell.css', 'src/kimi/density.css'].map(name => postcss.parse(source(name)));
  let pageWidth = '';
  sources[2]!.walkRules(rule => { if (rule.selector === '.page' && rule.parent?.type === 'root') rule.walkDecls('width', declaration => { pageWidth = declaration.value; }); });
  if (!pageWidth) throw Error('Missing initial page width');
  const output = postcss.parse(source('initial-shell.css').replace('__INITIAL_PAGE_WIDTH__', pageWidth));
  const needed = new Set<string>();
  const references = (value: string) => { for (const match of value.matchAll(/var\((--[\w-]+)/g)) needed.add(match[1]!); };
  output.walkDecls(declaration => references(declaration.value));
  let previous = -1;
  while (previous !== needed.size) { previous = needed.size; for (const ast of sources) ast.walkDecls(declaration => { if (needed.has(declaration.prop)) references(declaration.value); }); }
  const definitions = postcss.root();
  for (const ast of sources) for (const node of ast.nodes) {
    const selected = selectNode(node, rule => {
      const declarations = rule.nodes.filter(node => node.type === 'decl' && (needed.has(node.prop) || node.prop === 'color-scheme'));
      if (!declarations.length) return null;
      const selected = rule.clone({ nodes: [] });
      selected.append(declarations.map(declaration => declaration.clone()));
      return selected;
    });
    if (selected) definitions.append(selected);
  }
  output.prepend(...definitions.nodes);
  output.walkComments(comment => { comment.remove(); });
  output.walkRules(rule => { if (!rule.nodes.length) rule.remove(); });
  const backgrounds: Record<string, string> = {};
  const palettes: Record<string, Record<string, string>> = {};
  const theme = postcss.parse(source('src/kimi/theme.css'));
  for (const mode of ['light', 'dark']) for (const preset of ['pink', 'gunju', 'blue', 'yellow']) {
    const palette: Record<string, string> = {};
    theme.walkRules(rule => {
      const match = mode === 'light' ? rule.selector === ':root' || rule.selector === `:root[data-preset=${preset}]` : rule.selector === ':root[data-theme=dark]' || rule.selector === `:root[data-theme=dark][data-preset=${preset}]`;
      if (match) rule.walkDecls(declaration => { if (['bg', 'surface', 'ink', 'muted', 'line', 'sidebar'].some(name => declaration.prop === '--app-' + name)) palette[declaration.prop.replace('--app-', '--initial-')] = declaration.value; });
    });
    if (Object.keys(palette).length !== 6 || !Object.values(palette).every(color => /^#[a-f0-9]{6}$/.test(color))) throw Error('Missing initial theme palette');
    palettes[mode + ':' + preset] = palette;
    backgrounds[mode + ':' + preset] = palette['--initial-bg']!;
  }
  output.prepend(postcss.rule({ selector: ':root', nodes: Object.entries(palettes['light:pink']!).map(([prop, value]) => postcss.decl({ prop, value })) }));
  // Deduplicate only identical selector/media/property slots, preserving the last original rule.
  const slots = new Map<string, postcss.Declaration>();
  output.walkDecls(declaration => {
    if (declaration.parent?.type !== 'rule') return;
    const conditions: string[] = []; let node = declaration.parent.parent;
    while (node && node.type !== 'root') { if (node.type === 'atrule') conditions.unshift(node.name + ':' + node.params); node = node.parent; }
    const key = JSON.stringify([conditions, declaration.parent.selector, declaration.prop]);
    slots.get(key)?.remove(); slots.set(key, declaration);
  });
  // Private generated names keep the critical CSS small. Editable sources retain
  // their semantic tokens; these names are not consumed by the React stylesheet.
  const names = new Map([...needed].map((name, index) => [name, '--i' + index.toString(36)]));
  output.walkDecls(declaration => {
    declaration.prop = names.get(declaration.prop) ?? declaration.prop;
    declaration.value = declaration.value.replace(/--[\w-]+/g, name => names.get(name) ?? name);
  });
  const expanded = await postcss([breakpointCSS()]).process(output.toString(), { from: undefined });
  const css = (await transform(expanded.css, { loader: 'css', minify: true, target: frontendCSSTarget })).code.trim();
  const compactPalettes = Object.fromEntries(Object.entries(palettes).map(([key, palette]) => [key, Object.fromEntries(Object.entries(palette).map(([property, color]) => [names.get(property)!, color]))]));
  const script = (await build({ entryPoints: [fileURLToPath(new URL('src/initial-appearance.ts', import.meta.url))], tsconfig: fileURLToPath(new URL('../../tsconfig.rebuild.json', import.meta.url)), bundle: true, write: false, format: 'iife', target: 'es2022', minify: true, define: { __INITIAL_THEME_PALETTES__: JSON.stringify(compactPalettes), __INITIAL_THEME_BG_PROPERTY__: JSON.stringify(names.get('--initial-bg')) } })).outputFiles[0]!.text;
  return { css, script, backgrounds };
}
export function initialShell(): Plugin {
  let compiled: Awaited<ReturnType<typeof compileInitialShell>>, path = '/__initial-appearance.js', production = false;
  return {
    name: 'initial-shell',
    configResolved(config) { production = config.command === 'build'; },
    async buildStart() {
      compiled = await compileInitialShell();
      if (production) {
        path = '/assets/initial-appearance-' + createHash('sha256').update(compiled.script).digest('hex').slice(0, 16) + '.js';
        this.emitFile({ type: 'asset', fileName: path.slice(1), source: compiled.script });
      }
    },
    transformIndexHtml: { order: 'post', handler(html) {
      const bootstrap = `<style data-initial-shell>${compiled.css}</style><script data-initial-appearance src="${path}"></script>`;
      // Queue the small appearance bootstrap before the modulepreload graph.
      // Its parser-blocking request should not wait behind unrelated chunks.
      const module = html.indexOf('<script type="module"');
      const offset = module < 0 ? html.indexOf('</head>') : module;
      return (html.slice(0, offset) + bootstrap + html.slice(offset)).replace('<div id="root"></div>', `<div id="root">${initialShellHTML}</div>`);
    } },
    configureServer(server) {
      server.middlewares.use((request, response, next) => { if (request.url !== '/__initial-appearance.js') return next(); response.setHeader('Content-Type', 'text/javascript'); response.end(compiled.script); });
    },
  };
}
