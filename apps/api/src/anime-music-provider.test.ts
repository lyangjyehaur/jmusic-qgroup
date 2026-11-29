import { describe, expect, it } from 'vitest';
import { createAnimeProvider } from './anime-provider';

describe('complete related music discovery',()=>{
 it('expands character, insert, image and soundtrack releases, pages tracks and never treats album titles or all B-sides as a confirmed theme',async()=>{
  const paths:string[]=[];
  const fetcher=(async(input:URL|RequestInfo)=>{const url=String(input);paths.push(url);const parsed=new URL(url);let result:unknown;
   if(parsed.pathname==='/v0/subjects/1')result={id:1,type:2,name:'作品'};
   else if(parsed.pathname==='/v0/subjects/1/subjects')result=[{id:2,type:3,relation:'角色歌'},{id:3,type:3,relation:'插入歌'},{id:4,type:3,relation:'原声集'},{id:5,type:3,relation:'印象曲'},{id:6,type:3,relation:'片头曲'}];
   else if(parsed.pathname.startsWith('/v0/subjects/')){const id=Number(parsed.pathname.split('/').pop());result={id,type:3,name:id===6?'主題曲':'專輯'+id,infobox:[{key:'艺术家',value:'角色（CV：声優）'}]};}
   else if(parsed.pathname==='/v0/episodes'){
    const id=Number(parsed.searchParams.get('subject_id')),offset=Number(parsed.searchParams.get('offset')??0);
    if(id===2)result={total:101,data:offset===0?Array.from({length:100},(_,i)=>({name:'角色曲'+(i+1),type:0,sort:i+1})): [{name:'角色曲101',type:0,sort:101}]};
    else if(id===3)result={data:[{name:'劇中曲',type:0,desc:'挿入歌'},{name:'未確認用途',type:0}]};
    else if(id===4)result={data:[{name:'劇伴',type:0},{name:'主題曲 (Instrumental)',type:0}]};
    else if(id===5)result={data:[{name:'印象曲',type:0}]};
    else result={data:[{name:'主題曲',type:0},{name:'カップリング',type:0}]};
   }else throw Error('Unexpected request');
   return new Response(JSON.stringify(result));}) as typeof fetch;
  const result=await createAnimeProvider(fetcher).themes('bgm_1');expect(result.complete).toBe(true);
  expect(result.songs.filter(x=>x.role==='character')).toHaveLength(101);expect(result.songs.find(x=>x.title==='角色曲101')?.sequence).toBe(101);
  expect(result.songs).toEqual(expect.arrayContaining([expect.objectContaining({title:'劇中曲',role:'insert'}),expect.objectContaining({title:'未確認用途',role:'other'}),expect.objectContaining({title:'劇伴',role:'soundtrack'}),expect.objectContaining({title:'印象曲',role:'image'}),expect.objectContaining({title:'主題曲',role:'OP'}),expect.objectContaining({title:'カップリング',role:'other'})]));
  expect(result.songs.some(x=>x.title.startsWith('專輯'))).toBe(false);expect(paths.some(x=>x.includes('offset=100'))).toBe(true);expect(result.sourceUrls?.length).toBe(result.songs.length);
 },15000);
 it('returns usable partial results on one failed release and does not invent tracks for an empty album',async()=>{
  const result=await createAnimeProvider((async(input)=>{const path=String(input);let value:unknown;
   if(path.endsWith('/1'))value={id:1,type:2,name:'作品'};
   else if(path.endsWith('/1/subjects'))value=[{id:2,type:3,relation:'角色歌'},{id:3,type:3,relation:'原声集'}];
   else if(path.endsWith('/2'))throw Error('down');
   else if(path.endsWith('/3'))value={id:3,type:3,name:'專輯'};
   else value={data:[]};return new Response(JSON.stringify(value));}) as typeof fetch).themes('bgm_1');
  expect(result.complete).toBe(false);expect(result.songs).toEqual([]);
 });
});

it('backs off all metadata calls after source 429 instead of retrying immediately',async()=>{
 let calls=0;const api=createAnimeProvider((async()=>{calls++;return new Response('{}',{status:429,headers:{'retry-after':'60'}});}) as typeof fetch);
 await expect(api.search('first')).rejects.toThrow();await expect(api.search('second')).rejects.toThrow('cooling down');expect(calls).toBe(1);
});
