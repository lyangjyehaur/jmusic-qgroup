import { brotliCompressSync, deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBilibiliProvider, liveCoverSource, parseLiveRoom, signLiveQuery } from './bilibili-provider';
import { liveMessages, livePacket } from './bilibili-protocol';

const cover='https://i0.hdslb.com/bfs/live/cover.jpg';
const nav={code:-101,data:{wbi_img:{img_url:'https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png',sub_url:'https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png'}}};
const snapshot={code:0,data:{room_info:{room_id:5440,uid:9617619,title:'標題',cover,live_status:1},anchor_info:{base_info:{uname:'主播'}}}};
const response=(value:unknown)=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
afterEach(()=>vi.useRealTimers());
describe('Bilibili provider and protocol',()=>{
  it('canonicalizes only Bilibili room URLs and valid numeric IDs',()=>{
    expect(parseLiveRoom(' https://live.bilibili.com/1?from=search ')).toBe(1);expect(parseLiveRoom('5440')).toBe(5440);
    for(const input of ['0','2147483648','https://live.bilibili.com.evil.test/1','https://user@live.bilibili.com/1','https://live.bilibili.com:443/1/a','file:///1'])expect(()=>parseLiveRoom(input)).toThrow();
    expect(liveCoverSource('http://i0.hdslb.com/bfs/live/test')).toBe('https://i0.hdslb.com/bfs/live/test');
    for(const input of ['https://i0.hdslb.com.evil.test/x','https://127.0.0.1/x','https://user@i0.hdslb.com/x','https://i0.hdslb.com:444/x'])expect(liveCoverSource(input)).toBe('');
  });
  it('signs a fixed WBI query digest and strips forbidden punctuation',()=>{
    const key='ea1db124af3c7062474693fa704f4ff8';
    expect(signLiveQuery({foo:'114',bar:'514',baz:'1919810'},key,1702204169000)).toBe('bar=514&baz=1919810&foo=114&wts=1702204169&w_rid=6149fdadf571698ca7e6a567265cd0ee');
    expect(signLiveQuery({title:"a!'()*b"},key,0)).toMatch(/^title=ab&wts=0&w_rid=/);
  });
  it('reads combined plain, zlib and Brotli event packets and rejects corrupt or expanded envelopes',()=>{
    const packet=livePacket(5,JSON.stringify({cmd:'LIVE'}));
    const compressed=(version:number,body:Buffer)=>{const header=livePacket(5,'',version);header.writeUInt32BE(16+body.length);return Buffer.concat([header,body]);};
    expect(liveMessages(Buffer.concat([packet,compressed(2,deflateSync(packet)),compressed(3,brotliCompressSync(packet))]))).toHaveLength(3);
    const corrupt=Buffer.from(packet);corrupt.writeUInt32BE(10000);expect(()=>liveMessages(corrupt)).toThrow();
    expect(()=>liveMessages(Buffer.alloc(15))).toThrow();expect(()=>liveMessages(Buffer.concat(Array(513).fill(packet)))).toThrow();
    expect(()=>liveMessages(compressed(3,brotliCompressSync(Buffer.alloc(5*1024*1024))))).toThrow();
  });
  it('uses anonymous nav WBI keys, resolves short rooms, bounds data and opens a two minute circuit on 412',async()=>{
    let time=1702204169000,calls=0,blocked=false;
    const fetcher=vi.fn(async(url:unknown)=>{calls++;if(String(url).includes('/nav'))return response(nav);return blocked?new Response('',{status:412}):response(snapshot);}) as unknown as typeof fetch;
    const provider=createBilibiliProvider({fetcher,now:()=>time});
    expect(await provider.snapshot(1,new AbortController().signal)).toMatchObject({roomId:5440,coverSource:cover,title:'標題'});
    await provider.snapshot(1,new AbortController().signal);expect(calls).toBe(3);
    blocked=true;await expect(provider.snapshot(1,new AbortController().signal)).rejects.toMatchObject({code:'rate_limited'});const count=calls;
    await expect(provider.snapshot(1,new AbortController().signal)).rejects.toMatchObject({code:'rate_limited'});expect(calls).toBe(count);
    time+=120001;blocked=false;await provider.snapshot(1,new AbortController().signal);expect(calls).toBe(count+1);
    const large=createBilibiliProvider({fetcher:async()=>new Response('x',{headers:{'content-length':'2000000'}})});await expect(large.snapshot(1,new AbortController().signal)).rejects.toThrow();
  });
  it('validates authentication, processes only authenticated events, detects missing heartbeats and aborts cleanly',async()=>{
    vi.useFakeTimers();let time=100000;const sent:Buffer[]=[];
    class Socket extends EventTarget {binaryType='';closed=false;send(bytes:Buffer){sent.push(bytes);}close(){this.closed=true;}packet(operation:number,body:unknown){const bytes=livePacket(operation,JSON.stringify(body));this.dispatchEvent(new MessageEvent('message',{data:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length)}));}}
    const socket=new Socket(),events=vi.fn(),closed=vi.fn(),connected=vi.fn(),abort=new AbortController();
    const provider=createBilibiliProvider({now:()=>time,socket:()=>socket as unknown as WebSocket,fetcher:async url=>response(String(url).includes('/nav')?nav:{code:0,data:{token:'private-token',host_list:[{host:'broadcastlv.chat.bilibili.com',wss_port:443}]}})});
    await provider.connect(5440,abort.signal,{event:events,connected,closed});socket.dispatchEvent(new Event('open'));
    expect(JSON.parse(sent[0]!.subarray(16).toString())).toMatchObject({roomid:5440,protover:3,key:'private-token'});
    socket.packet(5,{cmd:'LIVE'});expect(events).not.toHaveBeenCalled();socket.packet(8,{code:0});expect(connected).toHaveBeenCalledOnce();
    socket.packet(5,{cmd:'LIVE'});socket.packet(5,{cmd:'ROOM_CHANGE',data:{title:'新標題'}});socket.packet(5,{cmd:'PREPARING'});
    expect(events.mock.calls.map(call=>call[0])).toEqual([{type:'live'},{type:'change',title:'新標題'},{type:'offline'}]);
    time+=90001;vi.advanceTimersByTime(30000);expect(closed).toHaveBeenCalledWith('unavailable');expect(socket.closed).toBe(true);abort.abort();expect(closed).toHaveBeenCalledOnce();
  });
});
