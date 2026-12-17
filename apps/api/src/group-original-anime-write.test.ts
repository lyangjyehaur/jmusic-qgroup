import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {afterEach,expect,it,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,changeGroupMemberships,type DB} from '@qgroup/database';
import {AnimeCreate,AnimeEdit,SaveMyAnime} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {fixture} from '../testsupport/fixture';
import {hash,accountScope,createSecurity} from './security';
import {groupAuthorityScope} from './group-security';
import {registerOriginalGroupHttp} from './group-original-http';
import {registerHttpResponseValidation} from './http-responses';
import {registerAnime} from './anime';
import {registerGroupAnime} from './group-anime';
import type {AnimeProvider} from './anime-provider';

const original='g_'+'a'.repeat(32),entry='a_'+'1'.repeat(24),origin='https://anime-original.invalid';
const injectedTime=new Date('2026-12-10T03:37:10Z'),actualTime=new Date('2026-12-10T06:00:00Z');
const manual={command:'manual' as const,title:'原新作品',originalTitle:'',aliases:[],airDate:'',format:'TV',episodes:12};
const metadata={command:'metadata' as const,title:'修正作品',originalTitle:'',aliases:[],airDate:'',format:'TV',episodes:12,revision:0};
const watch={command:'watch' as const,entryId:entry,status:'watching' as const,liking:2,progress:3,revision:0};
const standard={sourceId:42,title:'來源作品',originalTitle:'',aliases:[],airDate:'',format:'TV',episodes:12,summary:'',posterUrl:null};
const provider:AnimeProvider={search:async()=>[standard],subject:async sourceId=>({entry:{...standard,sourceId},related:[]}),themeSearch:async()=>[],themes:async sourceId=>({candidate:{sourceId,title:'來源作品',originalTitle:'',year:null,format:'TV'},songs:[],complete:false})};
const closes:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();vi.useRealTimers();});
type Post=(path:string,input:object,user?:string,key?:string,patch?:Record<string,string>)=>ReturnType<ReturnType<typeof Fastify>['inject']>;
async function setup(before?: (post:Post,db:DB)=>Promise<void>,custom=provider){
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(actualTime);
 const old=openDatabase(':memory:');fixture(old);
 old.prepare('INSERT INTO user_admin_roles VALUES(?,1,1,?)').run('alice',injectedTime.toISOString());
 old.prepare('INSERT INTO anime_entries VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(entry,null,'manual:original','原作品','','[]','','TV',12,'',null,'alice',0,injectedTime.toISOString());
 old.prepare("INSERT INTO anime_songs VALUES('s_original','original-song','原歌曲','','',NULL)").run();
 const oldApp=Fastify(),oldSecurity=createSecurity(old,origin,()=>injectedTime,'unit');
 await oldApp.register(cookie);registerHttpResponseValidation(oldApp);
 const error=(app:typeof oldApp)=>app.setErrorHandler((err,_request,reply)=>{
  if(err instanceof DomainError)return reply.code(err.status).send({code:err.code,message:err.message});
  if(err instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});
  return reply.code(500).send({code:'INTERNAL_ERROR'});
 });error(oldApp);registerAnime(oldApp,old,oldSecurity,()=>injectedTime,custom);await oldApp.ready();
 const readHeaders=(user='alice')=>({cookie:'kanban_session=fixture-'+user,'x-account-scope':accountScope(user)});
 const headers=(user='alice',key:string=randomUUID())=>({...readHeaders(user),origin,'idempotency-key':key,'x-csrf-token':oldSecurity.csrf({kind:'member',id:user,nickname:user,tokenHash:hash('fixture-'+user),scope:accountScope(user)})});
 const oldPost:Post=(path,input,user='alice',key=randomUUID(),patch={})=>oldApp.inject({method:'POST',url:'/api/v2/'+path,headers:{...headers(user,key),...patch},payload:input});
 if(before)await before(oldPost,old);
 const {default:Database}=await import('better-sqlite3');const next=new Database(old.serialize());next.pragma('foreign_keys=ON');
 migrateGroupIsolation(next,{sourceId:'original-anime-write-unit',groupId:original,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},injectedTime);
 const other=provisionGroup(next,{name:'其他群',adminUserIds:['alice']},'offline:unit',injectedTime).id;
 const app=Fastify();registerOriginalGroupHttp(app,next);await app.register(cookie);registerHttpResponseValidation(app);error(app);
 registerGroupAnime(app,next,createSecurity(next,origin,()=>injectedTime,'unit'),()=>injectedTime,custom);await app.ready();
 closes.push(async()=>{await app.close();await oldApp.close();next.close();old.close();});
 const post:Post=(path,input,user='alice',key=randomUUID(),patch={})=>app.inject({method:'POST',url:'/api/v2/'+path,headers:{...headers(user,key),...patch},payload:input});
 const scoped=(path:string,input:object,key=randomUUID(),groupId=other)=>app.inject({method:'POST',url:'/api/v2/groups/'+groupId+'/'+path,headers:{...headers('alice',key),'x-group-scope':groupAuthorityScope(accountScope('alice'),requireGroupMember(next,groupId,'alice'))},payload:input});
 return {db:next,old,app,oldApp,post,oldPost,scoped,other,headers};
}

it('keeps original signatures, sparse receipt JSON and actual Date while group writes retain their own protocol',async()=>{
 const s=await setup();
 for(const [path,input,schema,operation] of [
  ['anime',manual,AnimeCreate,'create'],['anime/'+entry,metadata,AnimeEdit,'edit'],['me/anime',watch,SaveMyAnime,'personal'],
 ] as const){
  const key=randomUUID(),response=await s.post(path,input,'alice',key);expect(response.statusCode,response.body).toBe(200);
  const parsed=schema.parse(input),expected='anime-'+operation+':'+hash(JSON.stringify(operation==='edit'?{id:entry,input:parsed}:parsed));
  const row=s.db.prepare('SELECT * FROM request_results WHERE user_id=? AND request_key=?').get('alice',key) as {signature:string;response_json:string;created_at:string};
  expect(row.signature).toBe(expected);expect(row.created_at).toBe(actualTime.toISOString());
  expect(JSON.parse(row.response_json)).toEqual(operation==='edit'?response.json():{id:response.json().id,revision:response.json().revision,duplicate:false});
  expect(s.db.prepare('SELECT signature,response_json,created_at FROM group_request_results WHERE group_id=? AND request_key=?').get(original,key)).toEqual(row && {signature:row.signature,response_json:row.response_json,created_at:row.created_at});
  expect((await s.post(path,input,'alice',key)).body).toBe(response.body);
 }
 const key=randomUUID(),other=await s.scoped('anime',manual,key);expect(other.statusCode,other.body).toBe(200);
 expect(s.db.prepare('SELECT signature FROM group_request_results WHERE group_id=? AND request_key=?').get(s.other,key)).toMatchObject({signature:expect.stringMatching(/^group-v1:/)});
 expect(s.db.prepare('SELECT 1 FROM request_results WHERE user_id=? AND request_key=?').get('alice',key)).toBeUndefined();
});

it('adopts effective original create/edit/personal receipts only with exact input and frozen source and does not redo newer writes',async()=>{
 const cases:{path:string;input:object;key:string;body:string}[]=[];
 const s=await setup(async post=>{
  for(const [path,input] of [['anime',manual],['anime/'+entry,metadata],['me/anime',watch],['me/anime',{command:'sharing',shared:true,revision:0}],['me/anime',{command:'skill',songId:'s_original',level:'yes',revision:0}]] as const){
   const key=randomUUID(),response=await post(path,input,'alice',key);expect(response.statusCode,response.body).toBe(200);cases.push({path,input,key,body:response.body});
  }
 });
 expect(s.db.prepare('SELECT count(*) n FROM group_anime_operations').get()).toEqual({n:0});
 s.db.prepare('UPDATE anime_entries SET revision=revision+1 WHERE group_id=?').run(original);
 s.db.prepare('UPDATE anime_preferences SET status=?,revision=revision+1 WHERE group_id=?').run('completed',original);
 const rows=s.db.prepare('SELECT * FROM request_results ORDER BY rowid').all();
 for(const c of cases){
  const response=await s.post(c.path,c.input,'alice',c.key);expect(response.statusCode,response.body).toBe(200);expect(response.body).toBe(c.body);
  expect(s.db.prepare('SELECT response_json FROM group_request_results WHERE group_id=? AND request_key=?').get(original,c.key)).toEqual(s.db.prepare('SELECT response_json FROM request_results WHERE request_key=?').get(c.key));
  expect((await s.post(c.path,c.input,'alice',c.key)).body).toBe(c.body);
 }
 expect(s.db.prepare('SELECT * FROM request_results ORDER BY rowid').all()).toEqual(rows);
 expect(s.db.prepare('SELECT revision FROM anime_entries WHERE group_id=? AND id=?').get(original,entry)).toEqual({revision:2});
 expect(s.db.prepare('SELECT status,revision FROM anime_preferences WHERE group_id=? AND user_id=?').get(original,'alice')).toEqual({status:'completed',revision:2});
 expect(s.db.prepare('SELECT count(*) n FROM group_anime_operations WHERE group_id=?').get(original)).toEqual({n:5});
 expect(s.db.pragma('foreign_key_check')).toEqual([]);
});

it('keeps exact changed-request and editor denials before replay or revision checks',async()=>{
 const key=randomUUID();let first='';
 const s=await setup(async(post,db)=>{db.prepare("INSERT INTO user_admin_roles VALUES('bob',1,1,?)").run(injectedTime.toISOString());const r=await post('anime/'+entry,metadata,'bob',key);expect(r.statusCode).toBe(200);first=r.body;});
 expect((await s.post('anime/'+entry,metadata,'bob',key)).body).toBe(first);
 const changed=await s.post('anime/'+entry,{...metadata,title:'另一份'},'bob',key);
 expect(changed.json()).toEqual({code:'ANIME_REQUEST_CHANGED',message:'這次操作與原請求不同，請重新讀取後再操作。'});
 changeGroupMemberships(s.db,requireGroupMember(s.db,original,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:1}]},injectedTime);
 const denied=await s.post('anime/'+entry,metadata,'bob',key);
 expect(denied.statusCode).toBe(403);expect(denied.json()).toEqual({code:'ANIME_EDIT_FORBIDDEN',message:'只有管理員或建立者可以修正這個番劇詞條與關聯歌曲。'});
});

it('rejects altered or unproven old receipts without replaying writes and cannot borrow another group source',async()=>{
 const key=randomUUID();const s=await setup(async post=>{expect((await post('anime',manual,'alice',key)).statusCode).toBe(200);});
 const before=s.db.prepare('SELECT * FROM anime_entries WHERE group_id=?').all(original);
 s.db.prepare('UPDATE request_results SET response_json=? WHERE request_key=?').run(JSON.stringify({id:entry,revision:999,duplicate:false}),key);
 expect((await s.post('anime',manual,'alice',key)).json().code).toBe('LEGACY_SOURCE_UNAVAILABLE');
 const unproven=randomUUID();s.db.prepare('INSERT INTO request_results VALUES(?,?,?,?,200,?)').run('alice',unproven,'anime-create:'+hash(JSON.stringify(AnimeCreate.parse(manual))),JSON.stringify({id:entry,revision:0,duplicate:false}),actualTime.toISOString());
 expect((await s.post('anime',manual,'alice',unproven)).json().code).toBe('REQUEST_CONFLICT');
 expect(s.db.prepare('SELECT * FROM anime_entries WHERE group_id=?').all(original)).toEqual(before);
 const scoped=await s.scoped('anime',manual,key);expect(scoped.statusCode,scoped.body).toBe(200);
 expect(s.db.prepare('SELECT count(*) n FROM group_anime_operations WHERE group_id=?').get(original)).toEqual({n:0});
});

it.each(['request_results','group_request_results','group_anime_operations'] as const)('rolls back business data and both receipt protocols when %s fails',async table=>{
 const s=await setup(),key=randomUUID();
 s.db.exec('CREATE TRIGGER reject_original_anime BEFORE INSERT ON '+table+" BEGIN SELECT RAISE(ABORT,'unit'); END");
 const triggered=s.db.serialize();expect((await s.post('anime',manual,'alice',key)).statusCode).toBe(500);expect(s.db.serialize()).toEqual(triggered);
 s.db.exec('DROP TRIGGER reject_original_anime');
 expect(s.db.prepare('SELECT count(*) n FROM anime_entries WHERE group_id=?').get(original)).toEqual({n:1});
 expect(s.db.prepare('SELECT count(*) n FROM request_results').get()).toEqual({n:0});
 const response=await s.post('anime',manual,'alice',key);expect(response.statusCode,response.body).toBe(200);
});

it('keeps original scope/origin/CSRF and current membership required despite forged group hints',async()=>{
 const s=await setup();
 const invalid:Record<string,string>[]=[{'x-account-scope':'wrong'},{origin:'https://wrong.invalid'},{'x-csrf-token':'wrong'}];
 for(const patch of invalid)expect((await s.post('anime',manual,'alice',randomUUID(),patch)).statusCode).toBeGreaterThanOrEqual(400);
 const key=randomUUID(),created=await s.post('anime',manual,'alice',key,{'x-group-id':s.other,'x-group-scope':'forged'});expect(created.statusCode,created.body).toBe(200);
 expect(s.db.prepare('SELECT group_id FROM anime_entries WHERE id=?').get(created.json().id)).toEqual({group_id:original});
 expect((await s.app.inject({method:'POST',url:'/api/v2/groups/'+s.other+'/anime',headers:s.headers('alice'),payload:manual})).statusCode).toBe(409);
});
