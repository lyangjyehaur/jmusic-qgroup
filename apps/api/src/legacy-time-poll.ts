import { optionalEffect } from './optional-effect';
import type { FastifyInstance } from 'fastify';
import type { DB } from '@qgroup/database';
import { LegacyRequestCheck, LegacyTimePollRetry, decodeLegacyTimePoll, legacyTimePollId } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import { withApiError } from './error-display';
import { hash, type Security } from './security';
import { originalRequestSignature } from './legacy-local';
import { legacyStamp } from './activity-arrangements';
import { activityBotPolicy, type ActivityBotDefaults } from './activity-bot';
import { pollRow, pollView } from './time-poll-context';
import { preparePollVote, executePollVote, preparePollManagement, executePollManagement, requirePollOwner } from './time-poll-command';
import { preparePollAnnouncement } from './time-poll-bot';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {originalActivityAccessMusicGate} from './group-original-activity-access';
import {createOriginalTimePoll} from './group-original-time-poll';
export function registerLegacyTimePoll(app: FastifyInstance, db: DB, security: Security, now: () => Date, defaults: ActivityBotDefaults = {}, original?:OriginalAdministrationBinding) {
  if(original)originalAdministrationGroup(db,original);
  const limits = {...(original?{onRequest:original.onRequest,preHandler:async(request:Parameters<Security['memberWrite']>[0])=>{originalActivityAccessMusicGate(db,original,security,request);}}:{}),config:{rateLimit:{max:30,timeWindow:'1 minute'}}};
  function inspect(request: Parameters<Security['memberWrite']>[0], input: ReturnType<typeof LegacyRequestCheck.parse>) {
    const user = security.memberWrite(request);
    let route: ReturnType<typeof legacyTimePollId>;
    try {route = legacyTimePollId(input);} catch {throw withApiError(new DomainError('LEGACY_POLL_UNSUPPORTED','原時間投票方法或路徑尚未支援，無法提交。',400));}
    const scoped=original?createOriginalTimePoll(db,original,request,defaults):undefined;
    const read=(id:string,allowDeleted=false)=>scoped?scoped.read(id,allowDeleted):pollRow(db,id,allowDeleted);
    const poll = read(route.id,true);
    // Current owner authority is mandatory even for a matching deleted management receipt.
    if (!route.vote) requirePollOwner(poll,user.id);
    const signature = originalRequestSignature(input.method,input.path,input.data), old = db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(user.id,input.requestKey) as {signature:string;response_json:string}|undefined;
    if (old && old.signature !== signature) throw withApiError(new DomainError('LEGACY_REQUEST_CONFLICT','操作編號與提交內容不符，請重新讀取歷史紀錄。',409));
    if (old) {
      let result: unknown; try {result = JSON.parse(old.response_json);} catch {throw withApiError(new DomainError('LEGACY_REQUEST_RESULT_MISMATCH','歷史操作結果無法讀取，請重新查詢。',409));}
      if (!result || typeof result !== 'object' || !('id' in result) || result.id !== poll.id || !('time_poll' in result && result.time_poll === true || 'status' in result && result.status === 'deleted')) throw withApiError(new DomainError('LEGACY_REQUEST_RESULT_MISMATCH','歷史操作結果與投票不符，請重新讀取歷史紀錄。',409));
      if (poll.status === 'deleted') requirePollOwner(poll,user.id);
      scoped?.verifyReceipt(user.id,input.requestKey,signature);
      return {user,poll,signature,old,requestKey:input.requestKey,decoded:undefined,scoped};
    }
    scoped?.verifyReceipt(user.id,input.requestKey,signature);
    if (poll.status === 'deleted') read(poll.id);
    let decoded: ReturnType<typeof decodeLegacyTimePoll>;
    try {decoded = decodeLegacyTimePoll(input,poll);} catch {throw withApiError(new DomainError('LEGACY_POLL_UNSUPPORTED','原時間投票欄位尚未支援或缺失，無法提交。',400));}
    return {user,poll,signature,old,requestKey:input.requestKey,decoded,scoped};
  }
  const receipt = (id:string) => ({committed:true,target:{kind:'poll' as const,id}});
  function prepare(s: ReturnType<typeof inspect>, time: Date) {
    const decoded = s.decoded!;
    const plan = decoded.kind === 'vote' ? s.scoped?s.scoped.prepareVote(s.poll,decoded.input,time):preparePollVote(db,s.poll,decoded.input,time) : s.scoped?s.scoped.prepareManagement(s.poll,s.user,decoded.input,time):preparePollManagement(db,s.poll,s.user,decoded.input,time,defaults);
    const finalization = 'finalization' in plan ? plan.finalization : undefined;
    let group_preview = '';
    if (decoded.kind === 'manage' && decoded.input.action === 'bot_retry' && 'retryNotice' in plan) group_preview = plan.retryNotice?.payload.text ?? '';
    if (decoded.kind === 'manage' && decoded.input.action === 'bot_sync' && decoded.input.bot_enabled) {
      // The original sync hook is optional. A formatting failure cannot block its business change.
      try {group_preview = (s.scoped?s.scoped.announcement({...s.poll,bot_enabled:1},time):preparePollAnnouncement(db,{...s.poll,bot_enabled:1},time,defaults))?.payload.text ?? '';} catch {group_preview = '';}
    }
    const value = {current:s.scoped?s.scoped.view(s.poll,s.user.id,time):pollView(db,s.poll,s.user.id,time,defaults),command:decoded.input,finalization,group_preview};
    // Fence current review, policy, and original identity; this is not an invented original preview proof.
    const recovery_token = hash(JSON.stringify({user:s.user.id,key:s.requestKey,signature:s.signature,value,policy:decoded.kind === 'manage' ? s.scoped?s.scoped.policy():activityBotPolicy(db,defaults).config : undefined,retryNotice:'retryNotice' in plan ? plan.retryNotice : undefined}));
    return {plan,view:{state:'retryable' as const,...value,recovery_token}};
  }
  app.post('/api/v2/me/legacy-requests/time-poll/inspect',limits,async request => db.transaction(() => {
    const input = LegacyRequestCheck.parse(request.body), s = inspect(request,input);
    return s.old ? {state:'committed',receipt:receipt(s.poll.id)} : prepare(s,now()).view;
  })());
  app.post('/api/v2/me/legacy-requests/time-poll/retry',limits,async request => db.transaction(() => {
    const {confirm,recovery_token,...input} = LegacyTimePollRetry.parse(request.body); void confirm;
    const s = inspect(request,input); if (s.old) return receipt(s.poll.id);
    const time = now(), p = prepare(s,time);
    if (p.view.recovery_token !== recovery_token) throw withApiError(new DomainError('LEGACY_POLL_REVIEW_CHANGED','原投票核對資料已變更；請重新檢查後確認',409));
    const hook = (work: () => unknown) => {optionalEffect(db,work,error=>{app.log.error({err:error,pollId:s.poll.id},'Poll bot hook failed; required business preserved');});};
    if ('active' in p.plan){if(s.scoped)s.scoped.executeVote(p.plan,s.user,time);else executePollVote(db,p.plan,s.user,time);}else if(s.scoped)s.scoped.executeManagement(p.plan,s.user,time,hook);else executePollManagement(db,p.plan,s.user,time,defaults,hook);
    const poll = s.scoped?s.scoped.read(s.poll.id,true):pollRow(db,s.poll.id,true), result = poll.status === 'deleted' ? {id:poll.id,status:'deleted'} : {id:poll.id,time_poll:true};
    // Original server refreshes this marker using current visibility and roles.
    if(s.scoped)s.scoped.recordReceipt(s.user.id,input.requestKey,s.signature,result,legacyStamp(time),poll.id,'active' in p.plan?'vote':'manage','active' in p.plan?null:p.plan.input.action);
    else db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(s.user.id,input.requestKey,s.signature,JSON.stringify(result),200,legacyStamp(time));
    return receipt(poll.id);
  }).immediate());
}
