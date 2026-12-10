import {afterEach,expect,it} from 'vitest';
import Database from 'better-sqlite3';
import {answerPublicBotCommand} from './replies';
import {openDatabase,migrateGroupIsolation,provisionGroup,requireBotGroup,requireGroupMember,requirePublicMusicCatalogGroup,readMusicRetirements} from '@qgroup/database';
import {rankMusic} from '@qgroup/domain';
import {fixture} from '../../api/testsupport/fixture';
import {adminCatalogFixture,catalogProfiles} from '../../api/testsupport/admin-catalog-fixture';
import {musicRetirementFixture} from '../../api/testsupport/music-retirement-fixture';
import {groupMusicCatalog} from '../../api/src/group-music-catalog-data';
import {answerGroupPublicBotCommand} from './group-replies';
import {readGroupBotMusicRanking,groupBotMusicRankingDigest} from './music-ranking';

const a='g_'+'a'.repeat(32),time=new Date('2026-12-07T03:00:00Z'),site='https://example.test';
const cleanup:(()=>void)[]=[];afterEach(()=>cleanup.splice(0).reverse().forEach(close=>close()));
function setup(){
 const db=openDatabase(':memory:');cleanup.push(()=>db.close());fixture(db);adminCatalogFixture(db);
 musicRetirementFixture(db,catalogProfiles.orphan,'10003');readMusicRetirements(db);
 db.prepare('UPDATE music_profiles SET user_id=NULL,erased_at=? WHERE id=?').run(time.toISOString(),catalogProfiles.bob);
 const source=new Database(db.serialize());cleanup.push(()=>source.close());
 migrateGroupIsolation(db,{sourceId:'unit',groupId:a,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);
 const b=provisionGroup(db,{name:'B',adminUserIds:['alice']},'offline:unit',time).id;
 for(const [id,qq] of [[a,'qq-a'],[b,'qq-b']])db.prepare("INSERT INTO group_bot_bindings VALUES(?,'qq','app',?,NULL,'active',1,'unit')").run(id,qq);
 const context=requireBotGroup(db,'app','qq-a'),contextB=requireBotGroup(db,'app','qq-b');
 const answer=(argument='')=>answerGroupPublicBotCommand(db,context,'排行',argument,{baseURL:site});
 return {db,source,b,context,contextB,answer};
}
it('uses only source-group active counts with the website tie ordering and no member fields',()=>{
 const s=setup(),id='e_'+'b'.repeat(32),profile='m_'+'d'.repeat(32);
 s.db.prepare('INSERT INTO music_entries VALUES(?,?,?,?)').run(s.b,id,'B private term','sub');
 s.db.prepare("INSERT INTO music_profiles VALUES(?,?,NULL,0,'unit',NULL)").run(s.b,profile);
 s.db.prepare('INSERT INTO music_selections VALUES(?,?,?,?,?)').run(s.b,profile,id,4,0);
 const actual=readGroupBotMusicRanking(s.db,s.context),catalog=rankMusic(groupMusicCatalog(s.db,requirePublicMusicCatalogGroup(s.db,a),time).entries);
 for(const kind of ['main','sub'] as const)expect(actual[kind]).toEqual(catalog.filter(e=>e.kind===kind).slice(0,10).map(({id,name,kind,count})=>({id,name,kind,count})));
 expect(actual.sub.filter(e=>e.count>0).map(e=>[e.id,e.count])).toEqual([['sub-0',1],['sub-1',1]]);
 const reply=s.answer();expect(reply).toEqual(answerPublicBotCommand(s.source,'排行','',{baseURL:site}));expect(reply.text).toContain('全站成分排行');expect(JSON.stringify(reply)).not.toMatch(/B private|不可匯出|詞庫alice|10002/);
 expect(reply.markdown).toContain(site+'/music/entries/sub-1?explorer=popular');
 expect(reply.keyboard).toMatchObject({content:{rows:[{buttons:[{action:{data:site+'/music?explorer=popular'}}]}]}});
 const digest=groupBotMusicRankingDigest(s.db,s.context);
 s.db.prepare('UPDATE music_entries SET name=? WHERE group_id=? AND id=?').run('B changed',s.b,id);expect(groupBotMusicRankingDigest(s.db,s.context)).toBe(digest);
 s.db.prepare('DELETE FROM music_selections WHERE group_id=? AND profile_id=?').run(a,catalogProfiles.alice);expect(groupBotMusicRankingDigest(s.db,s.context)).not.toBe(digest);
});
it('requires sealed bot authority and the current public catalog policy',()=>{
 const s=setup();
 for(const context of [{...s.context},requireGroupMember(s.db,a,'alice'),requirePublicMusicCatalogGroup(s.db,a)])expect(()=>readGroupBotMusicRanking(s.db,context)).toThrow();
 expect(()=>readGroupBotMusicRanking(s.db,s.contextB)).toThrow();
 expect(answerGroupPublicBotCommand(s.db,s.contextB,'排行','',{baseURL:site})).toEqual({text:'本群尚未開放詞條目錄。',markdown:null,keyboard:null});
 const policy=s.db.prepare('SELECT policy_json FROM group_settings WHERE group_id=?').get(a) as {policy_json:string};
 s.db.prepare('UPDATE group_settings SET policy_json=?,revision=revision+1 WHERE group_id=?').run(JSON.stringify({...JSON.parse(policy.policy_json),publicMusicCatalog:false}),a);
 expect(()=>s.answer()).toThrow();
 expect(answerGroupPublicBotCommand(s.db,requireBotGroup(s.db,'app','qq-a'),'排行','',{baseURL:site}).text).toBe('本群尚未開放詞條目錄。');
});
it('retains original filters and exact help without selecting activities for invalid ranking arguments',()=>{
 const s=setup();for(const kind of ['領域','main'])expect(s.answer(kind)).toEqual(s.answer('领域'));
 for(const kind of ['細分','sub'])expect(s.answer(kind)).toEqual(s.answer('细分'));
 for(const value of ['2','aaaaaaaa','__proto__']){expect(s.answer(value).text).toContain('排行分类请用');expect(s.answer(value).keyboard).toBeNull();}
 const help=answerGroupPublicBotCommand(s.db,s.context,'帮助','',{baseURL:site});
 expect(help).toEqual(answerPublicBotCommand(s.source,'帮助','',{baseURL:site}));expect(help.text).toContain('/排行 查看全站');expect(help.markdown).toContain('/排行 查看全站');
 expect(s.db.pragma('foreign_key_check')).toEqual([]);
});

it('keeps new-group ranking text and every catalog link scoped while the original source retains its exact reply',()=>{
 const s=setup(),id='e_'+'b'.repeat(32),profile='m_'+'d'.repeat(32),row=s.db.prepare('SELECT policy_json FROM group_settings WHERE group_id=?').get(s.b) as {policy_json:string};
 s.db.prepare('UPDATE group_settings SET policy_json=?,revision=revision+1 WHERE group_id=?').run(JSON.stringify({...JSON.parse(row.policy_json),publicMusicCatalog:true}),s.b);
 s.db.prepare('INSERT INTO music_entries VALUES(?,?,?,?)').run(s.b,id,'B only term','sub');s.db.prepare("INSERT INTO music_profiles VALUES(?,?,NULL,0,'unit',NULL)").run(s.b,profile);s.db.prepare('INSERT INTO music_selections VALUES(?,?,?,?,?)').run(s.b,profile,id,4,0);
 const reply=answerGroupPublicBotCommand(s.db,requireBotGroup(s.db,'app','qq-b'),'排行','',{baseURL:site});expect(reply.text).toContain('本群成分排行');expect(reply.text).toContain('B only term');expect(reply.markdown).toContain(site+'/g/'+s.b+'/music/entries/'+id+'?explorer=popular');expect(reply.keyboard).toMatchObject({content:{rows:[{buttons:[{action:{data:site+'/g/'+s.b+'/music?explorer=popular'}}]}]}});
 expect(s.answer()).toEqual(answerPublicBotCommand(s.source,'排行','',{baseURL:site}));
});
