import {afterEach,expect,it} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireBotGroup,requireGroupMember,requirePublicActivityGroup} from '@qgroup/database';
import {fixture} from '../../api/testsupport/fixture';
import {eventRow} from '../../api/src/activity-arrangements';
import {groupOwnedTables} from '../../../packages/database/src/group-tables';
import {BOT_ALIASES,type PublicBotCommand} from './commands';
import {answerPublicBotCommand} from './replies';
import {answerGroupPublicBotCommand,readGroupPublicBotReply} from './group-replies';
import {currentGroupBotEvent,groupBotCandidates,groupBotPublicCounts,groupBotPublicTasks} from './group-public-queries';
const a='g_'+'a'.repeat(32),time=new Date('2026-12-06T08:00:00Z'),site='https://bot.invalid',options={baseURL:site,now:time};
const ids={listen:'aaaaaaaa11111111',karaoke:'bbbbbbbb22222222',past:'cccccccc33333333',invite:'dddddddd44444444',draft:'eeeeeeee55555555',deleted:'ffffffff66666666'};
const commands=[...new Set(Object.values(BOT_ALIASES))].filter((c):c is PublicBotCommand=>c!=='缩写');
const cleanup:(()=>void)[]=[];afterEach(()=>{for(const close of cleanup.splice(0).reverse())close();});
function canonical(expected:unknown,groupId=a):unknown {
 if(typeof expected==='string')return expected.replaceAll('全站成分','本群成分').replace(/https:\/\/bot\.invalid\/[^\s)]*/g,raw=>{
  const url=new URL(raw);if(['/privacy','/contact'].includes(url.pathname))return raw;
  const event=url.pathname==='/'?url.searchParams.get('event'):null;
  if(event)url.searchParams.delete('event');
  return site+'/g/'+groupId+(event?'/activities/'+encodeURIComponent(event):url.pathname==='/'?'/activities':url.pathname)+url.search+url.hash;
 });
 if(Array.isArray(expected))return expected.map(v=>canonical(v,groupId));
 if(expected&&typeof expected==='object')return Object.fromEntries(Object.entries(expected).map(([key,value])=>[key,canonical(value,groupId)]));return expected;
}
function setup(){
 const root=mkdtempSync(join(tmpdir(),'group-bot-replies-')),path=join(root,'candidate.sqlite3'),db=openDatabase(path);fixture(db);
 cleanup.push(()=>{db.close();rmSync(root,{recursive:true,force:true});});
 for(const [old,id] of Object.entries(ids))db.prepare('UPDATE events SET id=? WHERE id=?').run(id,old);
 db.exec("UPDATE events SET starts_at='2099-12-12T08:00:00Z',deadline='2099-12-11T08:00:00Z',bot_enabled=0; UPDATE events SET starts_at='2026-11-01T10:00:00Z' WHERE lifecycle='ended'");
 db.prepare("INSERT INTO roster_parties(id,event_id,manager_id,queue_mode,created_at) VALUES('party',?,'alice','together','unit')").run(ids.listen);
 for(const [i,status] of ['confirmed','waiting','tentative','withdrawn'].entries())db.prepare("INSERT INTO attendees(id,event_id,manager_id,user_id,party_id,name,note,payer_kind,status,confirmation_state,attendance,created_at,updated_at) VALUES(?,?,'alice',?,'party',?,'private roster note','self',?,'pending',?,'unit','unit')").run('person-'+i,ids.listen,i===0?'alice':null,'同行 '+i+' <@all>',status,i===0?'present':'unknown');
 db.prepare("INSERT INTO settlements(event_id,total_cents,headcount,updated_at,note) VALUES(?,12345,3,'unit','private settlement note')").run(ids.listen);
 db.prepare("INSERT INTO settlement_history(event_id,version,total_cents,headcount,note,updated_at,actor_id,actor_name,kind,changed_fields) VALUES(?,1,12345,3,'private bill note','unit','alice','private actor','published','[]')").run(ids.listen);
 const requests=commands.flatMap(command=>['','1','2',ids.listen.slice(0,8),ids.invite,ids.draft,ids.deleted,'bad'].map(argument=>({command,argument})));
 const expected=requests.map(r=>canonical(answerPublicBotCommand(db,r.command,r.argument,options)));
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time).id;
 for(const [id,platform] of [[a,'qq-a'],[b,'qq-b']])db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq','app',?,NULL,'active',1,'unit')").run(id,platform);
 const original=eventRow(db,ids.listen) as unknown as Record<string,unknown>;
 const event={...original,group_id:b,id:'aaaaaaaa22222222',title:'B only title',description:'B private body',location:'B only location'};
 db.prepare('INSERT INTO events('+Object.keys(event).join(',')+') VALUES('+Object.keys(event).map(()=>'?').join(',')+')').run(...Object.values(event));
 const context=requireBotGroup(db,'app','qq-a'),contextB=requireBotGroup(db,'app','qq-b');
 const snapshot=()=>groupOwnedTables.map(table=>[table,db.prepare('SELECT * FROM '+table+' WHERE group_id=? ORDER BY rowid').all(a)]);
 return {db,path,b,context,contextB,requests,expected,snapshot};
}

it('preserves every public command, alias target, roster, attendance and settlement format with canonical source-group links',()=>{
 const s=setup(),before=s.snapshot();
 for(const [i,r] of s.requests.entries())expect(answerGroupPublicBotCommand(s.db,s.context,r.command,r.argument,options),JSON.stringify(r)).toEqual(s.expected[i]);
 expect(s.snapshot()).toEqual(before);
 const reply=answerGroupPublicBotCommand(s.db,s.context,'结算',ids.listen,options);
 expect(reply.text).toContain('123.45 元');expect(JSON.stringify(reply)).not.toMatch(/private (?:roster|settlement|bill)|B only/);
});

it('keeps menus and colliding short codes inside the bound source QQ group',()=>{
 const s=setup(),before=s.snapshot();
 expect(currentGroupBotEvent(s.db,s.context,'aaaaaaaa','活动',time)?.id).toBe(ids.listen);
 expect(currentGroupBotEvent(s.db,s.contextB,'aaaaaaaa','活动',time)?.id).toBe('aaaaaaaa22222222');
 expect(groupBotCandidates(s.db,s.contextB,'活动',time).map(e=>e.id)).toEqual(['aaaaaaaa22222222']);
 expect(answerGroupPublicBotCommand(s.db,s.context,'活动','aaaaaaaa22222222',options).text).toContain('找不到');
 const reply=answerGroupPublicBotCommand(s.db,s.contextB,'活动','1',options);
 expect(reply.text).toContain('B only title');expect(reply.text).not.toContain('同行 0');
 expect(groupBotPublicCounts(s.db,s.contextB,'aaaaaaaa22222222')).toEqual({confirmed:0,waiting:0,tentative:0,pending:0,declined:0,withdrawals:0});
 expect(()=>groupBotPublicCounts(s.db,s.contextB,ids.listen)).toThrow();expect(s.snapshot()).toEqual(before);
});

it('refuses forged, member, public, revoked and foreign-app contexts, including help-only queries',()=>{
 const s=setup();
 for(const context of [{...s.context},requireGroupMember(s.db,a,'alice'),requirePublicActivityGroup(s.db,a)])expect(()=>answerGroupPublicBotCommand(s.db,context,'帮助','',options)).toThrow();
 expect(()=>requireBotGroup(s.db,'other-app','qq-a')).toThrow();expect(()=>requireBotGroup(s.db,'app','unknown')).toThrow();
 s.db.prepare("UPDATE group_bot_bindings SET status='disabled',revision=revision+1 WHERE group_id=?").run(s.b);
 expect(()=>answerGroupPublicBotCommand(s.db,s.contextB,'活动','1',options)).toThrow();
 expect(answerGroupPublicBotCommand(s.db,s.context,'活动','1',options).text).not.toContain('B only title');
 s.db.prepare("UPDATE groups SET status='disabled',revision=revision+1 WHERE id=?").run(a);
 expect(()=>answerGroupPublicBotCommand(s.db,s.context,'帮助','',options)).toThrow();
});

it('does not trust caller-supplied task facts and rejects nonpublic resource counters',()=>{
 const s=setup(),fake={...eventRow(s.db,ids.listen)!,lifecycle:'ended',title:'foreign title'};
 expect(groupBotPublicTasks(s.db,s.context,fake,time)).not.toContain('请发起者核对出席、原约定并发布结算');
 for(const id of [ids.invite,ids.draft,ids.deleted])expect(()=>groupBotPublicCounts(s.db,s.context,id)).toThrow();
});

it('opens a group reply source read-only with mandatory app and platform binding and leaves all data intact',()=>{
 const s=setup(),before=s.snapshot();
 expect(readGroupPublicBotReply(s.path,'app','qq-a','活动','1',options)).toEqual(answerGroupPublicBotCommand(s.db,s.context,'活动','1',options));
 expect(()=>readGroupPublicBotReply(s.path,'app','unknown','帮助','',options)).toThrow();
 expect(s.snapshot()).toEqual(before);expect(s.db.pragma('foreign_key_check')).toEqual([]);
});
