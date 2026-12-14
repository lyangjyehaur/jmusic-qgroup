import type {FastifyRequest} from 'fastify';
import {readGroupAccountProfile,withGroupTransaction,type DB} from '@qgroup/database';
import {SaveNickname} from '@qgroup/contracts';
import {z} from 'zod';
import type {Security} from './security';
import {accountProfile} from './account-nickname';
import {groupMemberRead,groupMemberWrite} from './group-security';
import {saveOriginalAccountNickname,readOriginalNicknameReceipt,recordOriginalNicknameReceipt} from './group-original-account-nickname';
import {hash} from './security';
import {DomainError} from '@qgroup/domain';
import {withApiError} from './error-display';
import {originalGroupSource} from './group-original-source';
import {bindOriginalGroupRequest,isOriginalGroupRequest} from './group-original-request';

declare const originalProfileBrand:unique symbol;
export type OriginalAccountProfileBinding=Readonly<{onRequest:(request:FastifyRequest)=>Promise<void>;[originalProfileBrand]:true}>;
const bindings=new WeakMap<object,{db:DB;security:Security;source:NonNullable<ReturnType<typeof originalGroupSource>>}>();
export function createOriginalAccountProfileBinding(db:DB,security:Security){
 const source=originalGroupSource(db);if(!source)return;
 const binding=Object.freeze({onRequest:async(request:FastifyRequest)=>{
  const current=originalGroupSource(db);
  if(!current||current.sourceId!==source.sourceId||current.groupId!==source.groupId||current.sourceDigest!==source.sourceDigest)throw Error('Original account profile source changed');
  bindOriginalGroupRequest(request,db,source.groupId);
 }}) as OriginalAccountProfileBinding;
 bindings.set(binding,{db,security,source});return binding;
}
/** The old account URL reads only its immutable original membership. Its
 * revision remains the original nickname audit ID, not a group profile version. */
function resolve(db:DB,binding:OriginalAccountProfileBinding,request:FastifyRequest,write=false){
 const proof=bindings.get(binding);if(!proof||proof.db!==db)throw Error('Invalid original account profile binding');
 const source=originalGroupSource(db);
 if(!source||source.sourceId!==proof.source.sourceId||source.groupId!==proof.source.groupId||source.sourceDigest!==proof.source.sourceDigest)throw Error('Original account profile source changed');
 if(!isOriginalGroupRequest(db,request,source.groupId))throw Error('Original account profile requires a bound request');
 const {user,context}=(write?groupMemberWrite:groupMemberRead)(db,proof.security,request,source.groupId);
 return {user,context,source};
}
export function originalAccountProfile(db:DB,binding:OriginalAccountProfileBinding,request:FastifyRequest){
 const {user,context}=resolve(db,binding,request);
 return withGroupTransaction(db,context,()=>({nickname:readGroupAccountProfile(db,context).nickname,revision:accountProfile(db,user.id).revision}));
}
/** This runs inside the original registrar's immediate transaction. Authority,
 * parsing, receipt lookup and revision checks retain their original order. */
export function saveOriginalAccountProfile(db:DB,binding:OriginalAccountProfileBinding,request:FastifyRequest,now:()=>Date,enabledDefault=false){
 const {context,source}=resolve(db,binding,request,true),input=SaveNickname.parse(request.body),key=z.string().uuid().parse(request.headers['idempotency-key']);
 const signature=hash('v2:PUT:/api/v2/me/profile:'+JSON.stringify(input));
 return withGroupTransaction(db,context,()=>{
  const previous=readOriginalNicknameReceipt(db,context,source,key,signature,input);if(previous)return previous;
  if(input.revision!==accountProfile(db,context.actorId).revision)throw withApiError(new DomainError('PROFILE_CHANGED','稱呼已被修改；請核對目前稱呼後再保存',409));
  const stamp=now().toISOString(),result=saveOriginalAccountNickname(db,context,input.nickname,now,enabledDefault,(details,message)=>request.log.error(details,message));
  recordOriginalNicknameReceipt(db,context,key,signature,result,stamp);return result;
 },true);
}
