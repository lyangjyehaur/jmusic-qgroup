import { afterEach, describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import sharp from 'sharp';
import { registerAnimePosters } from './anime-poster';
const source='https://lain.bgm.tv/pic/cover/l/ab/cd/123_test.jpg';
const apps: ReturnType<typeof Fastify>[]=[];
afterEach(async()=>{await Promise.all(apps.splice(0).map(app=>app.close()));});
function setup(fetcher:typeof fetch){const app=Fastify();apps.push(app);registerAnimePosters(app,fetcher);return app;}
describe('same-origin anime poster thumbnails',()=>{
 it('fetches no arbitrary hosts or redirects, strips private headers and returns cached bounded WebP with ETag',async()=>{
  const png=await sharp({create:{width:1120,height:1600,channels:3,background:'#aa3377'}}).png().toBuffer();let calls=0;
  const app=setup((async(url,options)=>{calls++;expect(url).toBe(source);expect(options?.redirect).toBe('error');expect(new Headers(options?.headers).has('cookie')).toBe(false);expect(new Headers(options?.headers).has('authorization')).toBe(false);return new Response(png,{headers:{'content-type':'image/png'}});}) as typeof fetch);
  const query='/api/v2/anime/poster?source='+encodeURIComponent(source);
  const response=await app.inject({url:query,headers:{cookie:'kanban_session=private',authorization:'Bearer private'}});
  expect(response.statusCode).toBe(200);expect(response.headers['content-type']).toContain('image/webp');expect(response.headers['cache-control']).toContain('public');expect((await sharp(response.rawPayload).metadata()).width).toBe(560);
  const cached=await app.inject({url:query,headers:{'if-none-match':response.headers.etag!}});expect(cached.statusCode).toBe(304);expect(calls).toBe(1);
  for(const bad of ['https://evil.test/a.jpg','http://lain.bgm.tv/pic/cover/a.jpg','https://lain.bgm.tv:443/pic/cover/a.jpg','https://lain.bgm.tv/pic/cover/../../private','https://lain.bgm.tv/pic/cover/a.svg?url=http://127.0.0.1'])expect((await app.inject({url:'/api/v2/anime/poster?source='+encodeURIComponent(bad)})).statusCode).not.toBe(200);
  expect(calls).toBe(1);
 });
 it('rejects HTML, invalid raster and oversized upstream responses without serving them as images',async()=>{
  for(const response of [()=>new Response('<script/>',{headers:{'content-type':'text/html'}}),()=>new Response('invalid',{headers:{'content-type':'image/png'}}),()=>new Response(new Uint8Array(4_000_001),{headers:{'content-type':'image/png'}})]){
   const app=setup((async()=>response()) as typeof fetch),r=await app.inject({url:'/api/v2/anime/poster?source='+encodeURIComponent(source)});expect(r.statusCode).toBe(502);expect(r.headers['cache-control']).toBe('no-store');
  }
 });
});
