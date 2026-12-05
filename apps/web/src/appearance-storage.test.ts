import { expect, it } from 'vitest';
import { z } from 'zod';
import { parseAppearancePreferences, readAppearancePreferences } from './appearance-storage';
const original = z.object({ theme: z.enum(['system', 'light', 'dark']), wallpapers: z.boolean(), preset: z.enum(['gunju', 'pink', 'blue', 'yellow']).default('pink'), density: z.enum(['comfortable', 'default', 'compact']).default('comfortable') }).strict();

it('keeps the original strict preference schema for every valid choice and malformed boundary', () => {
  const cases: unknown[] = [null, [], {}, { theme: 'dark', wallpapers: true }, ...[null, false, 0, 'bad', ['dark'], { value: 'dark' }].flatMap(value => [
    { theme: value, wallpapers: true }, { theme: 'dark', wallpapers: value },
    { theme: 'dark', wallpapers: true, preset: value }, { theme: 'dark', wallpapers: true, density: value },
  ]), { theme: 'light', wallpapers: true, unknown: true }];
  for (const theme of ['system', 'light', 'dark']) for (const preset of ['gunju', 'pink', 'blue', 'yellow']) for (const density of ['comfortable', 'default', 'compact']) for (const wallpapers of [true, false]) cases.push({ theme, preset, density, wallpapers });
  for (const value of cases) {
    const expected = original.safeParse(value);
    if (expected.success) expect(parseAppearancePreferences(value)).toEqual(expected.data);
    else expect(() => parseAppearancePreferences(value)).toThrow();
  }
});
it('retains legacy preferences, malformed originals and storage failures without writing', () => {
  const store = (entries: Record<string, string>) => () => ({ getItem: (key: string) => entries[key] ?? null });
  expect(readAppearancePreferences(store({ 'jpm.theme': 'dark', 'jpm.wall': 'off' }))).toEqual({ error: false, value: { theme: 'dark', wallpapers: false, density: 'comfortable', preset: 'pink' } });
  const malformed = { 'qgroup:appearance:v1': '{', 'jpm.theme': 'dark' };
  expect(readAppearancePreferences(store(malformed)).error).toBe(true); expect(malformed['qgroup:appearance:v1']).toBe('{');
  expect(readAppearancePreferences(() => { throw Error('blocked'); })).toEqual({ error: true, value: { theme: 'system', wallpapers: true, density: 'comfortable', preset: 'pink' } });
});
