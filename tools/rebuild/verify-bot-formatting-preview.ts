/** Offline message review on a sanitized, immutable production snapshot.
 * Writes private examples and an HTML approximation, never queues or sends QQ work.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { BOT_KINDS, type BotKind } from '../../packages/contracts/src/bot-policy';
import { BOT_BLANK, botContentProblem, botReplaceButtonLinks, renderBotKeyboard, renderBotWelcome, renderBotWelcomeKeyboard, type BotKeyboard } from '../../packages/domain/src/bot-markdown';
import { BOT_ALIASES, type PublicBotCommand } from '../../apps/bot/src/commands';
import { answerPublicBotCommand } from '../../apps/bot/src/replies';
import { activityBotPolicy, buildActivityBotMessage } from '../../apps/api/src/activity-bot';
import { eventRow } from '../../apps/api/src/activity-arrangements';
import { composeTimePollBotMessage } from '../../apps/api/src/time-poll-bot';
import { pollOptions, type PollRow } from '../../apps/api/src/time-poll-context';
import { outboxBody, withNotificationButtons } from '../../apps/bot/src/outbox-planning';

const folder=resolve(process.argv[2]??''),privateRoot=resolve('artifacts/private');
assert(folder.startsWith(privateRoot+'/'),'Use a private snapshot directory');
const manifest=JSON.parse(readFileSync(join(folder,'preview-snapshot.json'),'utf8')) as {
  capturedAt:string; credentialsReplaced:boolean; deliveryDisabled:boolean;
  counts:Record<string,number>; files:{path:string;size:number;sha256:string}[];
};
assert(manifest.credentialsReplaced&&manifest.deliveryDisabled);
function verifyFiles(){for(const file of manifest.files){
  const path=resolve(folder,file.path);assert(path.startsWith(folder+'/'));
  const bytes=readFileSync(path);assert.equal(bytes.length,file.size);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),file.sha256);
}}
verifyFiles();
const db=new Database(join(folder,'state.sqlite3'),{readonly:true,fileMustExist:true});
const fetcher=globalThis.fetch;globalThis.fetch=async()=>{throw Error('External delivery is forbidden during preview');};
const site='https://kanban.danndann.cn',now=new Date(manifest.capturedAt);
const cards:{source:string;text:string;markdown:string;keyboard:BotKeyboard|null}[]=[];
const replacedSources:string[]=[];
function add(source:string,text:string,markdown:string|null,keyboard:BotKeyboard|null=null,customTemplate=false){
  assert(markdown,source+' has no Markdown');assert.equal(botContentProblem(markdown,['kanban.danndann.cn']),null,source);
  assert(!markdown.includes(BOT_BLANK+'\n'+BOT_BLANK),source+' has redundant blank lines');
  assert(!/^###/m.test(markdown),source+' uses unsupported heading levels');
  if(!customTemplate){
    const listSources=['command:帮助','command:待办','command:规则','notification:time_poll_published','unknown'];
    if(!listSources.includes(source))assert(!/^[ \t]*[-+*] /m.test(markdown),source+' has lists outside a list role');
    assert(!/^- \*\*[^*/]+\*\*/m.test(markdown),source+' puts a bullet on a field');
    assert(!/^- (?:\[|(?:正式报名|候补)（)/m.test(markdown),source+' puts a bullet on a link or roster group');
    if(source==='command:帮助'||source==='unknown')assert(markdown.includes('- **/活动**'),source+' lost its command list');
    if(source==='command:规则')assert.equal(markdown.match(/^- /gm)?.length,2,'Rule fields and rule items are mixed');
    if(source==='command:待办')assert(markdown.includes('暂无公开状态提醒')||/^- /m.test(markdown),'Tasks lost their list');
    if(source==='notification:time_poll_published')assert(markdown.includes('**投票规则**\n- '),'Poll rules lost their list');
  }
  if(keyboard){
    assert(keyboard.content.rows.length<=5);const ids=new Set<string>();
    for(const row of keyboard.content.rows){assert(row.buttons.length<=2);
      for(const button of row.buttons){assert(!ids.has(button.id));ids.add(button.id);
        assert.equal(button.action.permission.type,2);
        if(button.action.type===0)assert.equal(new URL(button.action.data).hostname,'kanban.danndann.cn');
      }
    }
    if(!customTemplate){
      const complete=markdown;markdown=botReplaceButtonLinks(markdown,keyboard);
      assert.equal(botContentProblem(markdown,['kanban.danndann.cn']),null,source+' deduplicated body');
      assert(!markdown.includes(BOT_BLANK+'\n'+BOT_BLANK),source+' deduplication left redundant gaps');
      assert.equal(botReplaceButtonLinks(complete,null),complete,source+' lost links without buttons');
      if(markdown!==complete)replacedSources.push(source);
      if(source==='selection')assert.equal(markdown,complete,'Selection identity links must stay visible');
    }
  }
  cards.push({source,text,markdown,keyboard});
}
try{
  db.pragma('query_only=ON');assert.deepEqual(db.prepare('SELECT count(*) AS n FROM bot_outbox').get(),{n:0});
  assert.deepEqual(db.prepare('SELECT count(*) AS n FROM events WHERE bot_enabled!=0').get(),{n:0});
  const selected=db.prepare("SELECT id FROM events WHERE visibility='public' AND lifecycle!='draft' AND status!='deleted' ORDER BY starts_at DESC LIMIT 1").get() as {id:string}|undefined;
  assert(selected,'Snapshot needs a public published activity');
  const event=eventRow(db,selected.id)!;
  for(const command of [...new Set(Object.values(BOT_ALIASES))].filter((c):c is PublicBotCommand=>c!=='缩写')){
    const reply=answerPublicBotCommand(db,command,['帮助','发起','排行','我的'].includes(command)?'':event.id,{baseURL:site,now});
    add('command:'+command,reply.text,reply.markdown,reply.keyboard);
  }
  const config=activityBotPolicy(db).config;
  const settlement=db.prepare("SELECT e.id FROM events e JOIN settlement_history h ON h.event_id=e.id WHERE e.visibility='public' AND e.lifecycle!='draft' AND e.status!='deleted' ORDER BY h.updated_at DESC LIMIT 1").get() as {id:string}|undefined;
  const notificationExamples:{kind:string;lifecycle:string;changedPeople:number;registrationStateAdjusted:boolean}[]=[];
  const notificationLifecycle:Partial<Record<BotKind,string>>={event_started:'ongoing',event_finished:'ended',event_cancelled:'cancelled',estimated_over_reminder:'ongoing'};
  function stateExample(lifecycle:string){
    const row=db.prepare("SELECT id FROM events WHERE visibility='public' AND lifecycle=? AND status!='deleted' ORDER BY starts_at DESC LIMIT 1").get(lifecycle) as {id:string}|undefined;
    assert(row,'Snapshot needs a real '+lifecycle+' activity');return eventRow(db,row.id)!;
  }
  function registrationExample(changed:boolean){
    const rows=db.prepare("SELECT a.event_id,a.before_json,a.after_json FROM event_audit a JOIN events e ON e.id=a.event_id WHERE a.action IN ('signup','attendee_confirm','invitation_accepted','withdraw') AND e.visibility='public' AND e.lifecycle!='draft' AND e.status!='deleted' ORDER BY a.id DESC").all() as {event_id:string;before_json:string;after_json:string}[];
    for(const row of rows){
      const before=JSON.parse(row.before_json).participants as {id:string;status:string}[]|undefined;
      const after=JSON.parse(row.after_json).participants as {id:string;status:string}[]|undefined;
      if(!Array.isArray(before)||!Array.isArray(after))continue;
      const previous=new Map(before.map(person=>[person.id,person.status]));
      const current=new Map((db.prepare('SELECT id,status FROM attendees WHERE event_id=?').all(row.event_id) as {id:string;status:string}[]).map(person=>[person.id,person.status]));
      // Use real transitions whose resulting status is still present in the snapshot.
      const people=after.filter(person=>current.get(person.id)===person.status&&(changed
        ?(person.status==='withdrawn'&&['confirmed','waiting'].includes(previous.get(person.id)??''))||(person.status==='confirmed'&&previous.get(person.id)==='waiting')
        :['confirmed','waiting'].includes(person.status)&&!['confirmed','waiting'].includes(previous.get(person.id)??'')));
      if(people.length)return {event:eventRow(db,row.event_id)!,ids:people.map(person=>person.id)};
    }
    throw Error('Snapshot needs an actual '+(changed?'withdrawal/promotion':'registration')+' transition');
  }
  for(const kind of (Object.keys(BOT_KINDS) as BotKind[]).filter((k):k is Exclude<BotKind,'time_poll_published'>=>k!=='time_poll_published')){
    const registration=kind==='registration_added'||kind==='registration_changed'?registrationExample(kind==='registration_changed'):null;
    const lifecycle=notificationLifecycle[kind];
    const sourceEvent=registration?.event??(lifecycle?stateExample(lifecycle):kind==='settlement_updated'&&settlement?eventRow(db,settlement.id)!:event);
    // The snapshot has no paused open activity. Vary only this state on a copy,
    // and identify it explicitly rather than claiming a captured pause/resume.
    const renderEvent=kind==='registration_paused'||kind==='registration_resumed'
      ?{...sourceEvent,registration_open:Number(kind==='registration_resumed'),status:kind==='registration_resumed'?'open':'closed'}:sourceEvent;
    // Presentation-only object; the read-only snapshot's opt-out stays untouched.
    const message=buildActivityBotMessage(db,{...renderEvent,bot_enabled:1},kind,config,now,{baseURL:site},registration?.ids);assert(message);
    notificationExamples.push({kind,lifecycle:renderEvent.lifecycle,changedPeople:registration?.ids.length??0,registrationStateAdjusted:renderEvent!==sourceEvent});
    if(!config.templates[kind+'@md']){
      if(kind==='event_cancelled')assert(!message.markdown?.includes('距开始：'),'Cancelled example must not use a scheduled activity countdown');
      if(kind==='registration_paused'||kind==='registration_resumed')assert(message.markdown?.includes(kind==='registration_paused'?'已暂停报名':'开放报名'),'Registration state disagrees with notification kind');
    }
    if(['conditions_changed','settlement_updated'].includes(kind)&&message.context.version){
      assert(message.markdown?.includes('第 '+message.context.version+' 版'),kind+' lost its version');
    }
    // Exercise the actual older-API path: no producer keyboard, followed by
    // consumer supplementation using only the frozen notification entrance.
    const payload=withNotificationButtons({text:message.text,msg_type:0,markdown_text:message.markdown,_template_context:message.context},kind,true);
    const keyboard=payload.keyboard as BotKeyboard;assert(keyboard,kind+' missing consumer keyboard');
    assert.equal(keyboard.content.rows[0]!.buttons[0]!.action.data,message.context.url);
    const prepared=outboxBody(payload,true,['kanban.danndann.cn'],!config.templates[kind+'@md']);
    assert(prepared.body,kind+' failed final body validation');
    add('notification:'+kind,message.text,message.markdown,keyboard,!!config.templates[kind+'@md']);
  }
  const poll=db.prepare('SELECT * FROM time_polls ORDER BY created_at DESC LIMIT 1').get() as PollRow|undefined;
  assert(poll,'Snapshot needs a real poll for the seventeenth notification kind');
  const message=composeTimePollBotMessage(poll,pollOptions(db,poll.id),config,{baseURL:site,keyboard:true});
  add('notification:time_poll_published',message.text,message.markdown,message.payload.keyboard as BotKeyboard,!!config.templates['time_poll_published@md']);
  add('welcome',config.welcome_message,renderBotWelcome(config.welcome_message,site,'',{title:config.welcome_title,keyboard:true}),renderBotWelcomeKeyboard(site));
  for(const [source,command,arg] of [['selection','活动',''],['selection-error','活动','invalid'],['unknown',null,'']] as const){
    const reply=answerPublicBotCommand(db,command,arg,{baseURL:site,now});add(source,reply.text,reply.markdown,reply.keyboard);
  }
  const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
  const inline=(s:string)=>escape(s).replace(/\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g,'<a href="$2">$1</a>').replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/~~([^~]+)~~/g,'<s>$1</s>');
  function html(markdown:string){return markdown.split('\n').map(line=>{
    if(line===BOT_BLANK||!line)return '<div class="gap"></div>';
    if(line.startsWith('## '))return '<h2>'+inline(line.slice(3))+'</h2>';
    if(line.startsWith('> '))return '<blockquote>'+inline(line.slice(2))+'</blockquote>';
    if(/^    - /.test(line))return '<div class="nested">'+inline(line.slice(6))+'</div>';
    if(line.startsWith('- '))return '<div class="fact">'+inline(line.slice(2))+'</div>';
    return '<div>'+inline(line)+'</div>';
  }).join('');}
  const htmlText='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Bot 消息排版預覽</title><style>body{margin:0;padding:24px;background:#f0f2f5;font:15px/1.6 system-ui,sans-serif;color:#202124}.note{margin-bottom:20px}.grid{display:grid;grid-template-columns:repeat(3,390px);align-items:start;gap:24px}.source{font-size:13px;color:#666;margin-bottom:6px}.card{background:white;padding:20px;border-radius:12px;overflow-wrap:anywhere}h2{font-size:21px;margin:0 0 8px}a{color:#1768ac;text-decoration:none}.gap{height:12px}.fact{padding-left:16px;position:relative}.fact:before{content:"•";position:absolute;left:0}.nested{margin-left:18px;font-size:14px}blockquote{border-left:3px solid #ddd;padding-left:10px;margin:0;color:#666}.buttons{display:flex;gap:8px;margin-top:8px}.button{border:1px solid #ddd;padding:5px 8px;border-radius:5px;text-align:center;flex:1;font-size:14px}.primary{border-color:#1768ac;color:#1768ac}</style><div class="note">'+escape('資料擷取：'+manifest.capturedAt+'；HTML 排版近似預覽，並非 QQ 客戶端實測。')+'</div><div class="grid">'+cards.map(card=>'<section data-source="'+escape(card.source)+'"><div class="source">'+escape(card.source)+'</div><div class="card">'+html(card.markdown)+(card.keyboard?.content.rows.map(row=>'<div class="buttons">'+row.buttons.map(button=>'<div class="button '+(button.render_data.style===1?'primary':'')+'">'+escape(button.render_data.label)+'</div>').join('')+'</div>').join('')??'')+'</div></section>').join('')+'</div></html>';
  for(const [file,body] of [['messages.json',JSON.stringify(cards,null,2)],['messages.html',htmlText]] as const){const path=join(folder,file);writeFileSync(path,body,{mode:0o600});chmodSync(path,0o600);}
  verifyFiles();
  const report={capturedAt:manifest.capturedAt,verifiedAt:new Date().toISOString(),counts:manifest.counts,commands:cards.filter(card=>card.source.startsWith('command:')).length,notificationKinds:Object.keys(BOT_KINDS).length,messageExamples:cards.length,notificationExamples,olderAPIKeyboardFallbackKinds:16,listSources:cards.filter(card=>/^- /m.test(card.markdown)).map(card=>card.source),buttonReplacementSources:replacedSources,linkFallbacksVerified:true,snapshotUnchanged:true,externalDelivery:false,preview:'HTML approximation; QQ device rendering not tested'};
  writeFileSync(join(folder,'formatting-verification.json'),JSON.stringify(report,null,2),{mode:0o600});console.log(JSON.stringify(report,null,2));
}finally{globalThis.fetch=fetcher;db.close();}
