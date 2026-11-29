import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, migrateDatabase, REBUILD_SCHEMA_VERSION } from '@qgroup/database';
import { createApp } from './app';
import { fixture } from '../testsupport/fixture';
import { createSongSearch, createSongArtwork } from './activity-playlist';

const origin='https://rebuild.example',cleanups:(()=>Promise<unknown>)[]=[];
afterEach(async()=>{for(const close of cleanups.splice(0).reverse())await close();vi.unstubAllGlobals();});
async function setup(){
  const db=openDatabase(':memory:');fixture(db);
  db.exec("INSERT INTO attendees(id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES('alice-self','karaoke','alice','alice','本人','self','confirmed','before','before'),('bob-self','karaoke','alice','bob','候補','self','waiting','before','before'),('alice-guest','karaoke','alice',NULL,'同行','manager','confirmed','before','before');");
  const app=createApp({db,origin,now:()=>new Date('2026-11-28T08:00:00Z'),pairedBackupScheduling:false});cleanups.push(async()=>{await app.close();db.close();});
  async function headers(user:string){const cookie='kanban_session=fixture-'+user;const session=(await app.inject({url:'/api/v2/session',headers:{cookie}})).json();return {cookie,origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf};}
  const alice=await headers('alice'),bob=await headers('bob');
  const read=(h:Record<string,string>=alice,id='karaoke')=>app.inject({url:'/api/v2/activities/'+id+'/playlist',headers:h});
  const write=(input:Record<string,unknown>,h:Record<string,string>=alice,key=randomUUID(),id='karaoke')=>app.inject({method:'POST',url:'/api/v2/activities/'+id+'/playlist',headers:{...h,'idempotency-key':key},payload:input});
  async function enable(){const result=await write({command:'settings',revision:0,enabled:true,locked:false});expect(result.statusCode).toBe(200);}
  async function add(title='夜に駆ける',h=alice){const current=(await read(h)).json();const result=await write({command:'add',revision:current.revision,song:{title,artist:'YOASOBI',version:''}},h);expect(result.statusCode).toBe(200);return result.json().songId as string;}
  return {db,app,alice,bob,read,write,enable,add};
}
describe('event playlist',()=>{
  it('keeps settings private to schedule managers, retains invitation visibility and rejects stale scope/CSRF',async()=>{
    const s=await setup();expect((await s.write({command:'settings',revision:0,enabled:true,locked:false},s.bob)).statusCode).toBe(403);
    expect((await s.read(s.bob,'invite')).statusCode).toBe(404);
    expect((await s.read({...s.alice,'x-account-scope':'stale'})).statusCode).toBe(409);
    expect((await s.write({command:'settings',revision:0,enabled:true,locked:false},{...s.alice,'x-csrf-token':'invalid'})).statusCode).toBe(403);
    s.db.exec("INSERT INTO event_roles VALUES('helper','karaoke','bob','[\"schedule\"]','before')");expect((await s.write({command:'settings',revision:0,enabled:true,locked:false},s.bob)).statusCode).toBe(200);
  });
  it('separates member proposals, approval and duplicate detection without changing roster or bot work',async()=>{
    const s=await setup();const before=['events','attendees','bot_outbox','music_selections'].map(t=>s.db.prepare('SELECT * FROM '+t).all());
    await s.enable();const songId=await s.add('夜に駆ける',s.bob);
    expect((await s.read()).json().songs[0].status).toBe('proposed');expect((await s.read({})).json().songs).toEqual([]);
    expect((await s.write({command:'reply',songId,attendeeId:'bob-self',revision:0,level:'yes',wants:true},s.bob)).statusCode).toBe(409);
    const config=(await s.read()).json();expect((await s.write({command:'decide',revision:config.revision,songId,selected:true})).statusCode).toBe(200);
    expect(await s.add(' 夜に駆ける ')).toBe(songId);expect((await s.read()).json().songs).toHaveLength(1);
    expect(['events','attendees','bot_outbox','music_selections'].map(t=>s.db.prepare('SELECT * FROM '+t).all())).toEqual(before);
  });
  it('binds responses to each attendee, permits unclaimed guests, and separates waiting/withdrawn statistics',async()=>{
    const s=await setup();await s.enable();const songId=await s.add();
    expect((await s.write({command:'reply',songId,attendeeId:'bob-self',revision:0,level:'yes',wants:true})).statusCode).toBe(403);
    for(const [attendeeId,h,level] of [['alice-self',s.alice,'no'],['alice-guest',s.alice,'partial'],['bob-self',s.bob,'yes']] as const)expect((await s.write({command:'reply',songId,attendeeId,revision:0,level,wants:true},h)).statusCode).toBe(200);
    expect((await s.read()).json().songs[0].counts).toEqual({yes:0,partial:1,no:1,unknown:0,wants:2,waitingYes:1,waitingWants:1});
    const anon=(await s.read({})).json();expect(anon.people).toEqual([]);expect(anon.songs[0].replies).toEqual([]);
    s.db.exec("UPDATE attendees SET status='withdrawn' WHERE id='alice-guest'");expect((await s.read()).json().songs[0].counts.partial).toBe(0);
    s.db.exec("UPDATE attendees SET user_id=NULL WHERE id='bob-self';UPDATE attendees SET user_id='bob',manager_id='bob' WHERE id='alice-guest';UPDATE attendees SET status='confirmed' WHERE id='alice-guest'");
    expect((await s.write({command:'reply',songId,attendeeId:'alice-guest',revision:1,level:'yes',wants:false})).statusCode).toBe(403);
  });
  it('rejects another event attendee and detects simultaneous response edits',async()=>{
    const s=await setup();await s.enable();const songId=await s.add();
    s.db.exec("INSERT INTO attendees(id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES('other','listen','alice','alice','別場','self','confirmed','before','before')");
    expect((await s.write({command:'reply',songId,attendeeId:'other',revision:0,level:'yes',wants:false})).statusCode).toBe(403);
    const body={command:'reply',songId,attendeeId:'alice-self',revision:0,level:'yes',wants:false};expect((await s.write(body)).statusCode).toBe(200);expect((await s.write({...body,wants:true})).statusCode).toBe(409);
  });
  it('replays exact requests once, including removed proposals, and revalidates revoked manager rights',async()=>{
    const s=await setup();await s.enable();const songId=await s.add('投稿',s.bob),revision=(await s.read()).json().revision;
    const body={command:'remove',revision,songId},key=randomUUID(),first=await s.write(body,s.bob,key);expect(first.statusCode).toBe(200);expect((await s.write(body,s.bob,key)).json()).toEqual(first.json());
    expect((await s.write({...body,songId:'different'},s.bob,key)).statusCode).toBe(403);
    s.db.exec("INSERT INTO event_roles VALUES('helper','karaoke','bob','[\"schedule\"]','before')");
    const settings={command:'settings',revision:(await s.read()).json().revision,enabled:true,locked:true},managerKey=randomUUID();expect((await s.write(settings,s.bob,managerKey)).statusCode).toBe(200);
    s.db.exec("DELETE FROM event_roles WHERE id='helper'");expect((await s.write(settings,s.bob,managerKey)).statusCode).toBe(403);
  });
  it('rolls back business writes when receipts cannot be saved',async()=>{
    const s=await setup();await s.enable();const revision=(await s.read()).json().revision;s.db.exec("CREATE TRIGGER fail_receipt BEFORE INSERT ON request_results BEGIN SELECT RAISE(ABORT,'test failure'); END");
    expect((await s.write({command:'add',revision,song:{title:'失敗歌曲'}})).statusCode).toBe(500);expect((await s.read()).json().songs).toEqual([]);expect((await s.read()).json().revision).toBe(revision);
  });
  it('locks mutations while preserving reads and independent signup deadlines',async()=>{
    const s=await setup();await s.enable();s.db.exec("UPDATE events SET deadline='2020-01-01',registration_open=0 WHERE id='karaoke'");const songId=await s.add();
    let revision=(await s.read()).json().revision;expect((await s.write({command:'settings',revision,enabled:true,locked:true})).statusCode).toBe(200);
    expect((await s.write({command:'reply',songId,attendeeId:'alice-self',revision:0,level:'yes',wants:false})).statusCode).toBe(409);
    revision=(await s.read()).json().revision;expect((await s.write({command:'settings',revision,enabled:true,locked:false})).statusCode).toBe(200);
    s.db.exec("UPDATE events SET lifecycle='ended' WHERE id='karaoke'");expect((await s.write({command:'reply',songId,attendeeId:'alice-self',revision:0,level:'yes',wants:false})).statusCode).toBe(409);expect((await s.read()).json().songs).toHaveLength(1);
  });
  it('orders selected songs and copies songs without copying replies or altering the source',async()=>{
    const s=await setup();await s.enable();const first=await s.add('一'),second=await s.add('二');let revision=(await s.read()).json().revision;
    expect((await s.write({command:'move',revision,songId:second,direction:'up'})).statusCode).toBe(200);expect((await s.read()).json().songs.map((s:{id:string})=>s.id)).toEqual([second,first]);
    expect((await s.write({command:'reply',songId:first,attendeeId:'alice-self',revision:0,level:'yes',wants:true})).statusCode).toBe(200);
    expect((await s.write({command:'settings',revision:0,enabled:true,locked:false},s.alice,randomUUID(),'listen')).statusCode).toBe(200);
    expect((await s.write({command:'copy',revision:1,sourceEventId:'karaoke'},s.alice,randomUUID(),'listen')).statusCode).toBe(200);const copy=(await s.read(s.alice,'listen')).json();expect(copy.songs.map((s:{title:string})=>s.title)).toEqual(['二','一']);expect(copy.songs.every((s:{replies:unknown[]})=>s.replies.length===0)).toBe(true);
    expect((await s.write({command:'copy',revision:copy.revision,sourceEventId:'invite'},s.bob,randomUUID(),'listen')).statusCode).toBe(404);
  });
  it('erases individual responses and submission attribution when the account closes',async()=>{
    const s=await setup();await s.enable();const songId=await s.add('投稿',s.bob);let revision=(await s.read()).json().revision;await s.write({command:'decide',revision,songId,selected:true});
    await s.write({command:'reply',songId,attendeeId:'bob-self',revision:0,level:'yes',wants:true},s.bob);
    s.db.exec("INSERT INTO privacy_requests VALUES('closed','bob','shared_review','before','before','')");
    expect(s.db.prepare('SELECT * FROM activity_song_replies').all()).toEqual([]);expect((s.db.prepare('SELECT submitted_by FROM activity_songs').get() as {submitted_by:null}).submitted_by).toBeNull();expect((await s.read({})).json().songs).toHaveLength(1);
  });
  it('resumes a rollback marker without dropping playlist data and refuses mismatched retained objects',async()=>{
    const s=await setup();await s.enable();const songId=await s.add();
    await s.write({command:'reply',songId,attendeeId:'alice-self',revision:0,level:'yes',wants:true});
    const before=['activity_playlists','activity_songs','activity_song_replies','attendees','bot_outbox'].map(t=>s.db.prepare('SELECT * FROM '+t).all());
    s.db.exec('UPDATE rebuild_schema SET version=15');migrateDatabase(s.db);
    expect(['activity_playlists','activity_songs','activity_song_replies','attendees','bot_outbox'].map(t=>s.db.prepare('SELECT * FROM '+t).all())).toEqual(before);
    s.db.exec('UPDATE rebuild_schema SET version=15;DROP INDEX activity_songs_event');
    expect(()=>migrateDatabase(s.db)).toThrow(/Retained playlist schema differs/);
    expect(s.db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({version:15});
  });
  it('migrates v15 additively and is idempotent',()=>{
    const db=openDatabase(':memory:');fixture(db);const before=db.prepare('SELECT * FROM events').all();
    db.exec('DROP TRIGGER activity_playlist_account_erasure;DROP TABLE activity_song_replies;DROP TABLE activity_songs;DROP TABLE activity_playlists;UPDATE rebuild_schema SET version=15;');
    migrateDatabase(db);migrateDatabase(db);expect(db.prepare('SELECT version FROM rebuild_schema').get()).toEqual({version:REBUILD_SCHEMA_VERSION});expect(db.prepare('SELECT * FROM events').all()).toEqual(before);expect(db.pragma('foreign_key_check')).toEqual([]);db.close();
  });
});
describe('public song metadata search',()=>{
  it('uses a fixed Japanese music endpoint, validates results and caches repeated searches',async()=>{
    let calls=0;const artworkUrl='https://is1-ssl.mzstatic.com/image/thumb/Music/cover/100x100bb.jpg';const search=createSongSearch((async(url:URL)=>{calls++;expect(url.origin).toBe('https://itunes.apple.com');expect(url.searchParams.get('country')).toBe('JP');return new Response(JSON.stringify({results:[{trackId:42,trackName:'夜に駆ける',artistName:'YOASOBI',trackTimeMillis:240000,artworkUrl100:artworkUrl}]}));}) as typeof fetch);
    expect((await search('YOASOBI')).songs[0]).toEqual({title:'夜に駆ける',artist:'YOASOBI',version:'',sourceId:'42',durationMs:240000,artworkUrl});await search('yoasobi');expect(calls).toBe(1);
  });
  it('degrades to manual input on API failure or malformed results',async()=>{
    for(const fetcher of [async()=>new Response('no',{status:503}),async()=>new Response('{"results":[{"bad":"data"}]}')]){const result=await createSongSearch(fetcher as typeof fetch)('歌曲');expect(result.available).toBe(false);expect(result.songs).toEqual([]);expect(result.message).toContain('手動');}
  });
  it('keeps songs searchable when artwork is missing or unsafe',async()=>{
    for(const artworkUrl100 of [undefined,null,'https://example.com/cover.jpg','https://is1-ssl.mzstatic.com.evil.test/image/cover.jpg','javascript:alert(1)']){
      const result=await createSongSearch((async()=>new Response(JSON.stringify({results:[{trackId:42,trackName:'歌',artistName:'歌手',artworkUrl100}]}))) as typeof fetch)('歌曲');
      expect(result.available).toBe(true);expect(result.songs[0]?.artworkUrl).toBeNull();
    }
  });
});
describe('playlist artwork',()=>{
  it('batches only numeric IDs, shares concurrent lookups and caches missing covers',async()=>{
    const url='https://is2-ssl.mzstatic.com/image/thumb/Music/cover/100x100bb.jpg';let calls=0;
    const artwork=createSongArtwork((async(input:URL)=>{calls++;expect(input.origin+input.pathname).toBe('https://itunes.apple.com/lookup');expect(input.searchParams.get('id')).toBe('42,43');expect(input.searchParams.get('country')).toBe('JP');await Promise.resolve();return new Response(JSON.stringify({results:[{trackId:42,artworkUrl100:url},{trackId:999,artworkUrl100:url}]}));}) as typeof fetch);
    const [first,second]=await Promise.all([artwork(['42','43','42','https://evil.test']),artwork(['42'])]);
    expect(first.songs).toEqual([{sourceId:'42',artworkUrl:url},{sourceId:'43',artworkUrl:null}]);expect(second.songs).toEqual([first.songs[0]]);
    await artwork(['43','42']);expect(calls).toBe(1);
  });
  it('does not fetch an empty list and can recover from provider failure',async()=>{
    let calls=0;const artwork=createSongArtwork((async()=>{calls++;return calls===1?new Response('unavailable',{status:503}):new Response(JSON.stringify({results:[{trackId:42,artworkUrl100:'https://is1-ssl.mzstatic.com/image/cover.jpg'}]}));}) as typeof fetch);
    expect(await artwork([])).toEqual({songs:[]});expect(calls).toBe(0);
    expect((await artwork(['42'])).songs[0]?.artworkUrl).toBeNull();expect((await artwork(['42'])).songs[0]?.artworkUrl).toContain('mzstatic.com');expect(calls).toBe(2);
  });
  it('follows playlist visibility and scope, without exposing private proposals or modifying bot work',async()=>{
    const calls:string[]=[];vi.stubGlobal('fetch',async(url:URL)=>{calls.push(url.searchParams.get('id')??'');return new Response(JSON.stringify({results:[]}));});
    const s=await setup(),before=s.db.prepare('SELECT * FROM bot_outbox').all();await s.enable();
    await s.write({command:'add',revision:1,song:{title:'正式歌',sourceId:'42'}});await s.write({command:'add',revision:2,song:{title:'投稿歌',sourceId:'43'}},s.bob);
    const get=(headers:Record<string,string>,id='karaoke')=>s.app.inject({url:'/api/v2/activities/'+id+'/playlist/artwork',headers});
    expect((await get({})).json().songs).toEqual([{sourceId:'42',artworkUrl:null}]);expect(calls).toEqual(['42']);
    expect((await get(s.bob)).json().songs.map((song:{sourceId:string})=>song.sourceId)).toEqual(['42','43']);expect(calls).toEqual(['42','43']);
    expect((await get({...s.alice,'x-account-scope':'stale'})).statusCode).toBe(409);expect((await get(s.bob,'invite')).statusCode).toBe(404);expect(calls).toEqual(['42','43']);
    expect(s.db.prepare('SELECT * FROM bot_outbox').all()).toEqual(before);
    const csp=String((await get({})).headers['content-security-policy']);expect(csp).toMatch(/img-src[^;]*https:\/\/\*\.mzstatic\.com/);expect(csp).not.toMatch(/connect-src[^;]*mzstatic/);
  });
});
