import Fastify from 'fastify';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach,expect,it,vi} from 'vitest';
import {requireGroupService,requireGroupMember,requirePublicActivityGroup,type GroupContext} from '@qgroup/database';
import {groupServiceFixture,serviceGroupA as a,serviceNow as now,serviceKey} from '../testsupport/group-service-fixture';
import {registerGroupPublicAPI,readGroupPartnerAPI,readGroupNameEvents} from './group-public-api';
import {readPublicAPI,registerPublicAPI} from './public-api';
import {GroupNameWebhook} from './group-name-webhook';
import {createApp} from './app';
const closes:(()=>Promise<void>|void)[]=[];afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();});
const prefix='/api/public/v2/groups/',id='0123456789abcdef';
async function setup(file=false){const root=mkdtempSync(join(tmpdir(),'qgroup-services-')),s=groupServiceFixture(file?join(root,'state.sqlite3'):':memory:'),app=Fastify();registerGroupPublicAPI(app,s.db,()=>now);registerPublicAPI(app,s.db,()=>now,()=>s.keys.partnerA,()=>{});await app.ready();closes.push(async()=>{await app.close();s.close();rmSync(root,{recursive:true,force:true});});return {...s,app,get:(suffix='/events',g=a,key=s.keys.partnerA)=>app.inject({url:prefix+g+suffix,headers:{authorization:'Bearer '+key}})};}
function image(s:ReturnType<typeof groupServiceFixture>){return s.db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(row=>{const name=(row as {name:string}).name;return [name,s.db.prepare('SELECT * FROM "'+name+'"').all()];});}
it('preserves original fields/order/counts/room names in a scoped readonly transaction',async()=>{
 const s=await setup(true),before=image(s),page=(await s.get()).json();const prior=readPublicAPI(s.legacy,'/api/public/v1/events','',now) as {events:Record<string,unknown>[]};
 expect(page.group_id).toBe(a);expect(page.events).toEqual(prior.events.map(e=>({...e,url:'/g/'+a+'/activities/'+e.id})));
 const detail=(await s.get('/events/'+id)).json(),old=readPublicAPI(s.legacy,'/api/public/v1/events/'+id,'',now) as {event:Record<string,unknown>};
 expect(detail).toEqual({...old,api_version:2,group_id:a,event:{...old.event,url:'/g/'+a+'/activities/'+id}});
 expect(detail.participants.map((p:{name:string})=>p.name)).toEqual(['小白','Guest']);expect(JSON.stringify(detail)).not.toMatch(/PRIVATE_|payer|payment|owner_id|manager_id|invite_token/);
 const b=(await s.get('/events/listen',s.b,s.keys.partnerB)).json();expect(b.participants).toEqual([{attendee_id:'person-b',user_id:'bob',name:'B Bob',status:'confirmed',confirmation_state:'accepted'}]);expect(b.event.counts).toEqual({confirmed:1,waiting:0,tentative:0});expect(b.event.owner_name).toBe('小青');expect(image(s)).toEqual(before);expect(s.db.pragma('foreign_key_check')).toEqual([]);expect(s.db.pragma('query_only',{simple:true})).toBe(0);
});
it('does not let cookies, requested groups, old keys, public policy or another purpose enlarge a grant',async()=>{
 const s=await setup();for(const [g,key] of [[s.b,s.keys.partnerA],[a,s.keys.partnerB],[a,s.keys.nameA],[a,serviceKey('z')]])expect((await s.get('/events',g,key)).statusCode).toBe(404);
 for(const suffix of ['/events/listen','/events/listen/participants','/events/listen/rooms','/events/invite','/events/draft','/events/deleted'])expect((await s.get(suffix)).statusCode).toBe(404);
 expect((await s.get('/group-name/events',a,s.keys.partnerA)).statusCode).toBe(404);expect((await s.get('/group-name/events',s.b,s.keys.nameA)).statusCode).toBe(404);
 expect((await s.app.inject({url:prefix+a+'/events',headers:{cookie:'kanban_session=fixture-alice'}})).statusCode).toBe(401);
 expect((await s.app.inject({url:prefix+a+'/events?api_key='+s.keys.partnerA})).statusCode).toBe(401);
 s.db.prepare("UPDATE group_settings SET policy_json=json_set(policy_json,'$.publicActivities',0),revision=revision+1 WHERE group_id=?").run(a);
 expect(()=>requirePublicActivityGroup(s.db,a)).toThrow();expect((await s.get()).statusCode).toBe(200);
});
it('revalidates purpose, revision, revocation and sealed identity before direct reads',async()=>{
 const s=await setup(),context=requireGroupService(s.db,a,s.keys.partnerA,'partner_read'),name=requireGroupService(s.db,a,s.keys.nameA,'group_name');
 expect(context.servicePurpose).toBe('partner_read');expect(context.credentialHash).toBe(createHash('sha256').update(s.keys.partnerA).digest('hex'));
 for(const fake of [{...context},{...context,servicePurpose:'group_name'},requireGroupMember(s.db,a,'alice'),name])expect(()=>readGroupPartnerAPI(s.db,fake as GroupContext,'/events','',now)).toThrow();
 expect(()=>readGroupNameEvents(s.db,context)).toThrow();s.db.prepare("UPDATE group_service_grants SET active=0,revision=revision+1 WHERE group_id=? AND purpose='partner_read'").run(a);expect(()=>readGroupPartnerAPI(s.db,context,'/events','',now)).toThrow();expect((await s.get()).statusCode).toBe(404);
 s.db.prepare("UPDATE group_service_grants SET active=1,revision=revision+1 WHERE group_id=? AND purpose='partner_read'").run(a);expect(()=>readGroupPartnerAPI(s.db,context,'/events','',now)).toThrow();expect((await s.get()).statusCode).toBe(200);expect(()=>s.db.prepare("DELETE FROM group_service_grants WHERE group_id=?").run(a)).toThrow('revocation');
 s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(a);expect((await s.get()).statusCode).toBe(404);
});
it('pins pagination to group/filter/data revision and rejects same-total changes without truncating',async()=>{
 const s=await setup(),page=(await s.get('/events?limit=1')).json();expect(page.total).toBe(3);expect(page.next_offset).toBe(1);
 const continuation='/events?limit=1&offset=1&snapshot='+page.snapshot;expect((await s.get(continuation)).statusCode).toBe(200);expect((await s.get('/events?offset=1')).statusCode).toBe(400);
 s.db.prepare("UPDATE events SET title='B changed' WHERE group_id=?").run(s.b);expect((await s.get(continuation)).statusCode).toBe(200);
 s.db.prepare("UPDATE events SET title='A changed' WHERE group_id=? AND id=?").run(a,id);expect((await s.get(continuation)).statusCode).toBe(409);
 expect((await s.get('/events?status=open&snapshot='+page.snapshot)).statusCode).toBe(409);expect((await s.get('/events?snapshot='+page.snapshot,s.b,s.keys.partnerB)).statusCode).toBe(409);
 for(const q of ['limit=1&limit=2','limit=101','offset=-1','snapshot=bad','lifecycle=draft','status=deleted','unknown=1'])expect((await s.get('/events?'+q)).statusCode).toBe(400);
});
it('never queries people or titles for the group-name projection and returns an atomic bounded source',async()=>{
 const s=await setup(),prepare=vi.spyOn(s.db,'prepare'),response=await s.get('/group-name/events',a,s.keys.nameA),body=response.json();
 expect(response.statusCode).toBe(200);expect(body.events).toHaveLength(3);expect(Object.keys(body).sort()).toEqual(['api_version','events','group_id','snapshot']);
 expect(prepare.mock.calls.some(([sql])=>/FROM attendees|FROM group_member_profiles|settlement|room_plans/.test(sql))).toBe(false);prepare.mockRestore();
 for(const row of body.events){expect(row.group_id).toBe(a);expect(Object.keys(row).sort()).toEqual(['archived_at','bot_enabled','ends_at','group_id','id','lifecycle','location','starts_at','status']);}
 expect(response.body).not.toMatch(/title|owner|participant|PRIVATE_|B place/);expect((await s.get('/group-name/events?offset=0',a,s.keys.nameA)).statusCode).toBe(400);
 s.db.prepare('UPDATE events SET location=? WHERE group_id=? AND id=?').run('x'.repeat(4*1024*1024),a,id);expect((await s.get('/group-name/events',a,s.keys.nameA)).statusCode).toBe(503);
});
it('keeps legacy readers/notifier and complete runtime closed on scoped storage',async()=>{
 const s=await setup();expect(()=>readPublicAPI(s.db,'/api/public/v1/events','',now)).toThrow('unscoped runtime refused');expect((await s.app.inject({url:'/api/public/v1/events',headers:{authorization:'Bearer '+s.keys.partnerA}})).statusCode).toBe(503);
 expect(()=>new GroupNameWebhook(s.db,{url:'http://127.0.0.1:3002/activity-changed',secret:'1'.repeat(64),stateFile:'/unused'},()=>{})).toThrow('unscoped runtime refused');expect(()=>createApp({db:s.db,origin:'https://unit.invalid'})).toThrow('unscoped runtime refused');
});
it('rejects malformed/duplicated credentials and preserves readonly HEAD/OPTIONS semantics',async()=>{
 const s=await setup();for(const key of ['short',s.keys.partnerA+' extra',s.keys.partnerA+', '+s.keys.partnerA,'é'.repeat(40)])expect((await s.get('/events',a,key)).statusCode).toBe(401);
 const before=image(s),get=await s.get(),head=await s.app.inject({method:'HEAD',url:prefix+a+'/events',headers:{authorization:'Bearer '+s.keys.partnerA}});expect(head.statusCode).toBe(200);expect(head.body).toBe('');expect(head.headers['content-length']).toBe(get.headers['content-length']);expect(get.headers['cache-control']).toBe('no-store');expect(get.headers['set-cookie']).toBeUndefined();expect(get.headers['access-control-allow-origin']).toBeUndefined();
 for(const method of ['POST','PUT','PATCH','DELETE'] as const){const r=await s.app.inject({method,url:prefix+a+'/events',headers:{authorization:'Bearer '+s.keys.partnerA,'content-type':'application/json'},payload:'{bad'});expect(r.statusCode).toBe(405);}
 expect((await s.app.inject({method:'OPTIONS',url:prefix+a+'/events'})).statusCode).toBe(204);
 const address=await s.app.listen({host:'127.0.0.1',port:0});const status=await new Promise<number>((resolve,reject)=>http.get(address+prefix+a+'/events',{headers:['Host',new URL(address).host,'Authorization','Bearer '+s.keys.partnerA,'Authorization','Bearer '+s.keys.partnerA]},r=>{r.resume();r.on('end',()=>resolve(r.statusCode!));}).on('error',reject));expect(status).toBe(401);expect(image(s)).toEqual(before);
});

it('never falls back to a shared account nickname when a group profile is missing',async()=>{
 const s=await setup();s.db.prepare("UPDATE users SET nickname='GLOBAL ACCOUNT LABEL'").run();
 expect((await s.get('/events/'+id)).json().event.owner_name).toBe('小青');expect((await s.get('/events/listen',s.b,s.keys.partnerB)).json().participants[0].name).toBe('B Bob');
 s.db.prepare("DELETE FROM group_member_profiles WHERE group_id=? AND user_id='bob'").run(s.b);
 const result=await s.get('/events/listen',s.b,s.keys.partnerB);expect(result.statusCode).toBe(200);expect(result.json().participants[0].name).toBe('參與者');expect(result.body).not.toContain('GLOBAL ACCOUNT LABEL');
 s.db.exec('DROP TRIGGER group_service_grant_no_delete');expect(()=>requireGroupService(s.db,a,s.keys.partnerA,'partner_read')).toThrow('retention migration required');expect((await s.get()).statusCode).toBe(503);
});
