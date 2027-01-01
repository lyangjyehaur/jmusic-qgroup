import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {DomainError} from '@qgroup/domain';
import {apiFailure} from './error-response';
import {assertPanelAccess} from './panel-blacklist';
import {partnerAuthorized} from './public-api';
import type {GroupAdmission} from './group-admission';
import type {Security} from './security';

const bootstrap=new Set(['/api/v2/session','/api/v2/health','/api/health','/api/v2/version','/api/v2/admin/session','/api/v2/admin/login','/api/v2/admin/logout','/api/v2/auth/logout','/api/v2/auth/qq/start','/api/v2/auth/qq/status','/api/v2/auth/qq/finish','/api/v2/auth/qq/cancel','/auth/qq/callback','/auth/confirm','/api/v2/privacy/receipt','/api/v2/auth/wechat/start','/api/v2/auth/wechat/status','/api/v2/auth/wechat/finish','/auth/wechat/bind','/auth/wechat/bind.js']);
// WeChat device bootstrap and the binding shell must be reachable before QQ qualification.
// Target-account, binding and finish handlers retain their own admission/blacklist checks.
/** One production fence, used before work and after successful async responses. */
export function registerGroupAdmissionHooks(app:FastifyInstance,db:DB,security:Security,admission:GroupAdmission,options:{applies?:(request:FastifyRequest)=>boolean;adminAuthority?:(request:FastifyRequest)=>void|Promise<void>;publicAPIKeys:()=>string}){
 const applies=options.applies??(()=>true);
 async function enforce(request:FastifyRequest){
  const path=request.url.split('?')[0]!,device=security.read(request);
  if(device?.kind==='member')assertPanelAccess(db,device.id);
  if(!admission.enabled||!applies(request)||bootstrap.has(path)||/^\/api\/v2\/me\/privacy(?:\/|$)/.test(path))return;
  if(path.startsWith('/api/v2/admin/')){try{if(options.adminAuthority){await options.adminAuthority(request);return;}}catch{/* A URL or header never grants administrator access. */}}
  if(path.startsWith('/api/public/v1/')&&partnerAuthorized(request,options.publicAPIKeys()))return;
  admission.assert(device?.kind==='member'?device.id:undefined);
 }
 const relevant=(path:string)=>path.startsWith('/api/')||/^\/music\/api(?:\/|$)/.test(path)||path.startsWith('/auth/');
 app.addHook('onRequest',async(request,reply)=>{
  const path=request.url.split('?')[0]!,device=security.read(request);
  if(!relevant(path)||!admission.enabled&&device?.kind!=='member'||path==='/api/v2/session'||path==='/api/v2/auth/logout')return;
  try{await enforce(request);}catch(error){
   if(!(error instanceof DomainError))throw error;
   return reply.header('Cache-Control','no-store').header('Vary','Cookie').code(error.status).send(apiFailure(error));
  }
 });
 app.addHook('onSend',async(request,reply,payload)=>{
  const path=request.url.split('?')[0]!,device=security.read(request);
  if(reply.statusCode>=400||path==='/api/v2/session'||path==='/api/v2/auth/logout'||!relevant(path)||!admission.enabled&&device?.kind!=='member')return payload;
  try{await enforce(request);return payload;}catch(error){
   if(!(error instanceof DomainError))throw error;
   for(const header of ['Content-Length','Content-Disposition','Content-Encoding','ETag'])reply.removeHeader(header);
   reply.header('Cache-Control','no-store').header('Vary','Cookie').type('application/json').code(error.status);
   return JSON.stringify(apiFailure(error));
  }
 });
}
