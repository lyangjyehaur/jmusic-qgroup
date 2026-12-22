import { createHash, randomUUID } from 'node:crypto';
import { LiveRoomId, LiveSnapshot } from '@qgroup/contracts';
import type { Snapshot } from './live-store';
import { liveMessages, livePacket } from './bilibili-protocol';

export type LiveErrorCode = 'unavailable' | 'rate_limited' | 'authentication' | 'storage';
export class LiveProviderError extends Error { constructor(public code: LiveErrorCode) { super('Live provider ' + code); } }
export type RoomEvent = { type: 'live' | 'offline' } | { type: 'change'; title?: string };
export type LiveHandlers = { connected: () => void; event: (event: RoomEvent) => void; closed: (code: LiveErrorCode) => void };
export interface LiveProvider {
  snapshot(roomId: number, signal: AbortSignal): Promise<Snapshot>;
  connect(roomId: number, signal: AbortSignal, handlers: LiveHandlers): Promise<() => void>;
}
export const liveError = (error: unknown): LiveErrorCode => error instanceof LiveProviderError ? error.code : 'unavailable';
export function parseLiveRoom(value: string) {
  let raw = value.trim();
  if (!/^\d+$/.test(raw)) {
    let url: URL; try { url = new URL(raw); } catch { throw Error('請輸入直播間 ID 或 Bilibili 直播間網址'); }
    if (!['https:', 'http:'].includes(url.protocol) || url.hostname !== 'live.bilibili.com' || url.username || url.password || url.port || !/^\/\d+\/?$/.test(url.pathname)) throw Error('請輸入 Bilibili 直播間網址');
    raw = url.pathname.replaceAll('/', '');
  }
  return LiveRoomId.parse(Number(raw));
}
export function liveCoverSource(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 2048) return '';
  try {
    const url = new URL(value.startsWith('//') ? 'https:' + value : value);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.endsWith('.hdslb.com') || url.username || url.password || url.port) return '';
    url.protocol = 'https:'; return url.href;
  } catch { return ''; }
}
const mix = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52];
export function signLiveQuery(values: Record<string, string>, key: string, now: number) {
  const query = Object.entries({ ...values, wts: String(Math.floor(now / 1000)) }).sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => encodeURIComponent(name) + '=' + encodeURIComponent(value.replace(/[!'()*]/g, ''))).join('&');
  return query + '&w_rid=' + createHash('md5').update(query + key).digest('hex');
}
export async function boundedLiveBody(response: Response, limit: number) {
  if (Number(response.headers.get('content-length') ?? 0) > limit) { await response.body?.cancel(); throw new LiveProviderError('unavailable'); }
  const reader = response.body?.getReader(); if (!reader) throw new LiveProviderError('unavailable');
  const chunks: Uint8Array[] = []; let size = 0;
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > limit) throw new LiveProviderError('unavailable'); chunks.push(value); } }
  finally { await reader.cancel(); }
  return Buffer.concat(chunks);
}
type ObjectValue = Record<string, unknown>;
const obj = (value: unknown): ObjectValue => { if (!value || typeof value !== 'object' || Array.isArray(value)) throw new LiveProviderError('unavailable'); return value as ObjectValue; };
const integer = (value: unknown): number => { if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new LiveProviderError('unavailable'); return value; };
const text = (value: unknown, max: number): string => typeof value === 'string' ? value.slice(0, max) : '';

export function createBilibiliProvider(options: { fetcher?: typeof fetch; cookie?: string; now?: () => number; socket?: (url: string) => WebSocket } = {}): LiveProvider {
  const fetcher = options.fetcher ?? fetch, now = options.now ?? Date.now;
  const cookie = options.cookie ?? '';
  if (cookie.length > 16384 || /[\r\n]/.test(cookie)) throw Error('Invalid Bilibili server Cookie');
  const uid = Number(cookie.match(/(?:^|;\s*)DedeUserID=(\d+)(?:;|$)/)?.[1] ?? 0);
  const buvid = cookie.match(/(?:^|;\s*)buvid3=([^;]+)(?:;|$)/)?.[1] ?? randomUUID().toUpperCase() + 'infoc';
  let blockedUntil = 0, active = 0, wbi: { key: string; at: number } | undefined, keys: Promise<string> | undefined;
  const queue: (() => void)[] = [];
  async function json(url: string, signal: AbortSignal): Promise<ObjectValue> {
    if (blockedUntil > now()) throw new LiveProviderError('rate_limited');
    if (queue.length >= 200) throw new LiveProviderError('unavailable');
    if (active >= 5) await new Promise<void>(resolve => queue.push(resolve)); else active++;
    try {
      signal.throwIfAborted(); if (blockedUntil > now()) throw new LiveProviderError('rate_limited');
      const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]), headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36', Referer: 'https://live.bilibili.com/', ...(cookie ? { Cookie: cookie } : {}) } });
      if ([412, 429].includes(response.status)) { blockedUntil = now() + 120000; await response.body?.cancel(); throw new LiveProviderError('rate_limited'); }
      if (!response.ok) { await response.body?.cancel(); throw new LiveProviderError('unavailable'); }
      const result = obj(JSON.parse((await boundedLiveBody(response, 1024 * 1024)).toString('utf8')));
      if (result.code !== 0 && !(url === 'https://api.bilibili.com/x/web-interface/nav' && result.code === -101)) { if ([-352, -412, 429].includes(Number(result.code))) { blockedUntil = now() + 120000; throw new LiveProviderError('rate_limited'); } throw new LiveProviderError([-101, -111, -400].includes(Number(result.code)) ? 'authentication' : 'unavailable'); }
      return obj(result.data);
    } finally { const next = queue.shift(); if (next) next(); else active--; }
  }
  async function key(signal: AbortSignal): Promise<string> {
    if (wbi && now() - wbi.at < 4 * 3600000) return wbi.key;
    if (!keys) keys = (async () => {
      const images = obj((await json('https://api.bilibili.com/x/web-interface/nav', signal)).wbi_img);
      const names = [images.img_url, images.sub_url].map(value => {
        const name = new URL(String(value)).pathname.split('/').at(-1)!.split('.')[0]!;
        if (!/^[a-f0-9]{32}$/.test(name)) throw new LiveProviderError('authentication'); return name;
      }).join('');
      const key = mix.map(index => names[index]).join('').slice(0, 32); wbi = { key, at: now() }; return key;
    })().finally(() => { keys = undefined; });
    return keys;
  }
  async function api(path: string, values: Record<string, string>, signal: AbortSignal) {
    return json('https://api.live.bilibili.com' + path + '?' + signLiveQuery({ ...values, web_location: '444.8' }, await key(signal), now()), signal);
  }
  return {
    async snapshot(roomId, signal) {
      const data = await api('/xlive/web-room/v1/index/getInfoByRoom', { room_id: String(roomId) }, signal);
      const room = obj(data.room_info), base = obj(obj(data.anchor_info).base_info);
      return LiveSnapshot.parse({ roomId: integer(room.room_id), uid: integer(room.uid), name: text(base.uname, 100), title: text(room.title, 500), coverSource: liveCoverSource(room.cover) || liveCoverSource(room.keyframe), liveStatus: integer(room.live_status), checkedAt: new Date(now()).toISOString() });
    },
    async connect(roomId, signal, handlers) {
      const data = await api('/xlive/web-room/v1/index/getDanmuInfo', { id: String(roomId), type: '0' }, signal);
      if (!Array.isArray(data.host_list) || typeof data.token !== 'string' || !data.token || data.token.length > 4096) throw new LiveProviderError('authentication');
      const host = data.host_list.map(obj).find(server => typeof server.host === 'string' && /^[a-z0-9.-]+\.chat\.bilibili\.com$/.test(server.host) && [443,2245].includes(Number(server.wss_port)));
      if (!host) throw new LiveProviderError('unavailable');
      signal.throwIfAborted();
      const socket = (options.socket ?? (url => new WebSocket(url)))(`wss://${host.host}:${host.wss_port}/sub`);
      socket.binaryType = 'arraybuffer'; let stopped = false, authenticated = false, acknowledged = now();
      let heartbeat: ReturnType<typeof setInterval> | undefined;
      const timeout = setTimeout(() => finish('authentication'), 12000); timeout.unref();
      function stop() { if (stopped) return; stopped = true; clearTimeout(timeout); clearInterval(heartbeat); signal.removeEventListener('abort', stop); socket.close(); }
      function finish(code: LiveErrorCode) { if (stopped) return; stop(); handlers.closed(code); }
      signal.addEventListener('abort', stop, { once: true });
      socket.addEventListener('open', () => {
        if (stopped) return;
        socket.send(livePacket(7, JSON.stringify({ uid: Number.isSafeInteger(uid) ? uid : 0, roomid: roomId, protover: 3, buvid, platform: 'web', type: 2, key: data.token })));
      });
      socket.addEventListener('message', event => {
        if (stopped) return;
        try {
          if (!(event.data instanceof ArrayBuffer) || event.data.byteLength > 2 * 1024 * 1024) throw Error('Invalid WebSocket payload');
          for (const message of liveMessages(new Uint8Array(event.data))) {
            if (message.operation === 8) {
              if (obj(message.body).code !== 0 || authenticated) { finish('authentication'); return; }
              authenticated = true; acknowledged = now(); clearTimeout(timeout); handlers.connected();
              socket.send(livePacket(2, '[object Object]'));
              heartbeat = setInterval(() => { if (now() - acknowledged > 90000) finish('unavailable'); else socket.send(livePacket(2, '[object Object]')); }, 30000); heartbeat.unref();
            } else if (message.operation === 3 && authenticated) acknowledged = now();
            else if (message.operation === 5 && authenticated) {
              const body = obj(message.body), command = typeof body.cmd === 'string' ? body.cmd.split(':')[0] : '';
              if (command === 'LIVE') handlers.event({ type: 'live' });
              else if (command === 'PREPARING') handlers.event({ type: 'offline' });
              else if (command === 'ROOM_CHANGE') { const info = obj(body.data); handlers.event({ type: 'change', ...(typeof info.title === 'string' ? { title: info.title.slice(0,500) } : {}) }); }
            }
          }
        } catch { finish('unavailable'); }
      });
      socket.addEventListener('error', () => finish('unavailable'));
      socket.addEventListener('close', () => finish('unavailable'));
      if (signal.aborted) stop(); return stop;
    },
  };
}
