import { randomBytes, createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { mkdirSync,writeFileSync,unlinkSync,lstatSync } from 'node:fs';
import { join } from 'node:path';
import type { DB } from '@qgroup/database';
import { putStoredPoster,storedPoster,posterRoot,posterExtension } from './anime-poster-storage';
import { AnimePosterQuery } from '@qgroup/contracts';

/** Same-origin cover thumbnails; no caller-chosen hosts, credentials or redirects. */
export function registerAnimePosters(app: FastifyInstance, fetcher: typeof fetch = fetch, options: { db?:DB; transform?:(filename:string)=>Promise<Buffer>; maxBytes?:number } = {}) {
  const cache = new Map<string, { bytes: Buffer; etag: string; at: number }>();
  const pending = new Map<string, Promise<{ bytes: Buffer; etag: string; at: number }>>();
  let cacheBytes = 0, active = 0;
  const queue: (() => void)[] = [];
  async function slot() { if (active >= 2) await new Promise<void>(resolve => queue.push(resolve)); else active++; }
  function release() { const next = queue.shift(); if (next) next(); else active--; }
  async function load(source: string) {
    const cached = cache.get(source);
    const catalog = options.db?.prepare('SELECT 1 FROM anime_entries WHERE poster_url=?').get(source);
    const original = catalog && options.db && options.db.name !== ':memory:' ? storedPoster(options.db, source) : null;
    if (cached && (!catalog || original) && Date.now() - cached.at < 86400000) return cached;
    if (pending.has(source)) return pending.get(source)!;
    if (pending.size >= 64) throw Error('Poster service busy');
    const task = (async () => {
      await slot();
      try {
      const response = original ? new Response(original.bytes, { headers: { 'content-type': original.mime } }) : await fetcher(source, { redirect: 'error', signal: AbortSignal.timeout(12000), headers: { Accept: 'image/jpeg,image/png,image/webp', 'User-Agent': 'lyangjyehaur/QGroup/0.2 (https://github.com/lyangjyehaur/jmusic-qgroup)' } });
      if (!response.ok || !/^image\/(jpeg|png|webp)(?:;|$)/i.test(response.headers.get('content-type') ?? '') || Number(response.headers.get('content-length') ?? 0) > 4_000_000) throw Error('Invalid poster response');
      const reader = response.body?.getReader(); if (!reader) throw Error('Missing poster');
      const chunks: Uint8Array[] = []; let size = 0;
      try { for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > 4_000_000) throw Error('Poster too large'); chunks.push(value); } }
      finally { await reader.cancel(); }
      const raw = Buffer.concat(chunks),mime=response.headers.get('content-type')!.split(';')[0]!.toLowerCase();
      // Metadata parsing verifies raster dimensions without a second resize/encode pipeline.
      const meta=await sharp(raw,{limitInputPixels:16_000_000,animated:false}).metadata();
      if(!meta.width||!meta.height||meta.width*meta.height>16_000_000||!['jpeg','png','webp'].includes(meta.format!))throw Error('Invalid poster raster');
      const saved=original ?? (options.db&&options.db.name!==':memory:'?putStoredPoster(options.db,source,raw,mime,options.maxBytes):null);
      let bytes:Buffer;
      if(options.transform&&options.db){
        let filename=saved?.filename,temp:string|undefined;
        if(!filename){const root=posterRoot(options.db);mkdirSync(root,{recursive:true,mode:0o750});if(lstatSync(root).isSymbolicLink())throw Error('Unsafe poster root');const preview=join(root,'.preview');mkdirSync(preview,{recursive:true,mode:0o750});if(lstatSync(preview).isSymbolicLink())throw Error('Unsafe temporary poster directory');filename='.preview/'+randomBytes(32).toString('hex')+'.'+posterExtension(mime);temp=join(root,filename);writeFileSync(temp,raw,{flag:'wx',mode:0o640});}
        try{bytes=await options.transform(filename);}finally{if(temp)unlinkSync(temp);}
      }else bytes=await sharp(raw,{limitInputPixels:16_000_000,animated:false}).timeout({seconds:5}).rotate().resize({width:560,height:800,fit:'inside',withoutEnlargement:true}).webp({quality:80}).toBuffer();
      if (bytes.length > 1_000_000) throw Error('Thumbnail too large');
      const result = { bytes, etag: '"' + createHash('sha256').update(bytes).digest('hex') + '"', at: Date.now() };
      if (cached) { cache.delete(source); cacheBytes -= cached.bytes.length; }
      while (cache.size >= 64 || cacheBytes + bytes.length > 12_000_000) { const key = cache.keys().next().value!; cacheBytes -= cache.get(key)!.bytes.length; cache.delete(key); }
      cache.set(source, result); cacheBytes += bytes.length; return result;
      } finally { release(); }
    })();
    pending.set(source, task); try { return await task; } finally { pending.delete(source); }
  }
  app.get('/api/v2/anime/poster', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { source } = AnimePosterQuery.parse(request.query);
    try {
      const value = await load(source);
      reply.header('Cache-Control', 'public,max-age=86400').header('ETag', value.etag).header('Cross-Origin-Resource-Policy', 'same-origin');
      if (request.headers['if-none-match'] === value.etag) return reply.code(304).send();
      return reply.type('image/webp').send(value.bytes);
    } catch { return reply.code(502).header('Cache-Control', 'no-store').send({ code: 'ANIME_POSTER_UNAVAILABLE', message: '海報暫時無法載入。' }); }
  });
}
