import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {ServerResponse,type IncomingMessage} from 'node:http';
import type {InjectOptions} from 'fastify';
import {migrateGroupIsolation,openDatabase,provisionGroup} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {timePollFixture} from '../testsupport/time-poll-fixture';
import {createApp} from './app';
import {createGroupRehearsalApp} from '../testsupport/group-app';
import {accountScope,createSecurity,hash} from './security';
import {originalRequestSignature} from './legacy-local';

const groupId='g_'+'a'.repeat(32),origin='https://original-check.invalid',stamp='2026-12-10T03:37:10.000Z';
const input={requestKey:'a'.repeat(64),method:'POST' as const,path:'/api/events',data:{title:'原操作',fields:['原文',false,null,0.000001]}};
type DB=ReturnType<typeof openDatabase>;
const closes:(()=>Promise<void>)[]=[];
const nativeWriteHead=ServerResponse.prototype.writeHead;
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(stamp));
 // Node generates its default HTTP Date using its internal real clock.
 // Bind that transport default to the same fixture time on both sides;
 // explicit application headers remain subject to the complete comparison.
 vi.spyOn(ServerResponse.prototype,'writeHead').mockImplementation(function(this:ServerResponse,...args){
  if(this.sendDate&&!this.hasHeader('date'))this.setHeader('Date',new Date(stamp).toUTCString());
  return Reflect.apply(nativeWriteHead,this,args) as ServerResponse;
 });
});
afterEach(async()=>{try{for(const close of closes.splice(0).reverse())await close();}finally{vi.restoreAllMocks();vi.useRealTimers();}});
async function setup(before?:(db:DB)=>void){
 const old=openDatabase(':memory:');fixture(old);timePollFixture(old);before?.(old);
 const {default:SQLite}=await import('better-sqlite3'),db=new SQLite(old.serialize());db.pragma('foreign_keys=ON');
 migrateGroupIsolation(db,{sourceId:'original-check-unit',groupId,name:'原群',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},new Date(stamp));
 const options=(db:DB)=>({db,origin,now:()=>new Date(stamp),csrfSecret:'original-check-unit',activityFormationScheduling:false,pairedBackupScheduling:false,musicTrendSampling:false,botEnabledDefault:false});
 const reference=createApp(options(old)),app=createGroupRehearsalApp(options(db)).app;await reference.ready();await app.ready();
 closes.push(async()=>{await app.close();await reference.close();db.close();old.close();});
 const headers=(id='alice')=>{
  const tokenHash=hash('fixture-'+id),scope=accountScope(id),security=createSecurity(db,origin,()=>new Date(stamp),'original-check-unit');
  return {cookie:'kanban_session=fixture-'+id,origin,'x-account-scope':scope,'x-csrf-token':security.csrf({kind:'member',id,nickname:id,tokenHash,scope})};
 };
 const pair=async(payload:InjectOptions['payload']=input,patch:Record<string,string>={})=>{
  const request:InjectOptions={method:'POST',url:'/api/v2/me/legacy-requests/check?ignored=1',headers:{...headers(),...patch},payload};
  const a=await reference.inject(request),b=await app.inject(request);expect(b.statusCode,b.body).toBe(a.statusCode);expect(b.rawPayload).toEqual(a.rawPayload);expect(b.headers,JSON.stringify({reference:a.headers,candidate:b.headers})).toEqual(a.headers);return b;
 };
 return {old,db,app,pair,headers};
}
function receipt(db:DB,value:unknown,status=200,user='alice',signature=originalRequestSignature(input.method,input.path,input.data)){
 db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(user,input.requestKey,signature,JSON.stringify(value),status,'before');
}

it('uses the same native HTTP default clock while retaining explicit Date headers and disabled defaults',()=>{
 const response=()=>new ServerResponse({method:'GET',httpVersionMajor:1,httpVersionMinor:1} as IncomingMessage);
 const automatic=response();automatic.writeHead(200);expect(automatic.getHeader('date')).toBe(new Date(stamp).toUTCString());
 const explicit=response(),different='Mon, 01 Jan 2024 00:00:00 GMT';explicit.setHeader('Date',different);explicit.writeHead(200);expect(explicit.getHeader('date')).toBe(different);
 const disabled=response();disabled.sendDate=false;disabled.writeHead(200);expect(disabled.getHeader('date')).toBeUndefined();
});

it.each([undefined,null,{},false,{nickname:'私人稱呼',token:'不能回傳'},{id:'listen'},{id:'listen',starts_at:null,time_poll:true},{id:'poll-date',time_poll:false}])('retains the original exact receipt projection for %j',async value=>{
 const s=await setup(db=>{if(value!==undefined)receipt(db,value);}),before=s.db.serialize(),old=s.old.serialize(),r=await s.pair();
 expect(r.statusCode).toBe(200);expect(s.db.serialize()).toEqual(before);expect(s.old.serialize()).toEqual(old);
});
it.each([201,400,409,500])('preserves original completion lookup without inventing a status %i restriction',async status=>{
 const s=await setup(db=>receipt(db,{id:'listen',starts_at:'before',private:'not returned'},status)),before=s.db.serialize();
 expect((await s.pair()).json()).toEqual({committed:true,target:{kind:'activity',id:'listen'}});expect(s.db.serialize()).toEqual(before);
});
it.each(['anonymous','scope','origin','csrf'])('keeps %s authorization before malformed body validation',async mode=>{
 const s=await setup(),patch:Record<string,string>=mode==='anonymous'?{cookie:''}:mode==='scope'?{'x-account-scope':'wrong'}:mode==='origin'?{origin:'https://elsewhere.invalid'}:{'x-csrf-token':'wrong'};
 expect((await s.pair({},patch)).statusCode).toBe(mode==='anonymous'?401:mode==='scope'?409:403);
});
it('retains signature conflict and account isolation without receipts, provenance or membership writes',async()=>{
 const s=await setup(db=>receipt(db,{id:'listen',starts_at:'before'})),before=s.db.serialize();
 for(const patch of [{method:'PUT'},{path:'/api/time-polls'},{data:{...input.data,title:'changed'}}])expect((await s.pair({...input,...patch})).statusCode).toBe(409);
 expect((await s.pair(input,s.headers('bob'))).json()).toEqual({committed:false});expect(s.db.serialize()).toEqual(before);
});
it.each([{id:'deleted',starts_at:'before'},{id:'missing',starts_at:'before'},{id:'invite',starts_at:'before'},{id:'missing',time_poll:true}])('retains current resource rejection for %j',async value=>{
 const s=await setup(db=>{receipt(db,value);db.prepare("UPDATE events SET owner_id='bob' WHERE id='invite'").run();}),before=s.db.serialize();
 expect((await s.pair()).statusCode).toBe(404);expect(s.db.serialize()).toEqual(before);
});
it('does not require a suspended original member to rejoin or apply the activity music gate',async()=>{
 const s=await setup(db=>{receipt(db,{id:'poll-date',time_poll:true});db.prepare("INSERT INTO admin_audit(action,before_value,after_value,created_at) VALUES('music_access_required',0,1,?)").run(stamp);});
 s.db.prepare("UPDATE group_memberships SET status='suspended',revision=revision+1 WHERE group_id=? AND user_id='alice'").run(groupId);
 const before=s.db.serialize();expect((await s.pair()).json()).toEqual({committed:true,target:{kind:'poll',id:'poll-date'}});expect(s.db.serialize()).toEqual(before);
});
it.each(['activity','poll'])('rejects a foreign %s destination and ignores public group selectors',async kind=>{
 const s=await setup(db=>receipt(db,kind==='activity'?{id:'foreign',starts_at:'before'}:{id:'foreign',time_poll:true}));
 const other=provisionGroup(s.db,{name:'別群',adminUserIds:['bob']},'offline:unit',new Date(stamp)).id;
 if(kind==='activity')s.db.prepare("INSERT INTO events(group_id,id,owner_id,title,category,location,starts_at,deadline,capacity,description,created_at) SELECT ?,'foreign',owner_id,title,category,location,starts_at,deadline,capacity,description,created_at FROM events WHERE group_id=? AND id='listen'").run(other,groupId);
 else s.db.prepare("INSERT INTO time_polls(group_id,id,owner_id,title,category,location,description,timezone,duration_hours,capacity,minimum_participants,fee_policy,deadline,created_at,time_mode,bot_enabled) SELECT ?,'foreign',owner_id,title,category,location,description,timezone,duration_hours,capacity,minimum_participants,fee_policy,deadline,created_at,time_mode,bot_enabled FROM time_polls WHERE group_id=? AND id='poll-date'").run(other,groupId);
 const before=s.db.serialize();expect((await s.pair(input,{'x-group-id':other,'x-original-group':other})).statusCode).toBe(404);expect(s.db.serialize()).toEqual(before);
});
it('retains the original 30 per minute limit',async()=>{
 const s=await setup();let response;for(let i=0;i<31;i++)response=await s.pair();expect(response?.statusCode).toBe(429);
});
