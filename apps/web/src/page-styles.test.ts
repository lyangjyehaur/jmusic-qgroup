import { describe, expect, it } from 'vitest';
import postcss from 'postcss';
import { readFileSync } from 'node:fs';
import { retainVendorStyles, splitVendorStyles } from '../vendor-styles';

const generator = new URL('../../../tools/rebuild/split-page-css.mjs', import.meta.url);
function signatures(source: string) {
  const rules: string[] = [];
  postcss.parse(source).walkRules(rule => {
    const parents: string[] = [];
    for (let parent = rule.parent; parent?.type === 'atrule'; parent = parent.parent) parents.unshift('@' + parent.name + ' ' + parent.params);
    rules.push(parents.join('/') + ':' + rule.toString());
  });
  return rules.sort();
}

describe('page CSS boundaries', () => {
  it('keeps every rule, media condition, pseudo state and animation exactly once', async () => {
    const { partitionStyles } = await import(generator.href);
    for (const path of ['style.css', 'kimi.css', 'kimi/scoped.css', 'kimi/adapter.css', 'forms.css']) {
      const source = readFileSync(new URL(path, import.meta.url), 'utf8');
      expect(signatures(Object.values(partitionStyles(source)).join('\n'))).toEqual(signatures(source));
    }
  });
  it('retains mixed selectors and shared controls while separating page anchors', async () => {
    const { partitionStyles } = await import(generator.href);
    const source = '.button{color:red}.music-page:hover{color:blue}.people-grid,.music-page{display:grid}@media(--app-mobile){.poll-row:focus-visible{outline:0}}@keyframes fade{to{opacity:1}}';
    const parts = partitionStyles(source);
    expect(parts.common).toContain('.button');
    expect(parts.common).toContain('.people-grid,.music-page');
    expect(parts.common).toContain('@keyframes fade');
    expect(parts.music).toContain('.music-page:hover');
    expect(parts.polls).toContain('@media(--app-mobile)');
    expect(parts.polls).toContain(':focus-visible');
    const optional = partitionStyles('.kimi :is(.account-field,.field){min-width:0}.kimi .music-page :is(.account-field,.field){color:red}.kimi .activity-row:not(.music-page){margin:0}');
    expect(optional.common).toContain('.kimi :is(.account-field,.field)');
    expect(optional.music).toContain('.music-page :is');
    expect(optional['activity-list']).toContain('.activity-row:not');
    expect(partitionStyles('.music-page .disclosure{margin:0}').music).toContain('.music-page .disclosure');
    const forms = partitionStyles('.kimi :is(.form-layout,.form-card){padding:0}.kimi :is(.form-card,.field){margin:0}.kimi:not(.form-card){color:red}.music-page :is(.form-card,.form-row){gap:0}');
    expect(forms.workspace).toContain(':is(.form-layout,.form-card)');
    expect(forms.common).toContain(':is(.form-card,.field)');
    expect(forms.common).toContain(':not(.form-card)');
    expect(forms.music).toContain('.music-page :is');
  });
  it('partitions vendor selectors without losing responsive or interaction states', () => {
    const source = '._shell_ab_1:hover,._page_ab_2:disabled{color:red}@media(max-width:10px){._page_ab_2:focus{outline:0}}body{margin:0}@keyframes fade{to{opacity:1}}';
    const parts = splitVendorStyles(source, new Set(['_shell_ab_1']), new Set(['_shell_ab_1', '_page_ab_2']));
    expect(parts.initial).toContain('_shell_ab_1:hover');
    expect(parts.initial).not.toContain('_page_ab_2');
    expect(parts.pages).toContain('_page_ab_2:disabled');
    expect(parts.pages).toContain('_page_ab_2:focus');
    expect(parts.pages).not.toContain('body');
    expect(parts.pages).not.toContain('@keyframes');
  });
  it('prunes only unused vendor classes and preserves reachable states and global rules', () => {
    const output = retainVendorStyles('._used_ab_1:hover,._unused_ab_2{color:red}@media(max-width:10px){._unused_ab_2{display:none}._used_ab_1:disabled{opacity:.5}}body{margin:0}@keyframes fade{to{opacity:1}}', new Set(['_used_ab_1']));
    expect(output).not.toContain('_unused');
    expect(output).toContain('_used_ab_1:hover');
    expect(output).toContain('_used_ab_1:disabled');
    expect(output).toContain('@media');
    expect(output).toContain('body');
    expect(output).toContain('to{opacity:1}');
  });
});
