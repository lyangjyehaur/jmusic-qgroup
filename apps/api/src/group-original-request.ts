import type {FastifyRequest} from 'fastify';
import type {DB,GroupContext} from '@qgroup/database';

const requests=new WeakMap<FastifyRequest,{db:DB;groupId:string}>();
/** Only the registered original route adapter binds a request; no header does. */
export function bindOriginalGroupRequest(request:FastifyRequest,db:DB,groupId:string){
 if(requests.has(request))throw Error('Original request already bound');
 requests.set(request,{db,groupId});
}
export function originalGroupRequestMatches(db:DB,request:FastifyRequest,context:GroupContext):boolean|undefined {
 const source=requests.get(request);
 return source?source.db===db&&source.groupId===context.groupId:undefined;
}
/** A protocol exception belongs only to the exact privately bound target. */
export function isOriginalGroupRequest(db:DB,request:FastifyRequest,groupId:string):boolean {
 const source=requests.get(request);
 if(!source)return false;
 if(source.db!==db||source.groupId!==groupId)throw Error('Original request target changed');
 return true;
}
