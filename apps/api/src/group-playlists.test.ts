import Database from 'better-sqlite3';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import {z} from 'zod';
import {ActivityArrangementInput,ActivityPlaylist,PlaylistParsePreview,GroupPolicy} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requireActivityGrantGroup,requirePublicActivityGroup,changeGroupMemberships,type DB} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {hash,accountScope,createSecurity} from './security';
import {groupAuthorityScope} from './group-security';
import {registerHttpResponseValidation} from './http-responses';
import {registerGroupBusiness} from './group-business';
import {registerGroupActivityDrafts} from './group-activity-drafts';
import {registerGroupPlaylists} from './group-playlists';
import {createGroupActivity} from './group-activity-commands';
import {groupPlaylistView} from './group-playlist-context';
import {legacyPlaylistView,legacyPlaylistStore} from './activity-playlist';
import {readGroupPlaylistResult} from './group-playlist-results';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
const groupA='g_'+'a'.repeat(32),moment=new Date('2026-12-06T08:00:00Z'),origin='https://playlist.invalid';
const cleanup:(()=>Promise<void>)[]=[];afterEach(async()=>{for(const work of cleanup.splice(0).reverse())await work();});
const snapshot=(db:DB,g=groupA)=>groupOwnedTables.map(t=>[t,db.prepare('SELECT * FROM "'+t+'" WHERE group_id=?').all(g)]);
const parsed=PlaylistParsePreview.parse({platform:'netease',name:'公開歌單',total:1,returned:1,complete:true,skipped:0,warnings:[],songs:[{title:'歌曲',artist:'歌手'}]});
async function setup(options:{search?:(term:string)=>Promise<any>;artwork?:(ids:string[])=>Promise<any>;parse?:(url:string)=>Promise<any>}={}){
 const db=openDatabase(':memory:');fixture(db);db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('dave',hash('fixture-dave'),'管理員',moment.toISOString());db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('fixture-dave'),'dave',moment.toISOString());
 db.exec("INSERT INTO attendees(id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES('old-self','karaoke','alice','alice','本人','self','confirmed','before','before'),('old-bob','karaoke','bob','bob','候補','self','waiting','before','before');INSERT INTO activity_playlists VALUES('karaoke',1,0,4);INSERT INTO activity_songs VALUES('old-song','karaoke','歌','歌手','',NULL,NULL,'selected',1,'alice','before','before'),('old-proposal','karaoke','投稿','','',NULL,NULL,'proposed',2,'bob','before','before');INSERT INTO activity_song_replies VALUES('old-song','old-self','partial',1,1,'before')");
 const source=new Database(db.serialize());migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
 const {id:groupB}=provisionGroup(db,{name:'B',adminUserIds:['alice','dave']},'offline:unit',moment);changeGroupMemberships(db,requireGroupMember(db,groupB,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:0}]},moment);
 const make=()=>createGroupActivity(db,requireGroupMember(db,groupB,'alice'),{values:ActivityArrangementInput.parse({title:'歌單測試',category:'约K',location:'B',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',capacity:8}),publish:true,confirm:true,acceptConditions:true},moment).id;
 const id=make(),other=make();db.prepare("INSERT INTO attendees(group_id,id,event_id,manager_id,user_id,name,payer_kind,status,created_at,updated_at) VALUES(?,'b-bob',?,'alice','bob','保存姓名','self','waiting',?,?),(?,'b-guest',?,'alice',NULL,'同行','manager','confirmed',?,?)").run(groupB,id,moment.toISOString(),moment.toISOString(),groupB,id,moment.toISOString(),moment.toISOString());
 const app=Fastify(),security=createSecurity(db,origin,()=>moment,'unit-secret');await app.register(cookie);registerHttpResponseValidation(app);app.setErrorHandler((e,_req,reply)=>{if(e instanceof DomainError)return reply.code(e.status).send({code:e.code,message:e.message});if(e instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR',reason:e instanceof Error?e.message:'unknown'});});
 registerGroupBusiness(app,db,security,()=>moment);registerGroupActivityDrafts(app,db,security,()=>moment);registerGroupPlaylists(app,db,security,()=>moment,options.search??(async()=>({available:true,songs:[],message:''})),options.artwork??(async ids=>({songs:ids.map(sourceId=>({sourceId,artworkUrl:null}))})),options.parse??(async()=>parsed));await app.ready();cleanup.push(async()=>{await app.close();db.close();source.close();});
 const context=(actor='alice',g=groupB,event=id)=>{try{return requireGroupMember(db,g,actor);}catch{return requireActivityGrantGroup(db,g,event,actor);}};
 const headers=(actor='alice',g=groupB,event=id)=>{const user={kind:'member' as const,id:actor,nickname:actor,tokenHash:hash('fixture-'+actor),scope:accountScope(actor)};return {cookie:'kanban_session=fixture-'+actor,'x-account-scope':user.scope,origin,'x-csrf-token':security.csrf(user),'x-group-scope':groupAuthorityScope(user.scope,context(actor,g,event)),'idempotency-key':randomUUID()};};
 const base=(event=id,g=groupB)=>'/api/v2/groups/'+g+'/activities/'+event+'/playlist';
 const read=async(actor='alice',event=id,g=groupB)=>{const r=await app.inject({url:base(event,g),headers:headers(actor,g,event)});expect(r.statusCode,r.body).toBe(200);return ActivityPlaylist.parse(r.json());};
 const write=(payload:object,actor='alice',event=id,g=groupB,auth=headers(actor,g,event))=>app.inject({method:'POST',url:base(event,g),headers:auth,payload});
 const enable=async(event=id)=>{const p=await read('alice',event);const r=await write({command:'settings',revision:p.revision,enabled:true,locked:false},'alice',event);expect(r.statusCode,r.body).toBe(200);};
 const add=async(title='歌',actor='alice',event=id,extra:object={})=>{const p=await read(actor,event),r=await write({command:'add',revision:p.revision,song:{title,artist:'歌手',...extra}},actor,event);expect(r.statusCode,r.body).toBe(200);return r.json().songId as string;};
 const result=(key:string,actor='alice',g=groupB)=>app.inject({url:'/api/v2/groups/'+g+'/playlists/operation-results/'+key,headers:{cookie:'kanban_session=fixture-'+actor,'x-account-scope':accountScope(actor)}});
 return {db,source,app,id,other,groupB,context,headers,base,read,write,enable,add,result};
}
it('preserves migrated playlist projection, statistics and original schema adapter rules',async()=>{
 const s=await setup();for(const actor of ['alice','bob'])expect(groupPlaylistView(s.db,s.context(actor,groupA,'karaoke'),'karaoke')).toEqual(legacyPlaylistView(s.source,'karaoke',actor));
 s.db.prepare('UPDATE group_settings SET policy_json=?,revision=revision+1 WHERE group_id=?').run(JSON.stringify(GroupPolicy.parse({publicActivities:true})),groupA);expect(groupPlaylistView(s.db,requirePublicActivityGroup(s.db,groupA),'karaoke')).toEqual(legacyPlaylistView(s.source,'karaoke',null));
 expect(()=>legacyPlaylistStore(s.db,'karaoke','alice')).toThrow('schema 19');expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('keeps B settings, imports, proposals and replies independent of A and private libraries',async()=>{
 const s=await setup(),before=snapshot(s.db),privateRows=s.db.prepare('SELECT * FROM personal_songs').all(),outbox=s.db.prepare('SELECT * FROM bot_outbox').all();await s.enable();const song=await s.add('正式歌'),proposal=await s.add('投稿','bob');
 const p=await s.read();expect(p.songs.map(v=>v.status)).toEqual(['selected','proposed']);expect((await s.write({command:'reply',songId:proposal,attendeeId:'b-bob',revision:0,level:'yes',wants:true},'bob')).statusCode).toBe(409);
 expect((await s.write({command:'reply',songId:song,attendeeId:'b-bob',revision:0,level:'yes',wants:true},'bob')).statusCode).toBe(200);expect((await s.write({command:'reply',songId:song,attendeeId:'b-guest',revision:0,level:'partial',wants:true})).statusCode).toBe(200);
 expect((await s.read()).songs[0]!.counts).toMatchObject({partial:1,waitingYes:1,waitingWants:1});expect(snapshot(s.db)).toEqual(before);expect(s.db.prepare('SELECT * FROM personal_songs').all()).toEqual(privateRows);expect(s.db.prepare('SELECT * FROM bot_outbox').all()).toEqual(outbox);
});
it('rejects foreign songs, attendee links, scopes and ordinary member management',async()=>{
 const s=await setup();s.db.prepare("UPDATE group_memberships SET role='member',revision=revision+1 WHERE group_id=? AND user_id='dave'").run(s.groupB);await s.enable();const song=await s.add();expect((await s.write({command:'remove',revision:2,songId:'old-song'})).statusCode).toBe(404);expect((await s.write({command:'reply',songId:song,attendeeId:'old-self',revision:0,level:'yes',wants:false})).statusCode).toBe(403);
 expect((await s.write({command:'reply',songId:song,attendeeId:'b-bob',revision:0,level:'yes',wants:false})).statusCode).toBe(403);expect((await s.write({command:'settings',revision:2,enabled:true,locked:true},'dave')).statusCode).toBe(403);
 const auth=s.headers();expect((await s.write({command:'add',revision:2,song:{title:'錯群'}},'alice',s.id,s.groupB,{...auth,'x-group-scope':s.headers('alice',groupA,'karaoke')['x-group-scope']})).statusCode).toBe(409);expect((await s.write({command:'add',revision:2,song:{title:'錯帳號'}},'alice',s.id,s.groupB,{...auth,'x-account-scope':accountScope('bob')})).statusCode).toBe(409);
 const key=randomUUID();s.db.prepare('INSERT INTO group_request_results VALUES(?,?,?,?,?,200,?)').run(s.groupB,'alice',key,'unit','{}',moment.toISOString());expect(()=>s.db.prepare('INSERT INTO group_playlist_operations VALUES(?,?,?,?,?,?,?,?)').run(s.groupB,'alice',key,s.id,'reply','old-song','old-self',null)).toThrow();expect(()=>s.db.prepare('INSERT INTO group_playlist_operations VALUES(?,?,?,?,?,?,?,?)').run(s.groupB,'alice',key,s.id,'copy',null,null,'karaoke')).toThrow();
});
it('retains reply ownership, frozen proposals and exact removed-proposal recovery',async()=>{
 const s=await setup();await s.enable();const song=await s.add('投稿','bob'),p=await s.read('bob'),input={command:'remove',revision:p.revision,songId:song},auth=s.headers('bob');const first=await s.write(input,'bob',s.id,s.groupB,auth);expect(first.statusCode,first.body).toBe(200);expect((await s.write(input,'bob',s.id,s.groupB,auth)).json()).toEqual(first.json());expect((await s.result(auth['idempotency-key'],'bob')).json()).toEqual({state:'completed',result:first.json()});
 expect((await s.write({...input,songId:'different'},'bob',s.id,s.groupB,auth)).statusCode).toBe(403);expect((await s.result(auth['idempotency-key'],'bob',groupA)).json()).toEqual({state:'not_found'});
 changeGroupMemberships(s.db,s.context(),{members:[{userId:'bob',role:'member',status:'suspended',revision:1}]},moment);expect((await s.result(auth['idempotency-key'],'bob')).statusCode).toBe(404);expect(()=>readGroupPlaylistResult(s.db,s.context(),auth['idempotency-key'])).not.toThrow();
});
it('rechecks manager role and claimed guest ownership before replay or recovery',async()=>{
 const s=await setup();await s.enable();const song=await s.add(),auth=s.headers(),input={command:'reply',songId:song,attendeeId:'b-guest',revision:0,level:'yes',wants:true};expect((await s.write(input,'alice',s.id,s.groupB,auth)).statusCode).toBe(200);
 s.db.prepare("UPDATE attendees SET user_id=NULL WHERE group_id=? AND id='b-bob'").run(s.groupB);s.db.prepare("UPDATE attendees SET user_id='bob',manager_id='bob' WHERE group_id=? AND id='b-guest'").run(s.groupB);expect((await s.write(input,'alice',s.id,s.groupB,auth)).statusCode).toBe(403);expect((await s.result(auth['idempotency-key'])).statusCode).toBe(403);
 s.db.prepare("INSERT INTO event_roles(group_id,id,event_id,user_id,permissions_json,created_at) VALUES(?,'helper',?,'bob','[\"schedule\"]',?)").run(s.groupB,s.id,moment.toISOString());const hp=await s.read('bob'),ha=s.headers('bob'),body={command:'settings',revision:hp.revision,enabled:true,locked:true};expect((await s.write(body,'bob',s.id,s.groupB,ha)).statusCode).toBe(200);s.db.prepare("DELETE FROM event_roles WHERE group_id=? AND id='helper'").run(s.groupB);expect((await s.result(ha['idempotency-key'],'bob')).statusCode).toBe(403);
});
it('copies selected songs within the group without copying replies and refuses cross-group sources',async()=>{
 const s=await setup(),before=snapshot(s.db);await s.enable();await s.enable(s.other);const song=await s.add();await s.add('投稿','bob');await s.write({command:'reply',songId:song,attendeeId:'b-guest',revision:0,level:'yes',wants:true});
 const copy=await s.write({command:'copy',revision:1,sourceEventId:s.id},'alice',s.other);expect(copy.statusCode,copy.body).toBe(200);expect((await s.read('alice',s.other)).songs.map(v=>v.title)).toEqual(['歌']);expect((await s.read('alice',s.other)).songs[0]!.replies).toEqual([]);expect((await s.write({command:'copy',revision:2,sourceEventId:'karaoke'},'alice',s.other)).statusCode).toBe(404);expect(snapshot(s.db)).toEqual(before);
});
it('requires a resource guest to hold independent source access and does not grant group membership',async()=>{
 const s=await setup();await s.enable();await s.enable(s.other);await s.add('來源','alice',s.other);
 changeGroupMemberships(s.db,s.context(),{members:[{userId:'bob',role:'member',status:'left',revision:1}]},moment);s.db.prepare("INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,'bob',?)").run(s.groupB,s.id,moment.toISOString());s.db.prepare("INSERT INTO event_roles(group_id,id,event_id,user_id,permissions_json,created_at) VALUES(?,'guest-schedule',?,'bob','[\"schedule\"]',?)").run(s.groupB,s.id,moment.toISOString());
 expect((await s.write({command:'copy',revision:1,sourceEventId:s.other},'bob')).statusCode).toBe(404);s.db.prepare("INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,'bob',?)").run(s.groupB,s.other,moment.toISOString());const auth=s.headers('bob'),copy=await s.write({command:'copy',revision:1,sourceEventId:s.other},'bob',s.id,s.groupB,auth);expect(copy.statusCode,copy.body).toBe(200);expect((await s.result(auth['idempotency-key'],'bob')).statusCode).toBe(200);
 s.db.prepare("DELETE FROM event_access WHERE group_id=? AND event_id=? AND user_id='bob'").run(s.groupB,s.other);expect((await s.result(auth['idempotency-key'],'bob')).statusCode).toBe(404);expect(()=>requireGroupMember(s.db,s.groupB,'bob')).toThrow();
});
it('rolls back all songs and replies when receipt/linkage fails and retains original revision/limits',async()=>{
 const s=await setup();await s.enable();await s.add('第一');expect((await s.write({command:'import',revision:2,songs:[{title:' 第一 ',artist:'歌手'},{title:'第二'}]})).json()).toMatchObject({added:1,duplicates:1,revision:3});
 const before=await s.read();s.db.exec("CREATE TRIGGER reject_playlist_link BEFORE INSERT ON group_playlist_operations BEGIN SELECT RAISE(ABORT,'isolated'); END");expect((await s.write({command:'import',revision:3,songs:[{title:'失敗一'},{title:'失敗二'}]})).statusCode).toBe(500);expect(await s.read()).toEqual(before);
 s.db.exec('DROP TRIGGER reject_playlist_link');expect((await s.write({command:'add',revision:2,song:{title:'舊版本'}})).statusCode).toBe(409);expect((await s.write({command:'import',revision:3,songs:Array.from({length:200},(_,i)=>({title:'填滿'+i}))})).statusCode).toBe(400);expect(await s.read()).toEqual(before);
});
it('rechecks asynchronous search/parse account authority and playlist locks before returning',async()=>{
 let s:Awaited<ReturnType<typeof setup>>;
 s=await setup({parse:async()=>{s.db.prepare('UPDATE activity_playlists SET locked=1 WHERE group_id=? AND event_id=?').run(s.groupB,s.id);return parsed;}});await s.enable();expect((await s.app.inject({method:'POST',url:s.base()+'/parse',headers:s.headers(),payload:{url:'https://music.163.com/playlist?id=3778678'}})).statusCode).toBe(409);
 const scope=await setup({search:async()=>{scope.db.prepare("UPDATE browser_sessions SET user_id='bob' WHERE token_hash=?").run(hash('fixture-alice'));return {available:true,songs:[],message:''};}});expect((await scope.app.inject({url:scope.base()+'/search?term=test',headers:scope.headers()})).statusCode).toBe(409);
 const revoked=await setup({parse:async()=>{changeGroupMemberships(revoked.db,revoked.context(),{members:[{userId:'bob',role:'member',status:'suspended',revision:1}]},moment);return parsed;}});await revoked.enable();expect((await revoked.app.inject({method:'POST',url:revoked.base()+'/parse',headers:revoked.headers('bob'),payload:{url:'https://music.163.com/playlist?id=3778678'}})).statusCode).toBe(404);
});
it('projects public selected songs without personal replies and filters artwork after proposals change',async()=>{
 let s:Awaited<ReturnType<typeof setup>>;const calls:string[][]=[];
 s=await setup({artwork:async ids=>{calls.push(ids);s.db.prepare("UPDATE attendees SET status='withdrawn' WHERE group_id=? AND id='b-bob'").run(s.groupB);s.db.prepare("UPDATE activity_songs SET submitted_by='alice' WHERE group_id=? AND source_id='43'").run(s.groupB);return {songs:ids.map(sourceId=>({sourceId,artworkUrl:null}))};}});await s.enable();await s.add('正式歌','alice',s.id,{sourceId:'42'});await s.add('投稿','bob',s.id,{sourceId:'43'});
 s.db.prepare('UPDATE group_settings SET policy_json=?,revision=revision+1 WHERE group_id=?').run(JSON.stringify(GroupPolicy.parse({publicActivities:true})),s.groupB);
 const publicView=await s.app.inject({url:s.base()});expect(publicView.statusCode,publicView.body).toBe(200);expect(publicView.json().people).toEqual([]);expect(publicView.json().songs.map((v:{title:string})=>v.title)).toEqual(['正式歌']);expect(publicView.json().songs[0].replies).toEqual([]);
 const cover=await s.app.inject({url:s.base()+'/artwork',headers:s.headers('bob')});expect(cover.statusCode,cover.body).toBe(200);expect(calls).toEqual([['42','43']]);expect(cover.json().songs).toEqual([{sourceId:'42',artworkUrl:null}]);
});
it('validates account scope before old resource ownership lookup with consistent missing/unauthorized results',async()=>{
 const s=await setup();for(const kind of ['activity','poll'])for(const id of ['karaoke','missing']){
  const r=await s.app.inject({url:'/api/v2/navigation/resource?kind='+kind+'&id='+id,headers:{cookie:'kanban_session=fixture-alice','x-account-scope':'stale'}});expect(r.statusCode,r.body).toBe(409);expect(r.json().code).toBe('ACCOUNT_CHANGED');
 }
 for(const id of [s.id,'missing']){const r=await s.app.inject({url:'/api/v2/navigation/resource?kind=activity&id='+id});expect(r.statusCode).toBe(404);expect(r.json().code).toBe('NOT_FOUND');}
});
