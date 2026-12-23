import { afterEach, expect, test, vi } from 'vitest';
import { preferredBetaEntry, redirectPreferredUi, rememberUiVersion, uiVersionSwitch, UI_VERSION_KEY } from './ui-version-preference';

afterEach(() => vi.unstubAllGlobals());

test('browse entries keep the group and supported filters', () => {
  const group = '/g/g_' + 'a'.repeat(32);
  expect(preferredBetaEntry('/', '', '')).toBe('/beta/activities');
  expect(preferredBetaEntry(group, '', '')).toBe(group + '/beta/activities');
  expect(preferredBetaEntry(group + '/activities', '?q=%E6%AD%8C&status=ended&period=history&page=1', ''))
    .toBe(group + '/beta/activities?q=%E6%AD%8C&status=ended&tab=past');
  expect(preferredBetaEntry('/activities/', '?period=upcoming&status=open', '')).toBe('/beta/activities?status=open');
});

test.each([
  ['/activities/new', '', ''], ['/activities/a/edit', '', ''], ['/activities/a', '', ''],
  ['/activities/a/access/token', '', ''], ['/login', '?returnTo=%2Factivities', ''],
  ['/auth/confirm', '?code=secret', ''], ['/anime/a', '', ''], ['/beta/activities', '', ''],
  ['/activities', '?task=rooms', ''], ['/activities', '?copyFrom=a', ''],
  ['/activities', '?token=secret', ''], ['/activities', '?page=2', ''],
  ['/activities', '?q=a&q=b', ''], ['/activities', '?period=invalid', ''],
  ['/activities', '?status=ended', ''], ['/activities', '?period=history&status=open', ''],
  ['/activities', '?status=draft', ''], ['/activities', '?q=' + 'a'.repeat(101), ''],
  ['/activities', '', '#event/a'], ['/g/unknown/activities', '', ''],
  ['//external.invalid/activities', '', ''], ['/activities', '?returnTo=https://external.invalid', ''],
])('keeps the original entry %s %s %s', (path, search, hash) => {
  expect(preferredBetaEntry(path, search, hash)).toBeNull();
});

test('only explicit primary/middle switches persist; returning to legacy clears', () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {setItem:(key:string,value:string)=>values.set(key,value),removeItem:(key:string)=>values.delete(key)});
  const beta = uiVersionSwitch('beta');
  beta({button:2,defaultPrevented:false}); beta({button:0,defaultPrevented:true});
  expect(values.size).toBe(0);
  beta({button:1,defaultPrevented:false});
  expect(values.get(UI_VERSION_KEY)).toBe('beta');
  uiVersionSwitch('legacy')({button:0,defaultPrevented:false});
  expect(values.size).toBe(0);
});

test('fresh-entry redirect replaces history only for a valid preference', () => {
  const replace = vi.fn();
  let value: string | null = null;
  vi.stubGlobal('localStorage', {getItem:()=>value});
  vi.stubGlobal('location', {pathname:'/',search:'',hash:'',replace});
  expect(redirectPreferredUi()).toBe(false);
  value = 'invalid'; expect(redirectPreferredUi()).toBe(false);
  value = 'beta'; expect(redirectPreferredUi()).toBe(true);
  expect(replace).toHaveBeenCalledExactlyOnceWith('/beta/activities');
});

test('restricted storage never blocks entry or explicit navigation', () => {
  vi.stubGlobal('localStorage', {getItem:()=>{throw Error('denied');},setItem:()=>{throw Error('denied');},removeItem:()=>{throw Error('denied');}});
  expect(redirectPreferredUi()).toBe(false);
  expect(()=>rememberUiVersion('beta')).not.toThrow();
  expect(()=>rememberUiVersion('legacy')).not.toThrow();
});
