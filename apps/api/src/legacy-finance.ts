import { withApiError } from './error-display';
import type { FastifyInstance } from 'fastify';
import type { DB } from '@qgroup/database';
import { LegacyRequestCheck,LegacyFinanceRetry,decodeLegacyFinance } from '@qgroup/contracts';
import { DomainError } from '@qgroup/domain';
import type { Security } from './security';
import { originalRequestSignature } from './legacy-local';
import { requireActivityAccess } from './activity-access';
import { eventRow,legacyStamp,requireEventRevision } from './activity-arrangements';
import { executeFinance,requireFinanceAuthority,previewFinance } from './finance';
import { createActivityBot,type ActivityBotDefaults } from './activity-bot';
import {originalAdministrationGroup,type OriginalAdministrationBinding} from './group-original-admin-binding';
import {requireOriginalActivityAccess} from './group-original-activity-access';
import {createOriginalFinanceSources} from './group-original-finance-sources';
import {createOriginalActivityPatchBot} from './group-original-activity-patch-bot';
import {readOriginalFinanceReceipt,recordOriginalFinanceReceipt} from './group-original-financial-receipts';
export function registerLegacyFinance(app:FastifyInstance,db:DB,security:Security,now:()=>Date,defaults:ActivityBotDefaults={},original?:OriginalAdministrationBinding){
 if(original)originalAdministrationGroup(db,original);
 const limits={...(original?{onRequest:original.onRequest}:{}),config:{rateLimit:{max:30,timeWindow:'1 minute'}}},bot=createActivityBot(db,now,defaults);
 function inspect(request:Parameters<Security['memberWrite']>[0],input:ReturnType<typeof LegacyRequestCheck.parse>){
  const user=security.memberWrite(request);let decoded:ReturnType<typeof decodeLegacyFinance>;try{decoded=decodeLegacyFinance(input);}catch{throw withApiError(new DomainError('LEGACY_REQUEST_UNSUPPORTED','原款項欄位尚未支援或缺失，無法提交。',400));}
  const sources=original?createOriginalFinanceSources(db,original,request):undefined;
  if(original)requireOriginalActivityAccess(db,original,request,decoded.eventId,user.id);else requireActivityAccess(db,decoded.eventId,user.id);const event=sources?sources.current(decoded.eventId):eventRow(db,decoded.eventId)!;
  requireFinanceAuthority(db,event,user,decoded.operation,sources);
  const signature=originalRequestSignature(input.method,input.path,input.data),old=db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(user.id,input.requestKey) as {signature:string;response_json:string}|undefined;
  if(old&&old.signature!==signature)throw withApiError(new DomainError('LEGACY_REQUEST_CONFLICT','操作編號與提交內容不符，不能用相同編號提交不同內容。',409));
  if(old){let result:unknown;try{result=JSON.parse(old.response_json);}catch{throw withApiError(new DomainError('LEGACY_REQUEST_RESULT_MISMATCH','歷史操作結果無法讀取，請重新查詢。',409));}if(!result||typeof result!=='object'||!('id' in result)||result.id!==event.id)throw withApiError(new DomainError('LEGACY_REQUEST_RESULT_MISMATCH','歷史操作結果與活動不符，請重新讀取歷史紀錄。',409));}
  if(!old&&!user.nickname)throw withApiError(new DomainError('LEGACY_REQUEST_NICKNAME','請先設定稱呼，再核對原請求',400));
  if(!old&&event.status==='deleted')throw withApiError(new DomainError('LEGACY_REQUEST_GONE','原活動已移除，不能重試款項操作',404));
  if(original)readOriginalFinanceReceipt(db,original,request,user.id,input.requestKey,signature,event.id,decoded.operation);
  return {user,event,decoded,signature,old,sources};
 }
 const receipt=(id:string)=>({committed:true,target:{kind:'activity' as const,id}});
 app.post('/api/v2/me/legacy-requests/finance/inspect',limits,async request=>db.transaction(()=>{
  const input=LegacyRequestCheck.parse(request.body),s=inspect(request,input);
  if(s.old)return {state:'committed',receipt:receipt(s.event.id)};
  requireEventRevision(s.event,s.decoded.revision);
  const preview=previewFinance(db,s.event,s.user,s.decoded.operation,now(),s.sources);
  if(preview.preview_token!==s.decoded.preview_token)throw withApiError(new DomainError('LEGACY_PREVIEW_EXPIRED','原款項預覽已不符合目前帳本，請更正草稿後再試。',409));
  return {state:'retryable',event_id:s.event.id,title:s.event.title,preview};
 })());
 app.post('/api/v2/me/legacy-requests/finance/retry',limits,async request=>db.transaction(()=>{
  const {confirm,...input}=LegacyFinanceRetry.parse(request.body);void confirm;const s=inspect(request,input);
  if(s.old)return receipt(s.event.id);
  executeFinance(db,s.event,s.user,s.decoded,now(),original?createOriginalActivityPatchBot(db,original,request,now,defaults):bot,error=>app.log.error({err:error,eventId:s.event.id},'Recovered finance bot hook failed; business write preserved'),s.sources);
  // The old receipt readers refresh event responses when starts_at is present.
  // Store this compatible marker instead of a frozen owner/private event snapshot.
  const marker={id:s.event.id,starts_at:s.event.starts_at};
  if(original)recordOriginalFinanceReceipt(db,original,request,s.user.id,input.requestKey,s.signature,marker,s.decoded.operation,legacyStamp(now()));
  else db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(s.user.id,input.requestKey,s.signature,JSON.stringify(marker),200,legacyStamp(now()));
  return receipt(s.event.id);
 }).immediate());
}
