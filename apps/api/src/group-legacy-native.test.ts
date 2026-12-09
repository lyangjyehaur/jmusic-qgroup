import {randomUUID} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import {openDatabase,migrateGroupIsolation,requireGroupMember,provisionGroup} from '@qgroup/database';
import {fixture} from '../testsupport/fixture';
import {createApp} from './app';
import {accountScope} from './security';
import {readLegacyBrowserSource,checkGroupLegacyRequest} from './group-legacy-recovery';
const group='g_'+'a'.repeat(32),origin='https://native-recovery.invalid',time=new Date('2026-12-09T02:00:00Z'),cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function setup(){
 const db=openDatabase(':memory:');fixture(db);const app=createApp({db,origin,now:()=>time,pairedBackupScheduling:false});await app.ready();
 cleanup.push(async()=>{await app.close();db.close();});
 const headers:Record<string,Record<string,string>>={};
 for(const user of ['alice','bob']){const cookie='kanban_session=fixture-'+user,session=(await app.inject({url:'/api/v2/session',headers:{cookie}})).json();headers[user]={cookie,origin,'x-account-scope':session.scope,'x-csrf-token':session.csrf};}
 const records:{user:string;requestKey:string;method:'POST'|'PUT';path:string;data:Record<string,unknown>;result:Record<string,unknown>}[]=[];
 const read=async(path:string,user='alice')=>{const response=await app.inject({url:path,headers:headers[user]});expect(response.statusCode,response.body).toBe(200);return response.json();};
 const send=async(path:string,data:Record<string,unknown>,user='alice',method:'POST'|'PUT'='POST')=>{const requestKey=randomUUID(),response=await app.inject({method,url:path,headers:{...headers[user],'idempotency-key':requestKey},payload:data});expect(response.statusCode,response.body).toBe(200);const result=response.json();records.push({user,requestKey,method,path,data,result});return result;};
 const preview=async(path:string,data:Record<string,unknown>,user='alice')=>{const response=await app.inject({method:'POST',url:path,headers:headers[user],payload:data});expect(response.statusCode,response.body).toBe(200);return response.json();};
 const migrate=async()=>{await app.close();migrateGroupIsolation(db,{sourceId:'original',groupId:group,name:'A',membershipBasis:'existing_site_accounts',actorRef:'offline:unit'},time);const source=readLegacyBrowserSource(db,'alice',accountScope('alice'),'rebuild_v2')!;return (record:typeof records[number])=>checkGroupLegacyRequest(db,requireGroupMember(db,group,record.user),{...record,namespace:'rebuild_v2',sourceId:source.sourceId,sourceDigest:source.sourceDigest});};
 return {db,read,send,preview,records,migrate};
}
it('recovers the original activity access receipt after token rotation without replay or music eligibility, and checks the explicit same-actor grant',async()=>{
 const s=await setup(),token='t'.repeat(32);
 s.db.prepare("UPDATE events SET visibility='invitation',invite_token=? WHERE id='listen'").run(token);
 const revision=(s.db.prepare("SELECT revision FROM events WHERE id='listen'").get() as {revision:number}).revision;
 await s.send('/api/v2/activities/listen/access/'+token+'/accept',{revision,confirm:true},'bob');
 const check=await s.migrate(),record=s.records[0]!;
 s.db.prepare('UPDATE events SET invite_token=? WHERE group_id=? AND id=?').run('r'.repeat(32),group,'listen');
 const before=s.db.serialize(),result={groupId:group,committed:true,target:{kind:'activity',id:'listen'}};
 expect(s.db.prepare('SELECT 1 FROM music_profiles WHERE group_id=? AND user_id=?').get(group,'bob')).toBeUndefined();
 for(let i=0;i<3;i++)expect(check(record)).toEqual(result);
 expect(s.db.serialize()).toEqual(before);expect(JSON.stringify(check(record))).not.toContain(token);
 expect(()=>check({...record,data:{revision:revision+1,confirm:true}})).toThrow('原操作編號與內容不符');
 expect(check({...record,user:'alice'})).toEqual({groupId:group,committed:false});
 const other=provisionGroup(s.db,{name:'B',adminUserIds:['bob']},'offline:unit',time).id,source=readLegacyBrowserSource(s.db,'bob',accountScope('bob'),'rebuild_v2')!;
 expect(()=>checkGroupLegacyRequest(s.db,requireGroupMember(s.db,other,'bob'),{...record,namespace:'rebuild_v2',sourceId:source.sourceId,sourceDigest:source.sourceDigest})).toThrow('舊操作來源');
 s.db.prepare('DELETE FROM event_access WHERE group_id=? AND event_id=? AND user_id=?').run(group,'listen','bob');
 s.db.prepare("UPDATE events SET visibility='public',owner_id='bob' WHERE group_id=? AND id='listen'").run(group);
 expect(()=>check(record)).toThrow('舊操作來源');
});
it.each(['result-id','granted','extra-field','signature'] as const)('rejects a frozen corrupt original access %s instead of returning a successful recovery',async kind=>{
 const s=await setup(),token='t'.repeat(32);
 s.db.prepare("UPDATE events SET invite_token=? WHERE id='listen'").run(token);
 const revision=(s.db.prepare("SELECT revision FROM events WHERE id='listen'").get() as {revision:number}).revision;
 await s.send('/api/v2/activities/listen/access/'+token+'/accept',{revision,confirm:true},'bob');
 const record=s.records[0]!;
 if(kind==='signature')s.db.prepare('UPDATE request_results SET signature=? WHERE user_id=? AND request_key=?').run('forged','bob',record.requestKey);
 else s.db.prepare('UPDATE request_results SET response_json=? WHERE user_id=? AND request_key=?').run(JSON.stringify(kind==='result-id'?{id:'karaoke',granted:true}:kind==='granted'?{id:'listen',granted:false}:{id:'listen',granted:true,token}),'bob',record.requestKey);
 const check=await s.migrate(),before=s.db.serialize();expect(()=>check(record)).toThrow();expect(s.db.serialize()).toEqual(before);
});
it('recovers original entry create/update/delete, including profile creation, and rejects epoch or profile reassignment without replay',async()=>{
 const s=await setup();
 await s.send('/api/v2/me/music',{profileId:null,musicEpoch:0,revision:0,selections:[{entryId:'main-0',level:1}]},'alice','PUT');
 const mine=await s.read('/api/v2/me/music/entries'),entry=await s.send('/api/v2/me/music/entries',{command:'create',profileId:mine.profileId,musicEpoch:0,name:'原詞條',kind:'sub',category:'其他',confirm:true});
 const value=(await s.read('/api/v2/me/music/entries')).entries.find((e:{id:string})=>e.id===entry.id);
 await s.send('/api/v2/me/music/entries',{command:'update',profileId:mine.profileId,musicEpoch:0,id:entry.id,revision:value.revision,name:'修正詞條',kind:'sub',category:'其他',confirm:true});
 const updated=(await s.read('/api/v2/me/music/entries')).entries.find((e:{id:string})=>e.id===entry.id);
 await s.send('/api/v2/me/music/entries',{command:'delete',profileId:mine.profileId,musicEpoch:0,id:entry.id,revision:updated.revision,confirm:true});
 await s.send('/api/v2/me/music/entries',{command:'create',profileId:null,musicEpoch:0,name:'新成分原詞條',kind:'sub',category:'其他',confirm:true},'bob');
 const check=await s.migrate(),before=s.db.serialize();for(const row of s.records)expect(check(row)).toEqual({groupId:group,committed:true});expect(s.db.serialize()).toEqual(before);
 s.db.prepare('INSERT INTO music_account_epochs VALUES(?,?,1)').run(group,'alice');expect(()=>check(s.records[1]!)).toThrow();
 s.db.prepare('UPDATE music_profiles SET user_id=NULL WHERE group_id=? AND user_id=?').run(group,'bob');expect(()=>check(s.records.at(-1)!)).toThrow();
});
it('recovers original anime authoring and personal protocols with scoped targets, current editor authority and no personal result disclosure',async()=>{
 const s=await setup(),entry=await s.send('/api/v2/anime',{command:'manual',title:'原番劇',originalTitle:'',aliases:[],airDate:'',format:'TV',episodes:12});
 await s.send('/api/v2/anime/'+entry.id,{command:'song',revision:0,title:'原歌曲',artist:'原歌手',version:'',role:'OP',sequence:1,note:''});
 const song=(await s.read('/api/v2/anime/'+entry.id)).songs[0];
 await s.send('/api/v2/me/anime',{command:'watch',entryId:entry.id,status:'completed',liking:2,progress:12,revision:0});
 await s.send('/api/v2/me/anime',{command:'skill',songId:song.id,level:'yes',revision:0});
 await s.send('/api/v2/me/anime',{command:'sharing',shared:true,revision:0});
 const check=await s.migrate(),before=s.db.serialize();for(const [index,row] of s.records.entries())expect(check(row)).toEqual({groupId:group,committed:true,...index<2?{target:{kind:'anime',id:entry.id}}:{}});expect(s.db.serialize()).toEqual(before);
 s.db.prepare('UPDATE anime_entries SET creator_id=? WHERE group_id=? AND id=?').run('bob',group,entry.id);expect(()=>check(s.records[1]!)).toThrow();expect(check(s.records[0]!)).toMatchObject({committed:true});
 s.db.prepare('DELETE FROM anime_themes WHERE group_id=?').run(group);s.db.prepare('DELETE FROM anime_song_skills WHERE group_id=?').run(group);s.db.prepare('DELETE FROM anime_songs WHERE group_id=?').run(group);expect(()=>check(s.records[3]!)).toThrow();
});
it('recovers the original arrangements signature and lifecycle authority, preserving later edits and refusing current permission loss',async()=>{
 const s=await setup(),draft=await s.read('/api/v2/activities/listen/arrangements');
 await s.send('/api/v2/activities/listen/arrangements',{revision:draft.revision,values:{...draft.values,title:'修正原安排'},reason:'更正活動名稱'},'alice','PUT');
 for(const action of ['pause','resume']){const current=await s.read('/api/v2/activities/listen/lifecycle');await s.send('/api/v2/activities/listen/lifecycle',{revision:current.revision,action,reason:'核對原狀態',confirm:true});}
 const check=await s.migrate(),before=s.db.serialize();for(const row of s.records)expect(check(row)).toEqual({groupId:group,committed:true,target:{kind:'activity',id:'listen'}});expect(s.db.serialize()).toEqual(before);
 s.db.prepare('UPDATE events SET owner_id=? WHERE group_id=? AND id=?').run('bob',group,'listen');for(const row of s.records)expect(()=>check(row)).toThrow();
});
it('recovers original registration, conditions, attendance, onsite, rooms and finance using real old API receipts',async()=>{
 const s=await setup(),registration={revision:0,queueMode:'individual',intent:'registered',people:[{isSelf:true,name:'',note:'',payerKind:'self'}]},preview=await s.preview('/api/v2/activities/listen/registration/preview',registration);
 await s.send('/api/v2/activities/listen/registration',{...registration,previewToken:preview.token,conditionsVersion:1,acceptConditions:true,acceptPartial:true,confirm:true});
 const person=(await s.read('/api/v2/activities/listen/registration')).people[0];
 let revision=(await s.read('/api/v2/activities/listen/lifecycle')).revision;
 await s.send('/api/v2/activities/listen/attendees/'+person.id+'/registration',{revision,action:'edit',note:'原報名更正',payerKind:'self',reason:'',confirm:true});
 revision=(await s.read('/api/v2/activities/listen/lifecycle')).revision;
 await s.send('/api/v2/activities/listen/attendees/'+person.id+'/conditions',{revision,conditionsVersion:1,decision:'accepted',reason:'原安排核對'});
 s.db.prepare("UPDATE events SET starts_at='2026-12-09T01:00:00Z',deadline='2026-12-09T04:00:00Z',lifecycle='ongoing',actual_started_at='2026-12-09T01:00:00Z' WHERE id='listen'").run();
 revision=(await s.read('/api/v2/activities/listen/lifecycle')).revision;
 await s.send('/api/v2/activities/listen/attendance/'+person.id,{revision,attendance:'present',note:'已到場',arrivedAt:'2026-12-09T01:30:00Z',leftAt:null,reason:'',confirm:true});
 revision=(await s.read('/api/v2/activities/listen/lifecycle')).revision;
 await s.send('/api/v2/activities/listen/onsite',{revision,conditionsVersion:1,people:[{isSelf:false,name:'原現場人員',note:'',payerKind:'manager'}],reason:'現場補錄',acceptConditions:true,allowOverCapacity:false,overrideWaitlist:false,confirm:true});
 await s.send('/api/v2/activities/karaoke/rooms',{revision:0,rooms:[],reason:'核對原分房',confirm:true});
 const finance=await s.read('/api/v2/activities/listen/finance'),financeInput={revision:finance.revision,operation:{command:'record',id:'1'.repeat(16),transaction:{kind:'expense',amount:'10',occurred_at:'2026-12-09T01:30:00Z',note:'',reason:'',funding:'payer',payer_id:finance.default_custodian_id,merchant:'原店家',method:'cash',custom_parties:[]}}};
 const financial=await s.preview('/api/v2/activities/listen/finance/preview',financeInput);await s.send('/api/v2/activities/listen/finance',{...financeInput,preview_token:financial.preview_token,confirm:true});
 await s.send('/api/v2/activities/karaoke/playlist',{command:'settings',revision:0,enabled:true,locked:false});
 const playlist=await s.read('/api/v2/activities/karaoke/playlist');await s.send('/api/v2/activities/karaoke/playlist',{command:'add',revision:playlist.revision,song:{title:'原歌曲',artist:'原歌手',version:'',sourceId:null,durationMs:null}});
 const check=await s.migrate(),before=s.db.serialize();for(const row of s.records)expect(check(row)).toEqual({groupId:group,committed:true,target:{kind:'activity',id:row.path.includes('/karaoke/')?'karaoke':'listen'}});expect(s.db.serialize()).toEqual(before);
});
it('recovers original invitation, claim and delegation receipts after token consumption without replay or private tokens',async()=>{
 const s=await setup();await s.send('/api/v2/activities/listen/invitations',{revision:0,people:[{isSelf:false,name:'原受邀者',note:'',payerKind:'self'}],reason:'核對原邀請',confirm:true});
 const invitation=(await s.read('/api/v2/activities/listen/invitations')).people[0];
 await s.send('/api/v2/activities/listen/invitations/'+invitation.token+'/accept',{revision:1,conditionsVersion:1,acceptConditions:true,acceptWaiting:true,confirm:true},'bob');
 let revision=(await s.read('/api/v2/activities/listen/lifecycle')).revision;
 await s.send('/api/v2/activities/listen/delegation/invitations',{revision,kind:'cohost',targetName:'原協作人員',attendeeId:null,permissions:['schedule'],reason:'核對原分工',confirm:true});
 const delegated=(await s.read('/api/v2/activities/listen/delegation')).invitations[0];revision=(await s.read('/api/v2/activities/listen/lifecycle')).revision;
 await s.send('/api/v2/activities/listen/delegation/preview/'+delegated.token+'/accept',{revision,acceptResponsibility:true,confirm:true},'bob');
 const registration={revision:0,queueMode:'individual',intent:'registered',people:[{isSelf:false,name:'原代報人員',note:'',payerKind:'manager'}]},preview=await s.preview('/api/v2/activities/karaoke/registration/preview',registration);
 await s.send('/api/v2/activities/karaoke/registration',{...registration,previewToken:preview.token,conditionsVersion:1,acceptConditions:true,acceptPartial:true,confirm:true});
 const person=(await s.read('/api/v2/activities/karaoke/registration')).people[0];revision=(await s.read('/api/v2/activities/karaoke/lifecycle')).revision;
 await s.send('/api/v2/activities/karaoke/claims',{revision,attendeeId:person.id,reason:'核對原身份',confirm:true});
 const claim=(await s.read('/api/v2/activities/karaoke/claims')).claims[0];revision=(await s.read('/api/v2/activities/karaoke/lifecycle')).revision;
 await s.send('/api/v2/activities/karaoke/claims/preview/'+claim.token+'/request',{revision,confirmIdentity:true,keepPayment:true,confirm:true},'bob');
 revision=(await s.read('/api/v2/activities/karaoke/lifecycle')).revision;
 await s.send('/api/v2/activities/karaoke/claims/'+claim.id,{revision,decision:'approve',reason:'核對原身份',confirmPerson:true,confirm:true});
 const check=await s.migrate(),before=s.db.serialize();for(const row of s.records){const result=check(row);expect(result).toEqual({groupId:group,committed:true,target:{kind:'activity',id:row.path.includes('/karaoke/')?'karaoke':'listen'}});expect(JSON.stringify(result)).not.toContain(invitation.token);expect(JSON.stringify(result)).not.toContain(claim.token);}expect(s.db.serialize()).toEqual(before);
});
