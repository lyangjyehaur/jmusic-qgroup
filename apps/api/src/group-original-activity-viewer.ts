import type {FastifyRequest} from 'fastify';
import type {DB} from '@qgroup/database';
import type {Security} from './security';
import {activityViewer} from './activity-roster';
import {isOriginalGroupRequest} from './group-original-request';

/** Native finance/settlement reads validate an existing cookie even without a
 * scope header. Explicit group reads retain their public-view selection. */
export function groupAccountActivityViewer(db:DB,security:Security,request:FastifyRequest,groupId:string){
 if(!isOriginalGroupRequest(db,request,groupId))return activityViewer(security,request);
 const device=security.read(request);
 if(request.headers['x-account-scope']||device)security.scoped(request);
 return device?.kind==='member'?device.id:null;
}
