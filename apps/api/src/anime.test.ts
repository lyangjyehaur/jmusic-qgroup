import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, migrateDatabase, REBUILD_SCHEMA_VERSION } from '@qgroup/database';
import { createApp } from './app';
import { fixture } from '../testsupport/fixture';
import { createAnimeProvider, parseAnimeTheme, type AnimeProvider } from './anime-provider';
import { hash } from './security';
import { AnimeMetadata } from '@qgroup/contracts';

const origin='https://rebuild.example',cleanups:(()=>Promise<unknown>)[]=[];
afterEach(async()=>{for(const close of cleanups.splice(0).reverse())await close();});
const standard=AnimeMetadata.parse({sourceId:328609,title:'孤独摇滚！',originalTitle:'ぼっち・ざ・ろっく！',aliases:['Bocchi the Rock!'],airDate:'2022-10-08',format:'TV',episodes:12,summary:'作品簡介',posterUrl:'https://lain.bgm.tv/pic/cover/l/e2/e7/328609_2EHLJ.jpg'});
const provider:AnimeProvider={search:async()=>[standard],subject:async sourceId=>({entry:{...standard,sourceId},related:[{sourceId:537409,title:'第二季',relation:'续集'}]}),themeSearch:async()=>[{sourceId:47917,title:'Bocchi the Rock!',originalTitle:'ぼっち・ざ・ろっく！',year:2022,format:'TV'}],themes:async sourceId=>({candidate:{sourceId,title:'Bocchi the Rock!',originalTitle:'ぼっち・ざ・ろっく！',year:2022,format:'TV'},songs:[{title:'青春コンプレックス',artist:'結束バンド',version:'',role:'OP',sequence:1,note:'eps 1-12'}]})};
async function setup(custom=provider){
 const db=openDatabase(':memory:');fixture(db);const app=createApp({db,origin,animeProvider:custom,pairedBackupScheduling:false,musicTrendSampling:false});
 cleanups.push(async()=>{await app.close();db.close();});
 async function headers(user:string){const cookie='kanban_session=fixture-'+user;const session=(await app.inject({url:'/api/v2/session',headers:{cookie}})).json();return{cookie,origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf};}
 const alice=await headers('alice'),bob=await headers('bob');
 const read=(path='/api/v2/me/anime',h:Record<string,string>=alice)=>app.inject({url:path,headers:h});
 const write=(path:string,input:unknown,h:Record<string,string>=alice,key=randomUUID())=>app.inject({method:'POST',url:path,headers:{...h,'idempotency-key':key},payload:input as object});
 async function add(withExistingSong=true){const r=await write('/api/v2/anime',{command:'import',sourceId:328609,confirm:true});expect(r.statusCode,r.body).toBe(200);const entryId=r.json().id as string;
 // Existing catalog fixtures keep revision zero; fresh import tests opt out.
 if(withExistingSong){db.prepare('INSERT INTO anime_songs VALUES(?,?,?,?,?,NULL)').run('s_existing',hash(JSON.stringify(['青春コンプレックス','結束バンド',''])),'青春コンプレックス','結束バンド','');db.prepare('INSERT INTO anime_themes VALUES(?,?,?,?,?,?)').run(entryId,'s_existing','OP',1,'eps 1-12','https://bgm.tv/subject/328609');}
 return entryId;}
 return{db,app,alice,bob,read,write,add};
}
describe('anime module',()=>{
 it('imports standard metadata, preserves relations and reuses the same shared entry without preferences',async()=>{
  const s=await setup(),before=['events','attendees','music_selections','bot_outbox'].map(t=>s.db.prepare('SELECT * FROM '+t).all());
  const entryId=await s.add(false);expect((await s.read('/api/v2/anime',{})).json().entries[0]).toMatchObject(standard);
  const duplicate=await s.write('/api/v2/anime',{command:'import',sourceId:328609,confirm:true},s.bob);expect(duplicate.json()).toMatchObject({id:entryId,duplicate:true});
  expect((await s.read()).json()).toEqual({shared:false,revision:0,preferences:[],skills:[]});
  expect((await s.read('/api/v2/anime/'+entryId)).json()).toMatchObject({canEdit:true,related:[{sourceId:537409}],songs:[]});
  expect((await s.read('/api/v2/anime/'+entryId,s.bob)).json().canEdit).toBe(false);
  expect((await s.read('/api/v2/anime/'+entryId,{})).json().canEdit).toBe(false);
  expect(['events','attendees','music_selections','bot_outbox'].map(t=>s.db.prepare('SELECT * FROM '+t).all())).toEqual(before);
 });
 it('counts only shared viewing records for members and hides counts from guests and stale scopes',async()=>{
  const s=await setup(),entryId=await s.add();
  const count=async(h=s.alice)=>(await s.read('/api/v2/anime',h)).json().entries[0].viewerCount;
  await s.write('/api/v2/me/anime',{command:'watch',entryId,status:'completed',liking:0,progress:null,revision:0});
  await s.write('/api/v2/me/anime',{command:'watch',entryId,status:'paused',liking:0,progress:null,revision:0},s.bob);
  expect(await count()).toBe(0);await s.write('/api/v2/me/anime',{command:'sharing',shared:true,revision:0});expect(await count()).toBe(1);
  expect(await count({}as typeof s.alice)).toBeNull();expect((await s.read('/api/v2/anime',{...s.alice,'x-account-scope':'stale'})).statusCode).toBe(409);
  await s.write('/api/v2/me/anime',{command:'sharing',shared:true,revision:0},s.bob);expect(await count()).toBe(2);
  await s.write('/api/v2/me/anime',{command:'watch',entryId,status:'planned',liking:3,progress:null,revision:1},s.bob);expect(await count()).toBe(1);
  await s.write('/api/v2/me/anime',{command:'watch',entryId,status:'watching',liking:0,progress:1,revision:2},s.bob);expect(await count()).toBe(2);
  await s.write('/api/v2/me/anime',{command:'sharing',shared:false,revision:1},s.bob);expect(await count()).toBe(1);
  s.db.prepare("INSERT INTO privacy_requests(id,user_id,status,created_at,updated_at) VALUES('viewer-erasure','alice','completed','now','now')").run();expect(await count(s.bob)).toBe(0);
 });
 it.each(['metadata','source','themes','song','link-music','remove-song'] as const)('allows administrators to maintain another creator\'s entry with %s and revokes that access immediately',async command=>{
  const s=await setup(),entryId=await s.add(),song=(await s.read('/api/v2/anime/'+entryId)).json().songs[0];
  await s.write('/api/v2/me/anime',{command:'watch',entryId,status:'completed',liking:2,progress:3,revision:0});
  await s.write('/api/v2/me/anime',{command:'skill',songId:song.id,level:'yes',revision:0});
  const personal=()=>['anime_preferences','anime_song_skills','anime_sharing'].map(table=>s.db.prepare('SELECT * FROM '+table).all()),before=personal();
  const commands={
   metadata:{command:'metadata',title:'管理員修正',originalTitle:standard.originalTitle,aliases:[],airDate:standard.airDate,format:'TV',episodes:12},
   source:{command:'source',sourceId:328609,confirm:true},
   themes:{command:'themes',sourceId:'bgm_328609',selectedKeys:(await s.read('/api/v2/anime/'+entryId+'/theme-preview?sourceId=bgm_328609')).json().songs.map((song:{selectionKey:string})=>song.selectionKey),confirm:true},
   song:{command:'song',title:'管理員補充',artist:'歌手',version:'',role:'insert',sequence:1,note:''},
   'link-music':{command:'link-music',songId:song.id,musicEntryId:'sub-0'},
   'remove-song':{command:'remove-song',songId:song.id,role:'OP',sequence:1},
  },input={...commands[command],revision:0},path='/api/v2/anime/'+entryId,key=randomUUID();
  expect((await s.write(path,input,s.bob)).statusCode).toBe(403);
  s.db.prepare("INSERT INTO user_admin_roles VALUES('bob',1,0,'test')").run();
  expect((await s.read(path,s.bob)).json().canEdit).toBe(true);
  const result=await s.write(path,input,s.bob,key);expect(result.statusCode,result.body).toBe(200);
  expect(result.json().revision).toBe(1);expect(s.db.prepare('SELECT creator_id FROM anime_entries WHERE id=?').get(entryId)).toEqual({creator_id:'alice'});
  expect(personal()).toEqual(before);expect((await s.read(path,s.alice)).json().canEdit).toBe(true);
  s.db.prepare("UPDATE user_admin_roles SET is_admin=0,revision=revision+1 WHERE user_id='bob'").run();
  expect((await s.read(path,s.bob)).json().canEdit).toBe(false);
  expect((await s.write(path,input,s.bob,key)).statusCode).toBe(403);
 });
 it('rechecks administrator access after public metadata returns and before committing changes',async()=>{
  let waiting=false,started!:()=>void,release!:()=>void;
  const captured=new Promise<void>(resolve=>started=resolve),gate=new Promise<void>(resolve=>release=resolve);
  const s=await setup({...provider,subject:async sourceId=>{if(waiting){started();await gate;}return provider.subject(sourceId);}}),entryId=await s.add();
  s.db.prepare("INSERT INTO user_admin_roles VALUES('bob',1,0,'test')").run();waiting=true;
  const before=s.db.prepare('SELECT * FROM anime_entries WHERE id=?').get(entryId),key=randomUUID();
  const request=s.write('/api/v2/anime/'+entryId,{command:'source',revision:0,sourceId:328609,confirm:true},s.bob,key);
  try{
   await captured;s.db.prepare("UPDATE user_admin_roles SET is_admin=0,revision=1 WHERE user_id='bob'").run();release();
   expect((await request).statusCode).toBe(403);expect(s.db.prepare('SELECT * FROM anime_entries WHERE id=?').get(entryId)).toEqual(before);
   expect(s.db.prepare('SELECT 1 FROM request_results WHERE user_id=? AND request_key=?').get('bob',key)).toBeUndefined();
  }finally{release();}
 });
 it('uses the selected subject ID for songs and rejects other seasons before contacting the provider',async()=>{
  const calls:(number|string)[]=[];const s=await setup({...provider,themes:async sourceId=>{calls.push(sourceId);return provider.themes(sourceId);}}),entryId=await s.add(false);
  expect(calls).toEqual([]);
  expect((await s.read('/api/v2/anime/'+entryId+'/theme-preview?sourceId=bgm_1424')).statusCode).toBe(409);
  expect((await s.write('/api/v2/anime/'+entryId,{command:'themes',revision:0,sourceId:'bocchi_the_rock',confirm:true})).statusCode).toBe(409);
  expect((await s.write('/api/v2/anime/'+entryId,{command:'themes',revision:0,sourceId:47917,confirm:true})).statusCode).toBe(409);
  expect(calls).toEqual([]);expect((await s.read('/api/v2/anime/'+entryId)).json().songs).toHaveLength(0);
 });
 it('keeps the anime when songs are unavailable and rejects mismatched provider responses',async()=>{
  const s=await setup({...provider,themes:async()=>{throw Error('offline');}}),entryId=await s.add(false);
  expect((await s.read('/api/v2/anime/'+entryId)).json().songs).toEqual([]);
  expect((await s.read('/api/v2/anime/'+entryId+'/theme-preview?sourceId=bgm_328609')).json().available).toBe(false);
  const wrong=await setup({...provider,themes:async()=>provider.themes('bgm_1424')}),wrongId=await wrong.add(false);
  expect((await wrong.read('/api/v2/anime/'+wrongId)).json().songs).toEqual([]);
  expect((await wrong.write('/api/v2/anime/'+wrongId,{command:'themes',revision:0,sourceId:'bgm_328609',selectedKeys:['a'.repeat(64)],confirm:true})).statusCode).toBe(503);
  expect((await wrong.read('/api/v2/anime/'+wrongId+'/theme-preview?sourceId=bgm_328609')).json().available).toBe(false);
 });
 it('refreshes the same songs without losing manual songs, music links or singing marks',async()=>{
  const s=await setup(),entryId=await s.add();const song=(await s.read('/api/v2/anime/'+entryId)).json().songs[0];
  await s.write('/api/v2/me/anime',{command:'skill',songId:song.id,level:'yes',revision:0});
  s.db.prepare("INSERT INTO music_entries(id,name,kind) VALUES('anime-linked','歌曲','sub')").run();
  await s.write('/api/v2/anime/'+entryId,{command:'link-music',revision:0,songId:song.id,musicEntryId:'anime-linked'});
  await s.write('/api/v2/anime/'+entryId,{command:'song',revision:1,title:'手動插入曲',artist:'歌手',version:'',role:'insert',sequence:1,note:'12'});
  expect((await s.write('/api/v2/anime/'+entryId,{command:'source',revision:2,sourceId:328609,confirm:true})).statusCode).toBe(200);
  const songs=(await s.read('/api/v2/anime/'+entryId)).json().songs;expect(songs).toHaveLength(2);expect(songs[0]).toMatchObject({id:song.id,musicEntryId:'anime-linked'});expect(songs[1].title).toBe('手動插入曲');
  expect((await s.read()).json().skills).toEqual([{songId:song.id,level:'yes',revision:1}]);
 });
 it('keeps watching, liking, progress and singing separate and rejects stale or foreign writes',async()=>{
  const s=await setup(),entryId=await s.add();
  const watch={command:'watch',entryId,status:'completed',liking:0,progress:12,revision:0};
  expect((await s.write('/api/v2/me/anime',watch)).statusCode).toBe(200);
  expect((await s.read('/api/v2/me/anime',s.bob)).json().preferences).toEqual([]);
  expect((await s.write('/api/v2/me/anime',watch)).statusCode).toBe(409);
  expect((await s.write('/api/v2/me/anime',{...watch,revision:1,progress:13})).statusCode).toBe(400);
  expect((await s.write('/api/v2/me/anime',{...watch,revision:1,userId:'bob'})).statusCode).toBe(400);
  expect((await s.write('/api/v2/me/anime',watch,{...s.alice,'x-account-scope':'old'})).statusCode).toBe(409);
  expect((await s.write('/api/v2/me/anime',watch,{...s.alice,'x-csrf-token':'invalid'})).statusCode).toBe(403);
  expect((await s.write('/api/v2/anime/'+entryId,{command:'song',revision:0,title:'青春コンプレックス',artist:'結束バンド',version:'',role:'OP',sequence:1,note:''},s.bob)).statusCode).toBe(403);
  expect((await s.read('/api/v2/anime/search?term=test',{})).statusCode).toBe(401);
  expect((await s.read('/api/v2/me/anime',{})).statusCode).toBe(401);
 });
 it('imports slug-based theme sources, records attribution and rejects unsafe source identifiers',async()=>{
  const s=await setup(),created=await s.write('/api/v2/anime',{command:'manual',title:'手動作品',originalTitle:'',aliases:[],airDate:'',format:'TV',episodes:12}),entryId=created.json().id;
  const preview=await s.read('/api/v2/anime/'+entryId+'/theme-preview?sourceId=bocchi_the_rock');expect(preview.statusCode).toBe(200);expect(preview.json().candidate.sourceId).toBe('bocchi_the_rock');
  const imported=await s.write('/api/v2/anime/'+entryId,{command:'themes',revision:0,sourceId:'bocchi_the_rock',selectedKeys:preview.json().songs.map((song:{selectionKey:string})=>song.selectionKey),confirm:true});expect(imported.statusCode,imported.body).toBe(200);
  expect((await s.read('/api/v2/anime/'+entryId)).json().songs).toMatchObject([{sourceUrl:'https://animethemes.moe/anime/bocchi_the_rock'}]);
  expect((await s.write('/api/v2/anime/'+entryId,{command:'themes',revision:1,sourceId:'../../bad',confirm:true})).statusCode).toBe(400);
 });
 it('preserves song identity across uses, imported themes, removed links and musical entry deletion',async()=>{
  const s=await setup(),entryId=await s.add();
  expect((await s.write('/api/v2/anime/'+entryId,{command:'themes',revision:0,sourceId:'bgm_328609',selectedKeys:(await s.read('/api/v2/anime/'+entryId+'/theme-preview?sourceId=bgm_328609')).json().songs.map((song:{selectionKey:string})=>song.selectionKey),confirm:true})).statusCode).toBe(200);
  const song=(await s.read('/api/v2/anime/'+entryId)).json().songs[0];
  expect((await s.write('/api/v2/me/anime',{command:'skill',songId:song.id,level:'partial',revision:0})).statusCode).toBe(200);
  expect((await s.write('/api/v2/anime/'+entryId,{command:'song',revision:1,title:'青春コンプレックス',artist:'結束バンド',version:'',role:'insert',sequence:1,note:'12'})).statusCode).toBe(200);
  expect((await s.read('/api/v2/anime/'+entryId)).json().songs.map((x:{id:string})=>x.id)).toEqual([song.id,song.id]);
  expect((await s.write('/api/v2/anime/'+entryId,{command:'remove-song',revision:2,songId:song.id,role:'OP',sequence:1})).statusCode).toBe(200);
  expect((await s.read()).json().skills[0]).toMatchObject({songId:song.id,level:'partial'});
  s.db.prepare("INSERT INTO music_entries(id,name,kind) VALUES('anime-test-song','歌曲','sub')").run();
  expect((await s.write('/api/v2/anime/'+entryId,{command:'link-music',revision:3,songId:song.id,musicEntryId:'anime-test-song'})).statusCode).toBe(200);
  s.db.prepare("DELETE FROM music_entries WHERE id='anime-test-song'").run();expect((await s.read('/api/v2/anime/'+entryId)).json().songs[0].musicEntryId).toBeNull();
  expect(s.db.pragma('foreign_key_check')).toEqual([]);
 });
 it('matches only opted-in active accounts and qualifying records, without exposing identifiers or notes',async()=>{
  const s=await setup(),entryId=await s.add();
  for(const h of[s.alice,s.bob])expect((await s.write('/api/v2/me/anime',{command:'watch',entryId,status:'completed',liking:2,progress:null,revision:0},h)).statusCode).toBe(200);
  expect((await s.read('/api/v2/anime/matches')).json().matches).toEqual([]);
  for(const h of[s.alice,s.bob])expect((await s.write('/api/v2/me/anime',{command:'sharing',shared:true,revision:0},h)).statusCode).toBe(200);
  let matches=(await s.read('/api/v2/anime/matches')).json();expect(matches.matches).toHaveLength(1);expect(matches.matches[0].anime[0].bothLiked).toBe(true);
  expect(Object.keys(matches.matches[0]).sort()).toEqual(['anime','musicProfileId','name','songs']);
  expect((await s.write('/api/v2/me/anime',{command:'watch',entryId,status:'planned',liking:0,progress:null,revision:1},s.bob)).statusCode).toBe(200);expect((await s.read('/api/v2/anime/matches')).json().matches).toEqual([]);
  expect((await s.write('/api/v2/anime/'+entryId,{command:'themes',revision:0,sourceId:'bgm_328609',selectedKeys:(await s.read('/api/v2/anime/'+entryId+'/theme-preview?sourceId=bgm_328609')).json().songs.map((song:{selectionKey:string})=>song.selectionKey),confirm:true})).statusCode).toBe(200);
  const songId=(await s.read('/api/v2/anime/'+entryId)).json().songs[0].id;
  for(const[h,level]of[[s.alice,'yes'],[s.bob,'partial']]as const)await s.write('/api/v2/me/anime',{command:'skill',songId,level,revision:0},h);
  matches=(await s.read('/api/v2/anime/matches')).json();expect(matches.matches[0].songs).toHaveLength(1);expect(matches.matches[0].anime).toEqual([]);
  await s.write('/api/v2/me/anime',{command:'sharing',shared:false,revision:1},s.bob);expect((await s.read('/api/v2/anime/matches')).json().matches).toEqual([]);
  expect((await s.read('/api/v2/me/anime',s.bob)).json().skills).toHaveLength(1);
 });
 it('replays exact writes once and rolls back when the receipt cannot be saved',async()=>{
  const s=await setup(),entryId=await s.add(),key=randomUUID();const body={command:'watch',entryId,status:'watching',liking:1,progress:3,revision:0};
  const first=await s.write('/api/v2/me/anime',body,s.alice,key);expect((await s.write('/api/v2/me/anime',body,s.alice,key)).json()).toEqual(first.json());
  expect((await s.read()).json().preferences[0].revision).toBe(1);
  expect((await s.write('/api/v2/me/anime',{...body,progress:4},s.alice,key)).statusCode).toBe(409);
  s.db.exec("CREATE TRIGGER anime_fail_receipt BEFORE INSERT ON request_results BEGIN SELECT RAISE(ABORT,'test failure'); END");
  expect((await s.write('/api/v2/me/anime',{command:'sharing',shared:true,revision:0})).statusCode).toBe(500);expect((await s.read()).json().shared).toBe(false);
 });
 it('clears personal records and creator ownership on account erasure and revokes subsequent access',async()=>{
  const s=await setup(),entryId=await s.add();await s.write('/api/v2/me/anime',{command:'watch',entryId,status:'completed',liking:3,progress:null,revision:0});await s.write('/api/v2/me/anime',{command:'sharing',shared:true,revision:0});
  s.db.prepare("INSERT INTO privacy_requests(id,user_id,status,created_at,updated_at) VALUES('anime-erasure','alice','completed','now','now')").run();
  expect(s.db.prepare('SELECT * FROM anime_preferences').all()).toEqual([]);expect(s.db.prepare('SELECT * FROM anime_sharing').all()).toEqual([]);expect(s.db.prepare('SELECT creator_id FROM anime_entries').get()).toEqual({creator_id:null});
  expect((await s.read()).statusCode).toBe(401);
  expect((await s.read('/api/v2/anime/'+entryId,s.bob)).json().canEdit).toBe(false);
  s.db.prepare("INSERT INTO user_admin_roles VALUES('bob',1,0,'test')").run();
  expect((await s.read('/api/v2/anime/'+entryId,s.bob)).json().canEdit).toBe(true);
  const repair=await s.write('/api/v2/anime/'+entryId,{command:'metadata',revision:0,title:standard.title,originalTitle:standard.originalTitle,aliases:[],airDate:standard.airDate,format:standard.format,episodes:standard.episodes},s.bob);
  expect(repair.statusCode,repair.body).toBe(200);expect(s.db.prepare('SELECT creator_id FROM anime_entries').get()).toEqual({creator_id:null});
 });
 it('keeps manual seasons distinct, preserves metadata edits and rejects duplicate identity edits',async()=>{
  const s=await setup();const input={command:'manual',title:'第一季',originalTitle:'Series 1',aliases:['作品一'],airDate:'2020-01-01',format:'TV',episodes:12};
  const first=await s.write('/api/v2/anime',input),second=await s.write('/api/v2/anime',{...input,title:'第二季',originalTitle:'Series 2',airDate:'2022-01-01'});
  expect(first.statusCode,first.body).toBe(200);expect(second.statusCode,second.body).toBe(200);expect(first.json().id).not.toBe(second.json().id);
  expect((await s.write('/api/v2/anime/'+second.json().id,{...input,command:'metadata',revision:0})).statusCode).toBe(409);
  expect((await s.write('/api/v2/anime',input)).json()).toMatchObject({id:first.json().id,duplicate:true});
 });
 it('binds manual metadata to a public source without losing personal marks or manual corrections',async()=>{
  const s=await setup();const created=await s.write('/api/v2/anime',{command:'manual',title:'自訂譯名',originalTitle:'',aliases:['手動別名'],airDate:'',format:'TV',episodes:null});const entryId=created.json().id;
  await s.write('/api/v2/me/anime',{command:'watch',entryId,status:'watching',liking:2,progress:null,revision:0});
  expect((await s.write('/api/v2/anime/'+entryId,{command:'source',revision:0,sourceId:328609,confirm:true})).statusCode).toBe(200);
  expect((await s.read('/api/v2/anime/'+entryId)).json().entry).toMatchObject({title:'自訂譯名',sourceId:328609,posterUrl:standard.posterUrl,episodes:12});expect((await s.read()).json().preferences[0].liking).toBe(2);
  expect((await s.write('/api/v2/anime',{command:'import',sourceId:328609,confirm:true})).json()).toMatchObject({id:entryId,duplicate:true});
 });
 it('adds a second use and newly discovered older tracks without duplicating existing links or changing singing skill IDs',async()=>{
  let expanded=false;const themed:AnimeProvider={...provider,themes:async sourceId=>({candidate:{sourceId,title:'番劇',originalTitle:'',year:2022,format:'TV'},songs:expanded?[{title:'先發行歌曲',artist:'歌手',version:'',role:'character',sequence:1,note:''},{title:'青春コンプレックス',artist:'結束バンド',version:'',role:'OP',sequence:2,note:''},{title:'青春コンプレックス',artist:'結束バンド',version:'',role:'character',sequence:2,note:''}]:[{title:'青春コンプレックス',artist:'結束バンド',version:'',role:'OP',sequence:1,note:''}],complete:!expanded})};
  const s=await setup(themed),entryId=await s.add();const song=(await s.read('/api/v2/anime/'+entryId)).json().songs[0];
  await s.write('/api/v2/me/anime',{command:'skill',songId:song.id,level:'yes',revision:0});expanded=true;
  const response=await s.write('/api/v2/anime/'+entryId,{command:'themes',revision:0,sourceId:'bgm_328609',selectedKeys:(await s.read('/api/v2/anime/'+entryId+'/theme-preview?sourceId=bgm_328609')).json().songs.map((song:{selectionKey:string})=>song.selectionKey),confirm:true});expect(response.json().sourceComplete).toBe(false);
  const songs=(await s.read('/api/v2/anime/'+entryId)).json().songs;expect(songs).toHaveLength(3);expect(songs.filter((x:typeof song)=>x.role==='OP')).toEqual([song]);expect(songs.find((x:typeof song)=>x.role==='character'&&x.title===song.title).id).toBe(song.id);
  expect((await s.read()).json().skills).toEqual([{songId:song.id,level:'yes',revision:1}]);
 });
 it('handles external downtime without writes and rechecks scope after asynchronous import',async()=>{
  const broken:AnimeProvider={...provider,search:async()=>{throw Error('offline');},subject:async()=>{throw Error('offline');}};
  const s=await setup(broken);expect((await s.read('/api/v2/anime/search?term=test')).json()).toMatchObject({available:false,entries:[]});
  expect((await s.write('/api/v2/anime',{command:'import',sourceId:328609,confirm:true})).statusCode).toBe(503);expect(s.db.prepare('SELECT * FROM anime_entries').all()).toEqual([]);
  const changed=await setup({...provider,subject:async sourceId=>{changed.db.prepare("DELETE FROM browser_sessions WHERE user_id='alice'").run();return provider.subject(sourceId);}});
  expect((await changed.write('/api/v2/anime',{command:'import',sourceId:328609,confirm:true})).statusCode).toBe(401);expect(changed.db.prepare('SELECT * FROM anime_entries').all()).toEqual([]);
 });
 it('migrates an existing v16 copy additively and leaves all old rows untouched',async()=>{
  const s=await setup(),before=['users','events','attendees','music_entries','music_selections','bot_outbox'].map(t=>s.db.prepare('SELECT * FROM '+t).all());
  s.db.exec('DROP TABLE anime_poster_sources;DROP TABLE anime_poster_assets;DROP TRIGGER anime_account_erasure;DROP TABLE anime_preferences;DROP TABLE anime_song_skills;DROP TABLE anime_sharing;DROP TABLE anime_related;DROP TABLE anime_themes;DROP TABLE anime_songs;DROP TABLE anime_entries;UPDATE rebuild_schema SET version=16;');
  migrateDatabase(s.db);expect((s.db.prepare('SELECT version FROM rebuild_schema').get()as{version:number}).version).toBe(REBUILD_SCHEMA_VERSION);
  expect(['users','events','attendees','music_entries','music_selections','bot_outbox'].map(t=>s.db.prepare('SELECT * FROM '+t).all())).toEqual(before);expect(s.db.pragma('foreign_key_check')).toEqual([]);

 });
});
describe('reviewed anime music selection',()=>{
 it('never retrieves or imports music during entry creation or metadata refresh',async()=>{
  let musicCalls=0;const s=await setup({...provider,themes:async sourceId=>{musicCalls++;return provider.themes(sourceId);}}),id=await s.add(false);
  expect((await s.read('/api/v2/anime/'+id)).json().songs).toEqual([]);
  expect((await s.write('/api/v2/anime/'+id,{command:'source',sourceId:328609,revision:0,confirm:true})).statusCode).toBe(200);
  expect(musicCalls).toBe(0);expect(s.db.prepare('SELECT * FROM anime_songs').all()).toEqual([]);
 });
 it('only allows creators and administrators to initiate either lookup and rechecks access after responses',async()=>{
  let calls=0,revoke=false;let s:Awaited<ReturnType<typeof setup>>;
  s=await setup({...provider,themeSearch:async term=>{calls++;if(revoke)s.db.prepare("UPDATE user_admin_roles SET is_admin=0 WHERE user_id='bob'").run();return provider.themeSearch(term);},themes:async sourceId=>{calls++;if(revoke)s.db.prepare("UPDATE user_admin_roles SET is_admin=0 WHERE user_id='bob'").run();return provider.themes(sourceId);}});
  const id=await s.add(false),paths=['/api/v2/anime/'+id+'/theme-search?term=test','/api/v2/anime/'+id+'/theme-preview?sourceId=bgm_328609'];
  for(const path of paths){expect((await s.read(path,s.bob)).statusCode).toBe(403);expect((await s.read(path,{})).statusCode).toBe(401);}expect(calls).toBe(0);
  for(const path of paths)expect((await s.read(path)).statusCode).toBe(200);
  for(const path of paths){s.db.prepare("INSERT OR REPLACE INTO user_admin_roles VALUES('bob',1,0,'test')").run();revoke=true;expect((await s.read(path,s.bob)).statusCode).toBe(403);}
  expect(s.db.prepare('SELECT * FROM anime_songs').all()).toEqual([]);
 });
 it('rejects missing or empty selections before contacting a provider, including legacy pending requests',async()=>{
  let calls=0;const s=await setup({...provider,themes:async sourceId=>{calls++;return provider.themes(sourceId);}}),id=await s.add(false);
  for(const extra of [{},{selectedKeys:[]}]){const response=await s.write('/api/v2/anime/'+id,{command:'themes',revision:0,sourceId:'bgm_328609',confirm:true,...extra});expect(response.statusCode).toBe(400);expect(response.json().code).toBe('ANIME_SELECTION_REQUIRED');}
  expect(calls).toBe(0);expect(s.db.prepare('SELECT * FROM anime_themes').all()).toEqual([]);
 });
 it('imports only selected uses and retains the reviewed source after upstream results are reordered',async()=>{
  const songs=[{title:'OP曲',artist:'歌手',version:'',role:'OP' as const,sequence:1,note:'單曲'},{title:'角色曲',artist:'聲優',version:'',role:'character' as const,sequence:1,note:'角色專輯'},{title:'劇伴',artist:'作曲',version:'',role:'soundtrack' as const,sequence:1,note:'OST'}];let order=[0,1,2];
  const s=await setup({...provider,themes:async sourceId=>({candidate:{sourceId,title:'作品',originalTitle:'',year:2022,format:'TV'},songs:order.map(i=>songs[i]!),sourceUrls:order.map(i=>'https://bgm.tv/subject/'+(100+i)),complete:false})}),id=await s.add(false);
  const preview=(await s.read('/api/v2/anime/'+id+'/theme-preview?sourceId=bgm_328609')).json();expect(preview.songs.map((x:{role:string})=>x.role)).toEqual(['OP','character','soundtrack']);
  order=[2,0,1];const input={command:'themes',revision:0,sourceId:'bgm_328609',selectedKeys:[preview.songs[1].selectionKey],confirm:true},key=randomUUID(),response=await s.write('/api/v2/anime/'+id,input,s.alice,key);
  expect(response.statusCode,response.body).toBe(200);expect(response.json().sourceComplete).toBe(false);expect((await s.write('/api/v2/anime/'+id,input,s.alice,key)).json()).toEqual(response.json());
  expect((await s.read('/api/v2/anime/'+id)).json().songs).toMatchObject([{title:'角色曲',role:'character',sourceUrl:'https://bgm.tv/subject/101'}]);expect(s.db.prepare('SELECT count(*) n FROM anime_songs').get()).toEqual({n:1});
 });
 it('rejects changed or forged candidates atomically while preserving existing songs and personal marks',async()=>{
  let changed=false;const s=await setup({...provider,themes:async sourceId=>{const result=await provider.themes(sourceId);return{...result,songs:result.songs.map(song=>({...song,note:changed?'changed':song.note}))};}}),id=await s.add();
  await s.write('/api/v2/me/anime',{command:'skill',songId:'s_existing',level:'yes',revision:0});const before=s.db.prepare('SELECT * FROM anime_themes').all(),personal=s.db.prepare('SELECT * FROM anime_song_skills').all();
  const preview=(await s.read('/api/v2/anime/'+id+'/theme-preview?sourceId=bgm_328609')).json();changed=true;
  for(const selectedKeys of [[preview.songs[0].selectionKey],['f'.repeat(64)],[preview.songs[0].selectionKey,'f'.repeat(64)]]){const response=await s.write('/api/v2/anime/'+id,{command:'themes',revision:0,sourceId:'bgm_328609',selectedKeys,confirm:true});expect(response.statusCode,response.body).toBe(409);expect(response.json().code).toBe('ANIME_SELECTION_CHANGED');}
  expect(s.db.prepare('SELECT * FROM anime_themes').all()).toEqual(before);expect(s.db.prepare('SELECT * FROM anime_song_skills').all()).toEqual(personal);expect(s.db.prepare('SELECT revision FROM anime_entries WHERE id=?').get(id)).toEqual({revision:0});
 });
});

describe('anime metadata provider',()=>{
 it('parses theme strings and records episode information separately',()=>{
  expect(parseAnimeTheme('1: "青春コンプレックス" by 結束バンド (eps 1-12)','OP',1)).toMatchObject({title:'青春コンプレックス',artist:'結束バンド',note:'eps 1-12',role:'OP'});
 });
 it('imports original-language tracks from Bangumi and never imports compilation names as songs',async()=>{
  const paths:string[]=[];const fetcher=async(url:URL|RequestInfo)=>{const path=String(url);paths.push(path);let value:unknown;
   if(path.endsWith('/328609'))value={id:328609,type:2,name:'ぼっち・ざ・ろっく！',date:'2022-10-08'};
   else if(path.endsWith('/328609/subjects'))value=[{id:400957,type:3,relation:'片头曲'},{id:406604,type:3,relation:'片尾曲'}];
   else if(path.endsWith('/400957'))value={id:400957,type:3,name:'青春コンプレックス',date:'2022-10-12',infobox:[{key:'艺术家',value:'結束バンド'},{key:'版本特性',value:'Single, CD'}]};
   else if(path.endsWith('/406604'))value={id:406604,type:3,name:'結束バンド',date:'2022-12-28',infobox:[{key:'艺术家',value:'結束バンド'}]};
   else if(path.includes('subject_id=400957'))value={data:[{name:'青春コンプレックス',type:0},{name:'青春コンプレックス-instrumental-',type:0}]};
   else if(path.includes('subject_id=406604'))value={data:[{name:'Distortion!!',type:0},{name:'カラカラ',type:0}]};
   else throw Error('Unexpected request');return new Response(JSON.stringify(value));};
  const result=await createAnimeProvider(fetcher as typeof fetch).themes('bgm_328609');expect(result).toMatchObject({candidate:{sourceId:'bgm_328609'},complete:true});expect(result.songs).toEqual(expect.arrayContaining([expect.objectContaining({title:'青春コンプレックス',artist:'結束バンド',role:'OP'}),expect.objectContaining({title:'Distortion!!',role:'other'}),expect.objectContaining({title:'カラカラ',role:'other'})]));expect(result.songs.map(song=>song.title)).not.toContain('結束バンド');expect(result.songs).toHaveLength(4);expect(paths).toHaveLength(6);
 });
 it('confirms tracks despite release-title spacing and retains the original track name and OP order',async()=>{
  const fetcher=async(url:URL|RequestInfo)=>{const path=String(url);let value:unknown;
   if(path.endsWith('/3774'))value={id:3774,type:2,name:'けいおん！！',date:'2010-04-07'};
   else if(path.endsWith('/3774/subjects'))value=[{id:7161,type:3,relation:'片头曲'},{id:4758,type:3,relation:'片头曲'}];
   else if(path.endsWith('/4758'))value={id:4758,type:3,name:'GO!GO! MANIAC',date:'2010-04-28'};
   else if(path.endsWith('/7161'))value={id:7161,type:3,name:'Utauyo!!MIRACLE',date:'2010-08-04'};
   else if(path.includes('subject_id=4758'))value={data:[{name:'GO!GO!MANIAC',type:0},{name:'GO!GO!MANIAC (Instrumental)',type:0}]};
   else if(path.includes('subject_id=7161'))value={data:[{name:'Utauyo!!MIRACLE',type:0}]};
   else throw Error('Unexpected request');return new Response(JSON.stringify(value));};
  const result=await createAnimeProvider(fetcher as typeof fetch).themes('bgm_3774');expect(result.songs.filter(song=>song.role==='OP').map(song=>[song.title,song.sequence])).toEqual([['GO!GO!MANIAC',1],['Utauyo!!MIRACLE',2]]);
 });
 it('maps public theme identities, deduplicates performers and rejects mismatched works',async()=>{
  const item={slug:'bocchi_the_rock',title:{romaji:'Bocchi the Rock!',native:'ぼっち・ざ・ろっく！'},year:2022,format:'TV'};
  const theme={type:'OP',sequence:null,song:{title:{native:'青春コンプレックス',romaji:'Seishun Complex'},staff:[{role:'Performance',alias:null,artist:{name:{main:'Kessoku Band',native:'結束バンド'}}},{role:'Performance',alias:null,artist:{name:{main:'Kessoku Band',native:'結束バンド'}}},{role:'Composer',alias:null,artist:{name:{main:'Composer',native:null}}}]}};
  const calls:unknown[]=[];const fetcher=async(url:URL|RequestInfo,init?:RequestInit)=>{if(String(url).startsWith('https://api.bgm.tv/'))return new Response(JSON.stringify({data:[]}));expect(String(url)).toBe('https://rs.animethemes.moe/graphql');const body=JSON.parse(String(init?.body));calls.push(body);return new Response(JSON.stringify({data:body.variables.term?{search:{anime:{data:[item]}}}:{anime:{...item,themes:[theme]}}}));};
  const api=createAnimeProvider(fetcher as typeof fetch);expect(await api.themeSearch('Bocchi')).toMatchObject([{sourceId:'bocchi_the_rock'}]);expect(await api.themes('bocchi_the_rock')).toMatchObject({candidate:{sourceId:'bocchi_the_rock'},songs:[{title:'青春コンプレックス',artist:'結束バンド',role:'OP',sequence:1}]});expect(calls).toHaveLength(2);await expect(api.themes('other_work')).rejects.toThrow('Mismatched theme subject');
 });
 it('bounds public requests, shares cached responses, rejects restricted/non-anime entries and untrusted poster URLs',async()=>{
  const calls:string[]=[];const fetcher=async(url:URL|RequestInfo,init?:RequestInit)=>{calls.push(String(url));expect(init?.redirect).toBe('error');expect(init?.headers).not.toHaveProperty('Cookie');return new Response(JSON.stringify({data:[{id:1,type:2,name:'Test',nsfw:false,images:{common:'https://evil.example/test.jpg'}},{id:2,type:2,name:'Restricted',nsfw:true},{id:3,type:1,name:'Book',nsfw:false}]}));};
  const api=createAnimeProvider(fetcher as typeof fetch);expect(await api.search('Test')).toMatchObject([{sourceId:1,posterUrl:null}]);expect(await api.search('Test')).toHaveLength(1);expect(calls).toHaveLength(1);
 });
});
