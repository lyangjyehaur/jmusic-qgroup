import {describe,expect,it} from 'vitest';
import {createHmac} from 'node:crypto';
import {localImgproxy} from './anime-imgproxy';
const env={REBUILD_IMGPROXY_ORIGIN:'http://127.0.0.1:8794',REBUILD_IMGPROXY_KEY:'aa'.repeat(32),REBUILD_IMGPROXY_SALT:'bb'.repeat(32)};
describe('local signed imgproxy',()=>{
 it('signs only fixed local filenames and never accepts a network source or exposes keys in the URL',async()=>{
  let called='';const transform=localImgproxy(env,(async(input,options)=>{called=String(input);expect(options?.redirect).toBe('error');return new Response('webp',{headers:{'content-type':'image/webp'}});}) as typeof fetch)!;
  await transform('ab/'+'a'.repeat(64)+'.jpg');const url=new URL(called),parts=url.pathname.split('/'),signature=parts[1],path='/'+parts.slice(2).join('/');
  expect(signature).toBe(createHmac('sha256',Buffer.from(env.REBUILD_IMGPROXY_KEY,'hex')).update(Buffer.from(env.REBUILD_IMGPROXY_SALT,'hex')).update(path).digest('base64url'));expect(Buffer.from(path.split('/').pop()!.replace('.webp',''),'base64url').toString()).toBe('local:///ab/'+'a'.repeat(64)+'.jpg');
  for(const bad of ['https://evil.test/a','../secret','ab/../../../secret','/etc/passwd'])await expect(transform(bad)).rejects.toThrow();
  expect(called).not.toContain(env.REBUILD_IMGPROXY_KEY);
 });
 it('requires complete loopback settings',()=>{expect(localImgproxy({})).toBeUndefined();for(const bad of [{...env,REBUILD_IMGPROXY_ORIGIN:'http://192.168.192.136:8794'},{...env,REBUILD_IMGPROXY_KEY:''}])expect(()=>localImgproxy(bad)).toThrow();});
});
