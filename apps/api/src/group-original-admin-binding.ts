import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import {originalGroupSource} from './group-original-source';
import {bindOriginalGroupRequest,isOriginalGroupRequest} from './group-original-request';

declare const originalAdminBrand:unique symbol;
export type OriginalAdministrationBinding=Readonly<{
 onRequest:(request:FastifyRequest)=>Promise<void>;
 policy:(request:FastifyRequest,field:'nameRegistrationAllowed'|'musicAccessRequired',enabled:boolean,actorRef:string)=>void;
 role:(request:FastifyRequest,userId:string,isAdmin:boolean,actorRef:string)=>void;
 [originalAdminBrand]:true;
}>;
const bindings=new WeakMap<object,{db:DB;source:NonNullable<ReturnType<typeof originalGroupSource>>}>();
export function createOriginalAdministrationBinding(db:DB,policy:OriginalAdministrationBinding['policy'],role:OriginalAdministrationBinding['role']=()=>{throw Error('Original role mutation is not configured');},existingRequest:'reject'|'verify'='reject'){
 const source=originalGroupSource(db);if(!source)throw Error('Original administration source required');
 const binding=Object.freeze({policy,role,onRequest:async(request:FastifyRequest)=>{if(existingRequest==='verify'&&isOriginalGroupRequest(db,request,source.groupId))return;bindOriginalGroupRequest(request,db,source.groupId);}}) as OriginalAdministrationBinding;
 bindings.set(binding,{db,source});return binding;
}
/** The original route can never substitute a public header, another DB or a group ID. */
export function originalAdministrationGroup(db:DB,binding:OriginalAdministrationBinding,request?:FastifyRequest){
 const proof=bindings.get(binding);if(!proof||proof.db!==db)throw Error('Invalid original administration binding');
 const current=originalGroupSource(db);
 if(!current||current.sourceId!==proof.source.sourceId||current.groupId!==proof.source.groupId||current.sourceDigest!==proof.source.sourceDigest)throw Error('Original administration source changed');
 if(request&&!isOriginalGroupRequest(db,request,current.groupId))throw Error('Original administration requires a bound request');
 return current.groupId;
}
