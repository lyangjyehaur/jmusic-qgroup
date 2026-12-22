import sharp from 'sharp';
import { boundedLiveBody, liveCoverSource } from './bilibili-provider';

/** Persisted, validated Bilibili CDN URLs only; no credentials or redirects. */
export function createLiveCovers(fetcher: typeof fetch = fetch) {
  const cache = new Map<string, { bytes: Buffer; at: number }>(), pending = new Map<string, Promise<Buffer>>();
  let active = 0, size = 0;
  async function load(source: string): Promise<Buffer> {
    if (!source || liveCoverSource(source) !== source) throw Error('Invalid live cover');
    const saved = cache.get(source); if (saved && Date.now() - saved.at < 180000) return saved.bytes;
    if (pending.has(source)) return pending.get(source)!;
    if (active >= 2) throw Error('Live cover busy');
    active++;
    const task = (async () => {
      const response = await fetcher(source, { redirect: 'error', signal: AbortSignal.timeout(10000), headers: { Accept: 'image/jpeg,image/png,image/webp', Referer: 'https://live.bilibili.com/' } });
      if (!response.ok || !/^image\/(jpeg|png|webp)(?:;|$)/i.test(response.headers.get('content-type') ?? '')) { await response.body?.cancel(); throw Error('Invalid live cover response'); }
      const raw = await boundedLiveBody(response, 4 * 1024 * 1024);
      const meta = await sharp(raw, { limitInputPixels: 16000000, animated: false }).metadata();
      if (!meta.width || !meta.height || !['jpeg','png','webp'].includes(meta.format ?? '')) throw Error('Invalid live cover raster');
      const bytes = await sharp(raw, { limitInputPixels: 16000000, animated: false }).timeout({ seconds: 5 }).rotate().resize({ width: 640, height: 360, fit: 'cover', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
      if (bytes.length > 512 * 1024) throw Error('Live cover too large');
      const old = cache.get(source); if (old) { size -= old.bytes.length; cache.delete(source); }
      while (cache.size >= 32 || size + bytes.length > 8 * 1024 * 1024) { const key = cache.keys().next().value!; size -= cache.get(key)!.bytes.length; cache.delete(key); }
      cache.set(source, { bytes, at: Date.now() }); size += bytes.length; return bytes;
    })().finally(() => { active--; pending.delete(source); });
    pending.set(source, task); return task;
  }
  return { load, clear: () => { cache.clear(); size = 0; } };
}
