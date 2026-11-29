import { describe, expect, it } from 'vitest';
import { animeRelayFetcher } from './anime-relay';
const key = 'a'.repeat(64), environment = { REBUILD_ANIME_RELAY_ORIGIN: 'http://192.168.192.136:8793', REBUILD_ANIME_RELAY_KEY: key };
describe('private public-metadata relay', () => {
  it('keeps the default fetch and unrelated runtime untouched', () => { expect(animeRelayFetcher({})).toBe(fetch); });
  it('forwards public source identity, method, body and abort while keeping the key out of the URL', async () => {
    const calls: unknown[][] = [], fake = (async (...args: unknown[]) => { calls.push(args); return new Response('{}'); }) as typeof fetch;
    const signal = new AbortController().signal;
    await animeRelayFetcher(environment, fake)('https://api.bgm.tv/v0/search/subjects?limit=15', { method: 'POST', body: '{"keyword":"ぼっち"}', signal, headers: { accept: 'application/json' } });
    expect(calls[0]![0]).toBe(environment.REBUILD_ANIME_RELAY_ORIGIN + '/bangumi/v0/search/subjects?limit=15');
    const options = calls[0]![1] as RequestInit;
    expect(options).toMatchObject({ method: 'POST', body: '{"keyword":"ぼっち"}', signal, redirect: 'error' });
    expect(new Headers(options.headers).get('x-qgroup-metadata-key')).toBe(key);
    expect(fetch).not.toBe(fake);
  });
  it('refuses unrelated hosts, port overrides and account credentials before making requests', () => {
    let called = false; const fake = (async () => { called = true; return new Response('{}'); }) as typeof fetch;
    const relay = animeRelayFetcher(environment, fake);
    for (const url of ['https://api.bot.qq.com/app/getAppAccessToken', 'https://api.bgm.tv.evil.test/', 'https://api.bgm.tv:8443/v0/subjects/1', 'http://api.bgm.tv/v0/subjects/1']) expect(() => relay(url)).toThrow();
    for (const header of ['cookie', 'authorization']) expect(() => relay('https://api.bgm.tv/v0/subjects/1', { headers: { [header]: 'private' } })).toThrow(/account credentials/);
    expect(called).toBe(false);
  });
  it('only relays Bangumi cover paths and passes rate-limit responses through', async () => {
    const calls: string[] = []; const fake = (async (input) => { calls.push(String(input)); return new Response('{}', { status: 429, headers: { 'retry-after': '60' } }); }) as typeof fetch;
    const relay = animeRelayFetcher(environment, fake);
    const response = await relay('https://lain.bgm.tv/r/400/pic/cover/l/aa/bb/1_test.jpg');
    expect(calls).toEqual([environment.REBUILD_ANIME_RELAY_ORIGIN + '/poster/r/400/pic/cover/l/aa/bb/1_test.jpg']); expect(response.status).toBe(429);expect(response.headers.get('retry-after')).toBe('60');
    for (const source of ['https://lain.bgm.tv/private', 'https://lain.bgm.tv/pic/cover/a.jpg?source=evil']) expect(() => relay(source)).toThrow();
  });
  it('rejects partial configuration, public plaintext origins and credentials in the origin', () => {
    for (const value of [{ REBUILD_ANIME_RELAY_KEY: key }, { REBUILD_ANIME_RELAY_ORIGIN: 'http://example.test', REBUILD_ANIME_RELAY_KEY: key }, { ...environment, REBUILD_ANIME_RELAY_ORIGIN: 'https://user:secret@example.test' }, { ...environment, REBUILD_ANIME_RELAY_KEY: 'invalid' }]) expect(() => animeRelayFetcher(value)).toThrow();
  });
});
