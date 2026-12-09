import {registerGroupOnboarding} from './group-onboarding';
import {registerGroupInbox} from './group-inbox';
import {registerGroupActivityHistory} from './group-activity-history';
import {registerGroupSearch} from './group-search';
import {registerGroupMusicCatalog} from './group-music-catalog';
import {registerGroupMusicShouts} from './group-music-shouts';
import {registerGroupAdminMusicCatalog} from './group-admin-music-catalog';
import {registerGroupAdminMusic} from './group-admin-music';
import {createGroupMusicClaims,registerGroupMusicClaims} from './group-music-claim';
import {registerGroupAppearance} from './group-appearance';
import {registerGroupMusicErasure} from './group-music-erasure-routes';
import {registerGroupBackups} from './group-backups';
import {registerGroupAdminBot} from './group-admin-bot';
import {registerGroupBotDeliveries} from './group-bot-deliveries';
import {registerGroupActivityAccess} from './group-activity-access';
import {registerGroupMusicCircles} from './group-music-circles';
import {registerGroupMusicTrend} from './group-music-trend';
import { registerOnboarding } from './onboarding';
import { registerGroups } from './groups';
import { registerGroupBusiness } from './group-business';
import { registerGroupActivityDrafts } from './group-activity-drafts';
import { registerGroupActivityRegistration } from './group-activity-registration-routes';
import { registerGroupActivityState } from './group-activity-state';
import { registerGroupActivityRoster } from './group-activity-roster';
import { registerGroupActivityAttendance } from './group-activity-attendance-routes';
import { registerGroupActivityRooms } from './group-activity-rooms';
import { registerGroupActivityDelegation } from './group-activity-delegation';
import { registerGroupActivityInvitations } from './group-activity-invitations';
import { registerGroupActivityClaims } from './group-activity-claims';
import { registerGroupFinance } from './group-finance';
import {registerGroupSettlements} from './group-settlements';
import {registerGroupPaymentAssets} from './group-payment-assets-routes';
import { registerAnimePosters } from './anime-poster';
import { registerAnime } from './anime';
import { registerGroupAnime } from './group-anime';
import type { AnimeProvider } from './anime-provider';
import { registerActivityPlaylist } from './activity-playlist';
import { registerGroupPlaylists } from './group-playlists';
import { registerGroupParticipation } from './group-participation';
import {registerGroupMusicFields} from './group-music-fields';
import {registerGroupMusicMatches} from './group-music-matches';
import { playlistDiagnosticId } from './playlist-parser';
import { MyActivitiesQuery } from '@qgroup/contracts';
import { registerLegacyPersonal } from './legacy-personal';
import { registerLegacyParticipants } from './legacy-participants';
import { registerLegacyInvitations } from './legacy-invitations';
import { registerLegacyRegistration } from './legacy-registration';
import { registerLegacyActivityPatch } from './legacy-activity-patch';
import { registerLegacyActivityCreation } from './legacy-activity-create';
import { registerLegacyPollCreation } from './legacy-time-poll-create';
import { ActivityPath } from '@qgroup/contracts/http-paths';
import { withApiError } from './error-display';
import { registerHttpResponseValidation } from './http-responses';
import { runtimeInfo } from '@qgroup/runtime';
import { clientAddress } from './client-address';
import { registerActivityAccess } from './activity-access';
import { registerAdminBot } from './admin-bot';
import { registerAdminOperations } from './admin-operations';
import { registerBotDeliveries } from './bot-deliveries';
import { registerMusicRooms } from './music-rooms';
import { createMusicComputeBudget, createGroupMusicComputeBudget } from './music-compute-budget';
import { registerGroupMusicRooms } from './group-music-rooms';
import { registerAppearance } from './appearance';
import { registerLegacyLocal } from './legacy-local';
import { registerLegacyFinance } from './legacy-finance';
import { registerLegacyTimePoll } from './legacy-time-poll';
import { registerLegacyRooms } from './legacy-rooms';
import { registerLegacyDetailedSettlement } from './legacy-detailed-settlement';
import { registerCreateIntents } from './create-intents';
import { registerAdminBackups } from './admin-backups';
import { createPairedBackups } from './paired-backups';
import { createLegacyMusicHistory, type LegacyHistoryConfig } from './legacy-music-history';
import { erasureJournal as defaultErasureJournal } from './erasure-journal';
import { registerAdminMusicErasure } from './admin-music-erasure';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import { ActivitiesQuery, ANALYTICS_HOST, ANALYTICS_ORIGIN, displayLanguage } from '@qgroup/contracts';
import { readFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import rateLimit from '@fastify/rate-limit';
import staticFiles from '@fastify/static';
import { staticCacheControl } from './static-cache';
import { z } from 'zod';
import { assertDatabaseUsable, REBUILD_SCHEMA_VERSION, type DB } from '@qgroup/database';
import { SaveProfile } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { apiFailure } from './error-response';
import { catalog, getActivity, getProfile, listActivities, listMyActivities, saveProfile } from './repositories';

import { createSecurity, hash } from './security';
import { registerAuth } from './auth';
import { registerAccountDevices } from './account-devices';
import { registerRegistrationSettings } from './registration-settings';
import { registerMusicAccess } from './music-access';
import { activityCapabilities } from './activity-capabilities';
import { registerAccountProfile } from './account-profile';
import { registerPersonalSongs } from './personal-songs';
import { createPlaylistParser, type PlaylistParser } from './playlist-parser';
import { createPrivacy, registerPrivacy } from './privacy';
import { registerPrivacyConsent } from './privacy-consent';
import type { ErasureJournal } from './erasure-journal';
import { createAdminSecurity } from './admin-security';
import { registerAdminUsers } from './admin-users';
import { registerAdminPrivacy } from './admin-privacy';
import { registerAdminMusic } from './admin-music';
import { registerAdminMusicPins } from './admin-music-pins';
import { registerMusicMatches } from './music-matches';
import { registerMusicShouts } from './music-shouts';
import { registerMusicCircles } from './music-circles';
import { registerMusicTrend, startMusicTrendSampler } from './music-trend';
import { registerMusicContact } from './music-contact';
import { registerMusicFields } from './music-fields';
import { activityViewer, registerActivityRoster } from './activity-roster';
import { registerActivityDrafts } from './activity-drafts';
import { registerActivityManagement } from './activity-management';
import { registerActivityLifecycle } from './activity-lifecycle';
import { registerActivityRegistration } from './activity-registration';
import { registerActivityInvitations } from './activity-invitations';
import { registerActivityClaims } from './activity-claims';
import { registerFinance } from './finance';
import { registerActivityRooms } from './activity-room-overview';
import { registerMusicCatalog } from './music-catalog';
import { registerSearch } from './search';
import { registerAdminMusicCatalog } from './admin-music-catalog';
import { registerTimePolls } from './time-polls';
import { registerSettlements } from './settlements';
import { registerPaymentAssets } from './payment-codes';
import {paymentCodeSourceForSchema} from './group-payment-library';
import {registerGroupTimePolls} from './group-time-polls';
import { registerInbox } from './inbox';
import { registerActivityHistory } from './activity-history';
import { registerActivityAttendance } from './activity-attendance';
import { registerParticipation } from './participation';
import { registerActivityDelegation } from './activity-delegation';
import type { ActivityBotDefaults } from './activity-bot';
import { createMusicClaims, registerMusicClaims } from './music-claim';
import type { QQProvider } from './qq-provider';
import { redactRequestURL } from './request-log';
import { registerPublicAPI } from './public-api';
import { registerGroupPublicAPI } from './group-public-api';
import { ScopedGroupNameWebhook, type ScopedGroupNameWebhookConfig } from './scoped-group-name-webhook';
import {registerFrontendRelease} from './frontend-release';
import {registerGroupLegacyRecovery} from './group-legacy-recovery';
import { finalizeDueActivityFormations } from './activity-formation';
import { GroupNameWebhook, type GroupNameWebhookConfig } from './group-name-webhook';
export { hash, accountScope } from './security';
export interface AppOptions { playlistParser?: PlaylistParser; groupNameWebhook?: GroupNameWebhookConfig; groupNameWebhooks?: ScopedGroupNameWebhookConfig[]; animePosterTransform?:(filename:string)=>Promise<Buffer>; animePosterFetcher?: typeof fetch; animeProvider?: AnimeProvider; db: DB; origin: string; now?: () => Date; csrfSecret?: string; staticRoot?: string; frontendRoot?: string; logger?: boolean; qq?: QQProvider; qqProfileClientId?: string; botEnabledDefault?: boolean; activityBot?: ActivityBotDefaults; erasureJournal?: ErasureJournal; adminCredentialHash?: () => string; publicAPIKeys?: () => string; musicTrendSampling?: boolean; activityFormationScheduling?: boolean; pairedBackupScheduling?: boolean; legacyHistory?: import('zod').infer<typeof LegacyHistoryConfig>; runtimeInfo?:ReturnType<typeof runtimeInfo> }
export function createApp(options: AppOptions) {
  const { db } = options;
  assertDatabaseUsable(db);
  const now = options.now ?? (() => new Date());
  const origin = new URL(options.origin).origin;
  const security = createSecurity(db, origin, now, options.csrfSecret);
  const journal = options.erasureJournal ?? defaultErasureJournal(db);
  const privacy = createPrivacy(db, journal);
  const backups = createPairedBackups(db, journal, now);
  const history = options.legacyHistory && createLegacyMusicHistory(db, options.legacyHistory);
  const backedUp = new WeakSet<object>();
  const admin = createAdminSecurity(db, security, origin, now, options.adminCredentialHash, request => {
    if (!backups || backedUp.has(request)) return;
    try { backups.capture(); backups.prune(); backedUp.add(request); }
    catch { throw withApiError(new DomainError('BACKUP_REQUIRED', '操作尚未執行：無法完成配對備份，請維運人員檢查儲存空間、圖片與刪除紀錄', 503)); }
  });
  const musicClaims = createMusicClaims(db, now);
  const playlistParser = options.playlistParser ?? createPlaylistParser();
  const app = Fastify({ logger: options.logger ? { serializers: { req(request) { return { method: request.method, url: redactRequestURL(request.url), remoteAddress: clientAddress(request) }; } }, redact: ['req.headers.cookie', 'req.headers.authorization'] } : false, bodyLimit: 32768, trustProxy: false, routerOptions: {maxParamLength:256} });
  app.register(cookie);
  const groupNameWebhook = options.groupNameWebhook && new GroupNameWebhook(db, options.groupNameWebhook,
    event => app.log.info({ event: 'group_name_webhook', outcome: event }, 'Group name refresh notification'));
  const scopedNameWebhooks=(options.groupNameWebhooks??[]).map(config=>new ScopedGroupNameWebhook(db,config,event=>app.log.info({event:'group_name_webhook',groupId:config.groupId,outcome:event},'Group name refresh notification')));
  const nameWebhooks=[...(groupNameWebhook?[groupNameWebhook]:[]),...scopedNameWebhooks];
  if (nameWebhooks.length) {
    app.addHook('onReady', async () => { for(const notifier of nameWebhooks)notifier.observe(true); });
    // Inspect committed data even if a response later failed to serialize.
    app.addHook('onResponse', async request => { if (['POST','PUT','PATCH','DELETE'].includes(request.method)) for(const notifier of nameWebhooks)notifier.observe(); });
    app.addHook('onClose', async () => { for(const notifier of nameWebhooks)notifier.close(); });
  }
  const analyticsHosts=origin===ANALYTICS_ORIGIN?[ANALYTICS_HOST]:[];
  app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'",...analyticsHosts], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'blob:', 'https://qlogo.cn', 'https://*.qlogo.cn', 'https://*.mzstatic.com', 'https://lain.bgm.tv'], connectSrc: ["'self'",...analyticsHosts], objectSrc: ["'none'"], frameAncestors: ["'none'"], upgradeInsecureRequests: null } } });
  // Only routes registered by the static plugin get this exemption. A URL
  // prefix or client header cannot exempt an API, shell or auth operation.
  app.addHook('onRoute',route=>{
    const config=route.config as typeof route.config & {rootPath?:unknown;file?:unknown};
    const methods=Array.isArray(route.method)?route.method:[route.method];
    if(options.staticRoot&&typeof config?.rootPath==='string'&&resolve(config.rootPath)===resolve(options.staticRoot)&&typeof config.file==='string'&&methods.every(method=>method==='GET'||method==='HEAD'))config.rateLimit=false;
  });
  app.register(rateLimit, { max: 180, timeWindow: '1 minute',keyGenerator:clientAddress });
  const finalizeFormations = () => {
    privacy.guard();
    finalizeDueActivityFormations(db,now(),options.activityBot,id=>app.log.error({eventId:id},'Automatic cancellation bot hook failed; business write preserved'));
    for(const notifier of nameWebhooks)notifier.observe();
  };
  if (options.activityFormationScheduling) {
    let timer: ReturnType<typeof setInterval> | undefined;
    app.addHook('onReady',async()=>{
      finalizeFormations();
      timer=setInterval(()=>{try{finalizeFormations();}catch(error){app.log.error(error,'Activity formation check failed');}},15000);
      timer.unref();
    });
    app.addHook('onClose',async()=>{clearInterval(timer);});
    // Also check at request arrival, including partner APIs and every registration entrance.
    app.addHook('preHandler',async request=>{if(request.url.startsWith('/api/')||/^\/music\/api(?:[/?]|$)/.test(request.url))finalizeFormations();});
  }
  // Independent of browser sessions, write recovery hooks and browser errors.
  registerPublicAPI(app, db, now, options.publicAPIKeys ?? (() => process.env.KANBAN_PUBLIC_API_KEYS ?? ''), privacy.assertReadable);
  if (backups && options.pairedBackupScheduling !== false) {
    let timer: ReturnType<typeof setInterval> | undefined;
    const tick = () => { try { privacy.guard(); const last = backups.list()[0]; if (!last || now().getTime() - Date.parse(last.createdAt) >= 3600000) backups.capture(); backups.prune(); } catch (error) { app.log.error(error, 'Paired backup failed'); } };
    app.addHook('onReady', async () => { tick(); timer = setInterval(tick, 3600000); timer.unref(); });
    app.addHook('onClose', async () => { clearInterval(timer); });
  }
  if (options.musicTrendSampling) {
    let stop: (() => void) | undefined;
    app.addHook('onReady', async () => { stop = startMusicTrendSampler(db, now, error => app.log.error(error, 'Music trend sampling failed')); });
    app.addHook('onClose', async () => { stop?.(); });
  }
  // Register routes after plugins so their onRoute hooks enforce per-route limits.
  app.register(async function routes(app) {
    registerHttpResponseValidation(app);
    app.addHook('onRequest', async (request, reply) => {
      if (request.url.startsWith('/api/') || /^\/music\/api(?:[/?]|$)/.test(request.url) || request.url.startsWith('/auth/')) reply.header('Cache-Control', 'no-store').header('Vary', 'Cookie');
      privacy.guard();
    });
    app.setErrorHandler((error, request, reply) => {
      const diagnosticId = error instanceof Error ? playlistDiagnosticId(error) : undefined;
      if (diagnosticId) reply.header('X-Playlist-Diagnostic-Id', diagnosticId);
      if (error instanceof DomainError) return reply.code(error.status).send(apiFailure(error));
      if (error instanceof z.ZodError) return reply.code(400).send(apiFailure(withApiError(new DomainError('INVALID_INPUT','輸入格式不符，請檢查欄位與確認項目'))));
      if (error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number' && error.statusCode < 500) return reply.code(error.statusCode).send(apiFailure(withApiError(new DomainError('INVALID_REQUEST',error.statusCode === 429 ? '操作太頻繁，請稍後再試' : '請求格式不符'))));
      request.log.error(error);
      return reply.code(500).send(apiFailure(withApiError(new DomainError('INTERNAL_ERROR','暫時無法完成操作，請保留選擇後重試'))));
    });
    const health=async()=>{try{if(!(db.prepare('SELECT 1 AS alive').get() as {alive:number}).alive)throw Error();return {ok:true,project:'qgroup-unified-rebuild',schema:REBUILD_SCHEMA_VERSION};}catch{throw withApiError(new DomainError('HEALTH_UNAVAILABLE','資料庫無法讀取',503));}};
    app.get('/api/v2/health',health);app.get('/api/health',health);
    app.get('/api/v2/version',async()=>options.runtimeInfo??runtimeInfo('web',{}));
    registerAuth(app, db, security, now, options.qq, musicClaims);
    registerGroupPublicAPI(app,db,now);
    registerGroups(app, db, security, now);
    registerGroupLegacyRecovery(app,db,security);
    registerGroupOnboarding(app,db,security,now,options.botEnabledDefault);
    registerGroupSearch(app,db,security,now);
    registerGroupInbox(app,db,security,now);
    registerGroupActivityHistory(app,db,security);
    registerGroupMusicClaims(app,db,security,createGroupMusicClaims(db,now,security));
    registerGroupAdminMusic(app,db,security,now);
    registerGroupAppearance(app,db,security,now);
    registerGroupMusicErasure(app,db,security,now);
    registerGroupBackups(app,db,security,now);
    registerGroupBusiness(app, db, security, now);
    registerGroupAnime(app, db, security, now, options.animeProvider);
    registerGroupActivityDrafts(app, db, security, now, { enabled: options.botEnabledDefault, ...options.activityBot });
    registerGroupActivityRegistration(app, db, security, now, { enabled: options.botEnabledDefault, ...options.activityBot });
    registerGroupActivityState(app, db, security, now, { enabled: options.botEnabledDefault, ...options.activityBot });
    registerGroupActivityRoster(app, db, security, options.qqProfileClientId);
    registerGroupActivityAttendance(app, db, security, now, { enabled: options.botEnabledDefault, ...options.activityBot });
    registerGroupActivityRooms(app, db, security, now);
    registerGroupActivityDelegation(app,db,security,now,{enabled:options.botEnabledDefault,...options.activityBot});
    registerGroupActivityInvitations(app,db,security,now,{enabled:options.botEnabledDefault,...options.activityBot});
    registerGroupActivityClaims(app,db,security,now,{enabled:options.botEnabledDefault,...options.activityBot});
    registerGroupFinance(app,db,security,now,{enabled:options.botEnabledDefault,...options.activityBot});
    registerGroupSettlements(app,db,security,now,{enabled:options.botEnabledDefault,...options.activityBot});
    registerGroupPaymentAssets(app,db,security);
    registerGroupTimePolls(app,db,security,now,{enabled:options.botEnabledDefault,...options.activityBot});
    registerMusicClaims(app, db, security, musicClaims);
    registerAccountDevices(app, db, security, now);
    registerRegistrationSettings(app, db, admin, now);
    registerMusicAccess(app, db, security, admin, now);
    registerAdminUsers(app, db, admin, now);
    registerAdminOperations(app, db, admin);
    registerAppearance(app, db, admin, now);
    registerAdminBot(app, db, admin, now, { enabled: options.botEnabledDefault, ...options.activityBot });
    registerGroupAdminBot(app,db,security,now,{enabled:options.botEnabledDefault,...options.activityBot});
    registerGroupBotDeliveries(app,db,security,now,{enabled:options.botEnabledDefault,...options.activityBot});
    registerBotDeliveries(app, db, security, admin, now, { enabled: options.botEnabledDefault, ...options.activityBot });
    registerAdminBackups(app, db, admin, journal, backups, now, history);
    registerAdminPrivacy(app, db, admin, now);
    registerAdminMusic(app, db, admin, now);
    registerAdminMusicPins(app, db, admin, now);
    registerAdminMusicErasure(app, db, admin, now, privacy);
    registerAccountProfile(app, db, security, now, options.botEnabledDefault);
    registerPersonalSongs(app, db, security, now, undefined, undefined, playlistParser);
    registerPrivacy(app, db, security, now, privacy);
    registerPrivacyConsent(app, db, security, now);
    const musicQQClient = options.qq?.clientId ?? options.qqProfileClientId;
    registerMusicContact(app, db, security, now, musicQQClient);
    registerMusicMatches(app, db, security, musicQQClient);
    const musicComputeBudget = createMusicComputeBudget();
    const groupMusicComputeBudget = createGroupMusicComputeBudget(musicComputeBudget);
    registerGroupMusicRooms(app, db, security, groupMusicComputeBudget);
    registerGroupMusicCircles(app, db, security, groupMusicComputeBudget, musicQQClient);
    registerGroupMusicTrend(app, db, security, now, musicQQClient);
    registerMusicRooms(app, db, security, musicComputeBudget);
    registerMusicCircles(app, db, security, musicComputeBudget, musicQQClient);
    registerMusicShouts(app, db, security, admin, now, musicQQClient);
    registerMusicTrend(app, db, security, now, musicQQClient);
    registerOnboarding(app, db, security, now, options.botEnabledDefault ?? false);
  registerMusicFields(app, db, security, now, options.botEnabledDefault ?? false);
    registerActivityRoster(app, db, security, musicQQClient);
    registerActivityAccess(app, db, security, now);
    registerGroupActivityAccess(app, db, security, now);
    registerActivityDrafts(app, db, security, now, {enabled:options.botEnabledDefault,...options.activityBot});
    registerActivityManagement(app, db, security, now, {enabled:options.botEnabledDefault,...options.activityBot});
    registerActivityLifecycle(app, db, security, now, {enabled:options.botEnabledDefault,...options.activityBot});
    registerActivityRegistration(app, db, security, now, {enabled:options.botEnabledDefault,...options.activityBot});
    registerActivityInvitations(app, db, security, now, {enabled:options.botEnabledDefault,...options.activityBot});
    registerActivityClaims(app, db, security, now, {enabled:options.botEnabledDefault,...options.activityBot});
    registerActivityDelegation(app, db, security, now, {enabled:options.botEnabledDefault,...options.activityBot});
    registerFinance(app, db, security, now, {enabled:options.botEnabledDefault,...options.activityBot});
    const paymentCodeSource=paymentCodeSourceForSchema(db);
    registerPaymentAssets(app, db, security, now,paymentCodeSource);
    registerSettlements(app, db, security, now, {enabled:options.botEnabledDefault,...options.activityBot});
    registerTimePolls(app, db, security, now, {enabled:options.botEnabledDefault,...options.activityBot});
    registerActivityRooms(app, db, security);
    registerActivityPlaylist(app, db, security, now, undefined, undefined, playlistParser);
    registerGroupPlaylists(app, db, security, now, undefined, undefined, playlistParser);
    registerGroupParticipation(app, db, security, now, options.qqProfileClientId);
    registerGroupMusicFields(app,db,security,now,options.botEnabledDefault);
    registerGroupMusicMatches(app,db,security,musicQQClient);
    registerGroupMusicCatalog(app, db, security, now, musicQQClient);
    registerGroupMusicShouts(app, db, security, now, musicQQClient);
    registerGroupAdminMusicCatalog(app, db, security, now);
    registerAnimePosters(app, options.animePosterFetcher, {db,transform:options.animePosterTransform});
    registerAnime(app, db, security, now, options.animeProvider);
    registerMusicCatalog(app, db, security, now, musicQQClient);
    registerSearch(app, db, security, now);
    registerAdminMusicCatalog(app, db, admin, now);
    registerInbox(app, db, security, now);
    registerLegacyLocal(app, db, security);
    registerLegacyRooms(app, db, security, now);
    const legacyBotDefaults = {enabled:options.botEnabledDefault,...options.activityBot};
    registerLegacyTimePoll(app, db, security, now, legacyBotDefaults);
    registerLegacyPollCreation(app, db, security, now, legacyBotDefaults);
    registerLegacyActivityCreation(app, db, security, now, legacyBotDefaults);
    registerLegacyActivityPatch(app, db, security, now, legacyBotDefaults);
    registerLegacyRegistration(app, db, security, now, legacyBotDefaults);
    registerLegacyInvitations(app, db, security, now, legacyBotDefaults);
    registerLegacyParticipants(app, db, security, now, legacyBotDefaults);
    registerLegacyPersonal(app,db,security,now,options.botEnabledDefault,paymentCodeSource);
    registerLegacyDetailedSettlement(app, db, security, now, legacyBotDefaults);
    registerLegacyFinance(app, db, security, now, {enabled:options.botEnabledDefault,...options.activityBot});
    registerCreateIntents(app, db, security);
    registerActivityHistory(app, db, security);
    registerActivityAttendance(app, db, security, now, {enabled:options.botEnabledDefault,...options.activityBot});
    registerParticipation(app, db, security, now, options.qq?.clientId ?? options.qqProfileClientId);
    app.get('/api/v2/me/activities', async request => {
      const user=security.scopedMember(request),query=MyActivitiesQuery.parse(request.query);
      return db.transaction(()=>listMyActivities(db,user.id,query.page,now(),query))();
    });
    app.get('/api/v2/activities', async request => {
      const query = ActivitiesQuery.parse(request.query);
      return db.transaction(()=>listActivities(db, query.page, query.period, now(), query, activityViewer(security,request)))();
    });
    app.get('/api/v2/activities/:id', async request => {
      const { id } = ActivityPath.parse(request.params);
      return db.transaction(()=>{
        const viewer=activityViewer(security,request),time=now(),event=getActivity(db,id,time,viewer);
        return viewer ? {...event,capabilities:activityCapabilities(db,id,viewer,time)} : event;
      })();
    });
    app.get('/api/v2/music/entries', async () => ({ entries: catalog(db) }));
    app.get('/api/v2/me/music', async request => getProfile(db, security.scopedMember(request).id));
    app.put('/api/v2/me/music', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
      const viewer = security.memberWrite(request);
      const input = SaveProfile.parse(request.body);
      const requestKey = z.string().uuid().parse(request.headers['idempotency-key']);
      const signature = hash('v2:PUT:/api/v2/me/music:' + JSON.stringify(input));
      return db.transaction(() => {
        // Revalidate inside the write transaction; revoked/switched sessions cannot replay results.
        const current = security.memberWrite(request);
        if (current.id !== viewer.id) throw withApiError(new DomainError('ACCOUNT_CHANGED', '帳號已變更', 409));
        const previous = db.prepare('SELECT signature,response_json,response_status FROM request_results WHERE user_id=? AND request_key=?').get(viewer.id, requestKey) as { signature: string; response_json: string; response_status: number } | undefined;
        if (previous) {
          if (previous.signature !== signature) throw withApiError(new DomainError('REQUEST_CONFLICT', '這個操作編號已用於另一份內容', 409));
          reply.code(previous.response_status);
          return JSON.parse(previous.response_json) as ReturnType<typeof saveProfile>;
        }
        const result = saveProfile(db, viewer.id, input, now());
        db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(viewer.id, requestKey, signature, JSON.stringify(result), 200, now().toISOString());
        db.prepare('INSERT INTO music_profile_receipts VALUES(?,?,?)').run(viewer.id, requestKey, result.id);
        return result;
      }).immediate();
    });
    if(options.frontendRoot){
      if(options.staticRoot||!options.runtimeInfo?.commit)throw Error('Independent frontend requires one root and a versioned API');
      await registerFrontendRelease(app,options.frontendRoot,options.runtimeInfo.commit);
    } else if (options.staticRoot) {
      const shell=readFileSync(join(options.staticRoot,'index.html'),'utf8');
      const sendShell=(request:import('fastify').FastifyRequest,reply:import('fastify').FastifyReply)=>{
        const language=displayLanguage(request.headers['accept-language']);
        return reply.header('Content-Language',language).header('Vary','Accept-Language').header('Cache-Control','no-store').type('text/html').send(shell.replace(/<html lang="[^"]*"/,`<html lang="${language}"`));
      };
      app.get('/',sendShell);app.get('/index.html',sendShell);
      app.register(staticFiles, { root: options.staticRoot, wildcard: false, preCompressed:true, cacheControl:false, etag:true, dotfiles:'deny', globIgnore:['index.html','**/*.br','**/*.gz','**/*.deflate'], setHeaders(response,path) {
        response.header('Cache-Control',staticCacheControl(options.staticRoot!,path));
      } });
      app.setNotFoundHandler((request, reply) => {
        if (!['GET','HEAD'].includes(request.method) || request.url.startsWith('/api/') || /^\/music\/api(?:[/?]|$)/.test(request.url) || (request.url.split('?')[0]!.includes('.')&&!['/music/index.html','/music/admin.html','/privacy.html','/music/privacy.html','/contact.html','/guide.html'].includes(request.url.split('?')[0]!))) return reply.code(404).send({ code: 'NOT_FOUND', message: '找不到此入口' });
        return sendShell(request,reply);
      });
    }
  });
  return app;
}
