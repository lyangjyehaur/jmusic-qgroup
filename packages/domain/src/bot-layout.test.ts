import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  BOT_BLANK, botContentProblem, botExcerpt, botReplaceButtonLinks, renderBotBroadcast, renderBotCommand, renderBotEvent,
  renderBotHelp, renderBotKeyboard, renderBotNoEvents, renderBotSelection,
  renderBotSelectionError, renderBotTasks, renderBotRules, renderBotWelcome, renderBotWelcomeText, renderBotWelcomeKeyboard,
} from './bot-markdown';

const url='https://example.test/?event=opaque&action=join',site='https://example.test';
const title='## 周末 **活动** [地点](https://evil.test) <qqbot-at-everyone />';
const context={title,when:'2026-12-08 18:00',countdown:'距开始：2 天'};
describe('shared QQ message layout',()=>{
  it('keeps all system card layouts identical in TypeScript and retained Python',()=>{
    const commands=[{name:'/活动',desc:'查看时间与地点'}];
    const actual=[
      renderBotCommand('报名','ignored',['目前尚未替你占位。'],url,context),
      renderBotEvent(title,context.when,[['地点','**某处**']],url,context.countdown),
      renderBotTasks(title,context.when,['尚未确认成团'],url,context.countdown),
      renderBotTasks(title,context.when,[],url,context.countdown),
      renderBotRules(context,'按实际费用分摊','2026-12-07 18:00',url),
      renderBotSelection([[title,context.when,url]],'报名',site,true),
      renderBotSelectionError('找不到指定活动','报名'),renderBotNoEvents(site),
      renderBotHelp(commands,site,'/名额 /待办','未识别指令'),renderBotWelcome('请先查看群规。',site),
      renderBotWelcomeKeyboard(site),renderBotKeyboard([['报名入口','',url],['查看名额','/名额 opaque','']]),
    ];
    const expected=JSON.parse(execFileSync('python3',['-c',`import json,sys
from qgroup_core import bot_markdown as md
v=json.load(sys.stdin);t=v['title'];u=v['url'];s=v['site'];c=v['context']
print(json.dumps([
 md.render_command('报名','ignored',['目前尚未替你占位。'],u,context=c),
 md.render_event(t,c['when'],[('地点','**某处**')],u,countdown=c['countdown']),
 md.render_tasks(t,c['when'],['尚未确认成团'],u,countdown=c['countdown']),
 md.render_tasks(t,c['when'],[],u,countdown=c['countdown']),
 md.render_rules(c,'按实际费用分摊','2026-12-07 18:00',u),
 md.render_selection([(t,c['when'],u)],'报名',s,more=True),
 md.render_selection_error('找不到指定活动','报名'),md.render_no_events(s),
 md.render_help(v['commands'],s,'/名额 /待办','未识别指令'),md.render_welcome('请先查看群规。',s),
 md.render_welcome_keyboard(s),md.render_keyboard([('报名入口','',u),('查看名额','/名额 opaque','')])]))`],
      {input:JSON.stringify({title,url,site,context,commands}),encoding:'utf8'}));
    expect(actual).toEqual(expected);
    for(const card of actual.filter((value):value is string=>typeof value==='string')){
      expect(card).not.toContain('evil.test');expect(card).not.toContain('qqbot-at-everyone');
      expect(card).not.toContain('###');expect(card).not.toContain(BOT_BLANK+'\n'+BOT_BLANK);
      expect(card).not.toMatch(/^- \*\*(?:时间|地点|退出期限|费用约定)\*\*/m);
      expect(card).not.toMatch(/^- \[/m);
      expect(botContentProblem(card,['example.test'])).toBeNull();
    }
  });
  it('uses lists for independent tasks and rules while keeping fields, empty states and single explanations plain',()=>{
    const tasks=renderBotTasks(title,context.when,['核对新安排','处理退出申请'],url);
    expect(tasks.match(/^- /gm)).toHaveLength(2);
    expect(tasks).toContain('- 核对新安排\n- 处理退出申请');
    expect(renderBotTasks(title,context.when,[],url)).not.toMatch(/^- /m);
    const rules=renderBotRules(context,'按实际费用分摊','2026-12-07 18:00',url);
    expect(rules.match(/^- /gm)).toHaveLength(2);
    expect(rules).toContain('**费用约定**　按实际费用分摊');
    expect(rules).not.toContain('- **费用约定**');
    expect(renderBotCommand('报名','',['请到网站核对提交。'],url,context)).not.toMatch(/^- /m);
    const help=renderBotHelp([{name:'/活动',desc:'查看活动'},{name:'/报名',desc:'报名入口'}],site,'/名额 /待办\n/缩写 yyds 查询缩写\n也可引用消息后只 @机器人，查询原文中的英文缩写。\n/排行 查看排行');
    expect(help).toContain('- **/活动**　查看活动');
    expect(help).toContain('- /缩写 yyds 查询缩写 也可引用消息后只 @机器人，查询原文中的英文缩写。');expect(help).toContain('- /排行 查看排行');
    expect(help.match(/也可引用消息/g)).toHaveLength(1);
    expect(help).not.toContain('- /名额 /待办');
    expect(help.indexOf('- /排行 ')).toBeLessThan(help.indexOf('- /缩写 '));
    expect(help.indexOf('**独立查询**')).toBeLessThan(help.indexOf('**活动指令**'));
    expect(help).not.toContain('快捷指令：');
  });
  it.each([false,true])('uses only configured welcome prose, preserves line breaks and replaces links with enabled buttons (%s)',keyboard=>{
    const message='\n第一行。\r\n第二行。\r\n\r\n\r\n**另一段** <qqbot-at-everyone />。\n\n',heading='## 自訂歡迎';
    const card=renderBotWelcome(message,site,'',{title:heading,keyboard});
    expect(card.startsWith('## 自訂歡迎\n'+BOT_BLANK+'\n第一行。\n第二行。\n'+BOT_BLANK+'\n另一段 。')).toBe(true);
    expect(card).not.toContain('请先查看群规和群公告。');expect(card).not.toContain('qqbot-at-everyone');
    expect(card).not.toContain(BOT_BLANK+'\n'+BOT_BLANK);
    expect(card.includes('[填写成分后查看群友]')).toBe(!keyboard);
    expect(card.includes('使用帮助：在群里 @ 机器人发送 /帮助（简繁均可）。')).toBe(!keyboard);
    const text=renderBotWelcomeText('原文\n\n第二段。','',heading);
    const expected=JSON.parse(execFileSync('python3',['-c',`import json,sys
from qgroup_core import bot_markdown as md
v=json.load(sys.stdin)
print(json.dumps([md.render_welcome(v['message'],v['site'],title=v['heading'],keyboard=v['keyboard']),md.render_welcome_text('原文\\n\\n第二段。',title=v['heading'])]))`],{input:JSON.stringify({message,site,heading,keyboard}),encoding:'utf8'}));
    expect([card,text]).toEqual(expected);
  });
  it('offers help as a public callback and avoids repeating existing help instructions in fallback text',()=>{
    const keyboard=renderBotWelcomeKeyboard(site);
    expect(keyboard.content.rows.map(row=>row.buttons.length)).toEqual([2,2]);
    expect(keyboard.content.rows[1]!.buttons[1]).toMatchObject({id:'4',render_data:{label:'使用帮助',visited_label:'使用帮助'},action:{type:1,data:'/帮助',permission:{type:2}}});
    for(const command of ['/帮助','/幫助','/HELP']){
      const message='在群里 @ 机器人发送 '+command+'。';
      expect(renderBotWelcomeText(message)).not.toContain('使用帮助：');
      expect(renderBotWelcome(message,site)).not.toContain('使用帮助：');
    }
    expect(renderBotWelcomeText('请查看群规。')).toContain('\n\n使用帮助：在群里 @ 机器人发送 /帮助');
  });
  it.each([false,true])('separates poll metadata from voting rules, preserving date-only guidance (%s)',dateOnly=>{
    const details=['请一起选择方便参加的时段：','共 2 个候选'+(dateOnly?'日期（具体时间待定）':'时段'),'候选日期：2026-12-08、2026-12-09',
      ...(!dateOnly?['每场预计 3 小时']:[]),'过期候选停止收票，其余候选可继续投票。',
      '完整候选日期与安排请打开投票页查看。',
      ...(dateOnly?['先选择可以参加的日期，开始时间与时长由发起者定案时补充，请再核对后报名。']:[]),
      '时区：Asia/Taipei','预计地点：**某处**','投票截止：2026-12-07 18:00',
      '每个时段可选：可以／勉强可以／不行，截止前可改票。','投票不占名额，发起者定案后需另行报名。'];
    const card=renderBotBroadcast('活动时间投票',title,details,url,{kind:'time_poll_published'});
    expect(card.match(/^- /gm)).toHaveLength(dateOnly?4:3);
    expect(card).toContain('**预计地点**　某处');expect(card).toContain('**投票规则**');
    expect(card.indexOf('**投票截止**')).toBeLessThan(card.indexOf('**投票规则**'));
    expect(card).not.toMatch(/^- \*\*(?:投票截止|候选日期|预计地点|时区)\*\*/m);
    expect(card).not.toContain('- 完整候选日期');
    const expected=JSON.parse(execFileSync('python3',['-c',`import json,sys
from qgroup_core import bot_markdown as md
v=json.load(sys.stdin)
print(json.dumps(md.render_broadcast('活动时间投票',v['title'],v['details'],v['url'],kind='time_poll_published')))`],{input:JSON.stringify({title,details,url}),encoding:'utf8'}));
    expect(card).toBe(expected);
  });
  it('keeps actionable selection numbers with unindented times and a gap between activities',()=>{
    const card=renderBotSelection([['第一场',context.when,url],['第二场','2026-12-09 18:00',site+'/?event=second']],'报名',site);
    expect(card).toContain('1. [第一场]('+url+')\n**时间**　'+context.when+'\n'+BOT_BLANK+'\n2. [第二场]');
    expect(card).not.toMatch(/^[ \t]+\S/m);
    expect(card).not.toMatch(/^[ \t]*[-+*] /m);
  });
  it('highlights facts without adding empty filler or duplicating operation warnings',()=>{
    const card=renderBotCommand('报名','old combined summary',['查看安排并在网站提交报名；目前尚未替你占位。'],url,context);
    expect(card).toContain('活动名称：周末 活动 地点');expect(card).toContain('**时间**　2026-12-08 18:00');
    expect(card).toContain('**距开始：2 天**');expect(card).toContain('[查看安排并报名]('+url+')');
    expect(card).not.toContain('查询结果');expect(card).not.toContain('old combined summary');
    expect(card.match(/尚未替你占位/g)).toHaveLength(1);
    const empty=renderBotBroadcast('已成团',title,[],url);
    expect(empty).not.toContain('暂无其他说明');expect(empty).not.toContain('指令只提供');
    const error=renderBotSelectionError('序号 3 不在本次清单（共 2 场）；请重新发送 /报名 查看最新序号。','报名');
    expect(error.match(/\/报名/g)).toHaveLength(1);expect(error).toContain('共 2 场');
    expect(renderBotSelectionError('找不到指定活动。','报名')).toContain('请发送 **/报名**');
  });
  it('does not truncate URL hosts into unapproved links or weaken full-link checks',()=>{
    const cases=[{text:'说明：'+url+'/very-long-path'.repeat(10),limit:40},
      {text:'🧑‍🎤𠀀'.repeat(20)+' '+url,limit:95},{text:url,limit:5},
      {text:'普通说明'.repeat(20),limit:40},{text:'https://evil.test',limit:120},
      {text:'https://example.test/a\u001c后文',limit:26}];
    const actual=cases.map(c=>botExcerpt(c.text,c.limit));
    const expected=JSON.parse(execFileSync('python3',['-c',`import json,sys
from qgroup_core.bot_markdown import excerpt
print(json.dumps([excerpt(c['text'],c['limit']) for c in json.load(sys.stdin)]))`],{input:JSON.stringify(cases),encoding:'utf8'}));
    expect(actual).toEqual(expected);
    for(const [index,value] of actual.entries())expect(Array.from(value).length).toBeLessThanOrEqual(cases[index]!.limit);
    expect(actual[0]).toContain('链接请到活动页查看');expect(actual[0]).not.toContain('https://');
    expect(botContentProblem(actual[0],['example.test'])).toBeNull();
    expect(botContentProblem(actual[4],['example.test'])).toBe('markdown 含未报备域名');
  });
  it('packs two buttons per row, keeps callback data opaque and distinguishes the primary action',()=>{
    const items=Array.from({length:8},(_,i):[string,string,string]=>['活动 '+i,'/名额 opaque-'+i,i%2?'':url]);
    const keyboard=renderBotKeyboard(items),buttons=keyboard.content.rows.flatMap(row=>row.buttons);
    expect(keyboard.content.rows).toHaveLength(4);expect(keyboard.content.rows.every(row=>row.buttons.length===2)).toBe(true);
    expect(new Set(buttons.map(button=>button.id)).size).toBe(8);
    expect(buttons.map(button=>button.render_data.style)).toEqual([1,0,0,0,0,0,0,0]);
    expect(buttons[0]!.action).toMatchObject({type:0,data:url,permission:{type:2}});
    expect(buttons[1]!.action).toMatchObject({type:1,data:'/名额 opaque-1',permission:{type:2}});
    expect(buttons.every(button=>button.action.unsupport_tips.length>0)).toBe(true);
    expect(buttons[0]!.action.unsupport_tips).toContain('更新 QQ');
    expect(buttons[1]!.action.unsupport_tips).toContain('@ 机器人');
  });
  it('replaces only matching entrance rows, keeping selection identity, prose, distinct destinations and callbacks',()=>{
    const keyboard=renderBotKeyboard([['报名','',url],['查询','/名额 opaque','']]);
    const cards=[
      '## 报名\n说明\n'+BOT_BLANK+'\n[报名]('+url+')',
      '## 帮助\n'+BOT_BLANK+'\n[报名]('+url+') · [隐私]('+site+'/privacy)\n'+BOT_BLANK+'\n> 登录网站确认。',
      '## 活动\n[报名]('+url+')\n'+BOT_BLANK+'\n'+BOT_BLANK+'\n[活动详情]('+site+'/?event=opaque)\n'+BOT_BLANK,
      '1. [活动名称]('+url+')\n时间：周六\n请核对 [报名]('+url+')。',
      '[查询]('+site+'/?event=opaque&action=quota)',
    ];
    const actual=cards.map(card=>botReplaceButtonLinks(card,keyboard));
    expect(actual[0]).toBe('## 报名\n说明');
    expect(actual[1]).toContain('[隐私]('+site+'/privacy)');expect(actual[1]).not.toContain('[报名]');
    expect(actual[2]).toBe('## 活动\n'+BOT_BLANK+'\n[活动详情]('+site+'/?event=opaque)');
    expect(actual.slice(3)).toEqual(cards.slice(3));
    expect(botReplaceButtonLinks(cards[0]!,null)).toBe(cards[0]);
    const expected=JSON.parse(execFileSync('python3',['-c',`import json,sys
from qgroup_core import bot_markdown as md
v=json.load(sys.stdin)
print(json.dumps([md.replace_button_links(card,v['keyboard']) for card in v['cards']]))`],{input:JSON.stringify({cards,keyboard}),encoding:'utf8'}));
    expect(actual).toEqual(expected);
  });
});
