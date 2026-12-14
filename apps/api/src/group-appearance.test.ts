import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {randomUUID} from 'node:crypto';
import {afterEach,expect,it,vi} from 'vitest';
import {z} from 'zod';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,requirePublicAppearanceGroup,requirePublicActivityGroup,changeGroupMemberships,readGroupPolicy,updateGroupPolicy,wallpaperDigest,type DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {GroupAppearance,AppearanceCommand} from '@qgroup/contracts';
import {fixture} from '../testsupport/fixture';
import {testPNG} from '../testsupport/payment-fixture';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {createSecurity,hash,accountScope} from './security';
import {groupAuthorityScope} from './group-security';
import {registerHttpResponseValidation} from './http-responses';
import {registerGroupAppearance,groupAppearance,groupWallpaperAsset,readGroupAppearanceResult} from './group-appearance';
import {appearance,wallpaperImage} from './appearance';

const groupA='g_'+'a'.repeat(32),wallA='w_'+'a'.repeat(24),origin='https://appearance.invalid',time=new Date('2026-12-06T08:00:00Z'),cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const snapshot=(db:DB,g:string)=>[...groupOwnedTables,'group_settings','group_memberships','group_membership_history','group_request_results','group_appearance_operations','group_resource_ownership','group_wallpaper_legacy_sources'].map(t=>db.prepare('SELECT * FROM '+t+' WHERE group_id=? ORDER BY rowid').all(g));
function seed(db:DB){fixture(db);db.prepare("INSERT INTO user_admin_roles VALUES('alice',1,1,'unit')").run();const raw=testPNG(),digest=wallpaperDigest(raw);db.prepare('INSERT INTO wallpaper_assets VALUES(?,?,?,?)').run(digest,'image/png',raw,raw.length);db.prepare('INSERT INTO wallpaper_items VALUES(?,?,?,1,0,?)').run(wallA,'/walls/original.png','來源圖片',digest);db.prepare("INSERT INTO music_documents VALUES('site_appearance',0,?)").run(JSON.stringify({title:'來源群'}));}
async function setup(decode:typeof wallpaperImage=wallpaperImage){
 const db=openDatabase(':memory:'),old=openDatabase(':memory:');for(const d of [db,old])seed(d);
 migrateGroupIsolation(db,{sourceId:'unit-appearance',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time);changeGroupMemberships(db,requireGroupMember(db,b.id,'alice'),{members:[{userId:'bob',role:'member',status:'active',revision:0}]},time);
 const app=Fastify(),security=createSecurity(db,origin,()=>time,'unit');await app.register(cookie);registerHttpResponseValidation(app);app.setErrorHandler((error,_request,reply)=>{if(error instanceof DomainError)return reply.code(error.status).send({code:error.code,message:error.message});if(error instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR'});});registerGroupAppearance(app,db,security,()=>time,decode);await app.ready();cleanup.push(async()=>{await app.close();db.close();old.close();});
 const headers=(user='alice')=>({cookie:'kanban_session=fixture-'+user,'x-account-scope':accountScope(user)}),writeHeaders=(g=b.id,user='alice')=>({...headers(user),origin,'x-csrf-token':security.csrf({kind:'member',id:user,nickname:user,tokenHash:hash('fixture-'+user),scope:accountScope(user)}),'x-group-scope':groupAuthorityScope(accountScope(user),requireGroupMember(db,g,user))});
 const get=(path='appearance',g=b.id,user='alice',patch:object={})=>app.inject({url:'/api/v2/groups/'+g+'/'+path,headers:{...headers(user),...patch}});
 const read=(g=b.id,admin=true)=>groupAppearance(db,requireGroupMember(db,g,'alice'),!admin);
 const post=(input:object,g=b.id,user='alice',key=randomUUID(),patch:object={})=>app.inject({method:'POST',url:'/api/v2/groups/'+g+'/admin/appearance',headers:{...writeHeaders(g,user),'idempotency-key':key,...patch},payload:input});
 const command=(input:object,g=b.id)=>AppearanceCommand.parse({revision:read(g).revision,confirm:true,...input});
 const upload=async(g=b.id,raw=testPNG(),name='本群圖片')=>{const input=command({command:'upload',name,mime:'image/png',data:raw.toString('base64')},g),key=randomUUID(),result=await post(input,g,'alice',key);expect(result.statusCode,result.body).toBe(200);return {input,key,result:result.json(),raw};};
 const policy=(publicAppearance:boolean,g=b.id)=>{const c=requireGroupMember(db,g,'alice'),p=readGroupPolicy(db,c);updateGroupPolicy(db,c,{policy:{...p.policy,publicAppearance},revision:p.revision},time);};
 const role=(status:'active'|'left',role:'admin'|'member'='admin',g=b.id)=>{const row=db.prepare("SELECT revision FROM group_memberships WHERE group_id=? AND user_id='alice'").get(g) as {revision:number};changeGroupMemberships(db,requireGroupMember(db,g,'alice'),{members:[{userId:'alice',role,status,revision:row.revision}]},time);};
 return {db,old,app,security,groupB:b.id,headers,writeHeaders,get,read,post,command,upload,policy,role};
}
it('preserves the source manifest and exact image bytes using canonical group URLs',async()=>{
 const s=await setup(),legacy=appearance(s.old,true),current=groupAppearance(s.db,requirePublicAppearanceGroup(s.db,groupA));
 expect({...current,groupId:undefined,revision:legacy.revision,items:current.items.map(i=>({...i,url:i.url.replace('/groups/'+groupA,''),digestURL:i.digestURL?.replace('/groups/'+groupA,'')}))}).toEqual({...legacy,groupId:undefined});
 const image=await s.app.inject({url:current.items[0]!.digestURL!});expect(image.statusCode,image.body).toBe(200);expect(image.rawPayload).toEqual(testPNG());expect(image.headers['cache-control']).toBe('no-store');expect(image.headers['x-content-type-options']).toBe('nosniff');expect((await s.get('appearance',groupA)).headers['cache-control']).toBe('no-store');expect(()=>appearance(s.db)).toThrow('unscoped');
 expect(s.read().items).toEqual([]);expect(s.read().siteTitle).toBe('群聚');expect(s.db.prepare('SELECT * FROM group_wallpaper_legacy_sources').all()).toEqual([{source:'/walls/original.png',group_id:groupA,item_id:wallA}]);
});
it('shares bytes without sharing references, and collects only after every group reference is deleted',async()=>{
 const s=await setup(),before=snapshot(s.db,groupA),upload=await s.upload(),item=s.read().items[0]!;expect(s.db.prepare('SELECT count(*) n FROM wallpaper_assets').get()).toEqual({n:1});
 expect((await s.get('appearance/walls/'+wallA+'/image')).statusCode).toBe(404);expect((await s.get('appearance/walls/'+item.id+'/image',groupA)).statusCode).toBe(404);
 expect((await s.post(s.command({command:'delete',id:item.id}))).statusCode).toBe(200);expect(s.db.prepare('SELECT count(*) n FROM wallpaper_assets').get()).toEqual({n:1});expect(snapshot(s.db,groupA)).toEqual(before);
 expect((await s.post(s.command({command:'delete',id:wallA},groupA),groupA)).statusCode).toBe(200);expect(s.db.prepare('SELECT * FROM wallpaper_assets').all()).toEqual([]);expect((await s.get('appearance/walls/'+wallA+'/image',groupA)).statusCode).toBe(404);expect(upload.raw).toEqual(testPNG());expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
it('limits public appearance authority to enabled group references and revokes it when policy changes',async()=>{
 const s=await setup(),a=await s.upload(),item=s.read().items[0]!;expect((await s.get('appearance',s.groupB,'alice',{cookie:''})).statusCode).toBe(404);s.policy(true);const c=requirePublicAppearanceGroup(s.db,s.groupB);
 expect((await s.get('appearance/walls/'+item.id+'/image',s.groupB,'alice',{cookie:''})).rawPayload).toEqual(a.raw);expect(()=>groupAppearance(s.db,requirePublicActivityGroup(s.db,groupA))).toThrow('壁紙不存在');expect(()=>groupAppearance(s.db,c,false)).toThrow('管理權限');
 expect((await s.post(s.command({command:'toggle',id:item.id,enabled:false}))).statusCode).toBe(200);expect((await s.get()).json().items).toEqual([]);expect((await s.get('appearance/walls/'+item.id+'/image',s.groupB,'bob')).statusCode).toBe(404);expect((await s.get('appearance/walls/'+item.id+'/image')).statusCode).toBe(200);expect((await s.get('appearance/walls/'+item.id+'/image',s.groupB,'alice',{cookie:''})).statusCode).toBe(404);
 s.policy(false);expect(()=>groupWallpaperAsset(s.db,c,item.id)).toThrow();expect((await s.get('appearance',s.groupB,'alice',{cookie:''})).statusCode).toBe(404);
});
it('keeps all configuration, order, toggle and name operations inside one group',async()=>{
 const s=await setup(),before=snapshot(s.db,groupA),a=await s.upload(),b=await s.upload(s.groupB,testPNG([12,34,56]),'另一張');
 for(const input of [{command:'site',siteTitle:'  B群  '},{command:'config',rotateSeconds:30},{command:'move',id:b.result.id,direction:-1},{command:'toggle',id:a.result.id,enabled:false}]){const r=await s.post(s.command(input));expect(r.statusCode,r.body).toBe(200);}
 expect(s.read()).toMatchObject({siteTitle:'B群',rotateSeconds:30,items:[{id:b.result.id,enabled:true},{id:a.result.id,enabled:false}]});expect(s.read(s.groupB,false).items.map(i=>i.id)).toEqual([b.result.id]);expect(snapshot(s.db,groupA)).toEqual(before);expect(s.db.prepare('SELECT * FROM bot_outbox WHERE group_id=?').all(s.groupB)).toEqual([]);
});
it('requires group administrator, confirmation and account/device/write scope on every replay and recovery',async()=>{
 const s=await setup(),input=s.command({command:'site',siteTitle:'B'}),key=randomUUID();expect((await s.post(input,s.groupB,'bob')).statusCode).toBe(403);expect((await s.get('admin/appearance',s.groupB,'bob')).statusCode).toBe(403);
 for(const patch of [{origin:'https://evil.invalid'},{'x-csrf-token':'bad'},{'x-account-scope':'bad'},{'x-group-scope':s.writeHeaders(groupA)['x-group-scope']}])expect((await s.post(input,s.groupB,'alice',key,patch)).statusCode).toBeGreaterThanOrEqual(400);
 expect((await s.post({...input,confirm:false})).statusCode).toBe(400);expect((await s.post(input,s.groupB,'alice',key)).statusCode).toBe(200);s.role('active','member');expect((await s.post(input,s.groupB,'alice',key)).statusCode).toBe(403);expect((await s.get('appearance/operation-results/'+key)).statusCode).toBe(403);
});
it('replays uploads without decoding, recovers after delete and does not repeat or overwrite later operations',async()=>{
 const decode=vi.fn(wallpaperImage),s=await setup(decode),a=await s.upload(),count=decode.mock.calls.length;expect((await s.post(a.input,s.groupB,'alice',a.key)).json()).toEqual(a.result);expect(decode).toHaveBeenCalledTimes(count);
 expect((await s.post(s.command({command:'delete',id:a.result.id}))).statusCode).toBe(200);expect((await s.get('appearance/operation-results/'+a.key)).json()).toEqual({state:'completed',result:a.result});expect((await s.post(a.input,s.groupB,'alice',a.key)).json()).toEqual(a.result);expect(s.read().items).toEqual([]);expect(decode).toHaveBeenCalledTimes(count);expect((await s.get('appearance/operation-results/'+a.key,groupA)).json()).toEqual({state:'not_found'});expect((await s.post({...a.input,name:'不同内容'},s.groupB,'alice',a.key)).statusCode).toBe(409);
 const records=JSON.stringify(s.db.prepare('SELECT * FROM group_request_results WHERE group_id=?').all(s.groupB));expect(records).not.toContain(a.input.command==='upload'?a.input.data:'no-data');expect(records).not.toContain('fixture-alice');
});
it.each(['success','failure'] as const)('rejects late upload %s after revoked/regranted authority, despite current membership being active',async outcome=>{
 let arrived!:()=>void,release!:()=>void;const captured=new Promise<void>(r=>{arrived=r;}),pending=new Promise<void>(r=>{release=r;}),s=await setup(async(data,mime)=>{arrived();await pending;if(outcome==='failure')throw new DomainError('WALLPAPER_IMAGE','invalid');return wallpaperImage(data,mime);}),before=snapshot(s.db,s.groupB),input=s.command({command:'upload',name:'遲到',mime:'image/png',data:testPNG().toString('base64')});
 const response=s.post(input);await captured;s.role('left');s.db.prepare("UPDATE group_memberships SET status='active',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(s.groupB);const after=snapshot(s.db,s.groupB);release();expect((await response).statusCode).toBe(409);expect(snapshot(s.db,s.groupB)).toEqual(after);expect(s.read().items).toEqual([]);expect(after).not.toEqual(before);
});
it.each(['session','appearance'] as const)('rejects late upload when %s changes',async change=>{
 let arrived!:()=>void,release!:()=>void;const captured=new Promise<void>(r=>{arrived=r;}),pending=new Promise<void>(r=>{release=r;}),s=await setup(async(data,mime)=>{arrived();await pending;return wallpaperImage(data,mime);});const response=s.post(s.command({command:'upload',name:'遲到',mime:'image/png',data:testPNG().toString('base64')}));await captured;
 if(change==='session')s.db.prepare('DELETE FROM browser_sessions WHERE token_hash=?').run(hash('fixture-alice'));else expect((await s.post(s.command({command:'site',siteTitle:'新名稱'}))).statusCode).toBe(200);
 const before=snapshot(s.db,s.groupB);release();expect((await response).statusCode).toBeGreaterThanOrEqual(400);expect(snapshot(s.db,s.groupB)).toEqual(before);expect(s.read().items).toEqual([]);
});
it('accepts a late upload when only another group changes',async()=>{
 let arrived!:()=>void,release!:()=>void;const captured=new Promise<void>(r=>{arrived=r;}),pending=new Promise<void>(r=>{release=r;}),s=await setup(async(data,mime)=>{arrived();await pending;return wallpaperImage(data,mime);});const response=s.post(s.command({command:'upload',name:'本群',mime:'image/png',data:testPNG().toString('base64')}));await captured;expect((await s.post(s.command({command:'site',siteTitle:'A新名稱'},groupA),groupA)).statusCode).toBe(200);const a=snapshot(s.db,groupA);release();expect((await response).statusCode).toBe(200);expect(snapshot(s.db,groupA)).toEqual(a);expect(s.read().items).toHaveLength(1);
});
it.each(['appearance_actions','group_request_results','group_appearance_operations'] as const)('rolls back every change when %s cannot be saved',async table=>{
 const s=await setup(),before=snapshot(s.db,s.groupB),assets=s.db.prepare('SELECT * FROM wallpaper_assets').all(),key=randomUUID(),input=s.command({command:'upload',name:'失敗',mime:'image/png',data:testPNG([9,8,7]).toString('base64')});s.db.exec('CREATE TRIGGER fail_appearance BEFORE INSERT ON '+table+" BEGIN SELECT RAISE(ABORT,'unit'); END");expect((await s.post(input,s.groupB,'alice',key)).statusCode).toBe(500);expect(snapshot(s.db,s.groupB)).toEqual(before);expect(s.db.prepare('SELECT * FROM wallpaper_assets').all()).toEqual(assets);s.db.exec('DROP TRIGGER fail_appearance');expect((await s.post(input,s.groupB,'alice',key)).statusCode).toBe(200);
});
it('freezes audit and legacy provenance, rejects forged group URLs and corrupted shared bytes',async()=>{
 const s=await setup(),a=await s.upload(),item=s.read().items[0]!,action=s.db.prepare('SELECT * FROM appearance_actions WHERE group_id=?').get(s.groupB) as Record<string,unknown>;
 expect(()=>s.db.prepare('UPDATE appearance_actions SET actor_id=NULL').run()).toThrow('append-only');expect(()=>s.db.prepare('DELETE FROM appearance_actions').run()).toThrow('append-only');expect(()=>s.db.prepare('INSERT OR REPLACE INTO appearance_actions(group_id,id,actor_id,actor_ref,command,item_id,created_at) VALUES(?,?,?,?,?,?,?)').run(s.groupB,action.id,'alice','account:alice','delete',item.id,time.toISOString())).toThrow('replacement');
 expect(()=>s.db.prepare('UPDATE group_wallpaper_legacy_sources SET group_id=?').run(s.groupB)).toThrow('append-only');expect(()=>s.db.prepare('DELETE FROM group_wallpaper_legacy_sources').run()).toThrow('append-only');expect(()=>s.db.prepare('INSERT OR REPLACE INTO group_wallpaper_legacy_sources VALUES(?,?,?)').run('/walls/original.png',s.groupB,item.id)).toThrow('replacement');
 expect(GroupAppearance.safeParse({...s.read(),items:[{...item,url:item.url.replace(s.groupB,groupA)}]}).success).toBe(false);expect(GroupAppearance.safeParse({...s.read(),items:[{...item,digestURL:item.digestURL!.replace(item.id,wallA)}]}).success).toBe(false);
 expect((await s.get('appearance/walls/'+item.id+'/image/'+'0'.repeat(64))).statusCode).toBe(404);s.db.prepare('UPDATE wallpaper_assets SET data=?,size=? WHERE digest=?').run(Buffer.from('corrupt'),7,wallpaperDigest(a.raw));expect((await s.get('appearance/walls/'+item.id+'/image')).statusCode).toBe(503);expect((await s.post(s.command({command:'upload',name:'相同內容',mime:'image/png',data:a.raw.toString('base64')}))).statusCode).toBe(503);expect(s.read().items).toHaveLength(1);
 expect(readGroupAppearanceResult(s.db,requireGroupMember(s.db,s.groupB,'alice'),a.key)).toEqual(a.result);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
