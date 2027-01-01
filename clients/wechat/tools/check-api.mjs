import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {isolatedAPI} from './isolated-api.mjs'
const {app,db,status,token,origin,noExternal}=await isolatedAPI()
const originalFetch=globalThis.fetch;globalThis.fetch=noExternal
const checks=[]
try{
 await app.ready()
 const cookie='kanban_session='+token
 const session=await app.inject({url:'/api/v2/session',headers:{cookie}});assert.equal(session.statusCode,200);const viewer=session.json();assert.ok(viewer.authenticated)
 const headers={cookie,origin,'x-account-scope':viewer.scope,'x-csrf-token':viewer.csrf}
 async function call(method,url,payload,key=randomUUID(),expected=200){const r=await app.inject({method,url,headers:{...headers,'idempotency-key':key},...(payload?{payload}:{})});assert.equal(r.statusCode,expected,method+' '+url+' '+(r.statusCode!==expected?r.body:''));return r.json()}
 const shared={title:'小程序隔离验证',category:'约K',location:'隔离本机',description:'',deadline:'',privateNames:true}
 const created=await call('POST','/api/v2/activity-plans',{action:'create',round:{...shared,mode:'interest',range:'2030 年'}})
 let get=async()=> (await call('GET','/api/v2/activity-plans?id='+created.id)).plans[0]
 let plan=await get();assert.ok(plan.organizer)
 const interest={action:'respond',id:plan.id,mode:'interest',ballot:plan.ballot,choices:[0]},key=randomUUID()
 await call('POST','/api/v2/activity-plans',interest,key);await call('POST','/api/v2/activity-plans',interest,key)
 plan=await get();assert.equal(plan.count,1);checks.push('interest response is idempotent')
 await call('POST','/api/v2/activity-plans',{action:'advance',id:plan.id,revision:plan.revision,notify:false,round:{...shared,mode:'poll',slots:[{day:'2030-01-03'},{day:'2030-01-04'}]}})
 plan=await get();assert.equal(plan.round.mode,'poll');assert.equal(plan.history.length,1)
 await call('POST','/api/v2/activity-plans',{action:'respond',id:plan.id,mode:'poll',ballot:plan.ballot,slotCount:2,choices:[0]})
 plan=await get();await call('POST','/api/v2/activity-plans',{action:'append',id:plan.id,revision:plan.revision,notify:false,slots:[{day:'2030-01-05'}]})
 plan=await get();assert.equal(plan.round.slots.length,3);assert.equal(plan.newFrom,2)
 await call('POST','/api/v2/activity-plans',{action:'respond',id:plan.id,mode:'poll',ballot:plan.ballot,slotCount:3,choices:[]})
 plan=await get();assert.deepEqual(plan.mine,[]);assert.equal(plan.unavailable,1)
 await call('POST','/api/v2/activity-plans',{action:'respond',id:plan.id,mode:'poll',ballot:plan.ballot,slotCount:3,choices:null})
 plan=await get();assert.equal(plan.mine,null);checks.push('advance, append, unavailable and withdrawal preserve poll state')
 const values={title:shared.title,category:'约K',location:'隔离本机',startsAt:'2030-01-03T18:00:00+08:00',deadline:'2030-01-02T18:00:00+08:00',capacity:12,description:'',durationHours:3,minimumParticipants:0,withdrawalDeadline:null,visibility:'public',timezone:'Asia/Shanghai',feePolicy:'',botEnabled:false,joinOwner:false}
 await call('POST','/api/v2/activity-plans',{action:'publish',id:plan.id,revision:plan.revision,notify:false,values})
 plan=await get();assert.equal(plan.published,true);assert.equal((await call('GET','/api/v2/activities/'+plan.id)).title,shared.title);checks.push('poll publishes to the same activity link')
 const draft=await call('POST','/api/v2/activities/drafts',{values,clientIntent:randomUUID()})
 let saved=await call('GET','/api/v2/activities/'+draft.id+'/draft');assert.ok(saved.canEdit)
 const saveKey=randomUUID(),saveBody={revision:saved.revision,values:{...values,title:shared.title+' 修改'},reason:'隔离验证'}
 const changed=await call('PUT','/api/v2/activities/'+draft.id+'/draft',saveBody,saveKey)
 const receipt=await call('GET','/api/v2/activities/draft-results/'+saveKey);assert.equal(receipt.state,'completed');assert.equal(receipt.result.revision,changed.revision)
 saved=await call('GET','/api/v2/activities/'+draft.id+'/draft');assert.equal(saved.values.title,saveBody.values.title)
 await call('POST','/api/v2/activities/'+draft.id+'/draft/publish',{revision:saved.revision,confirm:true,acceptConditions:true})
 assert.equal((await call('GET','/api/v2/activities/'+draft.id)).title,saveBody.values.title);checks.push('server draft create, revision save, receipt and publish')
 const removable=await call('POST','/api/v2/activities/drafts',{values,clientIntent:randomUUID()})
 await call('POST','/api/v2/activities/'+removable.id+'/draft/remove',{revision:removable.revision,confirm:true});checks.push('server draft removal')
 const profile=await call('GET','/api/v2/me/music');assert.ok(profile?.selections.length,'retained data includes an existing music profile')
 const musicBody={profileId:profile.id,musicEpoch:viewer.musicEpoch,revision:profile.revision,selections:profile.selections.map((s,i)=>({...s,level:i===0?(s.level===4?1:s.level+1):s.level}))},musicKey=randomUUID()
 const music=await call('PUT','/api/v2/me/music',musicBody,musicKey);assert.equal(music.revision,profile.revision+1);assert.equal((await call('PUT','/api/v2/me/music',musicBody,musicKey)).revision,music.revision)
 await call('PUT','/api/v2/me/music',musicBody,randomUUID(),409);checks.push('personal music epoch, exact revision and idempotent replay')
 const catalog=await call('GET','/api/v2/anime?excludeRemoved=1');assert.ok(catalog.entries.length)
 const mine=await call('GET','/api/v2/me/anime'),entry=catalog.entries[0],preference=mine.preferences.find(p=>p.entryId===entry.id)
 const animeBody={command:'watch',entryId:entry.id,status:'watching',liking:2,progress:0,revision:preference?.revision||0},animeKey=randomUUID()
 const anime=await call('POST','/api/v2/me/anime',animeBody,animeKey);assert.equal(anime.revision,animeBody.revision+1);assert.equal((await call('POST','/api/v2/me/anime',animeBody,animeKey)).revision,anime.revision)
 await call('POST','/api/v2/me/anime',animeBody,randomUUID(),409);const watching=(await call('GET','/api/v2/me/anime')).preferences.find(p=>p.entryId===entry.id);assert.equal(watching.status,'watching');assert.equal(watching.progress,0)
 await call('POST','/api/v2/me/anime',{command:'sharing',revision:mine.revision,shared:!mine.shared});checks.push('personal anime watch progress, sharing, revision conflict and idempotency')
 const songs=await call('GET','/api/v2/me/songs'),songBody={command:'add',revision:songs.revision,song:{title:'小程序隔离歌单验证',artist:'隔离歌手',version:'测试',sourceId:'123',durationMs:123000},level:'yes'},songKey=randomUUID()
 const added=await call('POST','/api/v2/me/songs',songBody,songKey);assert.equal((await call('POST','/api/v2/me/songs',songBody,songKey)).songId,added.songId)
 await call('POST','/api/v2/me/songs',{...songBody,song:{...songBody.song,title:'另一首'}},randomUUID(),409)
 const edited=await call('POST','/api/v2/me/songs',{command:'edit',revision:added.revision,songId:added.songId,song:{...songBody.song,title:'小程序隔离歌单修改'},level:'partial'})
 const stored=(await call('GET','/api/v2/me/songs')).songs.find(s=>s.id===added.songId);assert.equal(stored.sourceId,'123');assert.equal(stored.durationMs,123000);assert.equal(stored.level,'partial')
 await call('POST','/api/v2/me/songs',{command:'remove',revision:edited.revision,songId:added.songId});assert.equal((await call('GET','/api/v2/me/songs')).songs.length,songs.songs.length);checks.push('personal songs add, edit, remove, source metadata, conflicts and idempotency')
 assert.equal(db.prepare('SELECT count(*) n FROM bot_outbox').get().n,0);assert.deepEqual(db.pragma('foreign_key_check'),[])
 console.log(JSON.stringify({passed:true,checks,dataCapturedAt:status.capturedAt,storage:'in-memory copy; source opened read-only',externalDelivery:false},null,2))
}finally{globalThis.fetch=originalFetch;await app.close();db.close()}
