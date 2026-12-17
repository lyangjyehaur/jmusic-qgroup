// Shared by the web outbox producer and TypeScript worker. User text
// never contributes QQ Markdown syntax; only system fragments / admin templates do.
import { BOT_DEFAULT_WELCOME_TITLE } from '@qgroup/contracts';
export const BOT_BLANK='\u200b';
export const BOT_MAX_CHARS=4000;
export const botLength=(value:string)=>Array.from(value).length;
const control=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const spaces='[\\u0009-\\u000d\\u001c-\\u0020\\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
const nonSpace='[^'+spaces.slice(1,-1)+']';
const pyRegex=(source:string,flags='g')=>new RegExp(source.replaceAll('[^\\s','[^'+spaces.slice(1,-1)).replaceAll('\\s',spaces).replaceAll('\\S',nonSpace),flags);
export const botStrip=(value:string)=>value.replace(pyRegex('^\\s+|\\s+$'),'');
export function botPlainText(text:unknown):string {
  let value=String(text??'').replace(new RegExp(control.source,'g'),' ').replace(/[\r\n\t]/g,' ').replaceAll(BOT_BLANK,'');
  value=value.replace(pyRegex('<\\s*/?\\s*qqbot-at-[^>]*>','gi'),'').replace(pyRegex('<\\s*https?://[^>]*>','gi'),'');
  value=value.replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/[*_`~<>\[\]!|\\#]/g,'').replace(/ {2,}/g,' ');
  return botStrip(botStrip(value).replace(pyRegex('^\\s*(?:[-+]\\s+|\\p{Decimal_Number}+[.)]\\s+)','u'),''));
}
/** A bounded summary must never turn a URL into a different (partial) host. */
export function botExcerpt(text:string,limit:number):string {
  const chars=Array.from(text);if(chars.length<=limit)return text;
  for(const match of text.matchAll(pyRegex('https?://\\S+','gi'))){
    const prefix=text.slice(0,match.index),start=botLength(prefix);
    if(start<limit&&start+botLength(match[0])>limit){
      const notice=limit>=12?'（链接请到活动页查看）':'…';
      return botExcerpt(prefix,Math.max(0,limit-botLength(notice)))+notice;
    }
  }
  return chars.slice(0,limit).join('');
}
export function botTimeChange(previous:unknown,current:unknown){
  const before=botPlainText(previous),after=botPlainText(current);
  return before&&after&&before!==after?'**时间** ~~'+before+'~~ → **'+after+'**':null;
}
export function botContentProblem(text:unknown,allowedHosts:readonly string[]=[]):string|null {
  if(typeof text!=='string'||!botStrip(text))return 'markdown 内容为空';
  if(control.test(text))return 'markdown 含控制字符';
  if(botLength(text)>BOT_MAX_CHARS)return 'markdown 超过 4000 字';
  return botHasUnapprovedLink(text,allowedHosts)?'markdown 含未报备域名':null;
}
export function botHasUnapprovedLink(text:string,allowedHosts:readonly string[]=[]):boolean {
  if(allowedHosts.length){
    const hosts=new Set(allowedHosts.filter(Boolean).map(host=>botStrip(host).toLowerCase()));
    for(const match of text.matchAll(pyRegex('https?://([^\\s<>"\\[\\]{}]+)','gi'))){
      try{const host=new URL('https://'+match[1]!.replace(/\)+$/,'')).hostname.toLowerCase();if(!hosts.has(host))return true;}
      catch{return true;}
    }
  }
  return false;
}
/** Only fixed, system-owned labels receive emphasis; user prose stays plain. */
const factLabels=new Set(['时间','地点','报名截止','费用','费用约定','最低成团','退出期限','人数','当前阶段','正式报名','候补','版本','时区','预计地点','投票截止','候选日期','候选日期范围']);
export function botFact(line:string){
  const plain=botPlainText(line),split=plain.indexOf('：'),label=plain.slice(0,split);
  return split>0&&factLabels.has(label)?'**'+label+'**　'+plain.slice(split+1):plain;
}
/** A list item is requested by the content's role, never by unknown user prose. */
export const botListItem=(line:string)=>'- '+botPlainText(line);
const pollRules=new Set([
  '过期候选停止收票，其余候选可继续投票。',
  '先选择可以参加的日期，开始时间与时长由发起者定案时补充，请再核对后报名。',
  '每个时段可选：可以／勉强可以／不行，截止前可改票。',
  '投票不占名额，发起者定案后需另行报名。',
]);
const pollHint='完整候选日期与安排请打开投票页查看。';
/** Recognizes fixed poll instructions in existing frozen contexts as well as new cards. */
function pollDetails(details:readonly string[]){
  const rules=details.filter(line=>pollRules.has(line));
  if(!rules.length)return details.map(botFact);
  return [...details.filter(line=>!pollRules.has(line)&&line!==pollHint).map(botFact),
    BOT_BLANK,'**投票规则**',...rules.map(botListItem),
    ...(details.includes(pollHint)?[BOT_BLANK,botPlainText(pollHint)]:[])];
}
export function renderBotBroadcast(label:string,title:string,details:readonly string[],url:string,options:{linkLabel?:string;notice?:readonly string[];systemFacts?:readonly string[];footnote?:string;kind?:string}={}){
  const nonempty=details.filter(line=>botStrip(line));
  const facts=[...(options.systemFacts??[]).filter(line=>botStrip(line)),
    ...(options.kind==='time_poll_published'?pollDetails(nonempty):nonempty.map(botFact))];
  const lines=['## '+botPlainText(label),'活动名称：'+botPlainText(title)];
  if(facts.length)lines.push(BOT_BLANK,...facts);
  if(options.notice?.length)lines.push(BOT_BLANK,'## 逐人应付',...options.notice.filter(line=>botStrip(line)).map(botFact));
  lines.push(BOT_BLANK,'['+botPlainText(options.linkLabel??'查看活动')+']('+url+')');
  if(options.footnote)lines.push(BOT_BLANK,'> '+botPlainText(options.footnote));
  return lines.join('\n');
}
export function withBotRoster(text:string,lines:readonly string[]|null|undefined,markdown=false):string {
  if(!lines?.length)return text;
  const section=markdown?['**报名名单**',...lines.map(botFact)].join('\n'):lines.join('\n');
  const gap=markdown?'\n'+BOT_BLANK+'\n':'\n\n';const parts=text.split('\n');let link=-1;
  for(let i=parts.length-1;i>=0;i--){const line=parts[i]!;if(line.startsWith('https://')||line.startsWith('http://')||pyRegex('^\\[[^\\]]+\\]\\(https?://[^\\s]+\\)$','').test(line)){link=i;break;}}
  for(const content of [section,'报名名单较长，请到活动页查看完整名单。']){
    const decorated=link>=0?parts.slice(0,link).join('\n').replace(/(?:\n\u200b)+$/,'')+gap+content+gap+parts.slice(link).join('\n'):text+gap+content;
    if(botLength(decorated)<=BOT_MAX_CHARS)return decorated;
  }
  return text;
}
/** Public roster names also strip mentions and bare links in the plain fallback. */
export function botRosterName(raw:string){
  const text=botPlainText(raw.replace(/<@!?[^>]*>/g,''));
  const name=botStrip(text.replace(pyRegex('https?://\\S+','gi'),'').replace(/@(?:everyone|all)(?![\p{L}\p{N}_])/giu,'').replace(/[@＠]/g,''));
  return Array.from(name).slice(0,24).join('')||'未填写称呼';
}

/** Compact cards use ## headings, a single blank separator and explicit destinations. */
export const BOT_COMMAND_PRESENTATION:Record<string,readonly [string,string]>={
  报名:['报名入口','查看安排并报名'],我的:['我的报名与款项','查看我的'],结算:['活动结算','查看结算'],
  管理:['活动管理','管理活动'],名额:['报名名额','查看报名'],出席:['出席记录','核对出席'],
  同行:['同行报名','管理同行'],退出:['退出报名','申请退出'],发起:['发起活动','填写活动'],再约:['再次发起','复制安排'],
  待确认:['待确认参加','登记待确认'],确认安排:['确认安排','核对新版安排'],地点:['活动地点','查看地点与导航'],
  规则:['活动规则','查看费用与规则'],款项:['个人款项','查看我的款项'],账本:['活动账本','查看账本'],
  已付款:['付款申报','申报实际转账'],申报:['款项申报','核对并申报'],补报:['补报名入口','查看补报名'],
  认领:['报名认领','查看认领入口'],协办:['协办与交接','查看协办权限'],
};
export interface BotCardContext {title:string;when:string;countdown?:string}
function activityContext(context:BotCardContext){
  return ['活动名称：'+botPlainText(context.title),BOT_BLANK,botFact('时间：'+context.when),
    ...(context.countdown?['**'+botPlainText(context.countdown)+'**']:[])];
}
export function renderBotHelp(commands: readonly {name:string;desc:string}[], site:string, shortcuts:string, prefix='',homeURL=site+'/activities') {
  const lines=['## 使用帮助'];
  if(prefix)lines.push('> '+botPlainText(prefix));
  lines.push(BOT_BLANK,'在群里 @ 机器人后发送指令，简繁均可。');
  const queries:string[]=[],aliases:string[]=[];
  const shortcutLines=shortcuts.split('\n').filter(line=>botStrip(line));
  const quotationHint='也可引用消息后只 @机器人，查询原文中的英文缩写。';
  for(let i=0;i<shortcutLines.length;i++){
    let plain=botPlainText(shortcutLines[i]!);const entry=/^\/\S+\s+[^/\s]/.test(plain);
    if(plain.startsWith('/缩写 ')&&shortcutLines[i+1]===quotationHint){plain+=' '+botPlainText(quotationHint);i++;}
    (entry?queries:aliases).push(entry?botListItem(plain):plain);
  }
  if(queries.length)lines.push(BOT_BLANK,'**独立查询**',...queries.sort((a,b)=>Number(b.startsWith('- /排行 '))-Number(a.startsWith('- /排行 '))));
  lines.push(BOT_BLANK,'**活动指令**');
  for(const item of commands)lines.push('- **'+botPlainText(item.name)+'**　'+botPlainText(item.desc));
  if(aliases.length)lines.push(BOT_BLANK,'**快捷指令**',...aliases.map(line=>{
    const [label,...rest]=line.split('：');
    return ['查看','报名','出席','款项','发起与交接'].includes(label!)?'**'+label+'**　'+rest.join('：'):line.replace(/^快捷指令：/,'');
  }));
  lines.push(BOT_BLANK,'多场活动点对应链接，或发送 **/名额 2** 选择第 2 场。',BOT_BLANK,
    '> 机器人尚未绑定站内身份，不会替你报名、确认安排或登记付款；请登录网站核对提交。',BOT_BLANK,
    '[查看活动]('+homeURL+') · [隐私政策]('+site+'/privacy) · [问题反馈]('+site+'/contact)');
  return lines.join('\n');
}
export function renderBotCommand(command:string,head:string,body:readonly string[],url:string,context?:BotCardContext,items:readonly string[]=[]) {
  const [heading,link]=BOT_COMMAND_PRESENTATION[command]??[command,'查看活动'];
  const lines=['## '+botPlainText(heading)];
  if(context)lines.push(...activityContext(context));
  else if(head)lines.push(BOT_BLANK,botPlainText(head));
  if(body.length)lines.push(BOT_BLANK,...body.map(botFact));
  if(items.length)lines.push(BOT_BLANK,...items.map(botListItem));
  if(url)lines.push(BOT_BLANK,'['+link+']('+url+')');
  return lines.join('\n');
}
export function renderBotRules(context:BotCardContext,feePolicy:string,deadline:string,url:string,description=''){
  const rules=[...(feePolicy?['费用约定：'+feePolicy]:description?[]:['费用约定：未填写，请向发起者确认']),...(description?['注意事项：'+description]:[])];
  return renderBotCommand('规则','',[...rules,'退出期限：'+deadline],url,context,
    ['期限后正式报名须申请退出；退出不等于退款。','最终金额以核对发布的账单为准。']);
}
export function renderBotEvent(title:string,when:string,facts:readonly (readonly [string,string])[],url:string,countdown='') {
  return ['## 活动详情',...activityContext({title,when,countdown}),...facts.map(([label,value])=>'**'+botPlainText(label)+'**　'+botPlainText(value)),
    BOT_BLANK,'[查看活动]('+url+')'].join('\n');
}
export function renderBotTasks(title:string,when:string,tasks:readonly string[],url:string,countdown='') {
  return ['## 活动待办',...activityContext({title,when,countdown}),BOT_BLANK,
    '> 这是活动公开状态摘要，不是你的个人待办。',BOT_BLANK,...(tasks.length?tasks.map(botListItem):['暂无公开状态提醒']),BOT_BLANK,
    '认领、退出审批、款项申报及个人补退款，请登录网站按权限查看。',BOT_BLANK,'[查看待办]('+url+')'].join('\n');
}
export function renderBotSelection(items:readonly (readonly [string,string,string])[],command:string,site:string,more=false,homeURL=site+'/') {
  const cmd=botPlainText(command),lines=['## 选择活动','点击活动链接，或发送 **/'+cmd+' 序号**（例如 **/'+cmd+' 1**）。',BOT_BLANK];
  items.forEach(([title,when,url],index)=>{
    if(index)lines.push(BOT_BLANK);
    lines.push((index+1)+'. ['+botPlainText(title)+']('+url+')',botFact('时间：'+when));
  });
  lines.push(BOT_BLANK,'> 序号以最近一次 **/'+cmd+'** 清单为准；活动增减后请重新查询。也可输入 8 位活动短码。');
  if(more)lines.push(BOT_BLANK,'[查看更多活动]('+homeURL+')');return lines.join('\n');
}
export function renderBotNoEvents(site:string,homeURL=site+'/') {
  return ['## 暂无可查询的活动','目前没有进行中的公开活动，或该分类暂无已发布的公开活动。',BOT_BLANK,'[查看网站活动]('+homeURL+')'].join('\n');
}
export function renderBotSelectionError(message:string,command:string){
  const reason=botPlainText(message),cmd=botPlainText(command);
  const lines=['## 无法选择活动',reason];
  if(!reason.includes('请重新发送 /'+cmd+' 查看最新序号。'))lines.push(BOT_BLANK,'请发送 **/'+cmd+'** 重新查看清单，或输入 8 位活动短码。');
  return lines.join('\n');
}
const welcomeHelpHint=(message:string)=>['/帮助','/幫助','/help'].some(command=>message.toLowerCase().includes(command))
  ?'':'使用帮助：在群里 @ 机器人发送 /帮助（简繁均可）。';
export function renderBotWelcomeText(message:string,mention='',title=BOT_DEFAULT_WELCOME_TITLE) {
  const hint=welcomeHelpHint(message);
  return [title,...(mention?[mention]:[]),message,...(hint?['',hint]:[])].join('\n');
}
export function renderBotWelcome(message:string,site:string,mention='',options:{title?:string;keyboard?:boolean}={}) {
  const base=site.replace(/\/+$/,''),lines=['## '+botPlainText(options.title??BOT_DEFAULT_WELCOME_TITLE)];
  if(mention)lines.push(mention);
  const body:string[]=[];
  for(const line of botStrip(message).replace(/\r\n?/g,'\n').split('\n')){
    const plain=botPlainText(line);
    if(plain)body.push(plain);
    else if(body.length&&body.at(-1)!==BOT_BLANK)body.push(BOT_BLANK);
  }
  if(body.at(-1)===BOT_BLANK)body.pop();
  if(body.length)lines.push(BOT_BLANK,...body);
  if(!options.keyboard){
    const hint=welcomeHelpHint(message);
    lines.push(BOT_BLANK,'[查看活动并报名]('+base+'/activities)','[发起活动]('+base+'/activities/new)',
      '[填写成分后查看群友]('+base+'/welcome)',...(hint?[hint]:[]));
  }
  return lines.join('\n');
}
export function renderBotKeyboard(items:readonly (readonly [string,string,string?])[]){
  const buttons=items.slice(0,10).map(([label,data,jump],index)=>({
    id:String(index+1),render_data:{label:botPlainText(label),visited_label:botPlainText(label),style:index===0?1:0},
    action:{type:jump?0:1,permission:{type:2},data:jump||data,unsupport_tips:jump?'当前客户端不支持此按钮，请更新 QQ 后打开入口。':'请在群里 @ 机器人发送对应文字指令。'},
  }));
  const rows=[];for(let i=0;i<buttons.length;i+=2)rows.push({buttons:buttons.slice(i,i+2)});
  return {content:{rows}};
}
export type BotKeyboard=ReturnType<typeof renderBotKeyboard>;
/** Only standalone entrance rows are replaceable. Named selections and prose stay linked.
 * Call after validating the complete body and keyboard; never apply to admin templates.
 */
export function botReplaceButtonLinks(text:string,keyboard:unknown):string {
  const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
  if(!record(keyboard)||!record(keyboard.content)||!Array.isArray(keyboard.content.rows))return text;
  const urls=new Set<string>();
  for(const row of keyboard.content.rows){
    if(!record(row)||!Array.isArray(row.buttons))return text;
    for(const button of row.buttons){
      if(!record(button)||!record(button.action))return text;
      if(button.action.type===0&&typeof button.action.data==='string')urls.add(button.action.data);
    }
  }
  if(!urls.size)return text;
  let changed=false;
  const lines=text.split('\n').flatMap(line=>{
    const links=line.split(' · ');
    if(!links.every(link=>/^\[[^\]]+\]\(https?:\/\/[^\s]+\)$/.test(link)))return [line];
    const kept=links.filter(link=>!urls.has(link.slice(link.indexOf('](')+2,-1)));
    if(kept.length===links.length)return [line];
    changed=true;return kept.length?[kept.join(' · ')]:[];
  });
  if(!changed)return text;
  return lines.filter((line,index)=>line!==BOT_BLANK||lines[index-1]!==BOT_BLANK).join('\n').replace(/(?:\n\u200b)+$/,'');
}
export function renderBotLinkKeyboard(items:readonly (readonly [string,string])[]){
  return renderBotKeyboard(items.map(([label,url])=>[label,'',url]));
}
export function renderBotWelcomeKeyboard(site:string) {
  const base=site.replace(/\/+$/,'');
  return renderBotKeyboard([['查看活动','',base+'/activities'],['发起活动','',base+'/activities/new'],
    ['填写成分','',base+'/welcome'],['使用帮助','/帮助','']]);
}
