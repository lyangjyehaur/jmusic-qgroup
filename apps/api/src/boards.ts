import type {FastifyInstance,FastifyRequest} from 'fastify';
import {completeGroupAdmission,listAccountGroups,provisionGroup,requireGroupAdmission,withGroupTransaction,type DB} from '@qgroup/database';
import {CreateBoard,JoinBoard} from '@qgroup/contracts';
import {DomainError} from '@qgroup/domain';
import {z} from 'zod';
import {originalGroupSource} from './group-original-source';
import {hash,type Security} from './security';

const unavailable=()=>new DomainError('GROUP_NOT_FOUND','看板代码无效或暂不可加入，请向看板管理员核对',404);
/** Ordinary accounts create only their own private board. Platform roles and
 * original-group membership are never changed by these account operations. */
export function registerBoards(app:FastifyInstance,db:DB,security:Security,now:()=>Date){
 const original=()=>originalGroupSource(db)?.groupId;
 const limited={config:{rateLimit:{max:12,timeWindow:'1 minute'}}};
 function mutation<T>(request:FastifyRequest,operation:string,input:unknown,work:(userId:string)=>T,authorize:(userId:string)=>void=()=>{}){
  const user=security.memberWrite(request),key=z.string().uuid().parse(request.headers['idempotency-key']);
  const signature='board-v1:'+hash(JSON.stringify([operation,input]));
  return db.transaction(()=>{
   if(security.memberWrite(request).id!==user.id)throw new DomainError('ACCOUNT_CHANGED','账号已变更，请重新确认',409);
   authorize(user.id);
   const prior=db.prepare('SELECT signature,response_json FROM request_results WHERE user_id=? AND request_key=?').get(user.id,key) as {signature:string;response_json:string}|undefined;
   if(prior){if(prior.signature!==signature)throw new DomainError('REQUEST_CONFLICT','此操作编号已用于另一份内容',409);return JSON.parse(prior.response_json) as T;}
   const result=work(user.id);
   db.prepare('INSERT INTO request_results VALUES(?,?,?,?,?,?)').run(user.id,key,signature,JSON.stringify(result),200,now().toISOString());
   return result;
  }).immediate();
 }
 app.get('/api/v2/boards',async(request,reply)=>{
  const user=security.scopedMember(request);reply.header('Cache-Control','no-store');
  return {...listAccountGroups(db,user.id),originalGroupId:original()??null};
 });
 app.post('/api/v2/boards',limited,async request=>{
  const input=CreateBoard.parse(request.body);
  return mutation(request,'create',input,userId=>{
   const count=db.prepare("SELECT count(*) n FROM group_memberships m JOIN groups g ON g.id=m.group_id WHERE m.user_id=? AND m.role='admin' AND m.status='active' AND g.status='active' AND m.source='provisioning'").get(userId) as {n:number};
   if(count.n>=10)throw new DomainError('BOARD_LIMIT','最多可管理 10 个自行建立的看板',409);
   return provisionGroup(db,{name:input.name,policy:{admission:'self_join'},adminUserIds:[userId]},'account:'+userId,now());
  });
 });
 app.post('/api/v2/boards/join',limited,async request=>{
  const input=JoinBoard.parse(request.body);
  // Even a retained replay cannot turn this entry into an original QQ bypass.
  if(input.groupId===original())throw new DomainError('GROUP_ACCESS_REQUIRED','原 QQ 群须使用已确认群资格的网站账号绑定微信',403);
  return mutation(request,'join',input,userId=>{
   const context=requireGroupAdmission(db,input.groupId,userId,'');
   return withGroupTransaction(db,context,()=>{
    completeGroupAdmission(db,context,userId,now());
    const group=listAccountGroups(db,userId).groups.find(group=>group.id===input.groupId);
    if(!group)throw unavailable();return {id:group.id,name:group.name,revision:group.revision};
   },true);
  },userId=>{requireGroupAdmission(db,input.groupId,userId,'');});
 });
}
