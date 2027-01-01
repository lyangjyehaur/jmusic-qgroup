import {registerWechatAuth} from './wechat-auth';
import {registerWechatContentSafety} from './wechat-content-safety';
import type {WechatProvider} from './wechat-provider';
import type {SessionCookie} from './security';
import { withActivityCards } from './activity-card-summary';
import {attachLive,type LiveOptions} from './live-feature';
import {registerGroupAdmissionHooks} from './group-admission-hooks';
import {createApplicationHost,registerApplicationRequests,registerApplicationHealth,registerApplicationFrontend} from './http-application';
import {registerGroupApplicationRoutes} from './group-routes';
import {createGroupAdmission,type GroupAdmissionOptions} from './group-admission';
import { registerOnboarding } from './onboarding';
import { registerBlockedVisits } from './blocked-visits';
import { registerAnimePosters } from './anime-poster';
import { registerAnime } from './anime';
import type { AnimeProvider } from './anime-provider';
import { registerActivityPlaylist } from './activity-playlist';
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
import { runtimeInfo } from '@qgroup/runtime';
import { registerActivityAccess } from './activity-access';
import { registerAdminBot } from './admin-bot';
import { registerAdminOperations } from './admin-operations';
import { registerBotDeliveries } from './bot-deliveries';
import { registerMusicRooms } from './music-rooms';
import { createMusicComputeBudget } from './music-compute-budget';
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
import { ActivitiesQuery } from '@qgroup/contracts';
import { z } from 'zod';
import { assertDatabaseUsable, REBUILD_SCHEMA_VERSION, type DB } from '@qgroup/database';
import { SaveProfile } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { catalog, getActivity, getProfile, listActivities, listMyActivities, saveProfile } from './repositories';

import { createSecurity, hash } from './security';
import { registerAuth } from './auth';
import { registerAccountDevices } from './account-devices';
import { registerRegistrationSettings } from './registration-settings';
import { registerMusicAccess } from './music-access';
import { memberActivityDetails } from './activity-capabilities';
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
import { registerInbox } from './inbox';
import { registerActivityHistory } from './activity-history';
import { registerActivityAttendance } from './activity-attendance';
import { registerParticipation } from './participation';
import { registerActivityDelegation } from './activity-delegation';
import type { ActivityBotDefaults } from './activity-bot';
import { createMusicClaims, registerMusicClaims } from './music-claim';
import type { QQProvider } from './qq-provider';
import { registerPublicAPI } from './public-api';
import { ScopedGroupNameWebhook, type ScopedGroupNameWebhookConfig } from './scoped-group-name-webhook';
import { finalizeDueActivityFormations } from './activity-formation';
import { GroupNameWebhook, type GroupNameWebhookConfig } from './group-name-webhook';
export { hash, accountScope } from './security';
export interface AppOptions { wechat?:WechatProvider; wechatSigningSecret?:string; wechatPublicPath?:string; sessionCookie?:SessionCookie; live?:LiveOptions; groupAdmission?:GroupAdmissionOptions; playlistParser?: PlaylistParser; groupNameWebhook?: GroupNameWebhookConfig; groupNameWebhooks?: ScopedGroupNameWebhookConfig[]; animePosterTransform?:(filename:string)=>Promise<Buffer>; animePosterFetcher?: typeof fetch; animeProvider?: AnimeProvider; db: DB; origin: string; now?: () => Date; csrfSecret?: string; staticRoot?: string; frontendRoot?: string; logger?: boolean; qq?: QQProvider; qqProfileClientId?: string; botEnabledDefault?: boolean; activityBot?: ActivityBotDefaults; erasureJournal?: ErasureJournal; adminCredentialHash?: () => string; publicAPIKeys?: () => string; musicTrendSampling?: boolean; activityFormationScheduling?: boolean; pairedBackupScheduling?: boolean; legacyHistory?: import('zod').infer<typeof LegacyHistoryConfig>; runtimeInfo?:ReturnType<typeof runtimeInfo> }
export function createApp(options: AppOptions) {
  const { db } = options;
  assertDatabaseUsable(db);
  const now = options.now ?? (() => new Date());
  const origin = new URL(options.origin).origin;
  const admission = createGroupAdmission(db, options.groupAdmission, now);
  if (options.groupAdmission && options.qq?.clientId !== options.groupAdmission.clientId) throw Error('Group admission requires the bound QQ login application');
  const security = createSecurity(db, origin, now, options.csrfSecret, admission, undefined, options.sessionCookie);
  const journal = options.erasureJournal ?? defaultErasureJournal(db);
  const privacy = createPrivacy(db, journal);
  const backups = createPairedBackups(db, journal, now, admission.snapshot);
  const history = options.legacyHistory && createLegacyMusicHistory(db, options.legacyHistory);
  const backedUp = new WeakSet<object>();
  const admin = createAdminSecurity(db, security, origin, now, options.adminCredentialHash, request => {
    if (!backups || backedUp.has(request)) return;
    try { backups.capture(); backups.prune(); backedUp.add(request); }
    catch { throw withApiError(new DomainError('BACKUP_REQUIRED', '操作尚未執行：無法完成配對備份，請維運人員檢查儲存空間、圖片與刪除紀錄', 503)); }
  });
  const musicClaims = createMusicClaims(db, now);
  const playlistParser = options.playlistParser ?? createPlaylistParser();
  const app = createApplicationHost(options);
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
  const recordBlockedLogin = registerBlockedVisits(app, db, security, now);
  registerGroupAdmissionHooks(app,db,security,admission,{adminAuthority:request=>{admin.authority(request);},publicAPIKeys:options.publicAPIKeys??(()=>process.env.KANBAN_PUBLIC_API_KEYS??'')});
  const finalizeFormations = () => {
    privacy.guard();
    finalizeDueActivityFormations(db,now(),options.activityBot,(id,error)=>app.log.error({err:error,eventId:id},'Automatic cancellation bot hook failed; business write preserved'));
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
    registerApplicationRequests(app,privacy.guard);
    registerWechatContentSafety(app,db,security,options.wechat);
    registerApplicationHealth(app,options,REBUILD_SCHEMA_VERSION);
    registerAuth(app, db, security, now, options.qq, musicClaims, recordBlockedLogin, !!options.live);
    registerWechatAuth(app,db,security,now,options.wechat,options.wechatPublicPath,options.wechatSigningSecret);
    registerMusicClaims(app, db, security, musicClaims);
    registerAccountDevices(app, db, security, now);
    if(options.live)attachLive(app,options.live,security,admin,now);
    registerRegistrationSettings(app, db, admin, now);
    registerMusicAccess(app, db, security, admin, now);
    registerAdminUsers(app, db, admin, now, admission);
    registerAdminOperations(app, db, admin);
    registerAppearance(app, db, admin, now);
    registerAdminBot(app, db, admin, now, { enabled: options.botEnabledDefault, ...options.activityBot });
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
    registerGroupApplicationRoutes(app,db,security,now,{...options,qqProfileClientId:musicQQClient,playlistParser,musicQQClient,musicComputeBudget});
    registerMusicRooms(app, db, security, musicComputeBudget);
    registerMusicCircles(app, db, security, musicComputeBudget, musicQQClient);
    registerMusicShouts(app, db, security, admin, now, musicQQClient);
    registerMusicTrend(app, db, security, now, musicQQClient);
    registerOnboarding(app, db, security, now, options.botEnabledDefault ?? false);
  registerMusicFields(app, db, security, now, options.botEnabledDefault ?? false);
    registerActivityRoster(app, db, security, musicQQClient, admission);
    registerActivityAccess(app, db, security, now);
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
      return db.transaction(()=>{
        const result=listMyActivities(db,user.id,query.page,now(),query);
        return query.cards==='1'?withActivityCards(db,result,options.qq?.clientId??options.qqProfileClientId):result;
      })();
    });
    app.get('/api/v2/activities', async request => {
      const query = ActivitiesQuery.parse(request.query);
      return db.transaction(()=>{
        const viewer=activityViewer(security,request),result=listActivities(db,query.page,query.period,now(),query,viewer);
        return query.cards==='1'&&viewer?withActivityCards(db,result,options.qq?.clientId??options.qqProfileClientId):result;
      })();
    });
    app.get('/api/v2/activities/:id', async request => {
      const { id } = ActivityPath.parse(request.params);
      return db.transaction(()=>{
        const viewer=activityViewer(security,request),time=now(),event=getActivity(db,id,time,viewer);
        return viewer ? {...event,...memberActivityDetails(db,id,viewer,time,options.qq?.clientId??options.qqProfileClientId)} : event;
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
    await registerApplicationFrontend(app,options);
  });
  return app;
}
