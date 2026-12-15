import type {FastifyInstance} from 'fastify';
import {assertGroupSchema,type DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {createGroupMusicPrivacy} from './group-music-erasure';
import {groupErasureJournal,type GroupErasureJournal} from './group-erasure-journal';
import {createGroupPairedBackups} from './paired-backups';
import {createGroupMusicClaims} from './group-music-claim';
import {finalizeActiveGroupActivityFormations} from './group-activity-formation';
import {startGroupMusicTrendSampler} from './group-music-trend';
import {ScopedGroupNameWebhook,type ScopedGroupNameWebhookConfig} from './scoped-group-name-webhook';
import type {GroupNameWebhookConfig} from './group-name-webhook';
import {createOriginalGroupNameWebhook} from './group-original-name-webhook';
import type {ActivityBotDefaults} from './activity-bot';
import type {Security} from './security';

export interface GroupServiceOptions {
 membershipSnapshot?:()=>Buffer|undefined;
 erasureJournal?:GroupErasureJournal;activityBot?:ActivityBotDefaults;botEnabledDefault?:boolean;
 activityFormationScheduling?:boolean;pairedBackupScheduling?:boolean;musicTrendSampling?:boolean;
 groupNameWebhook?:GroupNameWebhookConfig;groupNameWebhooks?:ScopedGroupNameWebhookConfig[];
}
/** A single ledger and privacy authority is shared by routes and background
 * work. Production startup remains blocked until the complete cutover passes. */
export function createGroupApplicationServices(db:DB,security:Security,now:()=>Date,options:GroupServiceOptions={}){
 assertGroupSchema(db);
 const journal=options.erasureJournal??groupErasureJournal(db),privacy=createGroupMusicPrivacy(db,journal),backups=createGroupPairedBackups(db,journal,now,options.membershipSnapshot),musicClaims=createGroupMusicClaims(db,now,security);
 const guard=()=>{try{assertGroupSchema(db);}catch{throw withApiError(new DomainError('ERASURE_RECOVERY_REQUIRED','資料刪除仍待恢復，暫停操作；請稍後重試',503));}privacy.guard();};
 let attached=false;
 function attach(app:FastifyInstance){
  if(attached)throw Error('Group application services already attached');attached=true;
  const defaults={enabled:options.botEnabledDefault,...options.activityBot},notifiers=(options.groupNameWebhooks??[]).map(config=>new ScopedGroupNameWebhook(db,config,event=>app.log.info({event:'group_name_webhook',groupId:config.groupId,outcome:event},'Group name refresh notification')));
  const originalNotifier=options.groupNameWebhook?createOriginalGroupNameWebhook(db,options.groupNameWebhook,event=>app.log.info({event:'group_name_webhook',outcome:event},'Group name refresh notification')):undefined;
  const nameNotifiers=[...(originalNotifier?[originalNotifier]:[]),...notifiers];
  const formations=()=>{
   guard();finalizeActiveGroupActivityFormations(db,now(),defaults,(groupId,error)=>app.log.error({groupId,err:error},'Activity formation check failed'),(groupId,eventId)=>app.log.error({groupId,eventId},'Automatic cancellation bot hook failed; business write preserved'));
   for(const notifier of nameNotifiers)notifier.observe();
  };
  const checkpoint=()=>{
   guard();if(!backups)return;const last=backups.list()[0];
   if(!last||now().getTime()-Date.parse(last.createdAt)>=3600000)backups.capture();backups.prune();
  };
  let formationTimer:ReturnType<typeof setInterval>|undefined,backupTimer:ReturnType<typeof setInterval>|undefined,stopTrend:(()=>void)|undefined;
  app.addHook('onReady',async()=>{
   guard();
   if(options.activityFormationScheduling){formations();formationTimer=setInterval(()=>{try{formations();}catch(error){app.log.error(error,'Activity formation check failed');}},15000);formationTimer.unref();}
   if(backups&&options.pairedBackupScheduling!==false){
    const tick=()=>{try{checkpoint();}catch(error){app.log.error(error,'Paired backup failed');}};
    tick();backupTimer=setInterval(tick,3600000);backupTimer.unref();
   }
   if(options.musicTrendSampling)stopTrend=startGroupMusicTrendSampler(db,now,(groupId,error)=>app.log.error({groupId,err:error},'Music trend sampling failed'),guard);
   for(const notifier of nameNotifiers)notifier.observe(true);
  });
  if(options.activityFormationScheduling)app.addHook('preHandler',async request=>{if(request.url.startsWith('/api/')||/^\/music\/api(?:[/?]|$)/.test(request.url))formations();});
  if(nameNotifiers.length)app.addHook('onResponse',async request=>{if(['POST','PUT','PATCH','DELETE'].includes(request.method))for(const notifier of nameNotifiers)notifier.observe();});
  app.addHook('onClose',async()=>{clearInterval(formationTimer);clearInterval(backupTimer);stopTrend?.();for(const notifier of nameNotifiers)notifier.close();});
 }
 return {journal,privacy,backups,musicClaims,guard,attach};
}
