import { chmodSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { LiveStore, type Snapshot } from './live-store';
import { LiveMonitor, liveView, LIVE_STALE_MS } from './live-monitor';
import { LiveProviderError, type LiveHandlers, type LiveProvider } from './bilibili-provider';
import Database from 'better-sqlite3';

const initial:Snapshot={roomId:5440,uid:1,name:'主播',title:'標題',coverSource:'https://i0.hdslb.com/bfs/live/test.jpg',liveStatus:1,checkedAt:new Date(1000000).toISOString()};
const cleanups:(()=>void)[]=[];afterEach(()=>{for(const cleanup of cleanups.splice(0).reverse())cleanup();});
const drain=async()=>{await new Promise<void>(resolve=>setImmediate(resolve));};
function setup(){
  let time=1000000,fail=false,handlers:LiveHandlers|undefined,stops=0,calls=0;
  const store=new LiveStore();store.add(initial);cleanups.push(()=>store.close());
  const provider:LiveProvider={snapshot:async()=>{calls++;if(fail)throw new LiveProviderError('rate_limited');return{...initial,checkedAt:new Date(time).toISOString()};},connect:async(_id,_signal,next)=>{handlers=next;next.connected();return()=>{stops++;};}};
  const monitor=new LiveMonitor(store,provider,()=>time,()=>0);cleanups.push(()=>monitor.stop());
  return{store,monitor,provider,setTime:(value:number)=>time=value,setFail:()=>fail=true,handlers:()=>handlers!,calls:()=>calls,stops:()=>stops,view:()=>liveView(store,false,time)};
}
describe('live state reconciliation and isolated storage',()=>{
  it('upgrades schema 1 atomically while preserving rooms and receipts and refuses bot-side migration',()=>{
    const root=join(process.env.QGROUP_STAGE_DIR??tmpdir(),'live-v1-'+Date.now());mkdirSync(root,{mode:0o700});cleanups.push(()=>rmSync(root,{recursive:true,force:true}));
    const path=join(root,'live.sqlite3'),old=new Database(path);old.exec(`CREATE TABLE live_schema(version INTEGER NOT NULL);INSERT INTO live_schema VALUES(1);
      CREATE TABLE live_rooms(room_id INTEGER PRIMARY KEY,enabled INTEGER NOT NULL,position INTEGER NOT NULL,revision INTEGER NOT NULL,snapshot TEXT,error TEXT,connection TEXT NOT NULL DEFAULT 'disconnected',refresh_requested INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE live_receipts(actor TEXT NOT NULL,request_key TEXT NOT NULL,digest TEXT NOT NULL,result TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(actor,request_key));
      CREATE TABLE live_lease(id INTEGER PRIMARY KEY CHECK(id=1),owner TEXT NOT NULL,until_ms INTEGER NOT NULL);`);
    old.prepare('INSERT INTO live_rooms(room_id,enabled,position,revision,snapshot) VALUES(5440,1,3,5,?)').run(JSON.stringify(initial));old.close();
    // Legacy DB is private just like the deployed auxiliary store.
    chmodSync(path,0o600);expect(()=>new LiveStore(path,{existing:true})).toThrow('Unsupported');
    const store=new LiveStore(path);cleanups.push(()=>store.close());
    expect(store.get(5440)).toMatchObject({enabled:true,position:3,revision:5,snapshot:initial});expect(store.notifications()).toEqual({enabled:false,revision:1});
    store.lease('new',1000000);store.update(initial,'new',5,1000000);expect(store.outbox().claim(new Date(1000000),30,10)).toHaveLength(0);
  });
  it('persists room config, receipts, revisions and owner lease independently across restart',()=>{
    const path=join(process.env.QGROUP_STAGE_DIR??tmpdir(),'live-store-test-'+Date.now());mkdirSync(path,{mode:0o700});cleanups.push(()=>rmSync(path,{recursive:true,force:true}));
    const file=join(path,'live.sqlite3');let store=new LiveStore(file);const input={command:'add',room:'1'};
    store.mutate('admin','key',input,()=>store.add(initial),1000000);expect(store.lease('one',1000000)).toBe(true);store.close();store=new LiveStore(file);cleanups.push(()=>store.close());
    expect(store.list()).toHaveLength(1);expect(store.mutate('admin','key',input,()=>{throw Error('must replay');},1000000)).toMatchObject({roomId:5440,revision:1});
    expect(()=>store.receipt('admin','key',{room:'different'})).toThrow();expect(store.lease('two',1000001)).toBe(false);expect(store.lease('two',1030001)).toBe(true);
    expect(store.update({...initial,title:'late'},'one',1,1030001)).toBe(false);expect(()=>store.set(5440,2,false,1)).toThrow();store.set(5440,1,false,1);expect(store.get(5440)?.snapshot).toBeNull();
  });
  it('uses live, title and offline events immediately, reconciles HTTP, and never calls an error offline',async()=>{
    const s=setup();s.monitor.tick();await drain();expect(s.view().items).toHaveLength(1);const version=s.view().items[0]!.coverVersion;
    s.setTime(1000001);s.handlers().event({type:'live'});expect(s.view().items[0]!.coverVersion).not.toBe(version);
    s.handlers().event({type:'change',title:'新標題'});expect(s.view().items[0]?.title).toBe('新標題');
    s.handlers().event({type:'offline'});expect(s.view().items).toHaveLength(0);s.handlers().event({type:'live'});expect(s.view().items).toHaveLength(1);
    s.setFail();s.setTime(1000000+LIVE_STALE_MS+2);s.monitor.tick();await drain();expect(s.view()).toMatchObject({items:[],unavailable:1});expect(liveView(s.store,true,1000000+LIVE_STALE_MS+2).items[0]).toMatchObject({status:'unknown',error:'rate_limited',title:'新標題'});
  });
  it('discards responses older than an event or a disable/delete, and retires connections',async()=>{
    const s=setup();let release!:(snapshot:Snapshot)=>void;s.provider.snapshot=()=>new Promise(resolve=>release=resolve);s.monitor.tick();await drain();s.handlers().event({type:'offline'});release({...initial,liveStatus:1});await drain();expect(s.store.get(5440)?.snapshot?.liveStatus).toBe(0);
    s.setTime(1005000);s.monitor.tick();await drain();s.store.set(5440,1,false,0);s.monitor.tick();release({...initial,title:'late'});await drain();expect(s.store.get(5440)?.snapshot).toBeNull();expect(s.stops()).toBe(1);
    s.store.set(5440,2,true,0);s.monitor.tick();await drain();s.store.delete(5440,3);s.monitor.tick();release(initial);await drain();expect(s.store.list()).toHaveLength(0);
  });
  it('elects one scheduler and stops late writes after ownership is lost',async()=>{
    const s=setup();let release!:(snapshot:Snapshot)=>void;s.provider.snapshot=()=>new Promise(resolve=>release=resolve);
    const second=new LiveMonitor(s.store,s.provider,()=>1030001,()=>0);cleanups.push(()=>second.stop());s.monitor.tick();await drain();
    second.tick();await drain();s.monitor.tick();expect(s.stops()).toBe(1);release(initial);await drain();expect(s.store.owns(s.monitor.owner,1000000)).toBe(false);
  });
});
