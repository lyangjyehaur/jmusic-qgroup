import {afterEach,expect,it} from 'vitest';
import {mkdtempSync,cpSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openDatabase,migrateGroupIsolation,provisionGroup} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {testPNG} from '../testsupport/payment-fixture';
import {createApp} from './app';
import {createGroupApplication} from './group-application';
import {putPaymentImage} from './payment-media';
import {accountScope} from './security';

const group='g_'+'a'.repeat(32),time=new Date('2026-12-20T08:15:10Z');
const cleanups:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const cleanup of cleanups.splice(0).reverse())await cleanup();});

it.each(['frozen','blob'] as const)('preserves original %s settlement PNG responses and fences explicit group images',async kind=>{
 const root=mkdtempSync(join(tmpdir(),'qgroup-original-media-')),oldRoot=join(root,'original'),old=openDatabase(join(oldRoot,'state.sqlite3'));fixture(old);
 const raw=testPNG([3,2,1]);
 old.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',1,0,?)").run(time.toISOString());
 old.prepare("INSERT INTO settlement_history(event_id,version,total_cents,headcount,note,qr_image,updated_at,actor_id,actor_name,kind,changed_fields) VALUES('listen',1,100,2,'',?,?,'alice','小青','published','[]')").run(kind==='blob'?raw:null,time.toISOString());
 old.prepare("INSERT INTO settlement_details VALUES('listen',1,'{}')").run();
 old.prepare("INSERT INTO settlement_receipts VALUES('listen',1,'1234567890abcdef',?)").run(raw);
 if(kind==='frozen')old.prepare("INSERT INTO settlement_code_images VALUES('listen',1,'wechat','原碼',?)").run(putPaymentImage(old,raw,time));
 const candidateRoot=join(root,'candidate');cpSync(oldRoot,candidateRoot,{recursive:true});
 const db=openDatabase(join(candidateRoot,'state.sqlite3'));
 migrateGroupIsolation(db,{sourceId:'original-media-unit',groupId:group,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const other=provisionGroup(db,{name:'其他群',adminUserIds:['alice']},'offline:unit',time).id;
 const options={origin:'https://original.invalid',now:()=>time,csrfSecret:'original-media',pairedBackupScheduling:false,activityFormationScheduling:false,musicTrendSampling:false,botEnabledDefault:false};
 const reference=createApp({...options,db:old}),app=createGroupApplication({...options,db}).app;
 cleanups.push(async()=>{await app.close();await reference.close();db.close();old.close();rmSync(root,{recursive:true,force:true});});
 await reference.ready();await app.ready();
 const headers={cookie:'kanban_session=fixture-alice','x-account-scope':accountScope('alice')};
 const suffixes=['/payment-code','/settlement/history/1/payment-code','/settlement/history/1/receipts/1234567890abcdef',...(kind==='frozen'?['/settlement/history/1/payment-codes/wechat']:[])];
 for(const prefix of ['/api/v2/activities/','/api/events/'])for(const suffix of suffixes){
  const request={url:prefix+'listen'+suffix,headers},a=await reference.inject(request),b=await app.inject(request);
  expect(a.statusCode).toBe(200);expect(b.statusCode,b.body).toBe(200);expect(a.rawPayload).toEqual(raw);expect(b.rawPayload).toEqual(raw);
  for(const field of ['content-type','content-length','content-disposition','cache-control','vary'])expect(b.headers[field],field).toEqual(a.headers[field]);
  for(const actor of [headers,{cookie:headers.cookie},{...headers,'x-account-scope':'stale'},{}])for(const method of ['GET','HEAD'] as const){
   const input={...request,headers:actor,method},expected=await reference.inject(input),actual=await app.inject(input);
   expect(actual.statusCode,request.url).toBe(expected.statusCode);expect(actual.rawPayload).toEqual(expected.rawPayload);
   for(const field of ['content-type','content-length','content-disposition','cache-control','vary'])expect(actual.headers[field],field).toEqual(expected.headers[field]);
  }
 }
 for(const suffix of suffixes){
  const response=await app.inject({url:'/api/v2/groups/'+group+'/activities/listen'+suffix,headers});
  expect(response.statusCode,response.body).toBe(200);expect(response.rawPayload).toEqual(raw);expect(response.headers['content-type']).toBe('image/png');expect(response.headers['cache-control']).toBe('private, no-store');expect(response.headers.vary).toBe('Cookie, X-Account-Scope, X-Group-Scope');
  const foreign=await app.inject({url:'/api/v2/groups/'+other+'/activities/listen'+suffix,headers:{...headers,'x-original-group':group,'x-group-id':group}});
  expect(foreign.statusCode).toBe(404);expect(foreign.rawPayload).not.toEqual(raw);
 }
 for(const prefix of ['/api/v2/activities/','/api/events/'])for(const suffix of ['/settlement/history/99/payment-code','/settlement/history/1/payment-codes/alipay','/settlement/history/1/receipts/1111111111111111']){
  const request={url:prefix+'listen'+suffix,headers},a=await reference.inject(request),b=await app.inject(request);
  expect(a.statusCode).toBe(404);expect(b.statusCode).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);
 }
});
