import {wechatRuntime} from './wechat-runtime';
import { groupAdmissionConfig } from './group-admission';
import { localImgproxy } from './anime-imgproxy';
import { runtimeInfo,webRuntimeConfig } from '@qgroup/runtime';
import { dirname, join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { openRuntimeStorage } from '@qgroup/database';
import { createApp } from './app';
import {createGroupApplication} from './group-application';
import { qqProvider } from './qq-provider';
import { createAnimeProvider } from './anime-provider';
import { animeRelayFetcher } from './anime-relay';
import { LegacyHistoryConfig } from './legacy-music-history';
import {createRetainedErasureJournal,createGroupRetainedErasureJournal,type RetainedJournal,type GroupRetainedJournal} from './retained-erasure-journal';
import {retainedErasureConfig} from './retained-erasure-config';
import { createPlaylistParser } from './playlist-parser';
import {groupNameWebhookConfig} from './group-name-webhook';
import {scopedGroupNameWebhookConfigs} from './scoped-group-name-webhook';
import {createLiveRuntime} from './live-runtime';

const version=runtimeInfo('web');
if(process.argv.length>2){if(process.argv.length!==3||process.argv[2]!=='--version')throw Error('Unsupported web argument');process.stdout.write(JSON.stringify(version)+'\n');process.exit(0);}
const {port,host,origin,database,production}=webRuntimeConfig(process.env);
const wechatOptions=wechatRuntime(process.env);
const groupNameWebhook=groupNameWebhookConfig(process.env,join(dirname(resolve(database)),'group-name-notification.json'));
const groupNameWebhooks=scopedGroupNameWebhookConfigs(process.env.REBUILD_GROUP_NAME_SCOPED_CONFIG);
if(groupNameWebhook&&groupNameWebhooks.length)throw Error('Choose explicit legacy or scoped group name configuration');
const authorityConfig=retainedErasureConfig(process.env,production);
const frontendRoot=process.env.REBUILD_FRONTEND_ROOT;
if(frontendRoot&&(!frontendRoot.startsWith('/')||!version.commit))throw Error('Independent frontend requires an absolute release root and a versioned API');
const staticRoot = resolve('.rebuild-dist/web');
if(production&&!frontendRoot&&!existsSync(staticRoot))throw Error('Production web assets are missing');
const historyRoot=process.env.REBUILD_LEGACY_HISTORY_ROOT,historyPin=process.env.REBUILD_LEGACY_HISTORY_MANIFEST_SHA256;
const legacyHistory=historyRoot!==undefined||historyPin!==undefined?LegacyHistoryConfig.parse({root:historyRoot,manifestSha256:historyPin}):undefined;
const posterTransform=localImgproxy(process.env);
if(production&&!posterTransform)throw Error('Production anime posters require local imgproxy settings');
const {db,kind}=openRuntimeStorage(resolve(database),{initialize:!production});
let retained:RetainedJournal|GroupRetainedJournal|undefined;
let app:ReturnType<typeof createApp>;
let live:ReturnType<typeof createLiveRuntime>;
try {
live=createLiveRuntime(database,process.env);
const options={ live, groupAdmission:groupAdmissionConfig(process.env), playlistParser: createPlaylistParser(process.env), db, origin, groupNameWebhook,groupNameWebhooks,runtimeInfo:version, legacyHistory, qq: qqProvider(origin), ...wechatOptions, animeProvider: createAnimeProvider(animeRelayFetcher(process.env)), animePosterFetcher: animeRelayFetcher(process.env), animePosterTransform:posterTransform, logger: true, musicTrendSampling: true, activityFormationScheduling: true, adminCredentialHash: () => process.env.REBUILD_ADMIN_KEY_HASH ?? '', botEnabledDefault: process.env.REBUILD_BOT_ENABLED === '1',
  activityBot:{enabled:process.env.REBUILD_BOT_ENABLED==='1',scheduleEnabled:process.env.REBUILD_BOT_SCHEDULE!=='0',keyboard:process.env.REBUILD_BOT_KEYBOARD==='1',personalQueue:process.env.REBUILD_BOT_PERSONAL_QUEUE==='1',baseURL:process.env.REBUILD_BOT_BASE_URL??origin,...(process.env.REBUILD_BOT_BROADCAST_KINDS?.trim()?{broadcastKinds:process.env.REBUILD_BOT_BROADCAST_KINDS.split(',').map(kind=>kind.trim()).filter(Boolean)}:{})},
  ...(frontendRoot?{frontendRoot}:existsSync(staticRoot)?{staticRoot}:{}) };
if(kind==='group'){
 const journal=authorityConfig?await createGroupRetainedErasureJournal(db,authorityConfig):undefined;retained=journal;
 app=createGroupApplication({...options,erasureJournal:journal}).app;
}else{
 const journal=authorityConfig?await createRetainedErasureJournal(db,authorityConfig):undefined;retained=journal;
 app=createApp({...options,erasureJournal:journal});
}
} catch(error) {live?.store.close();db.close();await retained?.close();throw error;}
async function stop() { try {await app.close();} finally {live?.store.close();db.close();await retained?.close();} }
process.once('SIGTERM', () => { void stop(); });
process.once('SIGINT', () => { void stop(); });
try { await app.listen({ port, host }); }
catch (error) { app.log.error(error); await stop(); process.exitCode = 1; }
