import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { musicRetirementDigest, musicRetirementManifestSchema, openDatabase } from '@qgroup/database';
import { botContentProblem, rankMusic } from '@qgroup/domain';
import { musicCatalog } from '../../api/src/music-catalog';
import { parseBotCommand } from './commands';
import { answerPublicBotCommand, readPublicBotReply } from './replies';
import { BOT_RANKING_HELP, readBotMusicRanking } from './music-ranking';

const cleanup: (() => void)[] = [];
afterEach(() => { for (const close of cleanup.splice(0).reverse()) close(); });
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'bot-music-ranking-'));
  const path = join(root, 'state.sqlite3'), db = openDatabase(path);
  cleanup.push(() => { db.close(); rmSync(root, { recursive: true, force: true }); });
  const entry = (id: string, name: string, kind: 'main' | 'sub') => db.prepare('INSERT INTO music_entries VALUES(?,?,?)').run(id, name, kind);
  const profile = (id: string, erased: boolean = false) => db.prepare('INSERT INTO music_profiles(id,user_id,revision,updated_at,erased_at) VALUES(?,NULL,0,?,?)').run(id, 'before', erased ? 'before' : null);
  const select = (profileId: string, entryId: string, position: number, level: number = 1) => db.prepare('INSERT INTO music_selections VALUES(?,?,?,?)').run(profileId, entryId, level, position);
  const answer = (argument = '') => answerPublicBotCommand(db, '排行', argument, { baseURL: 'https://example.test///' });
  return { root, path, db, entry, profile, select, answer };
}

describe('public bot music rankings', () => {
  it('parses the ranking aliases after mentions and full-width slashes', () => {
    for (const alias of ['排行', '排行榜', 'rank', 'RANKING']) {
      expect(parseBotCommand('<@BOT> ／' + alias + ' 領域')).toEqual(['排行', '領域']);
    }
  });

  it('uses the same counts and tie ordering as the website, excluding erased and retired profiles', () => {
    const s = setup();
    s.entry('main-a', '動畫歌曲', 'main'); s.entry('main-b', 'J-POP', 'main');
    s.entry('sub-a', 'YOASOBI', 'sub'); s.entry('sub-b', 'Aimer', 'sub');
    const retired = 'm_' + 'a'.repeat(32);
    for (const id of ['active-1', 'active-2', retired]) s.profile(id);
    s.profile('erased', true);
    s.select('active-1', 'main-a', 0, 4); s.select('active-1', 'sub-a', 1, 1);
    s.select('active-2', 'main-a', 0, 1); s.select('active-2', 'main-b', 1, 3); s.select('active-2', 'sub-b', 2, 4);
    for (const id of [retired, 'erased']) s.select(id, 'sub-a', 0);
    const stamp = '2026-12-01T00:00:00.000Z', sha = 'a'.repeat(64);
    const manifest = musicRetirementManifestSchema.parse({ version: 1, kind: 'forward_reset_member_retirement', sourcePins: { source: sha }, retiredAt: stamp,
      profiles: [{ version: 1, kind: 'legacy_reset_removed', profileId: retired, legacyKey: '123456', retiredAt: stamp, originalProfileSha256: sha,
        occurrences: [{ sequence: 1, memberSha256: sha, authorityRecordSha256: sha, completionSha256: sha }] }] });
    const runSha256 = musicRetirementDigest(manifest);
    s.db.prepare("INSERT INTO music_documents(kind,position,payload_json) VALUES('profile_retirement',0,?)").run(JSON.stringify({ ...manifest.profiles[0], runSha256 }));
    s.db.prepare('INSERT INTO migration_runs(source_digest,manifest_json,report_json,created_at) VALUES(?,?,?,?)').run(runSha256, JSON.stringify(manifest), '{}', stamp);
    s.db.prepare("INSERT INTO music_profile_fields VALUES('active-1','PRIVATE_NAME','PRIVATE_NOTE',0,'female',0,0,'before')").run();
    const actual = readBotMusicRanking(s.db), catalog = rankMusic(musicCatalog(s.db).entries);
    for (const kind of ['main', 'sub'] as const) expect(actual[kind]).toEqual(catalog.filter(entry => entry.kind === kind).slice(0, 10).map(({ id, name, kind, count }) => ({ id, name, kind, count })));
    expect(actual.main.map(entry => [entry.id, entry.count])).toEqual([['main-a', 2], ['main-b', 1]]);
    expect(actual.sub.map(entry => [entry.id, entry.count])).toEqual([['sub-b', 1], ['sub-a', 1]]);
    const reply = s.answer();
    expect(reply.text).toContain('全站成分排行'); expect(reply.text).not.toMatch(/PRIVATE_|female/);
    expect(reply.text).toContain('1. 動畫歌曲 · 2 人'); expect(reply.text).toContain('https://example.test/music?explorer=popular');
    expect(reply.markdown).toContain('[查看完整排行]');
    expect(s.db.prepare('SELECT count(*) AS n FROM events').get()).toEqual({ n: 0 });
  });

  it('bounds both lists to ten and accepts simplified/traditional category filters', () => {
    const s = setup();
    for (const kind of ['main', 'sub'] as const) for (let i = 0; i < 13; i++) s.entry(kind + i, kind + String(i).padStart(2, '0'), kind);
    expect(s.answer().text.match(/^\d+\. /gm)).toHaveLength(20);
    for (const category of ['领域', '領域', 'main']) {
      const reply = s.answer(category); expect(reply.text.match(/^\d+\. /gm)).toHaveLength(10);
      expect(reply.text).not.toContain('sub00'); expect(reply.text).toContain('#music-library-main');
      expect(reply).toEqual(s.answer('领域'));
    }
    for (const category of ['细分', '細分', 'sub']) {
      const reply = s.answer(category); expect(reply.text.match(/^\d+\. /gm)).toHaveLength(10);
      expect(reply.text).not.toContain('main00'); expect(reply.text).toContain('#music-library-sub');
      expect(reply).toEqual(s.answer('细分'));
    }
    expect(s.answer('全部')).toEqual(s.answer()); expect(s.answer('ALL')).toEqual(s.answer());
  });

  it('uses plain count link labels for QQ clients, retaining equal names, zero counts and encoded IDs', () => {
    const s = setup(), ids = ['term /()?#詞條', 'another-term'];
    s.entry(ids[0]!, '相同名稱', 'main'); s.entry(ids[1]!, '相同名稱', 'sub');
    s.profile('one'); s.select('one', ids[0]!, 0);
    const reply = s.answer();
    const links = [...reply.markdown!.matchAll(/\[(\d+) 人\]\(([^)]+)\)/g)];
    expect(links).toHaveLength(2);
    expect(reply.markdown).not.toMatch(/\[\*\*|\*\*\[/);
    for (const [index, match] of links.entries()) {
      const url = new URL(match[2]!);
      expect(url.origin).toBe('https://example.test');
      expect(decodeURIComponent(url.pathname.slice('/music/entries/'.length))).toBe(ids[index]);
      expect(url.searchParams.get('explorer')).toBe('popular'); expect(url.hash).toBe('');
      expect(Number(match[1])).toBe(index === 0 ? 1 : 0);
    }
    expect(reply.text).toContain('1. 相同名稱 · 1 人'); expect(reply.text).toContain('1. 相同名稱 · 0 人');
    expect(reply.keyboard!.content.rows.flatMap(row => row.buttons)).toHaveLength(1);
    expect(botContentProblem(reply.markdown, ['example.test'])).toBeNull();
  });

  it('reports empty categories, preserves zero counts, and explains invalid arguments without selecting an activity', () => {
    const s = setup();
    expect(s.answer().text).toContain('暂无领域词条。'); expect(s.answer().text).toContain('暂无细分词条。');
    s.entry('zero', '未有人選取', 'sub'); expect(s.answer('細分').text).toContain('未有人選取 · 0 人');
    for (const argument of ['2', 'aaaaaaaa', '__proto__', '歌手', '<@PRIVATE> https://evil.test']) {
      const reply = s.answer(argument); expect(reply.text).toContain('排行分类请用');
      expect(reply.text).not.toMatch(/请选择活动|PRIVATE|evil\.test/);
    }
  });

  it('sanitizes untrusted term names and keeps both message formats within the send limit', () => {
    const s = setup();
    for (let i = 0; i < 12; i++) for (const kind of ['main', 'sub'] as const) {
      s.entry(kind + String(i).padStart(32, '0'), '<@123> **词条** @everyone https://evil.test\n<qqbot-at-everyone /> ' + '😀'.repeat(3000), kind);
    }
    const reply = s.answer();
    expect(reply.text).not.toMatch(/@|evil\.test|qqbot-at|\*\*/); expect(reply.text).toContain('…');
    expect(Array.from(reply.text).length).toBeLessThan(2000);
    expect(botContentProblem(reply.markdown, ['example.test'])).toBeNull();
  });

  it('advertises ranking in plain and Markdown help while retaining existing instructions', () => {
    const s = setup();
    for (const command of ['帮助', null] as const) {
      const reply = answerPublicBotCommand(s.db, command);
      expect(reply.text).toContain(BOT_RANKING_HELP); expect(reply.markdown).toContain(BOT_RANKING_HELP);
      expect(reply.text).toContain('/名额'); expect(reply.text).toContain('/缩写');
    }
  });

  it('reads an existing database without changing files or queued work and refuses recovery candidates', () => {
    const s = setup(); s.entry('one', '音樂', 'main');
    s.db.pragma('wal_checkpoint(TRUNCATE)'); const before = readFileSync(s.path), files = readdirSync(s.root);
    for (const argument of ['', '领域', '細分', 'invalid']) readPublicBotReply(s.path, '排行', argument);
    s.db.pragma('wal_checkpoint(TRUNCATE)'); expect(readFileSync(s.path)).toEqual(before); expect(readdirSync(s.root)).toEqual(files);
    expect(s.db.prepare('SELECT count(*) AS n FROM bot_outbox').get()).toEqual({ n: 0 });
    expect(() => readPublicBotReply(join(s.root, 'missing.sqlite3'), '排行')).toThrow();
    s.db.exec('UPDATE rebuild_storage SET recovery_required=1');
    expect(() => s.answer()).toThrow('Recovery candidate');
  });
});
