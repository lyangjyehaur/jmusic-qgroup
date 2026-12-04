import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PageHeader } from './page-header';
import { PageIntro } from './shared';
import { EmbeddedPageContext, DialogPageContext } from './page-context';
import { ActivityActionContext } from './activity-action-context';
const slots = { title: '頁面', description: '操作限制', back: h('a', { href: '/return?q=1#task' }, '返回'), actions: h('button', {}, '保存'), meta: h('span', {}, '待確認') };
describe('page heading semantics', () => {
  it('full pages expose one h1 and preserve real return, action, description and status slots', () => {
    const html = renderToStaticMarkup(h(PageHeader, slots));
    expect(html).toMatch(/<h1[^>]*>頁面<\/h1>/); expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain('/return?q=1#task'); for (const text of ['返回', '保存', '操作限制', '待確認']) expect(html).toContain(text);
  });
  it('embedded pages use h2 and keep their operation slots', () => {
    const html = renderToStaticMarkup(h(EmbeddedPageContext.Provider, { value: true }, h(PageHeader, slots)));
    expect(html).toMatch(/<h2[^>]*>頁面<\/h2>/); expect(html).not.toContain('<h1'); expect(html).toContain('保存');
  });
  for (const [name, context] of [['dialog', DialogPageContext], ['operation', ActivityActionContext]] as const) {
    it(`${name} bodies omit a duplicate title while retaining instructions and controls`, () => {
      const html = renderToStaticMarkup(h(context.Provider, { value: true }, h(PageHeader, slots)));
      expect(html).not.toContain('<h1'); expect(html).not.toContain('<h2');
      for (const text of ['返回', '保存', '操作限制', '待確認']) expect(html).toContain(text);
    });
    it(`${name} title-only content creates no empty header`, () => {
      expect(renderToStaticMarkup(h(context.Provider, { value: true }, h(PageHeader, { title: '已由彈窗提供' })))).toBe('');
    });
  }
  it('PageIntro compatibility uses the same renderer and preserves children as guidance', () => {
    const html = renderToStaticMarkup(h(PageIntro, { ...slots, description: undefined }, '操作限制'));
    expect(html).toBe(renderToStaticMarkup(h(PageHeader, slots)));
  });
});
