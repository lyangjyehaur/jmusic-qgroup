import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { openDatabase } from '@qgroup/database';
import { createApp } from './app';
import { fixture } from '../testsupport/fixture';
import { LiveStore, type Snapshot } from './live-store';
import type { LiveProvider } from './bilibili-provider';
import { hash } from './security';

const origin='https://test.example',closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
const snapshot:Snapshot={roomId:5440,uid:1,name:'主播',title:'直播標題',coverSource:'https://i0.hdslb.com/bfs/live/example.jpg',liveStatus:1,checkedAt:new Date().toISOString()};
async function setup(custom?:Partial<LiveProvider>,enforce=false){
  const db=openDatabase(':memory:');fixture(db);db.prepare("INSERT INTO user_admin_roles VALUES('bob',1,1,'synthetic')").run();
  const store=new LiveStore(),provider:LiveProvider={snapshot:vi.fn(async()=>({...snapshot,checkedAt:new Date().toISOString()})),connect:async()=>()=>{},...custom};
  const png=await sharp({create:{width:32,height:18,channels:3,background:'#335544'}}).png().toBuffer();const coverFetcher=vi.fn(async()=>new Response(new Uint8Array(png),{headers:{'content-type':'image/png'}}));
  const app=createApp({db,origin,pairedBackupScheduling:false,live:{store,provider,coverFetcher},adminCredentialHash:()=>hash('R'.repeat(32)),...(enforce?{groupAdmission:{mode:'enforce',directory:'/nonexistent-test-observer',appId:'synthetic',clientId:'12345',group:'synthetic',since:'2026-12-15T00:00:00.000Z'},qq:{clientId:'12345',authorize:()=>'',exchange:async()=>{throw Error('unused');}}}:{})});
  closes.push(async()=>{await app.close();store.close();db.close();});
  async function headers(user:string){const cookie='kanban_session=fixture-'+user,session=(await app.inject({url:'/api/v2/session',headers:{cookie}})).json();return{cookie,origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf};}
  const bob=await headers('bob'),alice=await headers('alice'),admin=(await app.inject({url:'/api/v2/admin/session',headers:bob})).json();const authorized={...bob,'x-admin-csrf':admin.adminCsrf};
  const read=(url:string,h:Record<string,string>=alice)=>app.inject({url,headers:h});
  const write=(url:string,body:object,h:Record<string,string>=authorized,key=randomUUID())=>app.inject({method:'POST',url,headers:{...h,'idempotency-key':key},payload:body});
  return{app,db,store,provider,coverFetcher,read,write,authorized,alice,bob};
}
describe('beta live API',()=>{
  it('protects notification settings, checks revisions and replays the original UUID operation without touching business outbox',async()=>{
    const s=await setup(),url='/api/v2/admin/live-notifications';
    expect((await s.read(url,s.bob)).json()).toEqual({enabled:false,revision:1});
    expect((await s.read(url)).statusCode).toBe(403);
    expect((await s.write(url,{enabled:true,revision:1},s.alice)).statusCode).toBe(403);
    expect((await s.write(url,{enabled:true,revision:1},{...s.authorized,'x-admin-csrf':'stale'})).statusCode).toBe(403);
    const before=s.db.prepare('SELECT * FROM bot_outbox ORDER BY id').all(),key=randomUUID();
    const saved=await s.write(url,{enabled:true,revision:1},s.authorized,key);expect(saved.statusCode,saved.body).toBe(200);expect(saved.json()).toEqual({enabled:true,revision:2});
    expect((await s.write(url,{enabled:true,revision:1},s.authorized,key)).json()).toEqual(saved.json());
    expect((await s.write(url,{enabled:false,revision:1})).statusCode).toBe(409);
    expect((await s.write(url,{enabled:false,revision:2},s.authorized,key)).statusCode).toBe(409);
    expect(s.db.prepare('SELECT * FROM bot_outbox ORDER BY id').all()).toEqual(before);
  });
  it('adds canonical rooms idempotently, manages revisions and leaves all board and bot data unchanged',async()=>{
    const s=await setup(),before=s.db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
    const preserved=()=>['events','attendees','music_selections','bot_outbox','browser_sessions'].map(table=>s.db.prepare('SELECT * FROM '+table).all());const original=preserved();
    const key=randomUUID(),add=await s.write('/api/v2/admin/live-rooms',{room:'https://live.bilibili.com/1'},s.authorized,key);expect(add.statusCode,add.body).toBe(200);expect(add.json()).toEqual({roomId:5440,command:'add',revision:1});
    expect((await s.write('/api/v2/admin/live-rooms',{room:'https://live.bilibili.com/1'},s.authorized,key)).json()).toEqual(add.json());expect(s.provider.snapshot).toHaveBeenCalledOnce();
    expect((await s.write('/api/v2/admin/live-rooms',{room:'5440'},s.authorized,key)).statusCode).toBe(409);
    expect((await s.write('/api/v2/admin/live-rooms',{room:'5440'})).statusCode).toBe(409);
    s.store.lease('test',Date.now());const list=await s.read('/api/v2/live');expect(list.statusCode,list.body).toBe(200);expect(list.json().items[0]).toMatchObject({roomId:5440,title:snapshot.title,status:'live'});expect(list.body).not.toContain('coverSource');
    expect((await s.write('/api/v2/admin/live-rooms/5440/settings',{revision:1,enabled:false,position:2})).statusCode).toBe(200);
    expect((await s.read('/api/v2/live')).json().items).toHaveLength(0);expect((await s.write('/api/v2/admin/live-rooms/5440/settings',{revision:1,enabled:true,position:1})).statusCode).toBe(409);
    const deletedKey=randomUUID(),deleted=await s.write('/api/v2/admin/live-rooms/5440/delete',{revision:2,confirm:true},s.authorized,deletedKey);expect(deleted.statusCode).toBe(200);
    expect((await s.write('/api/v2/admin/live-rooms/5440/delete',{revision:2,confirm:true},s.authorized,deletedKey)).json()).toEqual(deleted.json());
    expect(s.db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()).toEqual(before);expect(preserved()).toEqual(original);
  });
  it('rejects visitors, stale scopes, nonadmins, missing CSRF and non Bilibili URLs before contacting upstream',async()=>{
    const s=await setup();expect((await s.read('/api/v2/live',{})).statusCode).toBe(401);expect((await s.read('/api/v2/live',{...s.alice,'x-account-scope':'stale'})).statusCode).toBe(409);
    expect((await s.read('/api/v2/admin/live-rooms')).statusCode).toBe(403);
    expect((await s.write('/api/v2/admin/live-rooms',{room:'1'},s.alice)).statusCode).toBe(403);
    expect((await s.write('/api/v2/admin/live-rooms',{room:'1'},{...s.authorized,origin:'https://evil.test'})).statusCode).toBe(403);
    expect((await s.write('/api/v2/admin/live-rooms',{room:'1'},{...s.authorized,'x-admin-csrf':'stale'})).statusCode).toBe(403);
    expect((await s.write('/api/v2/admin/live-rooms',{room:'https://evil.test/1'})).statusCode).toBe(400);expect(s.provider.snapshot).not.toHaveBeenCalled();
  });
  it('rechecks administrator authority after an asynchronous lookup and on receipt replay',async()=>{
    let started!:()=>void,release!:()=>void;const ready=new Promise<void>(resolve=>started=resolve),gate=new Promise<void>(resolve=>release=resolve);
    const s=await setup({snapshot:async()=>{started();await gate;return snapshot;}}),key=randomUUID();const job=s.write('/api/v2/admin/live-rooms',{room:'1'},s.authorized,key);
    await ready;s.db.prepare("UPDATE user_admin_roles SET is_admin=0,revision=2 WHERE user_id='bob'").run();release();expect((await job).statusCode).toBe(403);expect(s.store.list()).toHaveLength(0);
    expect((await s.write('/api/v2/admin/live-rooms',{room:'1'},s.authorized,key)).statusCode).toBe(403);
  });
  it('enforces group admission for members while preserving administrator recovery',async()=>{
    const s=await setup(undefined,true);expect((await s.read('/api/v2/live')).json().code).toBe('GROUP_ACCESS_REQUIRED');expect((await s.read('/api/v2/live/5440/cover')).json().code).toBe('GROUP_ACCESS_REQUIRED');
    expect((await s.read('/api/v2/admin/live-rooms',s.bob)).statusCode).toBe(200);
  });
  it('proxies raster covers only for authorized current rooms, with no source URL in the public response',async()=>{
    const s=await setup();s.store.add(snapshot);s.store.lease('test',Date.now());
    const image=await s.read('/api/v2/live/5440/cover');expect(image.statusCode,image.body).toBe(200);expect(image.headers['content-type']).toBe('image/webp');expect(image.headers['cache-control']).toBe('no-store');
    expect((await s.read('/api/v2/live/5440/cover',{})).statusCode).toBe(401);s.store.delete(5440,1);expect((await s.read('/api/v2/live/5440/cover')).statusCode).toBe(404);expect(s.coverFetcher).toHaveBeenCalledOnce();
  });
});
