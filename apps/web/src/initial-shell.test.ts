import { expect, it } from 'vitest';
import { runInNewContext } from 'node:vm';
import { compileInitialShell, initialShellHTML } from '../initial-shell';

it('builds a small inert shell and a shared pre-paint preference reader with no inline script', async () => {
  const compiled = await compileInitialShell();
  expect(Buffer.byteLength(compiled.css)).toBeLessThanOrEqual(4000);
  expect(initialShellHTML).not.toMatch(/<(?:a|button|input|select|textarea|script)\b/);
  expect(initialShellHTML).toContain('aria-hidden="true" inert');
  expect(initialShellHTML).toContain('<noscript>');
  expect(compiled.css).not.toContain('--app-');
  for (const mode of ['light', 'dark']) for (const preset of ['pink', 'gunju', 'blue', 'yellow']) for (const density of ['comfortable', 'default', 'compact']) {
    const dataset: Record<string, string> = {}, styles = new Map(), raw = JSON.stringify({ theme: 'system', preset, density, wallpapers: false });
    let meta = '';
    runInNewContext(compiled.script, { document: { documentElement: { dataset, style: { setProperty: (key: string, value: string) => styles.set(key, value) } }, querySelector: () => ({ setAttribute: (_key: string, value: string) => { meta = value; } }) }, localStorage: { getItem: () => raw }, matchMedia: () => ({ matches: mode === 'dark' }) });
    expect(dataset).toEqual({ theme: mode, preset, density });
    expect(meta).toBe(compiled.backgrounds[mode + ':' + preset]);
    expect([...styles.values()]).toContain(meta);
  }
});
