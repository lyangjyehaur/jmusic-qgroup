import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { EmptyNotice, ErrorNotice, InfoNotice, LoadingNotice, WarningNotice } from './notices';

describe('notice announcements', () => {
  it('keeps persistent guidance, empty results and risks out of live announcements', () => {
    for (const component of [InfoNotice, EmptyNotice, WarningNotice]) {
      const html = renderToStaticMarkup(createElement(component, null, '提示'));
      expect(html).not.toMatch(/role=|aria-live=|aria-atomic=/);
      expect(html).toContain('提示');
    }
  });
  it('announces loading and newly blocked work politely, with urgency reserved for errors', () => {
    for (const node of [createElement(LoadingNotice, null, '正在讀取…'), createElement(WarningNotice, { announce: true, children: '原稿已過期' }), createElement(InfoNotice, { announce: true, children: '已保存' })]) {
      const html = renderToStaticMarkup(node);
      expect(html).toContain('role="status" aria-live="polite" aria-atomic="true"');
      expect(html).not.toContain('aria-busy');
    }
    expect(renderToStaticMarkup(createElement(ErrorNotice, null, '無法讀取'))).toContain('role="alert" aria-live="assertive" aria-atomic="true"');
  });
  it('keeps recovery actions outside the atomic message and hides semantic icons from assistive technology', () => {
    const html = renderToStaticMarkup(createElement(ErrorNotice, { actions: createElement('button', { type: 'button' }, '重試'), children: '無法讀取' }));
    expect(html).toContain('aria-hidden="true" focusable="false"');
    expect(html).toContain('>無法讀取</div><div class="notice-actions"><button');
    expect(renderToStaticMarkup(createElement(EmptyNotice, null, '目前沒有資料'))).not.toContain('<svg');
  });
  it('requires explicit notice kinds and keeps error message regions free of nested alerts and recovery controls', () => {
    const root = fileURLToPath(new URL('.', import.meta.url)), violations: string[] = [];
    for (const file of readdirSync(root).filter(name => name.endsWith('.tsx') && name !== 'notices.tsx')) {
      const source = ts.createSourceFile(file, readFileSync(root + file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (node: ts.Node) => {
        if (ts.isJsxElement(node)) {
          const name = node.openingElement.tagName.getText(source);
          if (name === 'Notice') violations.push(file + ':generic notice');
          if (name === 'ErrorNotice') for (const child of node.children) {
            const check = (nested: ts.Node) => {
              if (ts.isJsxElement(nested) && nested.openingElement.tagName.getText(source) === 'Button') violations.push(file + ':button inside alert');
              if (ts.isJsxAttribute(nested) && nested.name.getText(source) === 'role' && nested.initializer?.getText(source) === '"alert"') violations.push(file + ':nested alert');
              ts.forEachChild(nested, check);
            };
            check(child);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expect(violations).toEqual([]);
  });
});
