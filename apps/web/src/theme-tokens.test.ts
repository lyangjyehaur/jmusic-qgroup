import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';

const root = fileURLToPath(new URL('.', import.meta.url));
function styles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? styles(join(folder, entry.name)) : entry.name.endsWith('.css') ? [join(folder, entry.name)] : []);
}
const geometry = new Set(['--app-page-title-size', '--app-section-title-size', '--app-page-header-gap', '--app-page-header-after']);
const sharedGeometry = /^--app-(?:space-\d+|optical-[1-3]|status-notice-height|link-row-height|feature-row-min-height|radius-(?:control|panel|dialog)|control-height(?:-sm|-lg)?|font-(?:body(?:-lg)?|meta|compact|subsection|data(?:-lg)?|display)|leading-(?:body|heading)|focus-(?:width|offset)|page-(?:title-size|header-gap|header-after)|section-(?:title-size|gap)|row-(?:padding|gap|min-height)|activity-row-padding|panel-(?:padding|inline-padding)|form-gap|layer-[a-z-]+)$/;
describe('runtime theme ownership', () => {
  it('palette declarations have one owner, with only local heading geometry and forced-color focus exceptions', () => {
    const violations: string[] = [];
    for (const file of styles(root)) postcss.parse(readFileSync(file, 'utf8')).walkDecls(declaration => {
      if (!declaration.prop.startsWith('--app-') || file === join(root, 'kimi/theme.css')) return;
      if (file === join(root, 'kimi/geometry.css') && sharedGeometry.test(declaration.prop)) return;
      if (file === join(root, 'page-header.css') && geometry.has(declaration.prop)) return;
      if (file === join(root, 'kimi/accessibility.css') && declaration.prop === '--app-focus-ring' && declaration.parent?.parent?.type === 'atrule' && declaration.parent.parent.params === '(forced-colors: active)') return;
      violations.push(file.slice(root.length) + ':' + declaration.prop);
    });
    expect(violations).toEqual([]);
  });
  it('theme references and prototype aliases resolve without retained palette declarations', () => {
    const theme = postcss.parse(readFileSync(join(root, 'kimi/theme.css'), 'utf8'));
    const declared = new Set<string>(), references = new Set<string>();
    theme.walkDecls(declaration => {
      if (declaration.prop.startsWith('--app-')) declared.add(declaration.prop);
      for (const match of declaration.value.matchAll(/var\((--app-[\w-]+)/g)) references.add(match[1]!);
    });
    postcss.parse(readFileSync(join(root, 'kimi/geometry.css'), 'utf8')).walkDecls(declaration => { if (sharedGeometry.test(declaration.prop)) declared.add(declaration.prop); });
    expect([...references].filter(token => !declared.has(token))).toEqual([]);
    for (const token of ['--app-accent', '--app-button', '--app-nav-ink', '--app-error', '--app-success', '--app-chart-1', '--app-chart-5']) expect(declared.has(token)).toBe(true);
    for (const file of ['style.css', 'kimi.css', 'kimi/adapter.css']) {
      const declarations: string[] = [];
      postcss.parse(readFileSync(join(root, file), 'utf8')).walkDecls(declaration => { if (declaration.prop.startsWith('--app-')) declarations.push(declaration.prop); });
      expect(declarations, file).toEqual([]);
    }
  });
});
