import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireGroupMember,changeGroupMemberships,requireActivityGrantGroup,type DB} from '@qgroup/database';
import {ActivityArrangementInput,GroupPolicy,LegacyPersonalInspection} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {z} from 'zod';
import {fixture} from '../testsupport/fixture';
import {paymentFixture,testPNG} from '../testsupport/payment-fixture';
import {createSecurity,hash,accountScope} from './security';
import {registerPaymentCodeLibrary,preparePaymentCode,paymentCodeLibrary} from './payment-codes';
import {groupPaymentCodeSource,paymentCodeSourceForSchema} from './group-payment-library';
import {createGroupActivity} from './group-activity-commands';
import {registerLegacyPersonal} from './legacy-personal';
import {originalRequestSignature} from './legacy-local';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {eventRow} from './activity-arrangements';
import {imageDigest} from './payment-media';
const groupA='g_'+'a'.repeat(32),sourceId='f'.repeat(16),moment=new Date('2026-12-06T08:00:00Z'),origin='https://private-code.invalid';
const cleanups:(()=>Promise<void>)[]=[];afterEach(async()=>{for(const work of cleanups.splice(0).reverse())await work();});
const capture=(db:DB,g=groupA)=>groupOwnedTables.map(t=>[t,db.prepare('SELECT * FROM "'+t+'" WHERE group_id=?').all(g)]);
async function setup(){
 const root=mkdtempSync(join(tmpdir(),'qgroup-group-private-code-')),db=openDatabase(join(root,'state.sqlite3'));fixture(db);paymentFixture(db);
 const oldEvent={...eventRow(db,'past')!,id:sourceId};db.prepare('INSERT INTO events('+Object.keys(oldEvent).join(',')+') VALUES('+Object.keys(oldEvent).map(()=>'?').join(',')+')').run(...Object.values(oldEvent));
 db.prepare("INSERT INTO settlement_history(event_id,version,total_cents,headcount,note,qr_image,updated_at,actor_id,actor_name,kind,changed_fields) VALUES(?,1,100,1,'',?,?,'alice','小青','published','[]')").run(sourceId,testPNG(),moment.toISOString());
 db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('dave',hash('fixture-dave'),'管理員',moment.toISOString());db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(hash('fixture-dave'),'dave',moment.toISOString());
 migrateGroupIsolation(db,{sourceId:'unit',groupId:groupA,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},moment);
 const {id:groupB}=provisionGroup(db,{name:'B',adminUserIds:['alice','dave']},'offline:unit',moment),event=createGroupActivity(db,requireGroupMember(db,groupB,'alice'),{values:ActivityArrangementInput.parse({title:'本群結算',category:'其他',location:'B',startsAt:'2099-12-12T06:00:00Z',deadline:'2099-12-11T06:00:00Z',capacity:3}),publish:true,confirm:true,acceptConditions:true},moment);
 db.prepare("INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,'bob',?)").run(groupB,event.id,moment.toISOString());
 db.prepare("INSERT INTO settlement_history(group_id,event_id,version,total_cents,headcount,note,qr_image,updated_at,actor_id,actor_name,kind,changed_fields) VALUES(?,?,1,100,1,'',?,?,'bob','活動來賓','published','[]')").run(groupB,event.id,testPNG([10,20,30]),moment.toISOString());
 db.prepare("INSERT INTO settlement_history(group_id,event_id,version,total_cents,headcount,note,qr_image,updated_at,actor_id,actor_name,kind,changed_fields) VALUES(?,?,2,100,1,'',?,?,'alice','小青','edited','[]')").run(groupB,event.id,testPNG([30,20,10]),moment.toISOString());
 const app=Fastify(),security=createSecurity(db,origin,()=>moment,'unit-secret');await app.register(cookie);app.setErrorHandler((e,_req,reply)=>{if(e instanceof DomainError)return reply.code(e.status).send({code:e.code,message:e.message});if(e instanceof z.ZodError)return reply.code(400).send({code:'INVALID_INPUT'});return reply.code(500).send({code:'INTERNAL_ERROR',reason:e instanceof Error?e.message:'unknown'});});
 const source=paymentCodeSourceForSchema(db);registerPaymentCodeLibrary(app,db,security,()=>moment,source);registerLegacyPersonal(app,db,security,()=>moment,false,source);await app.ready();
 cleanups.push(async()=>{await app.close();db.close();rmSync(root,{recursive:true,force:true});});
 const headers=(actor='alice')=>{const user={kind:'member' as const,id:actor,nickname:actor,tokenHash:hash('fixture-'+actor),scope:accountScope(actor)};return {cookie:'kanban_session=fixture-'+actor,'x-account-scope':user.scope,origin,'x-csrf-token':security.csrf(user),'idempotency-key':randomUUID()};};
 const body=(event_id=event.id,version=1,kind:'other'|'wechat'='other')=>({kind:'alipay' as const,name:'私人保存',source:{event_id,version,kind},confirm:true});
 const save=(payload=body(),actor='bob',auth=headers(actor))=>app.inject({method:'POST',url:'/api/v2/me/payment-codes',headers:auth,payload});
 const legacy=(event_id=event.id,version=1,kind:'other'|'wechat'='other')=>({method:'POST' as const,path:'/api/payment-codes',data:{kind:'alipay',name:'私人保存',source:{event_id,version,kind}},requestKey:randomBytes(16).toString('hex')});
 const send=(payload:object,action='inspect',actor='bob')=>app.inject({method:'POST',url:'/api/v2/me/legacy-requests/personal/'+action,headers:headers(actor),payload});
 return {app,db,root,groupB,id:event.id,headers,body,save,legacy,send};
}
it('saves only the original publisher own authorized source into the account library without modifying either group',async()=>{
 const s=await setup(),a=capture(s.db),b=capture(s.db,s.groupB),request=s.body(),auth=s.headers('bob'),saved=await s.save(request,'bob',auth);expect(saved.statusCode,saved.body).toBe(200);
 expect((await s.save(request,'bob',auth)).body).toBe(saved.body);expect((await s.app.inject({url:saved.json().url,headers:s.headers('bob')})).rawPayload).toEqual(testPNG([10,20,30]));
 expect((await s.app.inject({url:saved.json().url,headers:s.headers('alice')})).statusCode).toBe(404);expect(paymentCodeLibrary(s.db,'alice').codes).toHaveLength(0);expect(paymentCodeLibrary(s.db,'bob').codes).toHaveLength(1);
 expect(s.db.prepare('SELECT 1 FROM group_memberships WHERE group_id=? AND user_id=?').get(s.groupB,'bob')).toBeUndefined();expect(capture(s.db)).toEqual(a);expect(capture(s.db,s.groupB)).toEqual(b);
 expect(()=>preparePaymentCode(s.db,'bob',request)).toThrow('Legacy payment source reader requires schema 19');
});
it('rejects a different publisher, a missing activity/version/kind and public-only access even with the same account',async()=>{
 const s=await setup(),before=capture(s.db);expect((await s.save(s.body(),'alice')).statusCode).toBe(403);expect((await s.save(s.body(),'dave')).statusCode).toBe(403);
 expect((await s.save(s.body('missing'),'alice')).statusCode).toBe(403);expect((await s.save(s.body(s.id,3),'alice')).statusCode).toBe(403);expect((await s.save(s.body(s.id,1,'wechat'))).statusCode).toBe(400);
 s.db.prepare('DELETE FROM event_access WHERE group_id=? AND user_id=?').run(s.groupB,'bob');const policy=GroupPolicy.parse({publicActivities:true});s.db.prepare('UPDATE group_settings SET policy_json=?,revision=revision+1 WHERE group_id=?').run(JSON.stringify(policy),s.groupB);
 expect((await s.save()).statusCode).toBe(403);expect(paymentCodeLibrary(s.db,'bob').codes).toHaveLength(0);expect(capture(s.db)).toEqual(before);
});
it('rechecks source authorization for canonical and original committed receipts while the saved private code remains owned',async()=>{
 const s=await setup(),auth=s.headers('bob'),request=s.body(),saved=await s.save(request,'bob',auth);expect(saved.statusCode,saved.body).toBe(200);
 const i=s.legacy(),inspection=await s.send(i);expect(inspection.statusCode,inspection.body).toBe(200);const p=LegacyPersonalInspection.parse(inspection.json());if(p.state!=='retryable')throw Error('retryable');const retry={...i,confirm:true,recovery_token:p.recovery_token};expect((await s.send(retry,'retry')).json().state).toBe('committed');
 const receipt=s.db.prepare('SELECT response_json FROM request_results WHERE user_id=? AND request_key=?').get('bob',i.requestKey);s.db.prepare('DELETE FROM event_access WHERE group_id=? AND user_id=?').run(s.groupB,'bob');
 expect((await s.save(request,'bob',auth)).statusCode).toBe(403);expect((await s.send(i)).statusCode).toBe(403);expect((await s.send(retry,'retry')).statusCode).toBe(403);
 expect(s.db.prepare('SELECT response_json FROM request_results WHERE user_id=? AND request_key=?').get('bob',i.requestKey)).toEqual(receipt);const image=await s.app.inject({url:saved.json().url,headers:s.headers('bob')});expect(image.statusCode).toBe(200);expect(image.headers['cache-control']).toBe('private, no-store');
});
it('fences original review across revoke-and-regrant and policy changes without changing raw legacy receipts',async()=>{
 const s=await setup(),i=s.legacy(),r=await s.send(i),p=LegacyPersonalInspection.parse(r.json());if(p.state!=='retryable')throw Error('retryable');
 const oldScope=groupPaymentCodeSource(s.db,'bob',s.body().source).authorityScope;
 s.db.prepare('DELETE FROM event_access WHERE group_id=? AND user_id=?').run(s.groupB,'bob');s.db.prepare("INSERT INTO event_access(group_id,event_id,user_id,created_at) VALUES(?,?,'bob',?)").run(s.groupB,s.id,moment.toISOString());
 expect(groupPaymentCodeSource(s.db,'bob',s.body().source).authorityScope).not.toBe(oldScope);expect((await s.send({...i,confirm:true,recovery_token:p.recovery_token},'retry')).statusCode).toBe(409);expect(paymentCodeLibrary(s.db,'bob').codes).toHaveLength(0);
 const review=await s.send(i),p2=LegacyPersonalInspection.parse(review.json());if(p2.state!=='retryable')throw Error('retryable');const result=await s.send({...i,confirm:true,recovery_token:p2.recovery_token},'retry');expect(result.json().state).toBe('committed');
 const raw=s.db.prepare('SELECT signature,response_json,response_status FROM request_results WHERE request_key=?').get(i.requestKey) as {signature:string;response_json:string;response_status:number};expect(raw.signature).toBe(originalRequestSignature(i.method,i.path,i.data));expect(raw.response_status).toBe(201);expect(JSON.parse(raw.response_json).url).toMatch(/^\/api\/payment-codes\/[a-f0-9]{16}\/image$/);expect((await s.send(i)).json().state).toBe('committed');
});
it('uses only the selected source group music policy and never requires membership for a resource guest',async()=>{
 const s=await setup();const policy=GroupPolicy.parse({musicAccessRequired:true,resourceActivityMusicRequired:false});s.db.prepare('UPDATE group_settings SET policy_json=?,revision=revision+1 WHERE group_id=?').run(JSON.stringify(policy),s.groupB);
 expect((await s.save(s.body(s.id,2),'alice')).statusCode).toBe(403);expect((await s.save()).statusCode).toBe(200);expect(()=>requireActivityGrantGroup(s.db,s.groupB,s.id,'bob')).not.toThrow();
 s.db.prepare('UPDATE group_settings SET policy_json=?,revision=revision+1 WHERE group_id=?').run(JSON.stringify({...policy,resourceActivityMusicRequired:true}),s.groupB);expect((await s.save()).statusCode).toBe(403);
 expect((await s.save(s.body('past',1,'wechat'),'alice')).statusCode).toBe(200);
});
it('preserves original publisher source authority after membership and activity-owner changes',async()=>{
 const s=await setup(),request=s.body(sourceId,1),auth=s.headers('alice'),saved=await s.save(request,'alice',auth);expect(saved.statusCode,saved.body).toBe(200);
 const i=s.legacy(sourceId,1),code=paymentCodeLibrary(s.db,'alice').codes[0]!;const raw=JSON.stringify({...code,url:'/api/payment-codes/'+code.id+'/image'});
 s.db.prepare('INSERT INTO request_results VALUES(?,?,?,?,201,?)').run('alice',i.requestKey,originalRequestSignature(i.method,i.path,i.data),raw,moment.toISOString());expect((await s.send(i,'inspect','alice')).json().state).toBe('committed');
 // Original account source authority is the frozen settlement publisher,
 // independent of later membership or activity ownership.
 s.db.prepare("UPDATE group_memberships SET role='admin',revision=revision+1 WHERE group_id=? AND user_id='bob'").run(groupA);
 changeGroupMemberships(s.db,requireGroupMember(s.db,groupA,'bob'),{members:[{userId:'alice',revision:1,role:'member',status:'suspended'}]},moment);
 s.db.prepare("UPDATE events SET owner_id='bob' WHERE group_id=? AND id=?").run(groupA,sourceId);
 expect((await s.save(request,'alice',auth)).statusCode).toBe(200);expect((await s.send(i,'inspect','alice')).statusCode).toBe(200);expect(s.db.prepare('SELECT response_json FROM request_results WHERE request_key=?').get(i.requestKey)).toEqual({response_json:raw});
 expect(()=>groupPaymentCodeSource(s.db,'alice',request.source)).toThrow(DomainError);
});
it('keeps archive and upload independent from group qualification and rejects account changes and corrupted replay ownership',async()=>{
 const s=await setup(),png=testPNG(),payload={kind:'alipay' as const,name:'上傳',image:png.toString('base64'),confirm:true},auth=s.headers('bob');
 s.db.prepare('DELETE FROM event_access WHERE group_id=? AND user_id=?').run(s.groupB,'bob');const saved=await s.app.inject({method:'POST',url:'/api/v2/me/payment-codes',headers:auth,payload});expect(saved.statusCode,saved.body).toBe(200);
 expect((await s.app.inject({method:'POST',url:'/api/v2/me/payment-codes',headers:{...auth,'x-account-scope':accountScope('alice')},payload})).statusCode).toBe(409);
 const archive=await s.app.inject({method:'DELETE',url:'/api/v2/me/payment-codes/'+saved.json().id,headers:s.headers('bob'),payload:{confirm:true}});expect(archive.statusCode).toBe(200);expect((await s.app.inject({method:'POST',url:'/api/v2/me/payment-codes',headers:auth,payload})).statusCode).toBe(200);
 s.db.prepare("UPDATE user_payment_codes SET user_id='alice' WHERE id=?").run(saved.json().id);expect((await s.app.inject({method:'POST',url:'/api/v2/me/payment-codes',headers:auth,payload})).statusCode).toBe(404);
 expect((s.db.prepare('SELECT digest FROM user_payment_codes WHERE id=?').get(saved.json().id) as {digest:string}).digest).toBe(imageDigest(png));
});
it('rolls back private code metadata on mandatory receipt failure without touching group data or producing work',async()=>{
 const s=await setup(),a=capture(s.db),b=capture(s.db,s.groupB);s.db.exec("CREATE TRIGGER synthetic BEFORE INSERT ON request_results BEGIN SELECT RAISE(ABORT,'synthetic'); END");const result=await s.save();expect(result.statusCode,result.body).toBe(500);expect(paymentCodeLibrary(s.db,'bob').codes).toHaveLength(0);expect(capture(s.db)).toEqual(a);expect(capture(s.db,s.groupB)).toEqual(b);expect(s.db.prepare('SELECT 1 FROM bot_outbox').get()).toBeUndefined();
});
