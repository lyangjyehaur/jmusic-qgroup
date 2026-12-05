import { expect, it } from 'vitest';
import { transform, browserslistToTargets } from 'lightningcss';
import { assertCompatibleMedia, frontendCSSTarget } from '../css-compatibility';

it('preserves phone and tablet breakpoints when minifying for embedded iPhone browsers', () => {
  const input = '@media(max-width:768px){.sidebar{display:none}}@media(min-width:769px) and (max-width:1100px){.main{padding:12px}}';
  const defaultCSS = transform({ filename: 'default.css', code: Buffer.from(input), minify: true }).code.toString();
  expect(() => assertCompatibleMedia(defaultCSS, 'default.css')).toThrow('Responsive CSS');
  const css = transform({ filename: 'compatible.css', code: Buffer.from(input), minify: true, targets: browserslistToTargets(frontendCSSTarget.map(target => target.replace(/([a-z]+)([\d.]+)/, '$1 $2'))) }).code.toString();
  expect(css).toContain('(max-width:768px)');
  expect(css).toContain('(min-width:769px)');
  expect(css).toContain('(max-width:1100px)');
  expect(() => assertCompatibleMedia(css, 'compatible.css')).not.toThrow();
  expect(() => assertCompatibleMedia('@media (--app-mobile){.sidebar{display:none}}', 'unexpanded.css')).toThrow('Responsive CSS');
});
