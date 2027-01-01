import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import type {Security} from './security';
import type {WechatProvider} from './wechat-provider';
import {groupMemberWrite,groupActivityWrite} from './group-security';
import {hasWechatContentReceipt} from './wechat-content-receipts';

type TextPart={text:string;scene:1|3|4};
export const WECHAT_CONTENT_PRIVACY_VERSION='wechat-text-2027-01-01';
export function requireWechatContentConsent(request:FastifyRequest){if(request.headers['x-wechat-content-privacy-version']!==WECHAT_CONTENT_PRIVACY_VERSION)throw withApiError(new DomainError('WECHAT_CONTENT_CONSENT_REQUIRED','請閱讀小程序隱私政策並同意文字內容安全檢查；輸入尚未發布',400));}
const failure=()=>withApiError(new DomainError('CONTENT_CHECK_UNAVAILABLE','內容安全檢查暫時無法完成，輸入已保留；請稍後重試',503));
/** Only user-editable text goes to the safety provider, never credentials,
 * identity/record IDs, request keys, URLs, erasure proofs or private PINs. */
export function wechatContentParts(path:string,body:unknown):TextPart[]{
 path=path.replace(/^\/api\/v2\/groups\/g_[a-f0-9]{32}\//,'/api/v2/');
 if(!body||typeof body!=='object'||Array.isArray(body))return [];
 const value=body as Record<string,unknown>,parts:TextPart[]=[];
 const add=(object:unknown,keys:string[],scene:TextPart['scene'])=>{if(!object||typeof object!=='object'||Array.isArray(object))return;for(const key of keys){const text=(object as Record<string,unknown>)[key];if(typeof text==='string'&&text.trim())parts.push({text,scene});}};
 if(path==='/api/v2/me/profile')add(value,['nickname'],1);
 if(path==='/api/v2/boards')add(value,['name'],3);
 if(path==='/api/v2/me/music/fields')add(value,['name','note'],1);
 if(path==='/api/v2/me/music/entries'){add(value,['name','message'],1);add(value.entry,['name','category'],1);}
 if(path==='/api/v2/me/music')add(value,['name','message'],1);
 if(path==='/api/v2/me/songs'&&['add','edit','import'].includes(String(value.command))){add(value.song,['title','artist','version'],1);if(Array.isArray(value.songs))for(const song of value.songs)add(song,['title','artist','version'],1);}
 if(path==='/api/v2/activity-plans'){add(value.round,['title','location','description','range'],3);add(value.values,['title','location','description','feePolicy'],3);}
 if(/^\/api\/v2\/activities(?:\/drafts|\/[^/]+\/draft)?$/.test(path)){add(value.values,['title','location','description','feePolicy'],3);add(value,['reason'],3);}
 if(/^\/api\/v2\/activities\/[^/]+\/(?:registration(?:s)?(?:\/preview)?|withdrawal|attendance|conditions|attendees\/[^/]+\/(?:registration|attendance|conditions))$/.test(path)){add(value,['note','reason','name'],4);if(Array.isArray(value.people))for(const person of value.people)add(person,['name','note'],4);}
 if(/^\/api\/v2\/activities\/[^/]+\/playlist$/.test(path)&&['add','edit','import'].includes(String(value.command))){add(value.song,['title','artist','version'],3);if(Array.isArray(value.songs))for(const song of value.songs)add(song,['title','artist','version'],3);}
 // Every source string is preserved, including surrogate pairs, in bounded
 // provider inputs; no truncation or first-N-only import checks.
 return ([1,3,4] as const).flatMap(scene=>{const characters=Array.from(parts.filter(part=>part.scene===scene).map(part=>part.text).join('\n')),chunks:TextPart[]=[];for(let at=0;at<characters.length;at+=2400)chunks.push({text:characters.slice(at,at+2400).join(''),scene});return chunks;});
}
export async function checkWechatParts(provider:WechatProvider|undefined,openid:string,parts:TextPart[]){
 if(!parts.length)return;
 if(!provider?.checkText)throw failure();
 for(const part of parts){let result:Awaited<ReturnType<NonNullable<WechatProvider['checkText']>>>;try{result=await provider.checkText(openid,part.text,part.scene);}catch{throw failure();}
  if(result.suggest==='risky')throw withApiError(new DomainError('CONTENT_REJECTED','內容未通過安全檢查，請修改後再發布',422));
  if(result.suggest!=='pass')throw withApiError(new DomainError('CONTENT_REVIEW_REQUIRED','內容需要進一步核對，尚未發布；請修改或聯絡管理員',422));
 }
}
export function registerWechatContentSafety(app:FastifyInstance,db:DB,security:Security,provider?:WechatProvider){
 app.addHook('preHandler',async(request:FastifyRequest)=>{
  if(!['POST','PUT','PATCH'].includes(request.method))return;
  const token=security.sessionToken(request),marked=token?.startsWith('wx1.'),legacy=request.headers['x-qgroup-client']==='wechat';
  if(!marked&&!legacy)return;
  // Resolve registered parameters, including percent-encoded group identifiers.
  // The URL spelling cannot move a valid group write outside safety coverage.
  const routePath=request.routeOptions.url;if(!routePath)return;
  const params=request.params as Record<string,string>,rawPath=routePath.replace(/:([A-Za-z0-9_]+)/g,(_match,key:string)=>encodeURIComponent(params[key]??'')),group=/^\/api\/v2\/groups\/(g_[a-f0-9]{32})\//.exec(rawPath),path=rawPath.replace(/^\/api\/v2\/groups\/g_[a-f0-9]{32}\//,'/api/v2/'),parts=wechatContentParts(path,request.body),publish=/^\/api\/v2\/activities\/([^/]+)\/draft\/publish$/.exec(path);
  let member:ReturnType<Security['memberWrite']>|undefined;
  if((parts.length||publish)&&group){const activity=/^\/api\/v2\/activities\/([^/]+)\//.exec(path);member=activity?groupActivityWrite(db,security,request,group[1]!,decodeURIComponent(activity[1]!)).user:groupMemberWrite(db,security,request,group[1]!).user;}
  if(parts.length||publish){member??=security.memberWrite(request);if(hasWechatContentReceipt(db,member.id,request.headers['idempotency-key'],request.method,path,request.body,group?.[1]))return;}
  if(publish){member??=security.memberWrite(request);const saved=db.prepare("SELECT title,location,description,fee_policy FROM events WHERE id=? AND owner_id=? AND lifecycle='draft'"+(group?' AND group_id=?':'')).get(decodeURIComponent(publish[1]!),member.id,...(group?[group[1]!]:[])) as {title:string;location:string;description:string;fee_policy:string}|undefined;if(saved)parts.push(...wechatContentParts('/api/v2/activities/drafts',{values:{...saved,feePolicy:saved.fee_policy}}));}
  if(!parts.length)return;
  member??=security.memberWrite(request);const subject=marked?token!.split('.')[1]:undefined;
  requireWechatContentConsent(request);
  const identity=provider?db.prepare("SELECT subject FROM external_identities WHERE provider='wechat' AND client_id=? AND user_id=?"+(subject?' AND subject=?':'')+' ORDER BY rowid DESC LIMIT 1').get(provider.clientId,member.id,...(subject?[subject]:[])) as {subject:string}|undefined:undefined;
  if(!identity)throw withApiError(new DomainError('WECHAT_LOGIN_REQUIRED','請先重新微信登入，再發布內容',403));
  await checkWechatParts(provider,identity.subject,parts);
 });
}
