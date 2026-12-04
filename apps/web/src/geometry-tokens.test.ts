import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';

const root = fileURLToPath(new URL('.', import.meta.url));
const geometry = postcss.parse(readFileSync(root + 'kimi/geometry.css', 'utf8'));
const defaults = new Map<string, string>();
geometry.walkRules(rule => { if (rule.selector === ':root' && rule.parent?.type === 'root') rule.walkDecls(d => { defaults.set(d.prop, d.value); }); });

describe('shared geometry ownership', () => {
  it('uses a 4px spacing scale, three curves and density independent text and controls', () => {
    for (let i = 1; i <= 8; i++) expect(defaults.get('--app-space-' + i)).toBe(i * 4 + 'px');
    expect([...defaults.keys()].filter(name => name.startsWith('--app-radius-'))).toEqual(['--app-radius-control', '--app-radius-panel', '--app-radius-dialog']);
    expect(defaults.get('--app-control-height')).toBe('44px');
    expect(defaults.get('--app-control-height-sm')).toBe('36px');
    expect(defaults.get('--app-control-height-lg')).toBe('52px');
    const violations: string[] = [];
    geometry.walkRules(rule => { if (rule.selector.includes('data-density')) rule.walkDecls(d => {
      if (/font|leading|control-height|radius|layer|focus/.test(d.prop)) violations.push(d.prop);
    }); });
    expect(violations).toEqual([]);
    const declared = new Set<string>(), references = new Set<string>();
    geometry.walkDecls(d => { if (d.prop.startsWith('--app-')) declared.add(d.prop); for (const match of d.value.matchAll(/var\((--app-[\w-]+)/g)) references.add(match[1]!); });
    expect([...references].filter(name => !declared.has(name))).toEqual([]);
  });
  it('high frequency rows and form grids consume inherited spacing instead of literal density overrides', () => {
    const violations: string[] = [];
    for (const name of ['kimi.css', 'style.css', 'kimi/adapter.css', 'kimi/activities.css', 'kimi/density.css', 'forms.css', 'personal-songs.css', 'music-editor.css', 'anime.css']) {
      postcss.parse(readFileSync(root + name, 'utf8')).walkRules(rule => {
        if (!/\.(?:activity-row|term-row|participant-row|form-grid|form-layout|form-fields(?:-paired)?|form-row|music-name-grid|anime-form-grid)$/.test(rule.selector) && rule.selector !== '.personal-song-list > li') return;
        rule.walkDecls(d => { if (['padding', 'padding-block', 'gap', 'min-height'].includes(d.prop) && d.value !== '0' && !d.value.includes('var(--app-')) violations.push(name + ':' + rule.selector + ':' + d.prop); });
      });
    }
    expect(violations).toEqual([]);
  });
  it('keeps navigation, confirmations, select popups and toasts in the existing stacking order', () => {
    const ordered = ['content', 'local-sticky', 'sticky', 'topbar', 'sidebar', 'backtop', 'dock', 'dialog-feedback', 'feedback', 'skip', 'popover', 'confirm-backdrop', 'confirm', 'select', 'toast'].map(name => Number(defaults.get('--app-layer-' + name)));
    expect(ordered.every(Number.isInteger)).toBe(true);
    expect(ordered.every((value, index) => index === 0 || value > ordered[index - 1]!)).toBe(true);
    expect(defaults.get('--app-layer-confirm')).toBe('120');
    expect(defaults.get('--app-layer-select')).toBe('130');
    expect(defaults.get('--app-layer-toast')).toBe('200');
  });
});
