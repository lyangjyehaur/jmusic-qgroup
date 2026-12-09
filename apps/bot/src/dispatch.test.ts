import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '@qgroup/database';
import { defaultBotPolicy, renderBotWelcomeKeyboard } from '@qgroup/domain';
import { fixture } from '../../api/testsupport/fixture';
import { BotDispatcher, BotDispatchDedup, mentionsEveryone, mentionsThisBot, type BotDispatchBusiness, type BotDispatchReply } from './dispatch';
import { BotDispatchService } from './dispatch-business';
import { AbbreviationSendBlocked } from './send-policy';
import { loadBotConfig } from './config';
import { createBotObserver, type LogFields } from './observability';
import { until } from '../testsupport/platform';
import type { BotAPIResult, QQBotAPI } from './api';
import type { GatewayDispatch } from './gateway';
import { BOT_SCRIPT_COMMAND_CASES, BOT_CONTINUATION_CASES } from '../testsupport/command-cases';
const ok:BotAPIResult={ok:true,code:0,data:{},status:200,kind:'ok',platformTrace:null};
const cleanup:(()=>void|Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
const lifetime=()=>new AbortController().signal;
const event=(type='GROUP_AT_MESSAGE_CREATE',payload:Record<string,unknown>={},id='outer'):GatewayDispatch=>({op:0,t:type,s:1,id,d:{group_openid:'group',id:'message',content:'<@BOT> /活动',author:{id:'person'},...payload}});
async function setupRouting(options:Partial<ConstructorParameters<typeof BotDispatcher>[0]>={}) {
  const calls:unknown[][]=[],rows:LogFields[]=[],business:BotDispatchBusiness={
    observe:async(group,type,reason)=>{calls.push(['observe',group,type,reason]);},
    welcome:async request=>{calls.push(['welcome',request]);},
    reply:async request=>{calls.push(['reply',request]);},close:async()=>{calls.push(['close']);},
  };
  const dispatch=new BotDispatcher({api:{ackInteraction:async id=>{calls.push(['ack',id]);return ok;}},business,observer:createBotObserver(row=>rows.push(row)),...options});
  cleanup.push(()=>dispatch.close());await dispatch.onDispatch(event('READY',{user:{id:'BOT'}}),lifetime());return {dispatch,calls,rows};
}
function setupService(options:ConstructorParameters<typeof BotDispatchService>[2]={}) {
  const root=mkdtempSync(join(tmpdir(),'bot-dispatch-service-')),path=join(root,'state.sqlite3'),db=openDatabase(path);fixture(db);
  const policy=defaultBotPolicy({enabled:false,dry_run:false,groups:[{id:'group',name:'',replies:true,broadcast:false}]});
  const setPolicy=(patch:Partial<typeof policy>)=>db.prepare('UPDATE bot_settings SET config_json=?').run(JSON.stringify({...policy,...patch}));setPolicy({});
  const rows:LogFields[]=[],config=loadBotConfig({KANBAN_DB:path,KANBAN_BOT_DRY_RUN:'0',KANBAN_BOT_BASE_URL:'https://example.test',KANBAN_BOT_MARKDOWN:'1',KANBAN_BOT_KEYBOARD:'1',KANBAN_BOT_ALLOWED_HOSTS:'example.test'});
  const service=new BotDispatchService(config,{}, {observer:createBotObserver(row=>rows.push(row)),...options});
  cleanup.push(()=>{service.close();db.close();rmSync(root,{recursive:true,force:true});});
  const calls:{group:string;text:string;options:Parameters<QQBotAPI['replyGroup']>[2]}[]=[],api:Pick<QQBotAPI,'replyGroup'>={replyGroup:async(group,text,options)=>{calls.push({group,text,options});return ok;}};
  const request:BotDispatchReply={group:'group',command:'活动',argument:'',msgId:'message'};
  return {root,path,db,config,rows,service,calls,api,request,setPolicy};
}
describe('native bot dispatch routing and bounded lifetime',()=>{
  it('matches Python direct/everyone mention decisions, including fullwidth and Unicode boundaries',()=>{
    const values=[{}, {content:'<@BOT>'},{content:'<@!BOT>'},{content:'<@OTHER>'},{mentions:[{is_you:true}]},{mentions:[{id:'BOT'}]},...['<@!all>','<@everyone>','＠全體成員','<qqbot-at-everyone />','@ALL','a@all','中@all','@@all','@all_name'].map(content=>({content:'<@BOT> '+content})),{mention_everyone:true},{mention_everyone:'true'},{mentions:[{id:'everyone'}]},{mentions:'malformed'}];
    // Malformed mention arrays were not accepted by the original regex helper.
    const valid=values.filter(v=>!('mentions' in v)||Array.isArray(v.mentions));
    const expected=JSON.parse(execFileSync('python3',['-c',`import json,sys
from qgroup_bot.main import mentions_bot,EVERYONE_MENTION
rows=json.load(sys.stdin)
print(json.dumps([[bool(mentions_bot(v.get('mentions') or [],'BOT',v.get('content'))), v.get('mention_everyone') is True or bool(EVERYONE_MENTION.search(str(v.get('content') or ''))) or any(x.get('id') in ('all','everyone') for x in v.get('mentions',[]) if isinstance(x,dict))] for v in rows]))`],{input:JSON.stringify(valid),encoding:'utf8',env:{PATH:process.env.PATH,PYTHONPATH:process.cwd()}}));
    expect(valid.map(v=>[mentionsThisBot((v as Record<string,unknown>).mentions,'BOT',(v as Record<string,unknown>).content),!!mentionsEveryone(v)])).toEqual(expected);
    expect(mentionsThisBot('malformed','BOT','<@BOT>')).toBe(true);
  });
  it('only answers direct mentions, skips bots/everyone, and deduplicates both QQ message event types',async()=>{
    const s=await setupRouting();
    for(const [i,payload] of [{content:'/活动'},{content:'<@BOT> @all /活动'},{author:{id:'person',bot:true}},{}].entries())await s.dispatch.onDispatch(event('GROUP_AT_MESSAGE_CREATE',{...payload,id:'id'+i}),lifetime());
    await s.dispatch.onDispatch(event('GROUP_MESSAGE_CREATE',{id:'id3'}),lifetime());await s.dispatch.drain();
    expect(s.calls.filter(c=>c[0]==='reply')).toEqual([['reply',{group:'group',command:'活动',argument:'',msgId:'id3'}]]);
    expect(s.rows.filter(r=>r.event==='message_ignored').map(r=>r.reason)).toEqual(['not_addressed','everyone_mention','bot_author','duplicate']);
  });
  it('ACKs each command interaction once before business and uses only outer event ID',async()=>{
    const s=await setupRouting(),payload={id:'interaction',type:11,data:{resolved:{button_data:'/名額 2'}}};
    await s.dispatch.onDispatch(event('INTERACTION_CREATE',payload,'event-id'),lifetime());await s.dispatch.onDispatch(event('INTERACTION_CREATE',payload,'event-id'),lifetime());
    for(const type of [18,19,20])await s.dispatch.onDispatch(event('INTERACTION_CREATE',{...payload,id:'auth'+type,type}),lifetime());
    await s.dispatch.drain();expect(s.calls).toEqual([['ack','interaction'],['observe','group','INTERACTION_CREATE',undefined],['reply',{group:'group',command:'名额',argument:'2',eventId:'event-id'}]]);
    await s.dispatch.onDispatch(event('INTERACTION_CREATE',{...payload,id:'second',type:12},''),lifetime());await s.dispatch.drain();expect(s.calls.filter(c=>c[0]==='reply')).toHaveLength(1);
  });
  it('routes the welcome help button through the existing acknowledged help command',async()=>{
    const s=await setupRouting(),button=renderBotWelcomeKeyboard('https://example.test').content.rows[1]!.buttons[1]!;
    const payload={id:'welcome-help',type:11,data:{resolved:{button_data:button.action.data}}};
    await s.dispatch.onDispatch(event('INTERACTION_CREATE',payload,'welcome-help-event'),lifetime());
    await s.dispatch.onDispatch(event('INTERACTION_CREATE',payload,'welcome-help-event'),lifetime());
    await s.dispatch.drain();
    expect(s.calls.filter(call=>['ack','reply'].includes(String(call[0])))).toEqual([
      ['ack','welcome-help'],['reply',{group:'group',command:'帮助',argument:'',eventId:'welcome-help-event'}],
    ]);
  });
  it('ACKs empty or malformed button callbacks without sending an unsolicited activity card',async()=>{
    const s=await setupRouting();
    for(const [index,button_data] of [undefined,null,42,'',' \n\u200b\u3000'].entries()){
      await s.dispatch.onDispatch(event('INTERACTION_CREATE',{id:'empty-button-'+index,type:11,data:{resolved:{button_data}}},'empty-event-'+index),lifetime());
      await s.dispatch.drain();
    }
    expect(s.calls.filter(call=>call[0]==='ack')).toHaveLength(5);
    expect(s.calls.filter(call=>call[0]==='reply')).toEqual([]);
    expect(s.rows.filter(row=>row.event==='interaction_ignored').map(row=>row.reason)).toEqual(Array(5).fill('empty_button_data'));
    // A direct empty mention still opens the activity list.
    await s.dispatch.onDispatch(event('GROUP_AT_MESSAGE_CREATE',{id:'empty-mention',content:'<@BOT>'}),lifetime());await s.dispatch.drain();
    expect(s.calls.filter(call=>call[0]==='reply')).toEqual([['reply',{group:'group',command:'活动',argument:'',msgId:'empty-mention'}]]);
  });
  it('routes both scripts to the same command from messages and acknowledged button callbacks',async()=>{
    const s=await setupRouting();let index=0;
    const cases=BOT_SCRIPT_COMMAND_CASES.flatMap(([command,simplified,traditional])=>
      [...new Set([simplified,traditional])].map(spelling=>({command,spelling,argument:command==='缩写'?'yyds':'2'})));
    cases.push(...(['缩写','縮寫'] as const).flatMap(spelling=>BOT_CONTINUATION_CASES.map(phrase=>
      ({command:'缩写' as const,spelling,argument:phrase+' abcdef0123456789abcdef01'}))));
    for(const {command,spelling,argument} of cases){
      const msgId='script-message-'+index,interactionId='script-button-'+index,eventId='script-event-'+index++;
      await s.dispatch.onDispatch(event('GROUP_AT_MESSAGE_CREATE',{id:msgId,content:'<@BOT> ／'+spelling+' '+argument}),lifetime());
      await s.dispatch.drain();
      expect(s.calls.filter(c=>c[0]==='reply').at(-1)).toEqual(['reply',{group:'group',command,argument,msgId}]);
      const before=s.calls.length;
      await s.dispatch.onDispatch(event('INTERACTION_CREATE',{id:interactionId,type:11,data:{resolved:{button_data:'／'+spelling+' '+argument}}},eventId),lifetime());
      await s.dispatch.drain();
      expect(s.calls.slice(before)).toEqual([['ack',interactionId],['observe','group','INTERACTION_CREATE',undefined],['reply',{group:'group',command,argument,eventId}]]);
    }
    expect(s.calls.filter(c=>c[0]==='reply')).toHaveLength(cases.length*2);
  });
  it('preserves opaque reply tokens and deduplicates long punctuated message IDs across event types',async()=>{
    const s=await setupRouting(),msgId='ROBOT1.0_'+ 'synthetic/+=:'.repeat(20),eventId='event.reply:'+ 'synthetic/+=.'.repeat(20);
    for(const type of ['GROUP_AT_MESSAGE_CREATE','GROUP_MESSAGE_CREATE'])await s.dispatch.onDispatch(event(type,{id:msgId}),lifetime());
    await s.dispatch.onDispatch(event('INTERACTION_CREATE',{id:'interaction',type:11,data:{resolved:{button_data:'/帮助'}}},eventId),lifetime());
    await s.dispatch.drain();
    expect(s.calls.filter(c=>c[0]==='reply')).toEqual([
      ['reply',{group:'group',command:'活动',argument:'',msgId}],
      ['reply',{group:'group',command:'帮助',argument:'',eventId}],
    ]);
    expect(s.rows.filter(r=>r.event==='message_ignored').map(r=>r.reason)).toEqual(['duplicate']);
    expect(JSON.stringify(s.rows)).not.toContain(msgId);expect(JSON.stringify(s.rows)).not.toContain(eventId);
  });
  it('rejects missing, oversized and control-bearing message tokens without logging their values',async()=>{
    const s=await setupRouting();
    for(const id of [undefined,42,'','x'.repeat(4097),'private\ntoken'])await s.dispatch.onDispatch(event('GROUP_MESSAGE_CREATE',{id}),lifetime());
    await s.dispatch.drain();expect(s.calls.filter(c=>c[0]==='reply')).toEqual([]);
    expect(s.rows.filter(r=>r.event==='message_ignored').map(r=>r.reason)).toEqual(Array(5).fill('invalid_message_id'));
    expect(JSON.stringify(s.rows)).not.toContain('private');
  });
  it('continues business after ACK failure but never starts it after cancellation',async()=>{
    let release!:()=>void;const ack=new Promise<void>(resolve=>{release=resolve;});
    const s=await setupRouting({api:{ackInteraction:async()=>{await ack;throw Error('private error');}}}),stop=new AbortController();
    await s.dispatch.onDispatch(event('INTERACTION_CREATE',{type:11,id:'one'}),stop.signal);stop.abort();release();await s.dispatch.drain();expect(s.calls).toEqual([]);
    await s.dispatch.onDispatch(event('INTERACTION_CREATE',{type:12,id:'two',data:{resolved:{button_data:'/活动'}}}),lifetime());await s.dispatch.drain();expect(s.calls.map(c=>c[0])).toEqual(['observe','reply']);
    expect(JSON.stringify(s.rows)).not.toContain('private error');
  });
  it('throttles ordinary observation, always records membership changes and sends no unsolicited replies',async()=>{
    let now=0;const s=await setupRouting({now:()=>now});
    for(let i=0;i<5;i++)await s.dispatch.onDispatch(event('GROUP_MESSAGE_CREATE',{content:'chat'}),lifetime());await s.dispatch.drain();expect(s.calls).toHaveLength(1);
    now=60001;await s.dispatch.onDispatch(event('GROUP_MESSAGE_CREATE',{content:'chat'}),lifetime());await s.dispatch.onDispatch(event('GROUP_DEL_ROBOT'),lifetime());await s.dispatch.drain();
    expect(s.calls.map(c=>c[2])).toEqual(['GROUP_MESSAGE_CREATE','GROUP_MESSAGE_CREATE','GROUP_DEL_ROBOT']);
  });
  it('routes each valid official member-add event once and never logs the member identifier',async()=>{
    const s=await setupRouting(),payload={group_openid:'group',member_openid:'PRIVATE_MEMBER',timestamp:1785600000};
    await s.dispatch.onDispatch(event('GROUP_MEMBER_ADD',payload),lifetime());await s.dispatch.onDispatch(event('GROUP_MEMBER_ADD',payload),lifetime());
    await s.dispatch.onDispatch(event('GROUP_MEMBER_ADD',{...payload,timestamp:'bad'}),lifetime());await s.dispatch.drain();
    expect(s.calls.filter(c=>c[0]==='welcome')).toEqual([['welcome',{group:'group',member:'PRIVATE_MEMBER',timestamp:1785600000}]]);
    expect(s.calls.filter(c=>c[0]==='observe').map(c=>[c[2],c[3]])).toEqual([['GROUP_MEMBER_ADD',undefined],['GROUP_MEMBER_ADD','duplicate']]);
    expect(JSON.stringify(s.rows)).not.toContain('PRIVATE_MEMBER');
  });
  it('keeps message IDs for ten minutes and quote fingerprints for thirty seconds without collapsing distinct quotes',()=>{
    let now=0;const d=new BotDispatchDedup(()=>now),p={group_openid:'group',content:'<@BOT>',author:{member_openid:'person'},timestamp:'same',message_type:103,msg_elements:[{content:'yyds',msg_idx:'1'}]};
    expect(d.message(p)).toBe('new');expect(d.message({...p,msg_elements:[{msg_idx:'1',content:'yyds'}]})).toBe('duplicate');expect(d.message({...p,msg_elements:[{content:'awsl'}]})).toBe('new');
    now=30001;expect(d.message(p)).toBe('new');expect(d.message({...p,id:'id'})).toBe('duplicate');
    expect(d.message({...p,id:'id',timestamp:'another'})).toBe('new');now=600001;expect(d.message({...p,id:'id',timestamp:'third'})).toBe('duplicate');now=630002;expect(d.message({...p,id:'id'})).toBe('new');
    expect(d.interaction('button')).toBe('new');expect(d.interaction('button')).toBe('duplicate');now+=600001;expect(d.interaction('button')).toBe('new');
    expect(d.membership('group','person',1)).toBe('new');expect(d.membership('group','person',1)).toBe('duplicate');
    now+=3600001;expect(d.membership('group','person',1)).toBe('new');
    const tiny=new BotDispatchDedup(()=>now,1);expect(tiny.interaction('a')).toBe('new');expect(tiny.interaction('b')).toBe('full');expect(tiny.interaction('a')).toBe('duplicate');
  });
  it('extracts quoted abbreviations without logging original or quote previews',async()=>{
    const s=await setupRouting({verboseEvents:true});await s.dispatch.onDispatch(event('GROUP_AT_MESSAGE_CREATE',{content:'<@BOT>',message_type:103,msg_elements:[{content:'PRIVATE_QUOTE: YYDS https://secret.test'}]}),lifetime());await s.dispatch.drain();
    expect((s.calls.find(c=>c[0]==='reply')![1] as BotDispatchReply).argument).toBe('yyds');expect(JSON.stringify(s.rows)).not.toContain('PRIVATE_QUOTE');expect(JSON.stringify(s.rows)).not.toContain('secret.test');
  });
  it('bounds jobs and links accepted work to connection abort and its own deadline',async()=>{
    const signals:AbortSignal[]=[],business:BotDispatchBusiness={observe:async(_g,_e,_r,signal)=>{signals.push(signal);await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));},reply:async()=>{},close:async()=>{}};
    const s=await setupRouting({business,maxJobs:1,jobTimeoutMs:50}),stop=new AbortController();
    await s.dispatch.onDispatch(event(),stop.signal);await until(()=>signals.length===1);await s.dispatch.onDispatch(event('GROUP_AT_MESSAGE_CREATE',{id:'other'}),stop.signal);expect(s.dispatch.pending).toBe(1);expect(s.rows.some(r=>r.event==='business_queue_full')).toBe(true);stop.abort();await s.dispatch.drain();expect(signals[0]!.aborted).toBe(true);
    await s.dispatch.onDispatch(event('GROUP_AT_MESSAGE_CREATE',{id:'third'}),lifetime());await s.dispatch.drain();expect(signals[1]!.aborted).toBe(true);
  });
});
describe('native dispatched replies and current policy',()=>{
  it('sends an active official welcome only for an enabled group and supports an optional mention',async()=>{
    const s=setupService();s.setPolicy({enabled:true,groups:[{id:'group',name:'',replies:true,broadcast:false,welcome:true}],welcome_title:'歡迎新群友',welcome_message:'請先查看群規。\n可以介紹喜歡的歌手。\n\n在群里发送 /帮助。',welcome_mention:true});
    await s.service.welcome({group:'group',member:'NEW_MEMBER',timestamp:1785600000},s.api,lifetime());
    expect(s.calls.map(call=>[call.group,call.text,call.options?.msgId,call.options?.eventId])).toEqual([
      ['group','歡迎新群友\n<qqbot-at-user id="NEW_MEMBER" />\n請先查看群規。\n可以介紹喜歡的歌手。\n\n在群里发送 /帮助。',undefined,undefined],
    ]);
    expect(s.calls[0]!.options?.markdown).toBe([
      '## 歡迎新群友','<qqbot-at-user id="NEW_MEMBER" />','\u200b','請先查看群規。','可以介紹喜歡的歌手。',
      '\u200b','在群里发送 /帮助。',
    ].join('\n'));
    expect(s.calls[0]!.options?.keyboard).toEqual(renderBotWelcomeKeyboard('https://example.test'));
    s.setPolicy({enabled:true,dry_run:true,groups:[{id:'group',name:'',replies:true,broadcast:false,welcome:true}]});await s.service.welcome({group:'group',member:'OTHER',timestamp:1785600001},s.api,lifetime());
    s.setPolicy({dry_run:false,groups:[{id:'group',name:'',replies:true,broadcast:false,welcome:false}]});
    await s.service.welcome({group:'group',member:'THIRD',timestamp:1785600002},s.api,lifetime());
    expect(s.calls).toHaveLength(1);expect(s.rows.some(row=>row.event==='welcome_simulated')).toBe(true);
  });
  it.each([
    {markdownReplies:true,keyboard:false,baseURL:'https://example.test',links:true},
    {markdownReplies:false,keyboard:true,baseURL:'https://example.test',links:false},
    {markdownReplies:true,keyboard:true,baseURL:'https://unapproved.test',links:false},
  ])('keeps welcome entrances available without buttons and validates hidden button destinations (%j)',async switches=>{
    const s=setupService();s.setPolicy({enabled:true,groups:[{id:'group',name:'',replies:true,broadcast:false,welcome:true}],welcome_message:'後台設定的正文。'});
    const service=new BotDispatchService({...s.config,...switches},{},{});cleanup.push(()=>service.close());
    await service.welcome({group:'group',member:'NEW_MEMBER',timestamp:1785600000},s.api,lifetime());
    expect(s.calls).toHaveLength(1);expect(s.calls[0]!.options?.keyboard).toBeUndefined();
    if(switches.links){
      expect(s.calls[0]!.options?.markdown).toContain('[查看活动并报名](https://example.test/activities)');
      expect(s.calls[0]!.options?.markdown).toContain('[发起活动](https://example.test/activities/new)');
      expect(s.calls[0]!.options?.markdown).toContain('[填写成分后查看群友](https://example.test/welcome)');
      expect(s.calls[0]!.options?.markdown).toContain('使用帮助：在群里 @ 机器人发送 /帮助');
    }else expect(s.calls[0]!.options?.markdown).toBeUndefined();
    expect(s.calls[0]!.text).toContain('使用帮助：在群里 @ 机器人发送 /帮助');
  });
  it('delivers useful read-only query buttons and respects the Markdown/keyboard switches',async()=>{
    const s=setupService();
    await s.service.reply({...s.request,command:'发起'},s.api,lifetime());
    const options=s.calls[0]!.options!;
    expect(options.markdown).toContain('尚未创建活动');
    expect(options.keyboard).toMatchObject({content:{rows:[{buttons:[{render_data:{label:'填写活动'},action:{type:0,data:'https://example.test/?action=create',permission:{type:2}}}]}]}});
    for(const switches of [{keyboard:false},{markdownReplies:false}]){
      const service=new BotDispatchService({...s.config,...switches},{},{});cleanup.push(()=>service.close());
      await service.reply({...s.request,command:'发起'},s.api,lifetime());
      expect(s.calls.at(-1)!.options?.keyboard).toBeUndefined();
    }
    expect(s.db.prepare('SELECT count(*) AS n FROM bot_outbox').get()).toEqual({n:0});
  });
  it('can welcome without a mention and persists an official active-send authorization rejection',async()=>{
    const s=setupService();s.setPolicy({enabled:true,groups:[{id:'group',name:'',replies:true,broadcast:false,welcome:true}],welcome_message:'歡迎加入。',welcome_mention:false});
    const rejected:BotAPIResult={...ok,ok:false,code:40034105,kind:'authorization'};
    let requests=0;await s.service.welcome({group:'group',member:'FIRST',timestamp:1785600000},{replyGroup:async(_group,text)=>{requests++;expect(text).toBe('欢迎加入本群\n歡迎加入。\n\n使用帮助：在群里 @ 机器人发送 /帮助（简繁均可）。');return rejected;}},lifetime());
    await s.service.welcome({group:'group',member:'SECOND',timestamp:1785600001},{replyGroup:async()=>{requests++;return ok;}},lifetime());
    expect(requests).toBe(1);expect(s.rows.some(row=>row.event==='welcome_skipped'&&row.reason==='push_not_authorized')).toBe(true);
  });
  it('passes opaque message/event tokens unchanged to the reply API while keeping group paths strict',async()=>{
    const s=setupService(),msgId='ROBOT1.0_'+ 'synthetic/+=:'.repeat(20),eventId='event.reply:'+ 'synthetic/+=.'.repeat(20);
    await s.service.reply({...s.request,msgId},s.api,lifetime());
    await s.service.reply({...s.request,msgId:undefined,eventId},s.api,lifetime());
    expect(s.calls.map(c=>[c.options?.msgId,c.options?.eventId])).toEqual([[msgId,undefined],[undefined,eventId]]);
    await s.service.reply({...s.request,group:'group/path',msgId},s.api,lifetime());
    await s.service.reply({...s.request,msgId:'invalid\ntoken',eventId},s.api,lifetime());
    expect(s.calls).toHaveLength(2);
  });
  it('uses read-only public commands with broadcasts disabled and rechecks dry-run/groups/replies',async()=>{
    const s=setupService();await s.service.reply(s.request,s.api,lifetime());expect(s.calls).toHaveLength(1);expect(s.calls[0]!.options?.markdown).toContain('## 选择活动');
    for(const patch of [{dry_run:true},{replies_enabled:false},{groups:[]}] as const){s.setPolicy(patch as Parameters<typeof s.setPolicy>[0]);await s.service.reply({...s.request,msgId:'another'},s.api,lifetime());}
    expect(s.calls).toHaveLength(1);expect(s.db.prepare('SELECT reason FROM bot_group_ignores ORDER BY id').all()).toEqual([{reason:'dry_run'},{reason:'replies_disabled'},{reason:'group_not_allowed'}]);
    expect(s.db.prepare('SELECT COUNT(*) AS n FROM bot_outbox').get()).toEqual({n:0});
  });
  it('delivers ranking through the existing policy and plain/Markdown reply paths',async()=>{
    const s=setupService();
    s.db.prepare('INSERT INTO music_entries VALUES(?,?,?)').run('ios-count','詞條','sub');
    await s.service.reply({...s.request,command:'排行',argument:'細分'},s.api,lifetime());
    expect(s.calls).toHaveLength(1);expect(s.calls[0]!.text).toContain('全站成分排行');
    expect(s.calls[0]!.options?.markdown).not.toContain('[查看完整排行]');
    expect(s.calls[0]!.options?.markdown).toContain('[0 人](https://example.test/music/entries/ios-count?explorer=popular)');
    expect(s.calls[0]!.options?.markdown).not.toContain('[**');
    const keyboard=s.calls[0]!.options?.keyboard as ReturnType<typeof renderBotWelcomeKeyboard>;
    expect(keyboard.content.rows[0]!.buttons[0]!.action.data).toContain('/music?explorer=popular');
    const links=new BotDispatchService({...s.config,keyboard:false});cleanup.push(()=>links.close());
    await links.reply({...s.request,command:'排行',argument:'細分',msgId:'no-ranking-buttons'},s.api,lifetime());
    expect(s.calls.at(-1)!.options?.markdown).toContain('[查看完整排行]');
    expect(s.calls.at(-1)!.options?.markdown).toContain('[0 人](https://example.test/music/entries/ios-count?explorer=popular)');
    expect(s.calls.at(-1)!.options?.keyboard).toBeUndefined();
    s.setPolicy({groups:[]});
    await s.service.reply({...s.request,command:'排行',msgId:'blocked-ranking'},s.api,lifetime());
    expect(s.calls).toHaveLength(2);expect(s.db.prepare('SELECT count(*) AS n FROM bot_outbox').get()).toEqual({n:0});
    const plain=new BotDispatchService({...s.config,markdownReplies:false});cleanup.push(()=>plain.close());
    s.setPolicy({groups:[{id:'group',name:'',replies:true,broadcast:false}]});
    await plain.reply({...s.request,command:'排行',msgId:'plain-ranking'},s.api,lifetime());
    expect(s.calls).toHaveLength(3);expect(s.calls[2]!.options?.markdown).toBeUndefined();
    expect(s.calls[2]!.text).toContain('https://example.test/music?explorer=popular');
  });
  it('does not send after policy changes while external lookup is pending',async()=>{
    let release!:(raw:Uint8Array)=>void,started=false;
    const s=setupService({abbreviationRequest:async()=>{started=true;return new Promise(resolve=>{release=resolve;});}}),work=s.service.reply({...s.request,command:'缩写',argument:'yyds'},s.api,lifetime());
    await until(()=>started);s.setPolicy({groups:[]});release(Buffer.from('[{"name":"yyds","trans":["正常释义"]}]'));await work;
    expect(s.calls).toEqual([]);expect(s.rows.some(r=>r.event==='abbreviation_result_storage_failed')).toBe(false);
  });
  it('keeps public replies independent of abbreviation rules and upstream access',async()=>{
    const s=setupService(),service=new BotDispatchService({...s.config,sensitiveWordsFile:join(s.root,'missing-words.json')},{},{abbreviationRequest:async()=>{throw Error('Public replies must not query abbreviations');}});
    cleanup.push(()=>service.close());await service.reply(s.request,s.api,lifetime());expect(s.calls).toHaveLength(1);
    expect(readdirSync(s.root)).not.toContain('bot-abbreviation-results');
  });
  it('cancels the first lazy load without sending or poisoning later abbreviation requests',async()=>{
    let lookups=0;const s=setupService({abbreviationRequest:async()=>{lookups++;return Buffer.from('[{"name":"yyds","trans":["正常释义"]}]');}});
    const stop=new AbortController(),request={...s.request,command:'缩写' as const,argument:'yyds'};
    const work=s.service.reply(request,s.api,stop.signal);stop.abort();await expect(work).rejects.toThrow();
    expect(lookups).toBe(0);expect(s.calls).toEqual([]);
    await s.service.reply(request,s.api,lifetime());expect(lookups).toBe(1);expect(s.calls).toHaveLength(1);
  });
  it('closes during the first lazy load without creating a live lookup or sending',async()=>{
    let lookups=0;const s=setupService({abbreviationRequest:async()=>{lookups++;return Buffer.from('[]');}});
    const work=s.service.reply({...s.request,command:'缩写',argument:'yyds'},s.api,lifetime());s.service.close();
    await expect(work).rejects.toThrow('Business service closed');expect(lookups).toBe(0);expect(s.calls).toEqual([]);
  });
  it('checks policy between every abbreviation segment and persists the uncertain cursor before a suppressed segment',async()=>{
    const s=setupService({abbreviationRequest:async()=>Buffer.from(JSON.stringify([{name:'yyds',trans:['正常释义'.repeat(150)]}]))});
    let sends=0;const api:Pick<QQBotAPI,'replyGroup'>={replyGroup:async()=>{
      sends++;if(sends===1)return {...ok,ok:false,code:40054007};s.setPolicy({replies_enabled:false});return ok;
    }};
    await s.service.reply({...s.request,command:'缩写',argument:'yyds'},api,lifetime());expect(sends).toBe(2);
    const root=join(s.root,'bot-abbreviation-results'),file=readdirSync(root).find(file=>file.endsWith('.json'))!,meta=JSON.parse(readFileSync(join(root,file),'utf8'));
    expect(meta.offset).toBeGreaterThan(0);expect(meta.uncertain).toBe(true);expect(s.rows.some(r=>r.event==='abbreviation_result_storage_failed')).toBe(false);
  });
  it('does not turn a post-token policy suppression into an uncertain result or failure notice',async()=>{
    const s=setupService({abbreviationRequest:async()=>Buffer.from('[{"name":"yyds","trans":["正常释义"]}]')});let requests=0;
    await s.service.reply({...s.request,command:'缩写',argument:'yyds'},{replyGroup:async()=>{requests++;throw new AbbreviationSendBlocked();}},lifetime());
    expect(requests).toBe(1);expect(readdirSync(s.root)).not.toContain('bot-abbreviation-results');expect(s.rows.some(r=>r.event==='abbreviation_send_unconfirmed'||r.event==='abbreviation_result_storage_failed')).toBe(false);
  });
  it('never resends rejected Markdown, rejects unapproved links, and blocks recovery candidates without migration',async()=>{
    const s=setupService();let sends=0;await s.service.reply(s.request,{replyGroup:async()=>{sends++;return {...ok,ok:false,code:40034008};}},lifetime());expect(sends).toBe(1);
    const blocked=new BotDispatchService({...s.config,baseURL:'https://unapproved.test'});cleanup.push(()=>blocked.close());await blocked.reply(s.request,s.api,lifetime());expect(s.calls).toEqual([]);
    s.db.exec('UPDATE rebuild_storage SET recovery_required=1');await expect(s.service.reply(s.request,s.api,lifetime())).rejects.toThrow('Recovery candidate');
    const missing=new BotDispatchService({...s.config,database:join(s.root,'missing.sqlite3')});cleanup.push(()=>missing.close());await expect(missing.reply(s.request,s.api,lifetime())).rejects.toThrow();expect(readdirSync(s.root)).not.toContain('missing.sqlite3');
  });
  it('loads the configured extra wordlist and never returns unmasked output when it is invalid',async()=>{
    const s=setupService(),words=join(s.root,'words.json');writeFileSync(words,JSON.stringify(['特定禁词']));
    const service=new BotDispatchService({...s.config,sensitiveWordsFile:words},{},{abbreviationRequest:async()=>Buffer.from('[{"name":"yyds","trans":["特定禁词","普通释义"]}]')});cleanup.push(()=>service.close());
    const request={...s.request,command:'缩写' as const,argument:'yyds'};await service.reply(request,s.api,lifetime());expect(s.calls[0]!.text).not.toContain('特定禁词');expect(s.calls[0]!.text).toContain('[已遮蔽]');
    writeFileSync(words,'invalid');await service.reply(request,s.api,lifetime());expect(s.calls).toHaveLength(2);expect(s.calls[1]!.text).toContain('暂时无法保存');expect(s.calls[1]!.text).not.toContain('特定禁词');
    expect(loadBotConfig({KANBAN_BOT_BASE_URL:'https://example.test///',KANBAN_BOT_SENSITIVE_WORDS_FILE:words})).toMatchObject({baseURL:'https://example.test',sensitiveWordsFile:words});
  });
});
