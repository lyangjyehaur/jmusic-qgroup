import {afterEach,expect,it,vi} from 'vitest';
import {configureGroupBotBinding,provisionGroup,type DB} from '@qgroup/database';
import {originalOutboxFixture,originalJob,originalGroupId,originalTime,originalTarget} from '../testsupport/original-outbox';
import {BotOutboxWorker,type OutboxAPI} from './outbox';
import {loadBotConfig} from './config';
import {groupDispatchSource} from './dispatch-source';
vi.mock('node:crypto',async(importOriginal)=>({...await importOriginal<typeof import('node:crypto')>(),randomUUID:()=> 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}));

const databases:DB[]=[];
afterEach(()=>{for(const db of databases.splice(0))db.close();});
function setup(confirm=true){
 const s=originalOutboxFixture(db=>{
  const row=db.prepare('SELECT config_json FROM bot_settings').get() as {config_json:string};
  db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({...JSON.parse(row.config_json),groups:[
   {id:originalTarget,name:'',replies:true,broadcast:true,welcome:false},
   {id:'reply-only',name:'',replies:true,broadcast:false,welcome:false},
  ]}));originalJob(db,'original-two-policy-job');
 });databases.push(s.db,s.old);s.bind();if(confirm)s.confirm();return s;
}
const config=()=>loadBotConfig({QQBOT_APP_ID:'app',KANBAN_DB:'isolated-memory',KANBAN_BOT_GROUP:originalTarget,
 KANBAN_BOT_DRY_RUN:'0',KANBAN_BOT_BASE_URL:'https://example.test',KANBAN_BOT_ALLOWED_HOSTS:'example.test'});
function api(calls:{path:string;body:unknown}[]):OutboxAPI{return {post:async(path,body,_signal,beforeSend)=>{
 beforeSend?.();calls.push({path,body});return {ok:true,code:0,status:200,data:{id:'controlled'},kind:'ok',platformTrace:null};
}};}
it('reads the complete original policy only through its exact reviewed binding',()=>{
 const s=setup(),before=s.db.serialize();
 expect(()=>groupDispatchSource(s.db,{appId:'app'},originalTarget)).toThrow();
 const state=groupDispatchSource(s.db,{appId:'app'},originalTarget,true);
 expect(state.config.groups?.map(group=>group.id)).toEqual([originalTarget,'reply-only']);
 expect(state.binding?.platformGroupId).toBe(originalTarget);
 expect(state.authority.groupId).toBe(originalGroupId);expect(s.db.serialize()).toEqual(before);
});
it('delivers original work with the original reply-only policy entry preserved',async()=>{
 const s=setup(),calls:{path:string;body:unknown}[]=[],oldCalls:typeof calls=[];
 const oldResult=await new BotOutboxWorker(s.old,config(),api(oldCalls),{now:()=>originalTime}).pollOnce();
 const result=await new BotOutboxWorker(s.db,config(),api(calls),{now:()=>originalTime}).pollOnce();
 expect(result).toEqual(oldResult);expect(result.sent).toBe(1);expect(calls).toEqual(oldCalls);
 expect(calls[0]?.path).toBe('/v2/groups/'+originalTarget+'/messages');
 expect(s.compareTables().filter(row=>JSON.stringify(row.old)!==JSON.stringify(row.candidate))).toEqual([]);
});
it('preserves a native destination edit while only the original application group exists',async()=>{
 const s=setup();
 for(const db of [s.old,s.db]){
  const row=db.prepare('SELECT config_json FROM bot_settings').get() as {config_json:string};
  const policy=JSON.parse(row.config_json);policy.groups=[{...policy.groups[1],broadcast:true},{...policy.groups[0],broadcast:false}];
  db.prepare('UPDATE bot_settings SET config_json=?,revision=revision+1').run(JSON.stringify(policy));
 }
 const calls:{path:string;body:unknown}[]=[],oldCalls:typeof calls=[];
 const oldResult=await new BotOutboxWorker(s.old,config(),api(oldCalls),{now:()=>originalTime}).pollOnce();
 const result=await new BotOutboxWorker(s.db,config(),api(calls),{now:()=>originalTime}).pollOnce();
 expect(result).toEqual(oldResult);expect(result.sent).toBe(1);expect(calls).toEqual(oldCalls);
 expect(calls[0]?.path).toBe('/v2/groups/reply-only/messages');
 expect(s.compareTables().filter(row=>JSON.stringify(row.old)!==JSON.stringify(row.candidate))).toEqual([]);
});
it('cannot use the original policy route without a reviewed handover',()=>{
 const s=setup(false),before=s.db.serialize();
 expect(()=>groupDispatchSource(s.db,{appId:'app'},originalTarget,true)).toThrow('Verified original bot handover required');
 expect(s.db.serialize()).toEqual(before);
});
it.each(['revision','destination'] as const)('rejects the original policy after binding %s changes',change=>{
 const s=setup();s.bind(1,change==='destination'?'reply-only':originalTarget);
 const target=change==='destination'?'reply-only':originalTarget,before=s.db.serialize();
 expect(()=>groupDispatchSource(s.db,{appId:'app'},target,true)).toThrow('Reviewed original bot binding required');
 expect(s.db.serialize()).toEqual(before);
});
it('never exposes the original policy to another application group binding',()=>{
 const s=setup(),other=provisionGroup(s.db,{name:'他群',adminUserIds:['alice']},'offline:unit',originalTime).id;
 configureGroupBotBinding(s.db,s.platform,other,{provider:'qq',appId:'app',platformGroupId:'reply-only',qqGroupNumber:null,status:'active',revision:0},originalTime);
 const before=s.db.serialize();expect(()=>groupDispatchSource(s.db,{appId:'app'},'reply-only',true)).toThrow('Verified original bot handover required');
 expect(groupDispatchSource(s.db,{appId:'app'},'reply-only').authority.groupId).toBe(other);
 expect(s.db.serialize()).toEqual(before);
});
it('refuses an old handover destination edit once another application group exists',async()=>{
 const s=setup();provisionGroup(s.db,{name:'他群',adminUserIds:['alice']},'offline:unit',originalTime);
 const row=s.db.prepare('SELECT config_json FROM bot_settings WHERE group_id=?').get(originalGroupId) as {config_json:string};
 const policy=JSON.parse(row.config_json);policy.groups=[{...policy.groups[1],broadcast:true},{...policy.groups[0],broadcast:false}];
 s.db.prepare('UPDATE bot_settings SET config_json=?,revision=revision+1 WHERE group_id=?').run(JSON.stringify(policy),originalGroupId);
 const calls:{path:string;body:unknown}[]=[],before=s.db.serialize();
 await expect(new BotOutboxWorker(s.db,config(),api(calls),{now:()=>originalTime}).pollOnce()).rejects.toThrow('Original delivery destination changed after handover');
 expect(calls).toEqual([]);expect(s.db.serialize()).toEqual(before);
});
