import { describe, expect, it } from 'vitest';
import postcss from 'postcss';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { breakpointCSS, frontendBreakpoints } from '../breakpoint-css';

const root = fileURLToPath(new URL('.', import.meta.url));
const styles = readdirSync(root, { recursive: true }).map(String).filter(name => name.endsWith('.css') && !/scoped|button-links/.test(name));

describe('frontend geometry and generated stylesheet ownership', () => {
  it('resolves named breakpoints and rejects a typo before publishing invalid CSS', async () => {
    for (const [name, expected] of Object.entries(frontendBreakpoints)) {
      const result = await postcss([breakpointCSS()]).process('@media (--app-' + name + ') {.row {color:red}}', { from: undefined });
      expect(result.css).toContain('@media ' + expected);
    }
    await expect(postcss([breakpointCSS()]).process('@media (--app-unknown) {}', { from: undefined })).rejects.toThrow('Unknown frontend breakpoint');
  });
  it('owns all spacing references and keeps width queries in the shared boundary map', () => {
    const declared = new Set<string>(), referenced = new Set<string>(), violations: string[] = [];
    for (const name of styles) {
      const ast = postcss.parse(readFileSync(root + name, 'utf8'));
      ast.walkDecls(d => {
        if (/^--(?:app|beta)-/.test(d.prop)) declared.add(d.prop);
        for (const match of d.value.matchAll(/var\((--(?:app|beta)-[\w-]+)/g)) referenced.add(match[1]!);
        if (name !== 'kimi/geometry.css' && /^(?:font-size|z-index)$/.test(d.prop) && /\d/.test(d.value) && !d.value.includes('var(')) violations.push(name + ':' + d.prop + ':' + d.value);
        if (name !== 'kimi/geometry.css' && d.prop === 'border-radius' && /\d+(?:\.\d+)?rem/.test(d.value)) violations.push(name + ':corner:' + d.value);
        if (name !== 'kimi/geometry.css' && /^(?:padding|margin|gap|row-gap|column-gap)(?:-|$)/.test(d.prop) && /\d+(?:px|rem)\b/.test(d.value)) violations.push(name + ':' + d.prop + ':' + d.value);
      });
      ast.walkAtRules('media', r => { if (/(?:min|max)-width/.test(r.params)) violations.push(name + ':' + r.params); });
    }
    expect(violations).toEqual([]);
    const music = readFileSync(root + 'beta-my-music.tsx', 'utf8');
    for (const name of referenced) {
      if (declared.has(name)) continue;
      expect(music).toContain("style.setProperty('" + name + "'");
      expect(music).toContain("style.removeProperty('" + name + "'");
      declared.add(name);
    }
    expect([...referenced].filter(name => !declared.has(name))).toEqual([]);
  });
  it('regenerates the scoped source deterministically while retaining media, states and keyframes', async () => {
    const url = new URL('../../../tools/rebuild/scope-kimi-css.mjs', import.meta.url);
    const { generateScopedCSS } = await import(url.href);
    const source = readFileSync(root + 'kimi/prototype.css', 'utf8');
    expect(generateScopedCSS(source)).toBe(readFileSync(root + 'kimi/scoped.css', 'utf8'));
    expect(generateScopedCSS(source)).toBe(generateScopedCSS(source));
    const input = '@media (--app-mobile){.field:hover{padding:var(--app-space-2)}} @keyframes fade{from{opacity:0}to{opacity:1}}';
    const output = generateScopedCSS(input), ast = postcss.parse(output);
    expect(output).toContain('@media (--app-mobile)');
    const animation: string[] = [];
    ast.walkAtRules('keyframes', r => r.walkRules(rule => { animation.push(rule.selector); }));
    expect(animation).toEqual(['from', 'to']);
    expect(output).toContain(':where(.kimi) .field:hover');
  });
});
