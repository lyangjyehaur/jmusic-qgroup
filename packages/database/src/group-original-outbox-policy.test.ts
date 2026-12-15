import {afterEach,expect,it} from 'vitest';
import {confirmOriginalBotHandover,type DB} from './index';
import {originalOutboxFixture,originalJob,originalTime,originalTarget} from '../../../apps/bot/testsupport/original-outbox';

const databases:DB[]=[];
afterEach(()=>{for(const db of databases.splice(0))db.close();});
const entry=(id:string,broadcast:boolean)=>({id,name:'',replies:true,broadcast,welcome:false});
function setup(groups:ReturnType<typeof entry>[]|null,enabled=true){
 const s=originalOutboxFixture(db=>{
  const raw=JSON.parse((db.prepare('SELECT config_json FROM bot_settings WHERE id=1').get() as {config_json:string}).config_json);
  db.prepare('UPDATE bot_settings SET config_json=? WHERE id=1').run(JSON.stringify({...raw,groups,enabled}));
  originalJob(db,'policy-preservation');
 });
 databases.push(s.db,s.old);return s;
}
it.each([
 ['broadcast followed by reply-only',[entry(originalTarget,true),entry('reply-only',false)]],
 ['reply-only followed by broadcast',[entry('reply-only',false),entry(originalTarget,true)]],
 ['several reply-only entries preserve the broadcast',[entry(originalTarget,true),entry('second-reply',false),entry('third-reply',false)]],
] as const)('confirms the original first broadcast destination with %s',(_name,groups)=>{
 const s=setup([...groups]);s.bind();s.confirm();
 expect(s.compareTables().filter(row=>JSON.stringify(row.old)!==JSON.stringify(row.candidate))).toEqual([]);
 const source=s.db.prepare('SELECT config_json FROM group_original_bot_sources').get() as {config_json:string};
 expect(source.config_json).toBe((s.old.prepare('SELECT config_json FROM bot_settings').get() as {config_json:string}).config_json);
 const before=s.db.serialize();s.confirm();expect(s.db.serialize()).toEqual(before);
});
it.each([
 ['reply-only','reply-only',[entry(originalTarget,true),entry('reply-only',false)]],
 ['another reply-only entry','second-reply',[entry(originalTarget,true),entry('second-reply',false)]],
 ['foreign destination','foreign',[entry(originalTarget,true),entry('reply-only',false)]],
] as const)('rejects a reviewed binding to %s instead of the original first broadcast',(_name,target,groups)=>{
 const s=setup([...groups]);s.bind(0,target);
 const before=s.db.serialize();
 expect(()=>confirmOriginalBotHandover(s.db,s.platform,{...s.input,platformGroupId:target},originalTime))
  .toThrow('Original destination differs from reviewed binding');
 expect(s.db.serialize()).toEqual(before);
});
it.each([
 ['inherited',null],['explicit nonbroadcast',[entry(originalTarget,false)]],['empty',[]],
] as const)('preserves the existing %s handover behavior',(_name,groups)=>{
 const s=setup(groups===null?null:[...groups]);s.bind();s.confirm();
 expect(s.compareTables().filter(row=>JSON.stringify(row.old)!==JSON.stringify(row.candidate))).toEqual([]);
});
it('retains the original destination proof when global broadcasting is disabled',()=>{
 const s=setup([entry(originalTarget,true),entry('reply-only',false)],false);s.bind();s.confirm();
 expect(s.compareTables().filter(row=>JSON.stringify(row.old)!==JSON.stringify(row.candidate))).toEqual([]);
});
it('keeps policy changes before handover atomic',()=>{
 const s=setup([entry(originalTarget,true),entry('reply-only',false)]);s.bind();
 const current=s.db.prepare('SELECT config_json FROM bot_settings').get() as {config_json:string};
 s.db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({...JSON.parse(current.config_json),enabled:false}));
 const before=s.db.serialize();expect(()=>s.confirm()).toThrow('Original policy or deployment changed before handover');
 expect(s.db.serialize()).toEqual(before);
});
it('uses the original deployment scope with multiple nonbroadcast entries',()=>{
 const s=setup([entry(originalTarget,false),entry('reply-only',false)]);s.bind();s.confirm();
 expect(s.compareTables().filter(row=>JSON.stringify(row.old)!==JSON.stringify(row.candidate))).toEqual([]);
});
it('rejects a reply-only binding instead of the deployment scope when all broadcasts are disabled',()=>{
 const s=setup([entry(originalTarget,false),entry('reply-only',false)]);s.bind(0,'reply-only');
 const before=s.db.serialize();expect(()=>confirmOriginalBotHandover(s.db,s.platform,{...s.input,platformGroupId:'reply-only'},originalTime))
  .toThrow('Original destination differs from reviewed binding');expect(s.db.serialize()).toEqual(before);
});
it('rejects an invalid multiple-broadcast policy atomically under the existing policy contract',()=>{
 const s=setup([entry(originalTarget,true),entry('later-broadcast',true)]);s.bind();
 const before=s.db.serialize();expect(()=>s.confirm()).toThrow('Invalid input');expect(s.db.serialize()).toEqual(before);
});
