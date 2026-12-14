import { musicProfileVisibleSQL,assertDatabaseUsable,requirePublicMusicCatalogGroup,withGroupTransaction,type GroupContext,type DB } from '@qgroup/database';
import { BOT_BLANK, botPlainText, botStrip, renderBotLinkKeyboard, rankMusic } from '@qgroup/domain';
import {isOriginalSiteGroup} from '../../api/src/group-legacy-identity';
import {groupMusicProfileVisibleSQL} from '../../api/src/group-music-profile-data';
import {createHash} from 'node:crypto';
import type { PublicBotReply } from './replies';
import {originalMaintenanceGroup} from './maintenance-original';
import type {DispatchConfig} from './dispatch-types';

type Kind = 'main' | 'sub';
type RankedEntry = { id: string; name: string; kind: Kind; count: number };
const limit = 10;
const kinds: Record<string, Kind | 'all'> = {
  '': 'all', '全部': 'all', all: 'all',
  '领域': 'main', '領域': 'main', main: 'main',
  '细分': 'sub', '細分': 'sub', sub: 'sub',
};
const labels = { main: '领域', sub: '细分' };
export const BOT_RANKING_HELP = '/排行 查看全站成分前 10 名；可用 /排行 领域 或 /排行 细分。';

/** The public catalog's active-profile counts, without loading member data. */
export function readBotMusicRanking(db: DB) {
  assertDatabaseUsable(db);
  return readOriginalRankingFacts(db);
}
function readOriginalRankingFacts(db:DB) {
  const rows = db.prepare(`SELECT e.id,e.name,e.kind,COALESCE(c.n,0) AS count
    FROM music_entries e LEFT JOIN (
      SELECT s.entry_id,count(*) AS n FROM music_selections s
      JOIN music_profiles p ON p.id=s.profile_id
      WHERE ${musicProfileVisibleSQL('p')} GROUP BY s.entry_id
    ) c ON c.entry_id=e.id`).all() as RankedEntry[];
  // Reuse the website's Chinese name / ID tie ordering before bounding output.
  return boundedRanking(rows);
}
function boundedRanking(rows:RankedEntry[]){
  const ranked = rankMusic(rows);
  return {
    main: ranked.filter(entry => entry.kind === 'main').slice(0, limit),
    sub: ranked.filter(entry => entry.kind === 'sub').slice(0, limit),
  };
}

/** A sealed bot source can return only this group's public aggregate. No
 * membership names, contact fields or private profile records are loaded. */
export function readGroupBotMusicRanking(db:DB,context:GroupContext){
 return withGroupTransaction(db,context,()=>{
  if(context.authority!=='bot')throw Error('Ranking requires a sealed QQ group binding');
  const publicContext=requirePublicMusicCatalogGroup(db,context.groupId);
  return withGroupTransaction(db,publicContext,()=>boundedRanking(db.prepare(`SELECT e.id,e.name,e.kind,count(p.id) AS count
   FROM music_entries e LEFT JOIN music_selections s ON s.group_id=e.group_id AND s.entry_id=e.id
   LEFT JOIN music_profiles p ON p.group_id=s.group_id AND p.id=s.profile_id AND ${groupMusicProfileVisibleSQL()}
   WHERE e.group_id=? GROUP BY e.id`).all(context.groupId) as RankedEntry[]));
 });
}
export function groupBotMusicRankingDigest(db:DB,context:GroupContext){
 return createHash('sha256').update(JSON.stringify(readGroupBotMusicRanking(db,context))).digest('hex');
}
export function answerGroupBotMusicRanking(db:DB,context:GroupContext,argument:string,site:string){
 return withGroupTransaction(db,context,()=>{
  const ranked=readGroupBotMusicRanking(db,context),originalSite=isOriginalSiteGroup(db,context);
  return composeBotMusicRanking(ranked,argument,originalSite?site:site+'/g/'+context.groupId,originalSite?'全站成分排行':'本群成分排行');
 });
}

function name(raw: string) {
  const plain = botPlainText(raw.replace(/<@!?[^>]*>/g, '').replace(/https?:\/\/\S+/gi, ''))
    .replace(/[@＠]/g, '');
  const chars = Array.from(botStrip(plain));
  return chars.length > 48 ? chars.slice(0, 47).join('') + '…' : chars.join('') || '未命名词条';
}

export function answerBotMusicRanking(db: DB, argument: string, site: string): PublicBotReply {
  return composeBotMusicRanking(readBotMusicRanking(db),argument,site,'全站成分排行');
}
export function answerOriginalBotMusicRanking(db:DB,config:Pick<DispatchConfig,'appId'|'group'>,argument:string,site:string):PublicBotReply {
 if(!db.inTransaction||!originalMaintenanceGroup(db,config))throw Error('Original ranking transaction required');
 return composeBotMusicRanking(readOriginalRankingFacts(db),argument,site,'全站成分排行');
}
function composeBotMusicRanking(ranked:ReturnType<typeof boundedRanking>,argument:string,site:string,title:string):PublicBotReply {
  const key = botStrip(argument).toLowerCase();
  const selection = Object.hasOwn(kinds, key) ? kinds[key] : undefined;
  if (!selection) {
    const text = '排行分类请用：/排行、/排行 领域 或 /排行 细分（简繁均可）。';
    return { text, markdown: '## /排行\n' + BOT_BLANK + '\n' + text, keyboard: null };
  }
  const selected: Kind[] = selection === 'all' ? ['main', 'sub'] : [selection];
  const explanation = '按已保存成分的选择人数排序。';
  const text = [title, explanation], markdown = ['## ' + title, explanation];
  for (const kind of selected) {
    text.push('', labels[kind]);
    // Real blank lines close ordered lists; BOT_BLANK only adds visible QQ spacing.
    markdown.push('', BOT_BLANK, '**' + labels[kind] + '**', BOT_BLANK, '');
    const rows = ranked[kind].map((entry, index) => (index + 1) + '. ' + name(entry.name) + ' · ' + entry.count + ' 人');
    const lines = rows.length ? rows : ['暂无' + labels[kind] + '词条。'];
    text.push(...lines);
    markdown.push(...(rows.length ? ranked[kind].map((entry, index) => {
      const id = encodeURIComponent(entry.id).replaceAll('(', '%28').replaceAll(')', '%29');
      const url = site + '/music/entries/' + id + '?explorer=popular';
      return (index + 1) + '. ' + name(entry.name) + ' · [' + entry.count + ' 人](' + url + ')';
    }) : lines));
  }
  const url = site + '/music?explorer=popular' + (selection === 'all' ? '' : '#music-library-' + selection);
  text.push('', '查看完整排行：' + url);
  markdown.push('', BOT_BLANK, '[查看完整排行](' + url + ')');
  return { text: text.join('\n'), markdown: markdown.join('\n'), keyboard:renderBotLinkKeyboard([['查看完整排行',url]]) };
}
