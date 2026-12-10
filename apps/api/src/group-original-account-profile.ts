import type {FastifyRequest} from 'fastify';
import {readGroupAccountProfile,withGroupTransaction,type DB} from '@qgroup/database';
import type {Security} from './security';
import {accountProfile} from './account-nickname';
import {groupMemberRead} from './group-security';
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
export function originalAccountProfile(db:DB,binding:OriginalAccountProfileBinding,request:FastifyRequest){
 const proof=bindings.get(binding);if(!proof||proof.db!==db)throw Error('Invalid original account profile binding');
 const source=originalGroupSource(db);
 if(!source||source.sourceId!==proof.source.sourceId||source.groupId!==proof.source.groupId||source.sourceDigest!==proof.source.sourceDigest)throw Error('Original account profile source changed');
 if(!isOriginalGroupRequest(db,request,source.groupId))throw Error('Original account profile requires a bound request');
 const {user,context}=groupMemberRead(db,proof.security,request,source.groupId);
 return withGroupTransaction(db,context,()=>({nickname:readGroupAccountProfile(db,context).nickname,revision:accountProfile(db,user.id).revision}));
}
