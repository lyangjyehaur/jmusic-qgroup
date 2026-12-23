import {DiscoveryQuery} from '@qgroup/contracts';
import type {GroupAdmission} from './group-admission';
import { z } from 'zod';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { withGroupTransaction, requireGroupMember, requirePublicAnimeCatalogGroup, type DB, type GroupContext } from '@qgroup/database';
import { AnimeCreate, AnimeEdit, AnimeResult, AnimeSearch, AnimeSearchQuery, AnimeThemePreview, AnimeThemeQuery, AnimeThemeSearch, EmptyHttpQuery, SaveMyAnime } from '@qgroup/contracts';
import { GroupPath, GroupAnimePath, GroupRequestIdPath } from '@qgroup/contracts/http-paths';
import { DomainError } from '@qgroup/domain';
import type { Security } from './security';
import { hash } from './security';
import { withApiError } from './error-display';
import { activityViewer } from './activity-roster';
import { groupMemberRead, groupMemberWrite, groupMutation, groupMutationSignature, requireGroupReady } from './group-security';
import { assertRevision, checkThemeSource, themeSelectionKey, type ThemeData } from './anime-model';
import { createAnimeProvider, type AnimeProvider } from './anime-provider';
import { groupAnimeCatalog, groupAnimeDetail, groupAnimeMatches, requireGroupAnimeEditor, myGroupAnime } from './group-anime-data';
import { isOriginalGroupRequest } from './group-original-request';
import { createOriginalAnime, editOriginalAnime, saveOriginalAnime, searchOriginalAnime, searchOriginalAnimeThemes, previewOriginalAnimeThemes } from './group-original-anime';
import { authorizeGroupAnimeOperation, createGroupAnime, editGroupAnime, saveMyGroupAnime, readGroupAnimeResult, recordGroupAnimeResult, type AnimeOperation } from './group-anime-write';

function catalogContext(db: DB, security: Security, request: FastifyRequest, groupId: string) {
  requireGroupReady(db);
  // The original anime catalog checks the cookie before the account scope:
  // a member cookie requires its scope, while an absent/visitor cookie is public.
  const original = isOriginalGroupRequest(db, request, groupId);
  const userId = original ? security.read(request)?.kind === 'member' ? security.scopedMember(request).id : null : activityViewer(security, request);
  if (userId) try { return requireGroupMember(db, groupId, userId); }
  catch (error) { if (!(error instanceof DomainError) || error.code !== 'GROUP_NOT_FOUND') throw error; }
  return requirePublicAnimeCatalogGroup(db, groupId);
}
const requestConflict = () => withApiError(new DomainError('REQUEST_CONFLICT', '原操作結果無法辨識，請保留操作編號', 409));
function priorResult(db: DB, context: GroupContext, request: FastifyRequest, operation: AnimeOperation, input: unknown, entryId?: string) {
  return withGroupTransaction(db, context, () => {
    authorizeGroupAnimeOperation(db, context, operation, entryId);
    const key = z.string().uuid().parse(request.headers['idempotency-key']);
    const saved = db.prepare('SELECT signature FROM group_request_results WHERE group_id=? AND user_id=? AND request_key=?').get(context.groupId, context.actorId, key) as { signature: string } | undefined;
    if (!saved) return undefined;
    if (saved.signature !== groupMutationSignature(context.groupId, 'anime-' + operation + (entryId ? ':' + entryId : ''), input)) throw requestConflict();
    const result = readGroupAnimeResult(db, context, key);
    if (!result) throw requestConflict();
    return result;
  });
}
function complete(db: DB, security: Security, request: FastifyRequest, reply: FastifyReply, groupId: string, operation: AnimeOperation,
  input: { command: string }, time: Date, work: (context: GroupContext) => z.infer<typeof AnimeResult>, entryId?: string) {
  return db.transaction(() => {
    let created = false;
    const key = z.string().uuid().parse(request.headers['idempotency-key']);
    const result = groupMutation(db, security, request, reply, groupId, 'anime-' + operation + (entryId ? ':' + entryId : ''), input,
      context => { const result = work(context); created = true; return result; }, time,
      context => authorizeGroupAnimeOperation(db, context, operation, entryId),
      (context, result) => { const saved = readGroupAnimeResult(db, context, key); if (!saved || JSON.stringify(saved) !== JSON.stringify(AnimeResult.parse(result))) throw requestConflict(); });
    if (created) recordGroupAnimeResult(db, groupMemberRead(db, security, request, groupId).context, key, operation, input.command, result);
    return result;
  }).immediate();
}
export function registerGroupAnime(app: FastifyInstance, db: DB, security: Security, now: () => Date, provider: AnimeProvider = createAnimeProvider(), admission?:GroupAdmission) {
  app.get('/api/v2/groups/:groupId/anime', { exposeHeadRoute: false }, async (request, reply) => {
    const { groupId } = GroupPath.parse(request.params); const {excludeRemoved,...extra}=DiscoveryQuery.parse(request.query); if (!isOriginalGroupRequest(db, request, groupId)) EmptyHttpQuery.parse(extra); reply.header('Cache-Control', 'no-store');
    return groupAnimeCatalog(db, catalogContext(db, security, request, groupId),{admission,excludeRemoved:excludeRemoved==='1'});
  });
  app.get('/api/v2/groups/:groupId/anime/:id', { exposeHeadRoute: false }, async (request, reply) => {
    const { groupId, id } = GroupAnimePath.parse(request.params); if (!isOriginalGroupRequest(db, request, groupId)) EmptyHttpQuery.parse(request.query); reply.header('Cache-Control', 'no-store');
    return groupAnimeDetail(db, catalogContext(db, security, request, groupId), id);
  });
  app.get('/api/v2/groups/:groupId/me/anime', { exposeHeadRoute: false }, async (request, reply) => {
    const { groupId } = GroupPath.parse(request.params); if (!isOriginalGroupRequest(db, request, groupId)) EmptyHttpQuery.parse(request.query); reply.header('Cache-Control', 'no-store');
    return myGroupAnime(db, groupMemberRead(db, security, request, groupId).context);
  });
  app.get('/api/v2/groups/:groupId/anime/matches', { exposeHeadRoute: false }, async (request, reply) => {
    const { groupId } = GroupPath.parse(request.params); const {excludeRemoved,...extra}=DiscoveryQuery.parse(request.query); if (!isOriginalGroupRequest(db, request, groupId)) EmptyHttpQuery.parse(extra); reply.header('Cache-Control', 'no-store');
    return groupAnimeMatches(db, groupMemberRead(db, security, request, groupId).context,{admission,excludeRemoved:excludeRemoved==='1'});
  });
  app.get('/api/v2/groups/:groupId/anime/search', { exposeHeadRoute: false, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { groupId } = GroupPath.parse(request.params);
    const original = isOriginalGroupRequest(db, request, groupId);
    if (original) groupMemberRead(db, security, request, groupId);
    const input = AnimeSearchQuery.parse(request.query);
    if (original) return searchOriginalAnime(db, security, request, groupId, input, provider);
    const initial = groupMemberRead(db, security, request, groupId);
    reply.header('Cache-Control', 'no-store');
    const check = () => withGroupTransaction(db, initial.context, () => { if (groupMemberRead(db, security, request, groupId).user.id !== initial.user.id) throw requestConflict(); });
    check();
    try { const entries = await provider.search(input.term); check(); return AnimeSearch.parse({ available: true, entries, message: '' }); }
    catch { check(); return AnimeSearch.parse({ available: false, entries: [], message: '番劇搜尋暫時無法使用，可以手動新增，稍後再搜尋。' }); }
  });
  app.get('/api/v2/groups/:groupId/anime/:id/theme-search', { exposeHeadRoute: false, config: { rateLimit: { max: 8, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { groupId, id } = GroupAnimePath.parse(request.params), input = AnimeSearchQuery.parse(request.query);
    if (isOriginalGroupRequest(db, request, groupId)) return searchOriginalAnimeThemes(db, security, request, groupId, id, input, provider);
    const initial = groupMemberRead(db, security, request, groupId);
    reply.header('Cache-Control', 'no-store');
    const revision = hash(JSON.stringify(requireGroupAnimeEditor(db, initial.context, id)));
    const check = () => withGroupTransaction(db, initial.context, () => {
      if (groupMemberRead(db, security, request, groupId).user.id !== initial.user.id) throw requestConflict();
      if (hash(JSON.stringify(requireGroupAnimeEditor(db, initial.context, id))) !== revision) throw withApiError(new DomainError('ANIME_CHANGED', '資料已在其他頁面更新，請重新讀取後再修改。', 409));
    });
    check();
    try { const candidates = await provider.themeSearch(input.term); check(); return AnimeThemeSearch.parse({ available: true, candidates, message: '' }); }
    catch { check(); return AnimeThemeSearch.parse({ available: false, candidates: [], message: '主題曲搜尋暫時無法使用，可以手動補充歌曲。' }); }
  });
  app.get('/api/v2/groups/:groupId/anime/:id/theme-preview', { exposeHeadRoute: false, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { groupId, id } = GroupAnimePath.parse(request.params), input = AnimeThemeQuery.parse(request.query);
    if (isOriginalGroupRequest(db, request, groupId)) return previewOriginalAnimeThemes(db, security, request, groupId, id, input, provider);
    const initial = groupMemberRead(db, security, request, groupId);
    reply.header('Cache-Control', 'no-store');
    const value = requireGroupAnimeEditor(db, initial.context, id), revision = hash(JSON.stringify(value)); checkThemeSource(value, input.sourceId);
    const check = () => withGroupTransaction(db, initial.context, () => {
      if (groupMemberRead(db, security, request, groupId).user.id !== initial.user.id) throw requestConflict();
      const current = requireGroupAnimeEditor(db, initial.context, id); checkThemeSource(current, input.sourceId);
      if (hash(JSON.stringify(current)) !== revision) throw withApiError(new DomainError('ANIME_CHANGED', '資料已在其他頁面更新，請重新讀取後再修改。', 409));
    });
    check();
    try { const result = await provider.themes(input.sourceId); check(); if (result.candidate.sourceId !== input.sourceId) throw Error('Mismatched theme source');
      return AnimeThemePreview.parse({ available: true, ...result, songs: [...new Map(result.songs.map((song, index) => { const selectionKey = themeSelectionKey(result, index); return [selectionKey, { ...song, selectionKey }] as const; })).values()], message: '' }); }
    catch { check(); return AnimeThemePreview.parse({ available: false, candidate: null, songs: [], message: '無法取得這部作品的歌曲資料，可以重試或手動補充。' }); }
  });
  app.post('/api/v2/groups/:groupId/anime', async (request, reply) => {
    const { groupId } = GroupPath.parse(request.params), input = AnimeCreate.parse(request.body);
    if (isOriginalGroupRequest(db, request, groupId)) return createOriginalAnime(db, security, request, groupId, input, now, provider);
    const initial = groupMemberWrite(db, security, request, groupId), time = now();
    reply.header('Cache-Control', 'no-store');
    const check = () => withGroupTransaction(db, initial.context, () => { if (groupMemberWrite(db, security, request, groupId).user.id !== initial.user.id) throw requestConflict(); });
    const previous = priorResult(db, initial.context, request, 'create', input);
    if (previous) return complete(db, security, request, reply, groupId, 'create', input, time, () => { throw requestConflict(); });
    let imported: Awaited<ReturnType<AnimeProvider['subject']>> | undefined;
    if (input.command === 'import') {
      try { check(); imported = await provider.subject(input.sourceId); check(); if (imported.entry.sourceId !== input.sourceId) throw Error('Mismatched subject'); }
      catch { check(); throw withApiError(new DomainError('ANIME_SOURCE_UNAVAILABLE', '無法取得番劇資料，尚未新增；請重試或改用手動新增。', 503)); }
    }
    return withGroupTransaction(db, initial.context, () => { check(); return complete(db, security, request, reply, groupId, 'create', input, time, context => createGroupAnime(db, context, input, time, imported)); }, true);
  });
  app.post('/api/v2/groups/:groupId/anime/:id', async (request, reply) => {
    const { groupId, id } = GroupAnimePath.parse(request.params), input = AnimeEdit.parse(request.body);
    if (isOriginalGroupRequest(db, request, groupId)) return editOriginalAnime(db, security, request, groupId, id, input, provider);
    const initial = groupMemberWrite(db, security, request, groupId), time = now();
    reply.header('Cache-Control', 'no-store');
    const previous = priorResult(db, initial.context, request, 'edit', input, id);
    if (previous) return complete(db, security, request, reply, groupId, 'edit', input, time, () => { throw requestConflict(); }, id);
    const value = requireGroupAnimeEditor(db, initial.context, id); assertRevision(value.revision, input.revision);
    const revision = hash(JSON.stringify(value));
    const check = () => withGroupTransaction(db, initial.context, () => {
      if (groupMemberWrite(db, security, request, groupId).user.id !== initial.user.id) throw requestConflict();
      if (hash(JSON.stringify(requireGroupAnimeEditor(db, initial.context, id))) !== revision) throw withApiError(new DomainError('ANIME_CHANGED', '資料已在其他頁面更新，請重新讀取後再修改。', 409));
    });
    let source: Awaited<ReturnType<AnimeProvider['subject']>> | undefined, themes: ThemeData | undefined;
    if (input.command === 'source') {
      if (value.source_id !== null && value.source_id !== input.sourceId) checkThemeSource(value, 'bgm_' + input.sourceId);
      try { check(); source = await provider.subject(input.sourceId); check(); if (source.entry.sourceId !== input.sourceId) throw Error('Mismatched subject'); }
      catch { check(); throw withApiError(new DomainError('ANIME_SOURCE_UNAVAILABLE', '無法取得番劇資料，尚未新增；請重試或改用手動新增。', 503)); }
    }
    if (input.command === 'themes') {
      checkThemeSource(value, input.sourceId);
      if (!input.selectedKeys.length) throw withApiError(new DomainError('ANIME_SELECTION_REQUIRED', '請先檢索並勾選要加入的歌曲。', 400));
      try { check(); themes = await provider.themes(input.sourceId); check(); if (themes.candidate.sourceId !== input.sourceId) throw Error('Mismatched theme source'); }
      catch { check(); throw withApiError(new DomainError('ANIME_SOURCE_UNAVAILABLE', '無法取得歌曲資料，尚未匯入；請重試或手動補充。', 503)); }
    }
    return withGroupTransaction(db, initial.context, () => { check(); return complete(db, security, request, reply, groupId, 'edit', input, time, context => editGroupAnime(db, context, id, input, source, themes), id); }, true);
  });
  app.post('/api/v2/groups/:groupId/me/anime', async (request, reply) => {
    const { groupId } = GroupPath.parse(request.params), input = SaveMyAnime.parse(request.body); reply.header('Cache-Control', 'no-store');
    if (isOriginalGroupRequest(db, request, groupId)) return saveOriginalAnime(db, security, request, groupId, input);
    return complete(db, security, request, reply, groupId, 'personal', input, now(), context => saveMyGroupAnime(db, context, input));
  });
  app.get('/api/v2/groups/:groupId/anime/operation-results/:requestId', { exposeHeadRoute: false }, async (request, reply) => {
    const { groupId, requestId } = GroupRequestIdPath.parse(request.params); EmptyHttpQuery.parse(request.query); reply.header('Cache-Control', 'no-store');
    const result = readGroupAnimeResult(db, groupMemberRead(db, security, request, groupId).context, requestId);
    return result ? { state: 'completed' as const, result } : { state: 'not_found' as const };
  });
}
