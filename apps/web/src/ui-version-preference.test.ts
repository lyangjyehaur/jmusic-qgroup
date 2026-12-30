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
  ['/activities/new', '', ''], ['/activities/a/edit', '', ''],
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

test('only explicit primary/middle switches persist; returning to legacy is remembered', () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {setItem:(key:string,value:string)=>values.set(key,value),removeItem:(key:string)=>values.delete(key)});
  const beta = uiVersionSwitch('beta');
  beta({button:2,defaultPrevented:false}); beta({button:0,defaultPrevented:true});
  expect(values.size).toBe(0);
  beta({button:1,defaultPrevented:false});
  expect(values.get(UI_VERSION_KEY)).toBe('beta');
  uiVersionSwitch('legacy')({button:0,defaultPrevented:false});
  expect(values.get(UI_VERSION_KEY)).toBe('legacy');
});

test('fresh-entry redirect defaults to Beta unless legacy was selected', () => {
  const replace = vi.fn();
  let value: string | null = null;
  vi.stubGlobal('localStorage', {getItem:()=>value});
  vi.stubGlobal('location', {pathname:'/',search:'',hash:'',replace});
  for (const choice of [null,'invalid','beta']) {
    value = choice;
    expect(redirectPreferredUi()).toBe(true);
    expect(replace).toHaveBeenLastCalledWith('/beta/activities');
  }
  value = 'legacy';
  expect(redirectPreferredUi()).toBe(false);
  expect(replace).toHaveBeenCalledTimes(3);
});

test('restricted storage never blocks entry or explicit navigation', () => {
  vi.stubGlobal('localStorage', {getItem:()=>{throw Error('denied');},setItem:()=>{throw Error('denied');},removeItem:()=>{throw Error('denied');}});
  vi.stubGlobal('location', {pathname:'/',search:'',hash:'',replace:vi.fn()});
  expect(redirectPreferredUi()).toBe(true);
  expect(()=>rememberUiVersion('beta')).not.toThrow();
  expect(()=>rememberUiVersion('legacy')).not.toThrow();
});

test('ordinary activity and share links retain the resource and reviewed reading state',()=>{
  const group='/g/g_'+'b'.repeat(32);
  for(const prefix of ['',group]){
    expect(preferredBetaEntry(prefix+'/activities/listen','','')).toBe(prefix+'/beta/activities/listen');
    expect(preferredBetaEntry(prefix+'/activities/listen','?view=rooms','')).toBe(prefix+'/beta/activities/listen?view=rooms');
    expect(preferredBetaEntry(prefix+'/activities/listen','?view=songs','#participants')).toBe(prefix+'/beta/activities/listen#participants');
    expect(preferredBetaEntry(prefix+'/activities/listen/share','?kind=conditions','')).toBe(prefix+'/beta/activities/listen/share?kind=conditions');
  }
  expect(preferredBetaEntry('/activities/'+encodeURIComponent('音樂甲'),'','')).toBe('/beta/activities/'+encodeURIComponent('音樂甲'));
});

test.each([
  ['/activities/listen','?task=finance',''],['/activities/listen','?person=alice',''],
  ['/activities/listen','?view=manage',''],['/activities/listen','?view=rooms&view=songs',''],
  ['/activities/listen','?returnTo=%2Fme',''],['/activities/listen','','#unknown'],
  ['/activities/listen/share','?kind=conditions&token=secret',''],['/activities/listen/share','?kind=unknown',''],
  ['/activities/listen/share','?kind=activity&kind=conditions',''],['/activities/listen/share','','#participants'],
  ['/activities/new/share','',''],['/activities/drafts','',''],['/activities/%6cisten','',''],
  ['/activities/a%2Fb','',''],['/activities/%zz','',''],['/activities/.','',''],
])('keeps unreviewed detail and share links %s %s %s',(path,search,hash)=>{
  expect(preferredBetaEntry(path,search,hash)).toBeNull();
});

test.each([
  ['detail',''], ['join','?view=join'],
  ['party','?preset=party&view=roster&mode=signup'], ['tentative','?preset=tentative&view=roster&mode=signup'],
  ['withdraw','?preset=withdraw&view=roster'], ['conditions','?view=roster&mode=conditions'],
  ['finance','?view=finance'], ['settlement','?view=settlement'],
  ['attendance','?view=roster&mode=attendance'], ['onsite','?preset=onsite&view=roster&mode=attendance'],
  ['report','?preset=report&view=finance#finance-operation'],
])('frozen bot action %s keeps its native meaning and explicit group', (action, suffix) => {
  for (const prefix of ['', '/g/g_' + 'c'.repeat(32)]) {
    for (const root of ['/', '/index.html']) expect(preferredBetaEntry(prefix + root, '?event=listen&action=' + action, '')).toBe(prefix + '/beta/activities/listen' + suffix);
    expect(preferredBetaEntry(prefix + '/activities/listen', '?action=' + action, '')).toBe(prefix + '/beta/activities/listen' + suffix);
  }
  expect(preferredBetaEntry('/', '?event=listen', '')).toBe('/beta/activities/listen');
});

test('canonical notification targets preserve the person, history version and ledger record', () => {
  const group = '/g/g_' + 'd'.repeat(32);
  expect(preferredBetaEntry(group + '/activities/listen/conditions', '?person=second&page=2', '')).toBe(group + '/beta/activities/listen?person=second&page=2&view=roster&mode=conditions');
  expect(preferredBetaEntry('/activities/listen/settlement', '?version=2', '')).toBe('/beta/activities/listen?version=2&view=settlement');
  expect(preferredBetaEntry('/activities/listen/finance', '', '#finance-entry-record')).toBe('/beta/activities/listen?view=finance#finance-entry-record');
});

test.each([
  ['/', '?event=listen&invite=' + 'a'.repeat(32), ''],
  ['/', '?event=listen&claim=' + 'a'.repeat(32), ''],
  ['/', '?event=listen&qq=return', ''], ['/', '?event=listen&action=join&action=finance', ''],
  ['/', '?event=listen&event=other', ''], ['/', '?event=listen&action=join&unknown=kept', ''],
  ['/', '?event=listen&action=join', '#unknown'], ['/', '?event=listen&action=management', ''],
  ['/', '?event=listen&action=copy&token=a', ''], ['/', '?event=listen&action=claim&claim=bad', ''],
  ['/', '?event=a%2Fb&action=join', ''], ['/', '?event=new&action=join', ''], ['/', '?event=participation&action=join', ''],
  ['/activities/listen', '?action=join&token=original', ''],
  ['/activities/listen/conditions', '?decision=accepted', ''],
  ['/activities/listen/conditions', '?person=p&person=q', ''],
  ['/activities/listen/conditions', '?page=0', ''],
  ['/activities/listen/settlement', '?version=01', ''],
  ['/activities/listen/settlement', '?version=9007199254740992', ''],
  ['/activities/listen/settlement/edit', '', ''],
  ['/activities/listen/signup', '?preset=unknown', ''],
  ['/activities/listen/finance', '?command=accept', ''],
  ['/activities/listen/finance', '', '#unknown'],
])('keeps credentials, unfinished commands and unreviewed bot targets %s %s %s', (path, search, hash) => {
  expect(preferredBetaEntry(path, search, hash)).toBeNull();
});

test('join works with restricted storage and never changes the default version or canonical forms', () => {
  const replace = vi.fn(), getItem = vi.fn(()=>{throw Error('denied');});
  vi.stubGlobal('localStorage', {getItem});
  vi.stubGlobal('location', {pathname:'/',search:'?event=listen&action=join',hash:'',replace});
  expect(redirectPreferredUi()).toBe(true);
  expect(replace).toHaveBeenCalledExactlyOnceWith('/beta/activities/listen?view=join');
  expect(getItem).not.toHaveBeenCalled();
  expect(preferredBetaEntry('/activities/listen/signup','','')).toBe('/beta/activities/listen?view=roster&mode=signup');
  expect(preferredBetaEntry('/beta/activities/listen','?view=join','')).toBeNull();
});

test.each([
  ['manage','activities/listen/edit'],['copy','activities/new?copyFrom=listen'],
  ['invite','activities/listen/invitations'],['claim','activities/listen/claims'],['todos','inbox?tab=todo&event=listen'],
])('task %s preserves explicit group and event', (action,target)=>{
  for(const group of ['', '/g/g_'+'2'.repeat(32)])
    expect(preferredBetaEntry(group+'/', '?event=listen&action='+action, '')).toBe(group+'/beta/'+target);
});
